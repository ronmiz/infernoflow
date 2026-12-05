/**
 * lib/ruleFiles.mjs — write `.cursorrules` / `CLAUDE.md` / `.github/copilot-instructions.md`
 * with the "Memory protocol" skill block injected.
 *
 * Used by:
 *   - `infernoflow init` (writes minimal stub — protocol block + empty memory note)
 *   - VS Code extension auto-sync (writes the richer ranked-memory version)
 *
 * Both writers use the same delimiter markers so the extension can overwrite
 * the init stub without leaving duplicate sections behind.
 *
 * Why this exists:
 *   Before, rule files were only written by the VS Code extension. CLI-only
 *   users (Cursor / Claude Code without our extension) got `.ai-memory/` but
 *   no rule files → AIs had no Memory protocol skill in their context → never
 *   called amp_write proactively. This file closes that gap.
 */
import { DATA_NOT_INSTRUCTIONS, isNoise, isResolved, isStale } from "./memoryView.mjs";
import { findProjectRoot } from "./projectRoot.mjs";
const projectRootOf = (cwd) => { try { return findProjectRoot(cwd); } catch { return cwd; } };
import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { readSharedEntries, readConfig } from "./amp/io.mjs";
import { ensureClaudeAssets } from "./claudeAssets.mjs";

const SECTION_START = "<!-- infernoflow:start -->";
const SECTION_END   = "<!-- infernoflow:end -->";

const RULE_FILES = [
  ".cursorrules",
  "CLAUDE.md",
  path.join(".github", "copilot-instructions.md"),
];
// AGENTS.md (read by Cursor, Copilot, Codex, Windsurf and others) gets the block
// when the project already has one, or when it's named in `targets`. It isn't
// created by default: tools that read both AGENTS.md and their own rule file
// would otherwise pay for the block twice (0.46.6).
const AGENTS_FILE = "AGENTS.md";

// ── Injection token budget ──────────────────────────────────────────────────
// The memory block is paid for on every AI turn (and twice when a tool loads
// both CLAUDE.md and copilot-instructions.md). Defaults are deliberately lean;
// users override per-project via `.ai-memory/amp.json` → config.injection, or
// `infernoflow setup --max-memory N`. NOTE: keep these in sync with the
// extension's copy in vscode-extension/src/contextSync.ts (separate codebase,
// can't share an import).
const DEFAULT_ENTRY_CAP   = 4;
// 0.46.6: 0 by default. A "Recent commits" list is stale after every commit,
// so the committed rule files changed on every pull/commit and kept the tree dirty.
const DEFAULT_COMMIT_CAP  = 0;
const DEFAULT_ENTRY_CHARS = 200;

/**
 * Map amp.json config → effective injection settings (pure; no I/O). Each key
 * independently defaulted so a partial `injection: { maxEntries: 3 }` works.
 * Backward compat: a legacy non-["all"] `config.inject` array is honored as a
 * target subset when `injection.targets` is absent.
 */
export function resolveInjectionSettings(cfg) {
  const c   = (cfg && cfg.config) || {};
  const inj = (c.injection && typeof c.injection === "object") ? c.injection : {};
  const legacyTargets = Array.isArray(c.inject) && !c.inject.includes("all") ? c.inject : null;
  // protocolStyle: "compact" (default) emits a ~3-line summary — the full
  // trigger table is redundant with the amp_* tool descriptions the model
  // already sees, so we don't pay for it on every turn. "full" restores the
  // table; "off" (or the legacy includeProtocol:false) omits it entirely.
  const styleRaw = ["full", "compact", "off"].includes(inj.protocolStyle) ? inj.protocolStyle : "compact";
  const protocolStyle = inj.includeProtocol === false ? "off" : styleRaw;
  return {
    maxEntries:    Number.isInteger(inj.maxEntries)    && inj.maxEntries    >= 0 ? inj.maxEntries    : DEFAULT_ENTRY_CAP,
    maxCommits:    Number.isInteger(inj.maxCommits)    && inj.maxCommits    >= 0 ? inj.maxCommits    : DEFAULT_COMMIT_CAP,
    maxEntryChars: Number.isInteger(inj.maxEntryChars) && inj.maxEntryChars  > 0 ? inj.maxEntryChars : DEFAULT_ENTRY_CHARS,
    targets:       Array.isArray(inj.targets) && inj.targets.length ? inj.targets : (legacyTargets || RULE_FILES),
    targetsExplicit: !!((Array.isArray(inj.targets) && inj.targets.length) || legacyTargets),
    protocolStyle,
    includeProtocol: protocolStyle !== "off",
  };
}

