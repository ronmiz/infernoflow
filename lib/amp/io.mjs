/**
 * AMP I/O — AI Memory Protocol bindings for infernoflow.
 *
 * One source of truth for: where memory lives, what shape it has on disk,
 * and how to translate between AMP's wire format and infernoflow's internal
 * shape so the rest of the codebase can keep working with familiar fields.
 *
 * ── Folder layout ────────────────────────────────────────────────────────────
 *   .ai-memory/sessions.jsonl   — required, append-only AMP entries
 *   .ai-memory/amp.json         — optional, project metadata
 *   .ai-memory/handoff.md       — optional, generated handoff
 *
 * Backward compat: if `.ai-memory/` doesn't exist but `inferno/sessions.jsonl`
 * does (the pre-v0.41 layout), we read from there. Writes always target the
 * new layout — they create `.ai-memory/` if missing. `infernoflow amp migrate`
 * will move legacy data over explicitly.
 *
 * ── Entry shape ──────────────────────────────────────────────────────────────
 * AMP wire format (per docs/protocol/PROTOCOL.md §3):
 *   { type, msg, ts, id?, file?, line?, function?, tags?, source?,
 *     tool?, session?, confidence?, related?, meta? }
 *
 * infernoflow internal shape (legacy):
 *   { ts, agent, type, summary, result?, source?, auto?, file?, line? }
 *
 * Translation rules:
 *   internal.summary   ↔  amp.msg
 *   internal.ts (ISO)  ↔  amp.ts (Unix ms integer)
 *   internal.agent     ↔  amp.tool (when in enum) or amp.meta.agent
 *   internal.auto:true ↔  amp.confidence:0.7
 *   internal.result    ↔  amp.meta.result    (AMP schema is strict)
 *   non-AMP type       ↔  amp.type:"note" + amp.meta.subtype:<original>
 *
 * Round-trip is lossless: everything infernoflow knows about an entry survives
 * a write→read cycle, even though the wire format is strictly AMP-compliant.
 */

import { execFileSync } from "node:child_process";
import { readPersonalConfig, expandUserPath } from "../personalConfig.mjs";
import * as crypto from "node:crypto";
import * as fs   from "node:fs";
import { redactSecrets } from "../security/redact.mjs";
import * as os   from "node:os";
import * as path from "node:path";
import { findProjectRoot } from "../projectRoot.mjs";
import { getBranchInfo, slugifyBranch } from "../git/branch.mjs";

// ── Constants ────────────────────────────────────────────────────────────────

export const AMP_VERSION = "1.0";

// NOTE: AMP_MARKERS (the `<!-- AMP:START -->` / `<!-- AMP:END -->` sentinel
// pair) was removed in v0.44. The single canonical rule-file block now uses
// `<!-- infernoflow:start -->` / `<!-- infernoflow:end -->` (see
// lib/ruleFiles.mjs). The old AMP_MARKERS writer in log.mjs produced
// duplicate managed blocks in CLAUDE.md and was deleted alongside this
// constant. If you need to import them for a third-party tool, copy the
// strings inline — they are not part of the public AMP wire spec.

const AMP_TYPES = new Set(["gotcha", "decision", "attempt", "note", "detection", "pattern"]);
const AMP_TOOLS = new Set(["copilot", "cursor", "claude", "windsurf", "other"]);

// ── Paths ────────────────────────────────────────────────────────────────────

/**
 * Returns the canonical AMP paths for a given workspace.
 *
 * Resolution: the input `cwd` is treated as a starting point; the actual
 * memory location is the project root discovered by `findProjectRoot()` —
 * walking up until we hit an existing memory dir, .git/, or a manifest
 * file. This stops `.ai-memory/` from getting created inside random
 * subdirectories when the CLI is invoked from src/ / publish/ / etc.
 *
 * Callers that want the OLD literal-cwd behavior (mostly tests) can pass
 * `{ literal: true }`.
 *
 * Prefers .ai-memory/ if it exists; falls back to inferno/ for legacy reads.
 * For writes, always use {forWrite: true} so we target the new layout.
 */
/**
 * Slug-safe project identity. Used to namespace personal memory inside a
 * shared sync folder so two projects on the same dev machine don't collide.
 * Source priority: `amp.json` `project` field → basename of project root.
 */
export function projectSlug(projectRoot) {
  let raw = path.basename(path.resolve(projectRoot));
  try {
    const cfgPath = path.join(projectRoot, ".ai-memory", "amp.json");
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      if (cfg && typeof cfg.project === "string" && cfg.project.trim()) {
        raw = cfg.project.trim();
      }
    }
  } catch { /* fall through */ }
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_.\-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "unnamed-project";
}

/**
 * Resolve where `global.jsonl` lives — the personal-prefs memory layer that
 * doesn't belong in git but DOES belong in the user's cross-machine memory.
 *
 * Resolution order:
 *   1. `INFERNOFLOW_GLOBAL_DIR` env var → `<env>/<project-slug>/global.jsonl`
 *   2. `globalDir` in the PERSONAL config (~/.infernoflow/config.json) → same shape
 *   3. Default: `<project>/.ai-memory/global.jsonl` (no cross-machine sync)
 *
 * SECURITY (0.46.0): a `globalDir` in the repo's `.ai-memory/amp.json` is
 * ignored. That file is committed, so a pull request could point every
 * developer's personal memory at a path inside the repo (to be committed) or
 * anywhere else on disk. `infernoflow sync set` now writes the personal config.
 *
 * Returns the absolute path to the file (creates the parent dir on demand).
 */
export function resolveGlobalFile(projectRoot, ampDir) {
  let configured = process.env.INFERNOFLOW_GLOBAL_DIR;
  if (!configured) {
    const personal = readPersonalConfig();
    if (typeof personal.globalDir === "string" && personal.globalDir.trim()) configured = personal.globalDir.trim();
  }
  if (!configured) {
    // Default: co-located with the project's memory dir.
    return path.join(ampDir, "global.jsonl");
  }
  const dir = expandUserPath(configured);
  const slug = projectSlug(projectRoot);
  return path.join(dir, slug, "global.jsonl");
}

export function ampPaths(cwd, opts = {}) {
  const root      = opts.literal ? path.resolve(cwd) : findProjectRoot(cwd);
  const ampDir    = path.join(root, ".ai-memory");
  const legacyDir = path.join(root, "inferno");

  const useAmp     = opts.forWrite || fs.existsSync(ampDir) || !fs.existsSync(legacyDir);
  const memRoot    = useAmp ? ampDir : legacyDir;
  const isAmp      = useAmp;

  // Branch-aware layout (v0.44+). The legacy flat `sessions.jsonl` is still
  // returned for read-merge back-compat; new writes route per the type-based
  // policy in `appendEntry()`.
  const branchesDir       = path.join(memRoot, "branches");
  const branchInfo        = getBranchInfo(root);
  const currentBranchFile = path.join(branchesDir, `${branchInfo.currentSlug}.jsonl`);
  const defaultBranchFile = branchInfo.defaultSlug
    ? path.join(branchesDir, `${branchInfo.defaultSlug}.jsonl`)
    : null;

  // Cross-machine sync: global.jsonl can live in a synced folder so personal
  // preferences follow the dev between machines. Defaults to in-project.
  const globalFile        = resolveGlobalFileSafe(root, memRoot);

  return {
    root:        memRoot,
    projectRoot: root,
    isAmp,
    sessions:    path.join(memRoot, "sessions.jsonl"),  // legacy flat file
    config:      path.join(memRoot, isAmp ? "amp.json"   : "config.json"),
    handoff:     path.join(memRoot, isAmp ? "handoff.md" : "HANDOFF.md"),
    // Branch-aware
    globalFile,
    branchesDir,
    currentBranchFile,
    defaultBranchFile,
    branch:      branchInfo,
  };
}

/**
 * One line that says exactly which memory store (and branch) a command reads
 * and writes — so a wrong store is visible on the first call (0.45.0).
 */
export function describeStore(cwd) {
  try {
    const p = ampPaths(cwd);
    const b = p.branch && p.branch.current;
    return `store: ${p.root}${b && !p.branch.isSynthetic ? `  (branch ${b})` : ""}`;
  } catch { return "store: (unresolved)"; }
}

// Wrapper that swallows resolution errors and falls back to the in-project
// default — never let a sync misconfiguration break basic memory ops.
function resolveGlobalFileSafe(projectRoot, ampDir) {
  try { return resolveGlobalFile(projectRoot, ampDir); }
  catch { return path.join(ampDir, "global.jsonl"); }
}

export function ensureAmpDir(cwd) {
  const root = findProjectRoot(cwd);
  const dir = path.join(root, ".ai-memory");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// ── ULID (minimal, no deps) ──────────────────────────────────────────────────

const ENC = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export function generateULID() {
  let t = Date.now();
  let s = "";
  for (let i = 0; i < 10; i++) { s = ENC[t % 32] + s; t = Math.floor(t / 32); }
  let r = "";
  for (let i = 0; i < 16; i++) r += ENC[Math.floor(Math.random() * 32)];
  return s + r;
}

// ── Translation: internal ⇄ AMP ──────────────────────────────────────────────

export function toAmp(internal) {
  const meta = { ...(internal.meta || {}) };

  // Type fall-back: if not in AMP enum, store original under meta.subtype
  let type = internal.type || "note";
  if (!AMP_TYPES.has(type)) {
    meta.subtype = type;
    type = "note";
  }

  // result is infernoflow-specific — stash in meta
  if (internal.result) meta.result = internal.result;

  // detailRef — pointer to a sidecar body file (details/<id>.md) holding the
  // rich Tier-2 content. Kept in meta so the wire stays AMP-spec-compliant; the
  // body itself NEVER rides the JSONL (that's the whole point — a lean index).
  if (internal.detailRef) meta.detailRef = internal.detailRef;

  // tool / agent mapping
  let tool;
  const agent = internal.agent;
  if (agent && AMP_TOOLS.has(agent)) {
    tool = agent;
  } else if (agent) {
    meta.agent = agent; // "human" or any other non-AMP value
  }

  // ts: ISO string → Unix ms integer
  const ts = typeof internal.ts === "number"
    ? internal.ts
    : (internal.ts ? Date.parse(internal.ts) : Date.now());

  // confidence: derive from auto flag if no explicit value
  const confidence =
    internal.confidence != null ? internal.confidence
    : internal.auto             ? 0.7
    : undefined;

  const amp = {
    type,
    msg: internal.summary || internal.msg || "",
    ts,
    id: internal.id || `amp_${generateULID()}`,
  };
  if (internal.file)     amp.file     = internal.file;
  if (internal.line)     amp.line     = internal.line;
  if (internal.function) amp.function = internal.function;
  if (internal.tags && internal.tags.length) amp.tags = internal.tags;
  if (internal.source)   amp.source   = internal.source;
  if (tool)              amp.tool     = tool;
  if (internal.session)  amp.session  = internal.session;
  if (confidence != null) amp.confidence = confidence;
  if (Object.keys(meta).length) amp.meta = meta;

  return amp;
}

export function fromAmp(amp) {
  // If this looks like a legacy entry (already has summary/agent), pass through
  if (amp.summary && !amp.msg) return amp;

  const meta = amp.meta || {};
  const internalType = meta.subtype || amp.type || "note";

  const internal = {
    ts:      amp.ts,                    // numeric is fine for infernoflow consumers
    type:    internalType,
    summary: amp.msg || "",
  };
  if (amp.id)        internal.id        = amp.id;
  if (amp.file)      internal.file      = amp.file;
  if (amp.line)      internal.line      = amp.line;
  if (amp.function)  internal.function  = amp.function;
  if (amp.tags)      internal.tags      = amp.tags;
  if (amp.source)    internal.source    = amp.source;
  if (amp.tool)      internal.agent     = amp.tool;
  if (meta.agent)    internal.agent     = meta.agent;          // "human" round-trip
  if (meta.result)   internal.result    = meta.result;
  if (meta.detailRef) internal.detailRef = meta.detailRef;     // Tier-2 sidecar pointer
  if (amp.confidence != null) {
    internal.confidence = amp.confidence;
    if (amp.confidence < 1) internal.auto = true;              // legacy compatibility
  }
  // Carry remaining meta keys minus the ones we already pulled out
  const { subtype, agent, result, detailRef, ...restMeta } = meta;
  if (Object.keys(restMeta).length) internal.meta = restMeta;

  return internal;
}

// ── Read / write ─────────────────────────────────────────────────────────────

/**
 * Read one JSONL file and return its entries normalized to internal shape.
 * Returns [] if the file doesn't exist or is unreadable.
 */
function readJsonlFile(file) {
  if (!file || !fs.existsSync(file)) return [];
  try {
    return fs.readFileSync(file, "utf8")
      .split("\n").filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch { return null; } })
      .filter(Boolean)
      .map(fromAmp);
  } catch { return []; }
}