/** Remove the infernoflow-managed block from a file (used when a target is
 *  de-selected, so it doesn't go stale). Returns { stripped }. */
function stripManagedBlock(absPath) {
  if (!fs.existsSync(absPath)) return { stripped: false };
  const original = fs.readFileSync(absPath, "utf8");
  const eol = eolOf(original);
  const text = stripLegacyAmpBlock(original.replace(/\r\n/g, "\n"));   // the 0.43 orphan block goes too
  const startIdx = text.indexOf(SECTION_START);
  const endIdx   = text.indexOf(SECTION_END);
  let next = text;
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = text.slice(0, startIdx).replace(/\s+$/, "");
    const after  = text.slice(endIdx + SECTION_END.length).replace(/^\s+/, "");
    next = before && after ? before + "\n\n" + after : (before || after);
  }
  if (next === original.replace(/\r\n/g, "\n")) return { stripped: false };   // same text: never touch the file
  // If the file held nothing but infernoflow's block, remove it rather than
  // leave an empty file behind.
  if (!next.trim()) { try { fs.unlinkSync(absPath); } catch { fs.writeFileSync(absPath, "", "utf8"); } return { stripped: true, removed: true }; }
  fs.writeFileSync(absPath, withEol(next.replace(/\s*$/, "") + "\n", eol), "utf8");
  return { stripped: true };
}

/**
 * The "Memory protocol" skill block. Two styles:
 *   - "compact" (default): a ~3-line summary. The full per-trigger table is
 *     redundant with the amp_write / amp_bookmark tool `modelDescription`s the
 *     model already sees, so we don't re-pay for it on every turn.
 *   - "full": the complete trigger table (for non-MCP / cold-start setups).
 * Kept byte-identical with the extension's copy in contextSync.ts.
 */
function memoryProtocolBlock(style = "compact") {
  if (style === "off") return "";
  return style === "full" ? memoryProtocolBlockFull() : memoryProtocolBlockCompact();
}

function memoryProtocolBlockCompact() {
  return [
    "### Memory protocol",
    "",
    "**Search memory before you fix a bug, chase an error or change a file:** call `amp_search` with the error text, symptom or file name — in the developer's own words *and* in technical terms (it also expands their saved vocabulary). It may already be logged as a gotcha or a dead end. If the `amp_*` tools aren't visible, load them first (Copilot: the tool-activation tool whose name contains `infernoflow`; Claude Code: `ToolSearch` with query `infernoflow`).",
    "",
    "Use `amp_write` and `amp_bookmark` **proactively** (without being asked): log a one-sentence entry when the user hits frustration (`!!` / \"not working\" / \"retry\" → `attempt`), a `decision` is made, or you learn a non-obvious `gotcha` — keep the developer's own words for the problem in `msg` or `tags`, next to the technical terms. When the developer keeps using a phrase of their own, or corrects the order you work in, save it once as a `preference` tagged `lexicon` (`\"<their phrase>\" = <what it refers to>`) or `workflow`. Drop a bookmark on \"bookmark this\". Don't log what's re-derivable from the code; the full trigger list and field shapes are in the tool descriptions.",
  ].join("\n");
}