/**
 * The developer's personal entries only (`global.jsonl`: gitignored, written on
 * this machine). Used for the developer profile (lib/devProfile.mjs), which
 * must never be shaped by entries that arrive through git.
 */
export function readPersonalEntries(cwd) {
  return readJsonlFile(ampPaths(cwd).globalFile);
}

/**
 * Merged read across the branch-aware layout:
 *   1. legacy `sessions.jsonl`        (back-compat for pre-v0.44 projects)
 *   2. `global.jsonl`                 (personal, gitignored)
 *   3. `branches/<default>.jsonl`     (project-wide truth from main/master)
 *   4. `branches/<current>.jsonl`     (in-progress work on this branch)
 *
 * Entries are deduplicated by `id` — if the same entry somehow appears in
 * multiple files (e.g. after a migration), the first occurrence wins.
 * Sorted ascending by `ts` so consumers can rely on chronological order.
 */
/**
 * Entries that are shared through git: only the tracked branch files
 * (`branches/<default>.jsonl` + `branches/<current>.jsonl`). Personal
 * `global.jsonl` and local-only entries in `sessions.jsonl` (automatic resume
 * points, mirrors) are left out. Used for anything written into committed
 * files (the rule-file block), so every clone produces the same text and
 * nothing personal ends up in git (0.46.6).
 * Pre-0.44 projects with no branch files fall back to the merged read minus
 * automatic resume points.
 */
export function readSharedEntries(cwd) {
  const p = ampPaths(cwd);
  const files = [...new Set([p.defaultBranchFile, p.currentBranchFile].filter(Boolean))].filter(f => fs.existsSync(f));
  if (!files.length) {
    return readEntries(cwd).filter(e => !(Array.isArray(e.tags) && e.tags.includes("auto-handoff")));
  }
  const seen = new Set();
  const out = [];
  for (const file of files) {
    for (const e of readJsonlFile(file)) {
      const key = e.id || `${e.ts}|${e.summary}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(e);
    }
  }
  const tsOf = (e) => (typeof e.ts === "number" ? e.ts : Date.parse(e.ts || 0)) || 0;
  return out.sort((a, b) => tsOf(a) - tsOf(b));
}

export function readEntries(cwd) {
  const p = ampPaths(cwd);
  const seen = new Set();
  const out = [];
  const sources = [
    p.sessions,           // legacy flat
    p.globalFile,         // personal
    p.defaultBranchFile,  // project-wide truth
    p.currentBranchFile,  // in-progress
  ];
  // De-dupe same-file paths (current == default on main, etc.)
  const unique = [...new Set(sources.filter(Boolean))];
  for (const file of unique) {
    for (const e of readJsonlFile(file)) {
      const key = e.id || `${e.ts}|${e.summary}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(e);
    }
  }
  return out.sort((a, b) => {
    const ta = typeof a.ts === "number" ? a.ts : Date.parse(a.ts || 0);
    const tb = typeof b.ts === "number" ? b.ts : Date.parse(b.ts || 0);
    return ta - tb;
  });
}

/**
 * Routing policy: which file does an entry of `type` belong in?
 *   - `preference` → global   (personal, gitignored, doesn't travel with branch)
 *   - everything else → current branch  (travels via git so teammates inherit)
 *
 * Callers can override via `target` in the entry: "global" | "branch" | "legacy".
 * Useful for migration tools and for explicit "this is project-wide" writes.
 */
function destinationFile(p, entry) {
  if (entry.target === "global")  return p.globalFile;
  if (entry.target === "legacy")  return p.sessions;
  if (entry.target === "branch")  return p.currentBranchFile;
  if (entry.type === "preference") return p.globalFile;
  return p.currentBranchFile;
}

/**
 * Append an entry. Accepts either an AMP-shape or internal-shape object.
 * Always writes AMP shape to disk. Returns the AMP-shape entry that was written.
 *
 * As of v0.44 the destination depends on the entry's `type` (and optional
 * `target` override) — see `destinationFile()` for the routing rule.
 *
 * Mirroring policy: every entry is also appended to the legacy
 * `sessions.jsonl` (when its destination differs). The current marketplace
 * extension's file watcher only listens to sessions.jsonl, so without
 * this mirror, branch-routed writes are invisible in its sidebar. Reads
 * dedupe by AMP id, so the same entry appearing in both files is a no-op
 * at the consumer layer. Will be removed once the extension watches the
 * branch-aware layout natively.
 */
const _migratedRoots = new Set();

/** Absolute path to the consolidated Tier-2 detail store (.ai-memory/details.jsonl). */
function detailStorePath(root) { return path.join(root, "details.jsonl"); }

/**
 * Local-only detail store (.ai-memory/details.local.jsonl, gitignored).
 * Automatic transcript snapshots (bookmarks without an explicit note) go here:
 * a conversation transcript is the most sensitive thing infernoflow handles,
 * so it stays on this machine instead of being committed with the repo.
 */
export const LOCAL_DETAIL_STORE = "details.local.jsonl";
function localDetailStorePath(root) { return path.join(root, LOCAL_DETAIL_STORE); }

/** Append one detail body to the consolidated store as {id, body}. */
function appendDetailToStore(root, id, body, local = false) {
  const store = local ? localDetailStorePath(root) : detailStorePath(root);
  fs.mkdirSync(path.dirname(store), { recursive: true });
  fs.appendFileSync(store, JSON.stringify({ id, body }) + "\n", "utf8");
}

/** Read a detail body by id from the consolidated store (last write wins). */
function readDetailFromStore(root, id, local = false) {
  if (!id) return null;
  let txt;
  try { txt = fs.readFileSync(local ? localDetailStorePath(root) : detailStorePath(root), "utf8"); } catch { return null; }
  let found = null;
  for (const line of txt.split("\n")) {
    if (!line.trim()) continue;
    try { const o = JSON.parse(line); if (o.id === id && typeof o.body === "string") found = o.body; } catch { /* skip */ }
  }
  return found;
}

/** Remove all detail lines for an id from the consolidated store. */
function removeDetailFromStore(root, id, local = false) {
  const store = local ? localDetailStorePath(root) : detailStorePath(root);
  let txt;
  try { txt = fs.readFileSync(store, "utf8"); } catch { return false; }
  const kept = [];
  let removed = false;
  for (const line of txt.split("\n")) {
    if (!line.trim()) continue;
    try { if (JSON.parse(line).id === id) { removed = true; continue; } } catch { /* keep unparseable */ }
    kept.push(line);
  }
  if (removed) fs.writeFileSync(store, kept.length ? kept.join("\n") + "\n" : "", "utf8");
  return removed;
}

/**
 * One-time, idempotent migration from the legacy per-entry sidecars
 * (details/<id>.md) to the consolidated store (details.jsonl). Bodies already
 * in the store are not duplicated; old files are removed best-effort (a
 * read-only mount may refuse — readDetail still falls back to them).
 */
function migrateDetailsToStore(root) {
  const dir = path.join(root, "details");
  if (!fs.existsSync(dir)) return 0;
  let files;
  try { files = fs.readdirSync(dir).filter(f => f.endsWith(".md")); } catch { return 0; }
  if (!files.length) return 0;
  const have = new Set();
  try {
    const txt = fs.readFileSync(detailStorePath(root), "utf8");
    for (const line of txt.split("\n")) { if (!line.trim()) continue; try { have.add(JSON.parse(line).id); } catch { /* skip */ } }
  } catch { /* no store yet */ }
  let out = "";
  let migrated = 0;
  for (const f of files) {
    const id = f.replace(/\.md$/, "");
    if (have.has(id)) continue;
    let body;
    try { body = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
    out += JSON.stringify({ id, body }) + "\n";
    migrated++;
  }
  if (out) { try { fs.appendFileSync(detailStorePath(root), out, "utf8"); } catch { return 0; } }
  for (const f of files) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* mount may forbid */ } }
  try { fs.rmdirSync(dir); } catch { /* non-empty or forbidden */ }
  return migrated;
}

// ── Provenance stamps (0.46.0) ───────────────────────────────────────────────
// F6: memory arrives through git from teammates, so each entry records who
// wrote it. D5: which repo / branch / sub-folder it was written from. D13: the
// commit a file-specific entry was written at, so readers can tell when the
// file has changed since (stale). git is run without a shell; results cached.
const _gitCache = new Map();
function gitOut(root, args) {
  const key = root + "\0" + args.join("\0");
  if (_gitCache.has(key)) return _gitCache.get(key);
  let out = null;
  try { out = execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true, timeout: 10_000 }).trim() || null; }
  catch { out = null; }
  _gitCache.set(key, out);
  return out;
}
/** Test hook: forget cached git answers (HEAD moves between test steps). */
export function _resetGitStampCache() { _gitCache.clear(); }

function provenanceStamps(p, entry, cwd) {
  const projectRoot = p.projectRoot;
  const m = {};
  const author = process.env.INFERNOFLOW_AUTHOR || gitOut(projectRoot, ["config", "user.name"]) ||
                 (gitOut(projectRoot, ["config", "user.email"]) || "").split("@")[0] || null;
  if (author) m.author = author.slice(0, 80);
  m.repo = path.basename(projectRoot);
  if (p.branch && p.branch.current && !p.branch.isSynthetic) m.branch = p.branch.current;
  const rel = path.relative(projectRoot, path.resolve(cwd));
  if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) m.cwd = rel.split(path.sep).join("/");
  if (entry.file) {
    const head = gitOut(projectRoot, ["rev-parse", "HEAD"]);
    if (head && /^[0-9a-f]{40}$/.test(head)) m.commit = head;
  }
  return m;
}

export function appendEntry(cwd, entry) {
  ensureAmpDir(cwd);
  const p   = ampPaths(cwd, { forWrite: true });
  if (!_migratedRoots.has(p.root)) { _migratedRoots.add(p.root); try { migrateDetailsToStore(p.root); } catch { /* best-effort */ } }

  // Tier-2: if the caller passed a rich `detail` body, store it as a sidecar
  // file (details/<id>.md) and replace it with a lightweight `detailRef`
  // pointer. This keeps sessions.jsonl (and every mirror of it) one-line-per-
  // entry, so readEntries stays cheap and the body only loads via readDetail().
  // The id is resolved up front so the sidecar name is deterministic.
  const id  = entry.id || `amp_${generateULID()}`;
  const e2  = { ...entry, id };

  // SECURITY (0.45.0): memory is committed with the repo, so secrets are
  // replaced before anything is written — message, tags and detail body.
  // `detailLocal: true` (automatic transcript snapshots) routes the body to the
  // gitignored local store instead of the shared one.
  const redactedKinds = new Set();
  const scrub = (v) => { if (typeof v !== "string") return v; const r = redactSecrets(v); r.kinds.forEach(k => redactedKinds.add(k)); return r.text; };
  if (e2.msg !== undefined)     e2.msg     = scrub(e2.msg);
  if (e2.summary !== undefined) e2.summary = scrub(e2.summary);
  if (Array.isArray(e2.tags))   e2.tags    = e2.tags.map(scrub);
  if (typeof e2.result === "string") e2.result = scrub(e2.result);
  const detailLocal = e2.detailLocal === true;
  delete e2.detailLocal;
  const detailBody = typeof entry.detail === "string" ? scrub(entry.detail) : entry.detail;
  if (redactedKinds.size) e2.meta = { ...(e2.meta || {}), redacted: [...redactedKinds] };
  // Provenance — caller-supplied meta wins (e.g. `move` preserving originals).
  try { e2.meta = { ...provenanceStamps(p, e2, cwd), ...(e2.meta || {}) }; } catch { /* never block a write */ }
  // Local-only entries (automatic session handoffs) go to the gitignored
  // sessions.jsonl only — never into the shared branch file.
  const localOnly = e2.localOnly === true;
  delete e2.localOnly;

  if (typeof detailBody === "string" && detailBody.trim()) {
    try {
      appendDetailToStore(p.root, id, detailBody, detailLocal);
      e2.detailRef = detailLocal ? LOCAL_DETAIL_STORE : "details.jsonl";
    } catch { /* detail store is best-effort; the entry itself still lands */ }
  }
  delete e2.detail; // never inline the body on the wire

  const dest = localOnly ? p.sessions : destinationFile(p, e2);
  const amp  = toAmp(e2);
  const line = JSON.stringify(amp) + "\n";
  // Primary write — the routed destination (branch / global / legacy).
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.appendFileSync(dest, line, "utf8");
  // Mirror to legacy sessions.jsonl for live-watcher visibility.
  if (dest !== p.sessions) {
    try {
      fs.mkdirSync(path.dirname(p.sessions), { recursive: true });
      fs.appendFileSync(p.sessions, line, "utf8");
    } catch { /* mirror is best-effort; primary write is the source of truth */ }
  }
  // R3.7: what this machine writes is never "new from git" for this machine.
  try { noteOwnWrite(p.root, amp); } catch { /* best effort */ }
  return amp;
}