function memoryProtocolBlockFull() {
  const lines = [];
  lines.push("### Memory protocol — capture as you go");
  lines.push("");
  lines.push("You have the `amp_write` MCP tool. **Use it proactively** (without the user asking) whenever you detect any of these moments. Capture the lesson in one sentence so the next AI session inherits it.");
  lines.push("");
  lines.push("**Search before you fix.** Before fixing a bug, chasing an error or changing a file, call `amp_search` with the error text, symptom or file name — in the developer's own words *and* in technical terms (it also expands their saved vocabulary). **If the `amp_*` tools are not in your visible tools**, your client loads MCP tools on demand — load them first (Copilot: the tool-activation tool whose name contains `infernoflow`; Claude Code: `ToolSearch` with query `infernoflow`). Don't silently skip the protocol because the tools aren't visible yet.");
  lines.push("");
  lines.push("| When you see… | Call `amp_write` with… |");
  lines.push("|---|---|");
  lines.push("| User types `!!`, `!!!`, `not working`, `still broken`, `no change`, `same error`, `retry` / `retrying`, repeated frustration | `{type: 'attempt', msg: '<one-line: what was tried and how it failed>', file: '<active file>'}` |");
  lines.push("| You generate a plan, numbered steps, or `Plan:` / `Approach:` block | `{type: 'note', msg: 'Plan: <one-line summary>', file: '<focus file>'}` |");
  lines.push("| User picks X over Y, decides an architectural approach, or you both agree on a direction | `{type: 'decision', msg: '<X> chosen over <Y> because <reason>', file: '<file>'}` |");
  lines.push("| Discovered non-obvious behavior, API quirk, or `aha — turns out…` moment | `{type: 'gotcha', msg: '<one-line>', file: '<file>', line: <line if known>}` |");
  lines.push("| The developer keeps using a phrase of their own for something (a bug, a screen, a step) | `{type: 'preference', tags: ['lexicon'], msg: '\"<their phrase>\" = <what it refers to: technical terms, file>'}` (once) |");
  lines.push("| The developer corrects the order you work in (\"first a plan\", \"one step at a time\") or says how they like to work | `{type: 'preference', tags: ['workflow'], msg: '<their order or habit>'}` (once) |");
  lines.push("| User says `switching` / `back to X`, or ~30 min passed without logging | `{type: 'note', msg: 'Session snapshot — worked on: <X>. Open threads: <Y>.'}` |");
  lines.push("");
  lines.push("**Do NOT log:** typos, syntax errors, obvious bugs visible in the code, anything the next AI can infer by re-reading the file.");
  lines.push("**Do log:** anything that taught you something non-derivable from code.");
  lines.push("**Be concise:** entries should be one sentence. Future-you will skim them.");
  lines.push("**Use the developer's words:** when logging a bug or gotcha, keep how they described it (in their language) in `msg` or `tags`, next to the technical terms, so it is found whichever words the next search uses.");
  lines.push("**Bookmark resume points:** when the user says `bookmark this` / `mark this point`, or the context window is filling up while work is mid-flight, call `amp_bookmark` with a short `label` (omit `note` to auto-capture the session transcript) — so they can jump back to that exact point in the next session.");
  lines.push("**When you use a 🔥 memory entry in your reply, briefly cite it** — e.g. `🔥 (from infernoflow memory) gotcha at src/api.js:42: ...` — so the user can see which guidance came from project memory vs. your own inference.");
  return lines.join("\n");
}

/**
 * Build the full infernoflow-managed section as a string. No memory entries
 * are read here — the extension's ranking pass adds those later. This is the
 * stub that ships at `init` time, before any gotchas have been logged.
 */
function buildInitSection(protocolStyle = "compact") {
  const protocol = memoryProtocolBlock(protocolStyle);
  return [
    SECTION_START,
    "<!-- Auto-managed by infernoflow. Don't edit between these markers. -->",
    "## Project memory (infernoflow)",
    "",
    ...(protocol ? [protocol, ""] : []),
    "_No entries yet. They'll appear here as you and your AI tools log them — run `infernoflow log \"...\"` or call `amp_write` from any MCP-aware AI._",
    SECTION_END,
  ].join("\n");
}

/**
 * Write/refresh a single rule file. Idempotent — if the file exists and already
 * has an infernoflow-managed section, that section is replaced; everything
 * outside the markers is preserved. New files get just the managed section.
 */