// ── Review state (0.46.1, R3.7) ──────────────────────────────────────────────
// Which shared entries this machine has already seen: everything it wrote
// itself, everything present when tracking started (baseline), and whatever a
// person reviewed with `recap`. Decided locally — an entry's own author / id /
// ts come from a committed file and can say anything. The key covers the
// entry's content, so editing an entry in place makes it "new" again.
// Append-only log (one key per line): concurrent writers (hooks, MCP, CLI)
// never lose each other's lines.
export const REVIEW_LOG_FILE = ".review-seen.log";
const REVIEW_LOG_MAX_LINES = 50000;

/**
 * Key for an entry (internal shape, as readEntries returns it): id + a hash
 * of everything shown to an AI.
 */
export function entryKey(e) {
  const basis = JSON.stringify([
    e && e.type, e && (e.summary ?? e.msg), e && e.file, e && e.line,
    e && Array.isArray(e.tags) ? e.tags : null, e && (e.detailRef || (e.meta && e.meta.detailRef)) || null,
    !!(e && e.meta && e.meta.resolved),
  ]);
  const h = crypto.createHash("sha1").update(basis).digest("hex").slice(0, 16);
  return (e && typeof e.id === "string" && e.id ? e.id.replace(/\s/g, "").slice(0, 64) : "-") + ":" + h;
}

/** @returns {Set<string> | null} null when tracking hasn't started on this machine */
export function readReviewSeen(root) {
  let text;
  try { text = fs.readFileSync(path.join(root, REVIEW_LOG_FILE), "utf8"); } catch { return null; }
  return new Set(text.split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("#")));
}

/** Append keys to the seen log (creates it — i.e. starts tracking — if missing). */
export function appendReviewSeen(root, keys) {
  const list = keys.filter(Boolean);
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, REVIEW_LOG_FILE);
  fs.appendFileSync(file, list.length ? list.join("\n") + "\n" : "", "utf8");
  // Occasional compaction; a lost race here only re-shows an entry.
  try {
    if (fs.statSync(file).size > REVIEW_LOG_MAX_LINES * 40) {
      const uniq = [...new Set(fs.readFileSync(file, "utf8").split("\n").filter(Boolean))].slice(-REVIEW_LOG_MAX_LINES);
      const tmp = file + "." + process.pid + ".tmp";
      fs.writeFileSync(tmp, uniq.join("\n") + "\n", "utf8");
      fs.renameSync(tmp, file);
    }
  } catch { /* best effort */ }
}

function noteOwnWrite(root, ampEntry) {
  // Only once tracking has started; before that the baseline covers it.
  if (!fs.existsSync(path.join(root, REVIEW_LOG_FILE))) return;
  appendReviewSeen(root, [entryKey(fromAmp(ampEntry))]);
}

/**
 * Absolute path to an entry's Tier-2 sidecar body file, given its id.
 * (details/<id>.md under the active memory root.)
 */
export function detailPath(cwd, id) {
  const p = ampPaths(cwd);
  return path.join(p.root, "details", `${id}.md`);
}

/**
 * Load the Tier-2 detail body for an entry, on demand. Accepts an internal- or
 * AMP-shape entry; resolves its `detailRef` (internal) or `meta.detailRef`
 * (wire). Returns the body string, or null if the entry has no detail or the
 * sidecar file is missing. This is the ONLY path that reads the rich body —
 * readEntries deliberately never loads it, so injection stays lean.
 */
export function readDetail(cwd, entry) {
  if (!entry) return null;
  const ref = entry.detailRef || (entry.meta && entry.meta.detailRef);
  if (!ref) return null;
  const p  = ampPaths(cwd);
  const id = entry.id || (entry.meta && entry.meta.id);
  // Consolidated stores first (current layout): local snapshots, then shared.
  const fromLocal = readDetailFromStore(p.root, id, true);
  if (fromLocal != null) return fromLocal;
  const fromStore = readDetailFromStore(p.root, id);
  if (fromStore != null) return fromStore;
  // Back-compat: legacy per-entry sidecar file (details/<id>.md).
  // SECURITY (0.45.0): `detailRef` comes from a memory file that may have
  // arrived through git, so it is untrusted. Only a plain `details/<name>.md`
  // under this memory root is honoured — no absolute paths, no `..`, and the
  // real path (after symlinks) must stay inside the details folder.
  if (typeof ref === "string" && /^details[\\/][A-Za-z0-9_.-]+\.md$/.test(ref) && !ref.includes("..")) {
    const detailsDir = path.join(p.root, "details");
    const abs = path.join(p.root, ref);
    try {
      // Expected location is computed from the REAL memory root, so a committed
      // `.ai-memory/details -> elsewhere` symlink does not move the boundary.
      const expectedDir = path.join(fs.realpathSync(p.root), "details");
      if (fs.lstatSync(detailsDir).isSymbolicLink()) return null;
      if (fs.realpathSync(detailsDir) !== expectedDir) return null;
      const realFile = fs.realpathSync(abs);
      if (path.dirname(realFile) !== expectedDir) return null;
      return fs.readFileSync(realFile, "utf8");
    } catch { return null; }
  }
  return null;
}

/**
 * Replace the Tier-2 detail body of an existing entry, in whichever
 * consolidated store it lives (local snapshots or shared details.jsonl).
 * Used by `curate` to scrub machine text out of automatic resume points.
 * Returns false when the entry has no consolidated detail to replace.
 */
export function replaceDetail(cwd, entry, body) {
  if (!entry || typeof body !== "string") return false;
  const ref = entry.detailRef || (entry.meta && entry.meta.detailRef);
  const id  = entry.id || (entry.meta && entry.meta.id);
  if (!id || (ref !== LOCAL_DETAIL_STORE && ref !== "details.jsonl")) return false;
  const p = ampPaths(cwd);
  const local = ref === LOCAL_DETAIL_STORE;
  removeDetailFromStore(p.root, id, local);
  appendDetailToStore(p.root, id, body, local);
  return true;
}

/**
 * Forget (hard-delete) an entry by exact AMP id across EVERY memory file.
 * Writes are mirrored (routed branch/global file + legacy sessions.jsonl), so
 * an id can live in more than one file; we strip it from all of them so the
 * entry is truly gone — otherwise the merged reader would resurrect it from a
 * mirror. Returns { removed, files } (files = which paths were rewritten).
 */
/** Every JSONL file an entry (or its mirror copy) can live in for this project. */
export function memoryFiles(cwd) {
  const p = ampPaths(cwd);
  const candidates = [p.sessions, p.globalFile, p.currentBranchFile, p.defaultBranchFile].filter(Boolean);
  try {
    if (fs.existsSync(p.branchesDir)) {
      for (const name of fs.readdirSync(p.branchesDir)) {
        if (name.endsWith(".jsonl")) candidates.push(path.join(p.branchesDir, name));
      }
    }
  } catch { /* unreadable dir is fine */ }
  return [...new Set(candidates)];
}

/**
 * Rewrite an entry (by exact AMP id) in EVERY file it lives in. `mutate`
 * receives the AMP-shape object and returns the new one (or the same object,
 * mutated). Returns { updated, files }.
 */
export function updateEntry(cwd, id, mutate) {
  if (!id || typeof mutate !== "function") return { updated: 0, files: [] };
  let updated = 0;
  const touched = [];
  for (const file of memoryFiles(cwd)) {
    if (!fs.existsSync(file)) continue;
    let lines;
    try { lines = fs.readFileSync(file, "utf8").split("\n"); } catch { continue; }
    let changed = false;
    const out = lines.map(line => {
      if (!line.trim()) return line;
      let o;
      try { o = JSON.parse(line); } catch { return line; }
      if (o.id !== id) return line;
      const next = mutate({ ...o, meta: { ...(o.meta || {}) } }) || o;
      changed = true; updated++;
      try { noteOwnWrite(ampPaths(cwd).root, next); } catch { /* best effort */ }
      return JSON.stringify(next);
    });
    if (changed) {
      fs.writeFileSync(file, out.filter((l, i) => l.trim() || i < out.length - 1).join("\n").replace(/\n*$/, "\n"), "utf8");
      touched.push(file);
    }
  }
  return { updated, files: touched };
}

export function deleteEntry(cwd, id) {
  if (!id) return { removed: 0, files: [] };
  const p = ampPaths(cwd);
  // Shape mirrors `archivableSourceFiles` but INCLUDES global.jsonl since a
  // `forget` is explicit and should reach personal entries too. Sharing more
  // structure between forget and prune is the next refactor; for now both
  // walk the same on-disk layout so any new mirror benefits both.
  const candidates = [p.sessions, p.globalFile, p.currentBranchFile, p.defaultBranchFile].filter(Boolean);
  try {
    if (fs.existsSync(p.branchesDir)) {
      for (const name of fs.readdirSync(p.branchesDir)) {
        if (name.endsWith(".jsonl")) candidates.push(path.join(p.branchesDir, name));
      }
    }
  } catch { /* unreadable dir is fine */ }

  const files = [...new Set(candidates)];
  let removed = 0;
  const touched = [];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    let lines;
    try { lines = fs.readFileSync(file, "utf8").split("\n"); } catch { continue; }
    const kept = [];
    let fileRemoved = 0;
    for (const line of lines) {
      if (!line.trim()) continue;
      let parsedId;
      try { parsedId = JSON.parse(line).id; } catch { kept.push(line); continue; }
      if (parsedId === id) { fileRemoved++; removed++; continue; }
      kept.push(line);
    }
    if (fileRemoved > 0) {
      fs.writeFileSync(file, kept.length ? kept.join("\n") + "\n" : "", "utf8");
      touched.push(file);
    }
  }
  // Clean up the Tier-2 sidecar body, if any — otherwise a forgotten entry
  // leaves its (potentially large) detail file orphaned on disk.
  try { removeDetailFromStore(p.root, id); } catch { /* best-effort */ }
  try { removeDetailFromStore(p.root, id, true); } catch { /* best-effort */ }
  try {
    const abs = path.join(p.root, "details", `${id}.md`);
    if (fs.existsSync(abs)) { fs.unlinkSync(abs); touched.push(abs); }
  } catch { /* best-effort */ }
  return { removed, files: touched };
}