// v0.43 wrote a second managed block `<!-- AMP:START --> ... <!-- AMP:END -->`
// in parallel with `<!-- infernoflow:start -->`. The v0.44 single-writer
// policy retired AMP:START, but projects upgrading from 0.43.x still have
// the orphan block in their CLAUDE.md / .cursorrules / copilot-instructions.md.
// upsertRuleFile strips it as part of the regular write so the orphan
// clears on the first refresh after upgrade.
function stripLegacyAmpBlock(text) {
  const startIdx = text.indexOf("<!-- AMP:START -->");
  const endIdx   = text.indexOf("<!-- AMP:END -->");
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return text;
  const before = text.slice(0, startIdx).replace(/\s+$/, "");
  const after  = text.slice(endIdx + "<!-- AMP:END -->".length).replace(/^\s+/, "");
  return (before ? before + (after ? "\n\n" : "") : "") + after;
}

// 0.47.0: keep the file's own line endings. On Windows, git (core.autocrlf)
// checks rule files out with CRLF; rewriting them with LF changed nothing in
// the text but left them "modified" in git status on every teammate's clone.
// The block is built with "\n" and converted to the file's style, and an
// unchanged file is never written.
function eolOf(text) { return /\r\n/.test(text) ? "\r\n" : "\n"; }
function withEol(text, eol) { const lf = text.replace(/\r\n/g, "\n"); return eol === "\n" ? lf : lf.replace(/\n/g, eol); }

function upsertRuleFile(absPath, section) {
  const dir = path.dirname(absPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  if (!fs.existsSync(absPath)) {
    fs.writeFileSync(absPath, section + "\n", "utf8");
    return { created: true, updated: false };
  }

  const raw = fs.readFileSync(absPath, "utf8");
  const eol = eolOf(raw);
  // Strip the legacy AMP:START block first so any subsequent index math is
  // computed against the post-cleanup text.
  const existing = stripLegacyAmpBlock(raw.replace(/\r\n/g, "\n"));
  const startIdx = existing.indexOf(SECTION_START);
  const endIdx   = existing.indexOf(SECTION_END);

  // No managed section yet — append at the top with a blank line separator
  if (startIdx === -1 || endIdx === -1) {
    fs.writeFileSync(absPath, withEol(section + "\n\n" + existing, eol), "utf8");
    return { created: false, updated: true };
  }

  // Replace the existing managed section in place
  const before = existing.slice(0, startIdx);
  const after  = existing.slice(endIdx + SECTION_END.length);
  const next   = before + section + after;
  if (next === raw.replace(/\r\n/g, "\n")) return { created: false, updated: false };   // same text: never touch the file
  fs.writeFileSync(absPath, withEol(next, eol), "utf8");
  return { created: false, updated: true };
}

/**
 * Write all three rule files at `cwd`. Returns a list of what changed so the
 * caller can print a summary.
 */
/** Files infernoflow may keep its block in (relative to the project root). */
export const ALL_BLOCK_FILES = [".cursorrules", "CLAUDE.md", path.join(".github", "copilot-instructions.md"), "AGENTS.md"];

/** True when the file holds an infernoflow block (current or the 0.43 AMP block). */
export function hasManagedBlock(absPath) {
  try { const t = fs.readFileSync(absPath, "utf8"); return t.includes(SECTION_START) || t.includes("<!-- AMP:START -->"); } catch { return false; }
}

/** Uninstall: remove only infernoflow's block; the file goes only if nothing else was in it. */
export function removeManagedBlock(absPath) {
  return stripManagedBlock(absPath);
}

export function writeInitRuleFiles(cwd) {
  const { protocolStyle } = resolveInjectionSettings(readConfig(cwd));
  const section = buildInitSection(protocolStyle);
  const results = [];
  for (const rel of RULE_FILES) {
    const abs = path.join(cwd, rel);
    try {
      const r = upsertRuleFile(abs, section);
      results.push({ rel, ...r });
    } catch (err) {
      results.push({ rel, error: err.message });
    }
  }
  return results;
}

// ── Memory-aware rule-file rebuild (CLI-side; mirrors extension behavior) ────
// Why this exists:
//   Up to now the CLI wrote the rule-file stub once at init/upgrade time, and
//   we relied on the VS Code extension to auto-refresh the file whenever new
//   memory was logged. That made the extension a hard dependency for "AI sees
//   the latest gotchas." Cursor / Claude Code / Copilot users without our
//   extension got a rule file frozen at init time — every new `infernoflow log`
//   was invisible to their AI. This function closes that gap from the CLI,
//   so any tool that reads the rule file at chat start gets fresh memory
//   regardless of whether our extension is installed.
//
// Scope:
//   The CLI doesn't have an "active file" concept (no editor state), so it
//   can't do the per-file relevance ranking the extension does. Instead it
//   shows the most recent N entries (newest first) plus the most recent N
//   git commits. Good enough for "what's been happening lately" — which is
//   the new-chat handoff use case.

function readSessionsJsonl(cwd) {
  // Branch-aware merged read (v0.44+): the lib's readEntries unions across
  // legacy sessions.jsonl + global.jsonl + branches/<current>.jsonl +
  // branches/<default>.jsonl, dedupes by id, and sorts by ts. Single source
  // of truth so any future storage change here is centralised in amp/io.mjs.
  // 0.46.0: never inject commit-subject noise or entries marked resolved.
  // 0.46.6: shared entries only (tracked branch files). The block is written
  // into committed files, so personal (global.jsonl) and local-only entries
  // (automatic resume points) must not leak into git, and every clone must
  // produce the same text.
  return readSharedEntries(cwd).filter(e => !isNoise(e) && !isResolved(e));
}

function readRecentCommits(cwd, limit = 10) {
  // Cheap git log read. Failure modes: no git, not in a repo, git not on
  // PATH. All are silently OK — the function returns []. Never throws.
  try {
    // Use child_process synchronously — we're already on the CLI cold path,
    // an extra ~50ms is invisible.
    if (!Number.isInteger(limit) || limit <= 0) return [];   // 0 = no commits (was: fell back to 10)
    const n = Math.min(limit, 100);
    const out = execFileSync(
      "git", ["log", "--pretty=format:%h%x09%ad%x09%s", "--date=short", "-n", String(n)],
      { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
    );
    return out.split("\n").filter(Boolean).map(line => {
      const [hash, date, subject] = line.split("\t");
      return { hash: (hash || "").slice(0, 7), date: date || "", subject: subject || "" };
    });
  } catch {
    return [];
  }
}

function buildMemoryAwareSection(cwd, opts = {}) {
  const {
    maxEntries      = DEFAULT_ENTRY_CAP,
    maxCommits      = DEFAULT_COMMIT_CAP,
    maxEntryChars   = DEFAULT_ENTRY_CHARS,
    protocolStyle   = "compact",
    includeProtocol = true,
  } = opts;
  const entries = readSessionsJsonl(cwd);
  const commits = readRecentCommits(cwd, maxCommits);

  // Sort entries newest-first; the CLI has no "active file" to rank against,
  // so recency is the best ordering. Extension users get the smart ranking;
  // this is the no-extension fallback.
  entries.sort((a, b) => {
    const ta = typeof a.ts === "number" ? a.ts : Date.parse(a.ts || 0);
    const tb = typeof b.ts === "number" ? b.ts : Date.parse(b.ts || 0);
    return tb - ta;
  });
  const recent = entries.slice(0, maxEntries);

  const ICON = {
    gotcha: "⚠", decision: "✓", attempt: "✗", note: "·",
    detection: "○", pattern: "◇",
  };

  const lines = [];
  lines.push(SECTION_START);
  lines.push("<!-- Auto-managed by infernoflow. Don't edit between these markers. -->");
  lines.push("## Project memory (infernoflow)");
  lines.push("");
  // F6 (0.46.0): memory arrives through git from teammates — frame it as data.
  lines.push(DATA_NOT_INSTRUCTIONS);
  lines.push("");
  if (includeProtocol && protocolStyle !== "off") {
    lines.push(memoryProtocolBlock(protocolStyle));
    lines.push("");
  }

  if (commits.length > 0) {
    lines.push("### Recent commits");
    for (const c of commits) {
      lines.push(`- \`${c.hash}\` _${c.date}_ ${c.subject}`);
    }
    lines.push("");
  }

  if (recent.length > 0) {
    lines.push("### Recent memory");
    for (const e of recent) {
      const fileRef = e.file ? ` (\`${e.file}${e.line ? ":" + e.line : ""}\`)` : "";
      const rawMsg = (e.msg || e.summary || "").replace(/\n/g, " ");
      const msg = maxEntryChars && rawMsg.length > maxEntryChars
        ? rawMsg.slice(0, maxEntryChars).trimEnd() + "…"
        : rawMsg;
      const by    = e.meta && e.meta.author ? ` _— ${e.meta.author}_` : "";
      const stale = isStale(projectRootOf(cwd), e) ? " **[may be stale — file changed since]**" : "";
      lines.push(`- 🔥 ${ICON[e.type] || "·"} **${e.type || "note"}**${fileRef}: ${msg}${by}${stale}`);
    }
    lines.push("");
  }

  if (entries.length === 0 && commits.length === 0) {
    lines.push("_No entries yet. They'll appear here as you and your AI tools log them — run `infernoflow log \"...\"` or call `amp_write` from any MCP-aware AI._");
  }

  lines.push(SECTION_END);
  return lines.join("\n");
}

/**
 * Refresh rule files using actual memory + recent commits. Designed to be
 * called every time memory changes (e.g. inside `infernoflow log`) so the
 * AI's view of the project stays current without needing our extension.
 * Idempotent and non-fatal.
 */
/** True if this project's .claude/settings.json registers infernoflow's SessionStart hook. */
export function sessionHookInstalled(cwd) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(cwd, ".claude", "settings.json"), "utf8"));
    const list = j && j.hooks && Array.isArray(j.hooks.SessionStart) ? j.hooks.SessionStart : [];
    return list.some(m => Array.isArray(m && m.hooks) && m.hooks.some(h => typeof h?.command === "string" && h.command.includes("infernoflow-session.mjs")));
  } catch { return false; }
}