// ── Prune / rotation ────────────────────────────────────────────────────────
//
// Why this exists: notes and failed-attempt entries pile up. After a few months
// the active store is full of stale "tried X, didn't work" lines and one-off
// session-snapshot notes that are no longer signal — they just dilute the
// injection window. `pruneEntries` archives those into a side dir so:
//   (a) they vanish from `readEntries` (invisible to AI injection + sidebar),
//   (b) but are still on disk (restorable if you regret deleting them),
//   (c) and gotchas/decisions/patterns are never auto-touched — those are the
//       hard-won knowledge you logged infernoflow FOR.

const DEFAULT_AGE_DAYS         = 30;
const DEFAULT_ARCHIVABLE_TYPES = ["note", "attempt", "detection"];
// Types that are NEVER auto-pruned. Long-term knowledge.
const PROTECTED_TYPES          = new Set(["gotcha", "decision", "pattern"]);

/** Default rotation settings; partial overrides via amp.json config.rotation. */
export function resolveRotationSettings(cfg) {
  const r = (cfg && cfg.config && cfg.config.rotation && typeof cfg.config.rotation === "object")
    ? cfg.config.rotation : {};
  return {
    archiveAfterDays:  Number.isInteger(r.archiveAfterDays) && r.archiveAfterDays > 0 ? r.archiveAfterDays : DEFAULT_AGE_DAYS,
    archivableTypes:   Array.isArray(r.archivableTypes) && r.archivableTypes.length ? r.archivableTypes : DEFAULT_ARCHIVABLE_TYPES,
    auto:              r.auto === true, // opt-in: run silently on `log` once enabled
  };
}

/**
 * Return the list of memory files that hold archivable entries. Same shape
 * deleteEntry uses for "every mirror" — but EXCLUDES global.jsonl (personal
 * preferences shouldn't be auto-pruned).
 */
function archivableSourceFiles(p) {
  const candidates = [p.sessions, p.currentBranchFile, p.defaultBranchFile].filter(Boolean);
  try {
    if (fs.existsSync(p.branchesDir)) {
      for (const name of fs.readdirSync(p.branchesDir)) {
        if (name.endsWith(".jsonl")) candidates.push(path.join(p.branchesDir, name));
      }
    }
  } catch { /* unreadable dir is fine */ }
  return [...new Set(candidates)];
}

/** Path to the monthly archive file. Bucketed by YYYY-MM so it doesn't grow unbounded. */
function archiveFileFor(ampDir, tsMs) {
  const d = new Date(tsMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return path.join(ampDir, "archive", `sessions-${y}-${m}.jsonl`);
}

/**
 * Archive stale entries out of the active store.
 *
 * Policy (in order):
 *   - Entry type in PROTECTED_TYPES (gotcha/decision/pattern by default) → keep.
 *   - Entry type NOT in `types` (configurable) → keep.
 *   - Entry timestamp older than `maxAgeDays` → archive.
 *   - All entries are still required to have an id (forget-shape compat).
 *
 * @param {string} cwd
 * @param {object} [opts]
 * @param {boolean} [opts.dryRun]      Don't write; just report.
 * @param {number}  [opts.maxAgeDays]  Override config; default config or 30.
 * @param {string[]}[opts.types]       Override archivable types.
 * @param {boolean} [opts.archive=true] False → hard-delete instead of archive (foot-gun).
 * @returns {{ scanned:number, archived:number, kept:number, files:string[], byType:Record<string,number>, dryRun:boolean }}
 */
export function pruneEntries(cwd, opts = {}) {
  const p = ampPaths(cwd, { forWrite: opts.dryRun ? false : true });
  const settings = resolveRotationSettings(readConfig(cwd));
  const maxAgeDays = Number.isFinite(opts.maxAgeDays) ? opts.maxAgeDays : settings.archiveAfterDays;
  const archiveOk  = opts.archive !== false;
  const archivableTypes = new Set(
    (Array.isArray(opts.types) && opts.types.length ? opts.types : settings.archivableTypes)
      .filter(t => !PROTECTED_TYPES.has(t)),
  );
  const cutoffMs = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;

  const files = archivableSourceFiles(p);
  const result = { scanned: 0, archived: 0, kept: 0, files: [], byType: {}, dryRun: !!opts.dryRun };
  // Archive contents we'll write atomically at the end (only when !dryRun).
  /** @type {Map<string, string[]>} archivePath → lines */
  const archiveBuckets = new Map();
  // Every entry is mirrored across multiple files (branch + legacy sessions.jsonl
  // per the appendEntry mirroring policy). We must REWRITE every mirror to truly
  // remove an entry, but the user-facing counts and the archive file should
  // reflect UNIQUE entries — not "the same entry counted once per mirror." Track
  // ids we've already counted/archived so we de-dup the report and the archive.
  const archivedIds = new Set();
  const scannedIds  = new Set();
  const keptIds     = new Set();

  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    let lines;
    try { lines = fs.readFileSync(file, "utf8").split("\n"); } catch { continue; }

    const kept = [];
    let fileArchived = 0;
    for (const line of lines) {
      if (!line.trim()) continue;
      let entry;
      try { entry = JSON.parse(line); } catch {
        // Preserve malformed lines verbatim — never lose data we can't parse.
        kept.push(line);
        continue;
      }
      const id   = entry && entry.id;
      const type = entry && typeof entry.type === "string" ? entry.type : "note";
      const ts   = typeof entry.ts === "number" ? entry.ts : Date.parse(entry.ts || 0);
      const stale = Number.isFinite(ts) && ts < cutoffMs;
      // Bookmarks are named resume points — never age them out, even though
      // they're `note`-typed and would otherwise be archivable.
      const isBookmark = Array.isArray(entry.tags) && entry.tags.includes("bookmark");
      const archivable = archivableTypes.has(type) && !PROTECTED_TYPES.has(type) && !isBookmark;
      if (id && !scannedIds.has(id)) { scannedIds.add(id); result.scanned++; }
      if (!id) result.scanned++; // id-less lines (rare/legacy) still counted, no dedup possible
      if (stale && archivable) {
        // Always rewrite this mirror's copy out…
        fileArchived++;
        // …but count + archive-write only ONCE per unique id.
        if (!id || !archivedIds.has(id)) {
          if (id) archivedIds.add(id);
          result.archived++;
          result.byType[type] = (result.byType[type] || 0) + 1;
          if (archiveOk) {
            const dest = archiveFileFor(p.root, ts);
            if (!archiveBuckets.has(dest)) archiveBuckets.set(dest, []);
            archiveBuckets.get(dest).push(line);
          }
        }
      } else {
        if (id && !keptIds.has(id)) { keptIds.add(id); result.kept++; }
        if (!id) result.kept++;
        kept.push(line);
      }
    }
    if (fileArchived > 0 && !opts.dryRun) {
      fs.writeFileSync(file, kept.length ? kept.join("\n") + "\n" : "", "utf8");
      result.files.push(file);
    } else if (fileArchived > 0) {
      result.files.push(file); // dryRun — report what would change
    }
  }

  if (!opts.dryRun && archiveOk && archiveBuckets.size > 0) {
    for (const [dest, archiveLines] of archiveBuckets) {
      try {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        // Append (not overwrite) so multi-month archives accumulate cleanly
        // across runs. Dedupe-by-id is the reader's job for the active store;
        // the archive may contain duplicates from many prune passes, which is
        // fine because it's never sourced by readEntries.
        fs.appendFileSync(dest, archiveLines.join("\n") + "\n", "utf8");
      } catch { /* archive write is best-effort; the rewrite already happened */ }
    }
  }

  return result;
}

// ── amp.json config ──────────────────────────────────────────────────────────

export function readConfig(cwd) {
  const { config } = ampPaths(cwd);
  try { return JSON.parse(fs.readFileSync(config, "utf8")); } catch { return null; }
}

export function writeDefaultConfig(cwd, overrides = {}) {
  ensureAmpDir(cwd);
  const { config } = ampPaths(cwd, { forWrite: true });
  if (fs.existsSync(config)) return false; // don't clobber
  const data = {
    amp: AMP_VERSION,
    project: overrides.project || path.basename(cwd),
    stack: overrides.stack || {},
    config: {
      autoCapture: true,
      maxEntries: 1000,
      rotationStrategy: "archive",
      inject: ["all"],
      // Token-budget knobs for the rule-file memory block (read by
      // lib/ruleFiles.mjs → resolveInjectionSettings). Seeded explicitly so
      // new projects self-document the levers; omit a key to take its default.
      injection: {
        maxEntries: 4,
        maxCommits: 0,   // 0.46.6: commit lists made rule files change on every commit
        maxEntryChars: 200,
        // "compact" = ~3-line protocol summary (default; the full trigger table
        // is redundant with the amp_* tool descriptions). "full" restores the
        // table; "off" omits the protocol block entirely.
        protocolStyle: "compact",
      },
      // Memory rotation policy (read by lib/amp/io.mjs → pruneEntries). Off
      // by default (auto:false); `infernoflow prune` honors these without it.
      // Gotchas / decisions / patterns are NEVER auto-pruned regardless.
      rotation: {
        archiveAfterDays: 30,
        archivableTypes: ["note", "attempt", "detection"],
        auto: false,
      },
      // Memory maintenance hints (read by lib/maintenance.mjs): "suggest"
      // shows a short hint when memory needs cleaning, "auto" cleans noise and
      // archives old notes once a day, "off" disables both.
      maintenance: "suggest",
      ...(overrides.config || {}),
    },
  };
  fs.writeFileSync(config, JSON.stringify(data, null, 2) + "\n", "utf8");
  return true;
}

/**
 * Read-merge-write `config.injection` in amp.json (creating the file/keys if
 * absent). Unlike writeDefaultConfig, this updates IN PLACE and never refuses —
 * it's the backing store for `infernoflow setup --max-memory N` etc. Returns
 * the merged injection object.
 */
export function updateInjectionConfig(cwd, patch = {}) {
  ensureAmpDir(cwd);
  const { config } = ampPaths(cwd, { forWrite: true });
  /** @type {any} */
  let data = {};
  try { data = JSON.parse(fs.readFileSync(config, "utf8")); } catch { data = {}; }
  if (!data || typeof data !== "object") data = {};
  if (!data.amp) data.amp = AMP_VERSION;
  if (!data.project) data.project = path.basename(cwd);
  if (!data.config || typeof data.config !== "object") data.config = {};
  const cur = (data.config.injection && typeof data.config.injection === "object") ? data.config.injection : {};
  data.config.injection = { ...cur, ...patch };
  fs.writeFileSync(config, JSON.stringify(data, null, 2) + "\n", "utf8");
  return data.config.injection;
}

// ── Migration ────────────────────────────────────────────────────────────────

/**
 * Idempotent migration of a legacy `inferno/sessions.jsonl` to
 * `.ai-memory/sessions.jsonl` in AMP shape. Leaves the original alone so
 * nothing breaks if the user rolls back. Returns a small summary object.
 */
export function migrateLegacy(cwd) {
  const legacyDir  = path.join(cwd, "inferno");
  const legacySess = path.join(legacyDir, "sessions.jsonl");
  if (!fs.existsSync(legacySess)) return { migrated: 0, reason: "no legacy sessions.jsonl" };

  const ampDir  = path.join(cwd, ".ai-memory");
  const ampSess = path.join(ampDir, "sessions.jsonl");
  if (fs.existsSync(ampSess)) return { migrated: 0, reason: ".ai-memory/sessions.jsonl already exists" };

  ensureAmpDir(cwd);
  const lines = fs.readFileSync(legacySess, "utf8").split("\n").filter(Boolean);
  let count = 0;
  for (const line of lines) {
    try {
      const internal = JSON.parse(line);
      const amp = toAmp(internal);
      fs.appendFileSync(ampSess, JSON.stringify(amp) + "\n", "utf8");
      count++;
    } catch { /* skip unparseable */ }
  }
  // Drop a marker so users see what happened
  fs.writeFileSync(
    path.join(ampDir, "MIGRATED.md"),
    `# Migrated from inferno/\n\nCopied ${count} entries from inferno/sessions.jsonl on ${new Date().toISOString()}.\n` +
    `\nThe original inferno/sessions.jsonl is untouched. You can delete it once you're confident the new layout works.\n`,
    "utf8",
  );
  return { migrated: count, reason: "ok" };
}