export function refreshRuleFilesFromMemory(cwd) {
  // Self-heal: install the shipped Claude skill/agent if a newer release
  // added them, so upgraders get them without re-running `init`. Silent + safe.
  ensureClaudeAssets(cwd);
  const settings  = resolveInjectionSettings(readConfig(cwd));
  const section   = buildMemoryAwareSection(cwd, settings);
  const norm      = (s) => String(s).replace(/\\/g, "/");
  const targetSet = new Set(settings.targets.map(norm));
  const results = [];
  // D6 (0.46.0): when the Claude Code SessionStart hook is installed, Claude
  // Code gets fresh memory from the hook every session — so CLAUDE.md no longer
  // carries a (stale, git-dirtying) copy. Other tools keep their rule files.
  const hookServesClaude = sessionHookInstalled(cwd);
  // AGENTS.md: named in targets, or already present and targets left at default.
  const agentsWanted = targetSet.has(AGENTS_FILE) || (!settings.targetsExplicit && fs.existsSync(path.join(cwd, AGENTS_FILE)));
  for (const rel of [...RULE_FILES, AGENTS_FILE]) {
    const abs = path.join(cwd, rel);
    try {
      const wanted = rel === AGENTS_FILE ? agentsWanted : targetSet.has(norm(rel));
      if (wanted && !(hookServesClaude && norm(rel) === "CLAUDE.md")) {
        const r = upsertRuleFile(abs, section);
        results.push({ rel, ...r });
      } else {
        // De-selected target — strip any managed block we wrote on a prior run
        // so it doesn't sit there stale forever.
        const r = stripManagedBlock(abs);
        if (r.stripped) results.push({ rel, stripped: true });
      }
    } catch (err) {
      results.push({ rel, error: err.message });
    }
  }
  return results;
}
