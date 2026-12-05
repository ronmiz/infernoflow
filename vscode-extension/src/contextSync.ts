/**
 * contextSync — close the injection loop.
 *
 * Memory is captured beautifully, but the AI only benefits if it actually
 * reads the right gotchas at the right time. After 50+ entries, dumping
 * everything into CLAUDE.md / .cursorrules makes the AI ignore most of it.
 *
 * This module:
 *   1. Ranks memory entries by relevance to the file the user is currently
 *      editing.
 *   2. Pulls the last N git commits (with file lists for the most recent 5).
 *   3. Stitches both into the infernoflow-managed sections of
 *      .cursorrules / CLAUDE.md / .github/copilot-instructions.md so the
 *      next AI session sees: recent commits → relevant memory → older context.
 *
 * Public API:
 *
 *   - rankedForFile(activeFile)
 *       Returns memory entries sorted by relevance score (newest as tiebreaker).
 *
 *   - rebuildAiRuleFiles(activeFile?)
 *       Rebuilds all three rule files. Idempotent — uses delimiter comments
 *       to find and replace its own section, preserves the rest.
 *
 * Relevance scoring (for memory entries):
 *   - Same file               +100
 *   - Same directory          + 40
 *   - Same file extension     + 10
 *   - Logged in last 7 days   + 20 bonus
 *   - Type-weighted: gotcha 1.5x, attempt 1.2x, decision 1.0x, note 0.6x
 */

import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
import { execSync } from "child_process";
import { ampIO } from "./amp";
import { DATA_NOT_INSTRUCTIONS, sessionHookInstalled, visible, setUpHere } from "./store";
import { runCliSync } from "./cli";
import type { AMPEntry } from "infernoflow-amp";

const RULE_FILES = [
  ".cursorrules",
  "CLAUDE.md",
  path.join(".github", "copilot-instructions.md"),
];

const SECTION_START = "<!-- infernoflow:start -->";
const SECTION_END   = "<!-- infernoflow:end -->";

// ── Injection token budget (mirror of lib/ruleFiles.mjs) ────────────────────
// Separate codebase from the CLI — can't share the import — so keep these
// defaults identical to lib/ruleFiles.mjs so whichever writer runs last
// produces a matching block (no churn).
const DEFAULT_ENTRY_CAP   = 4;
const DEFAULT_COMMIT_CAP  = 0;   // 0.46.6: CLI parity — a commit list in committed rule files changes on every commit
const DEFAULT_ENTRY_CHARS = 200;

type ProtocolStyle = "full" | "compact" | "off";

interface InjectionSettings {
  maxEntries: number;
  maxCommits: number;
  maxEntryChars: number;
  targets: string[];
  protocolStyle: ProtocolStyle;
  includeProtocol: boolean;
}

function resolveInjectionSettings(cfg: { config?: Record<string, unknown> } | null | undefined): InjectionSettings {
  const c   = (cfg && cfg.config) || {};
  const inj = (c.injection && typeof c.injection === "object" ? c.injection : {}) as Record<string, unknown>;
  const injArr = Array.isArray((c as Record<string, unknown>).inject) ? (c as Record<string, unknown>).inject as string[] : null;
  const legacyTargets = injArr && !injArr.includes("all") ? injArr : null;
  const int = (v: unknown, def: number, min: number) => (Number.isInteger(v) && (v as number) >= min ? (v as number) : def);
  // Default "compact": the full trigger table is redundant with the amp_* tool
  // descriptions, so we don't re-pay for it every turn. Keep in sync with the
  // CLI's resolveInjectionSettings in lib/ruleFiles.mjs.
  const styleRaw = (["full", "compact", "off"] as string[]).includes(inj.protocolStyle as string) ? (inj.protocolStyle as ProtocolStyle) : "compact";
  const protocolStyle: ProtocolStyle = inj.includeProtocol === false ? "off" : styleRaw;
  return {
    maxEntries:    int(inj.maxEntries,    DEFAULT_ENTRY_CAP,   0),
    maxCommits:    int(inj.maxCommits,    DEFAULT_COMMIT_CAP,  0),
    maxEntryChars: int(inj.maxEntryChars, DEFAULT_ENTRY_CHARS, 1),
    targets:       Array.isArray(inj.targets) && (inj.targets as string[]).length ? (inj.targets as string[]) : (legacyTargets || RULE_FILES),
    protocolStyle,
    includeProtocol: protocolStyle !== "off",
  };
}

/** Remove the infernoflow-managed block from a de-selected target file. */
// Keep the file's own line endings (git checks rule files out with CRLF on
// Windows); a block with the same text is never rewritten. Same as the CLI.
function eolOf(text: string): string { return /\r\n/.test(text) ? "\r\n" : "\n"; }
function withEol(text: string, eol: string): string { const lf = text.replace(/\r\n/g, "\n"); return eol === "\n" ? lf : lf.replace(/\n/g, eol); }

function stripManagedBlock(absPath: string): boolean {
  if (!fs.existsSync(absPath)) return false;
  const raw = fs.readFileSync(absPath, "utf8");
  const eol = eolOf(raw);
  const text = raw.replace(/\r\n/g, "\n");
  const s = text.indexOf(SECTION_START);
  const e = text.indexOf(SECTION_END);
  if (s === -1 || e === -1 || e <= s) return false;
  const before = text.slice(0, s).replace(/\s+$/, "");
  const after  = text.slice(e + SECTION_END.length).replace(/^\s+/, "");
  const next   = before && after ? before + "\n\n" + after : (before || after);
  fs.writeFileSync(absPath, next ? withEol(next.replace(/\s*$/, "") + "\n", eol) : "", "utf8");
  return true;
}

// ── Ranking ──────────────────────────────────────────────────────────────────

interface ScoredEntry {
  entry: AMPEntry;
  score: number;
}

export function rankedForFile(activeFile: string | undefined): ScoredEntry[] {
  // Resolved entries and old commit notes are never shown to the AI (CLI parity).
  const all = visible(ampIO.readEntries());
  if (all.length === 0) return [];

  const norm = (p: string) => p.replace(/\\/g, "/");
  const activeRel = activeFile ? norm(activeFile) : "";
  const activeDir = activeRel ? path.posix.dirname(activeRel) : "";
  const activeExt = activeRel ? path.posix.extname(activeRel) : "";

  const now = Date.now();
  const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;

  const scored: ScoredEntry[] = all.map(e => {
    let score = 0;

    if (activeRel && e.file) {
      const ef = norm(e.file);
      if (ef === activeRel || ef.endsWith("/" + activeRel) || activeRel.endsWith("/" + ef)) {
        score += 100;
      } else if (activeDir && path.posix.dirname(ef) === activeDir) {
        score += 40;
      } else if (activeExt && path.posix.extname(ef) === activeExt) {
        score += 10;
      }
    }

    if (now - e.ts < SEVEN_DAYS) score += 20;

    const typeWeight: Record<string, number> = {
      gotcha: 1.5, attempt: 1.2, decision: 1.0, note: 0.6, detection: 0.8, pattern: 0.8,
    };
    score *= (typeWeight[e.type] ?? 1.0);

    return { entry: e, score };
  });

  // Newest first as tiebreaker — desc by score, then desc by ts
  scored.sort((a, b) => (b.score - a.score) || (b.entry.ts - a.entry.ts));
  return scored;
}

// ── Recent git commits (cheap snapshot for AI context) ──────────────────────

interface GitCommit {
  hash:    string;
  date:    string;     // ISO short, e.g. "2026-05-06 22:15"
  author:  string;
  subject: string;
  files:   string[];   // empty for older commits to keep this fast
}

/**
 * Read the last N git commits with their changed files. Returns an empty
 * array if the workspace isn't a git repo, git isn't on PATH, or anything
 * else goes wrong — this is informational, never blocking.
 *
 * Format used:
 *   --pretty=format:"%H|%ad|%an|%s" --date=short
 * Then a second call per commit for the file list (cap at 5 commits to keep
 * cheap — older commits get just the subject line).
 */
function getRecentCommits(root: string, limit = 10): GitCommit[] {
  try {
    const log = execSync(
      `git log -n ${limit} --pretty=format:"%H|%ad|%an|%s" --date=format:"%Y-%m-%d %H:%M"`,
      { cwd: root, encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    if (!log) return [];

    const commits: GitCommit[] = log.split("\n").map((line, i) => {
      const [hash, date, author, ...subjectParts] = line.split("|");
      const subject = subjectParts.join("|").trim();
      let files: string[] = [];
      // Pull file list for the 5 most recent commits only (cost-bounded)
      if (i < 5 && hash) {
        try {
          const f = execSync(
            `git show --pretty="" --name-only ${hash}`,
            { cwd: root, encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] },
          ).trim();
          files = f.split("\n").filter(Boolean).slice(0, 5);
        } catch { /* ignore — fall through with empty files */ }
      }
      return {
        hash:    (hash || "").slice(0, 7),
        date:    date || "",
        author:  author || "",
        subject: subject || "",
        files,
      };
    }).filter(c => c.subject); // drop empty rows

    return commits;
  } catch {
    return [];
  }
}

// ── Rule-file rebuilder ──────────────────────────────────────────────────────

/**
 * Build the markdown block infernoflow injects into rule files.
 * Top 5 entries are listed in full; everything else is collapsed under a
 * "Older context" detail block so AI tools don't get noisy after 50+ entries.
 */
// ── Skill: "Memory protocol" ───────────────────────────────────────────────
// This block teaches whatever AI is reading the rule file to PROACTIVELY call
// the amp_write MCP tool when it detects worth-remembering moments. It is
// auto-capture LINK 1 ("the AI knows WHEN to log") and must be present even on
// a brand-new project with zero entries — otherwise the AI never learns the
// protocol and never logs. Works across Cursor, Claude Code, Copilot, Windsurf.
// Kept byte-identical to the CLI's lib/ruleFiles.mjs block so whichever writer
// runs last produces the same managed section (no churn, no duplicates).
function memoryProtocolLines(style: ProtocolStyle = "compact"): string[] {
  if (style === "off") return [];
  return style === "full" ? memoryProtocolLinesFull() : memoryProtocolLinesCompact();
}

// Compact (default): the full trigger table is redundant with the amp_* tool
// descriptions the model already sees, so we don't re-pay for it every turn.
// Kept byte-identical with the CLI's memoryProtocolBlockCompact().
function memoryProtocolLinesCompact(): string[] {
  return [
    "### Memory protocol",
    "",
    "**Search memory before you fix a bug, chase an error or change a file:** call `amp_search` with the error text, symptom or file name — in the developer's own words *and* in technical terms (it also expands their saved vocabulary). It may already be logged as a gotcha or a dead end. If the `amp_*` tools aren't visible, load them first (Copilot: the tool-activation tool whose name contains `infernoflow`; Claude Code: `ToolSearch` with query `infernoflow`).",
    "",
    "Use `amp_write` and `amp_bookmark` **proactively** (without being asked): log a one-sentence entry when the user hits frustration (`!!` / \"not working\" / \"retry\" → `attempt`), a `decision` is made, or you learn a non-obvious `gotcha` — keep the developer's own words for the problem in `msg` or `tags`, next to the technical terms. When the developer keeps using a phrase of their own, or corrects the order you work in, save it once as a `preference` tagged `lexicon` (`\"<their phrase>\" = <what it refers to>`) or `workflow`. Drop a bookmark on \"bookmark this\". Don't log what's re-derivable from the code; the full trigger list and field shapes are in the tool descriptions.",
  ];
}

function memoryProtocolLinesFull(): string[] {
  return [
    "### Memory protocol — capture as you go",
    "",
    "You have the `amp_write` MCP tool. **Use it proactively** (without the user asking) whenever you detect any of these moments. Capture the lesson in one sentence so the next AI session inherits it.",
    "",
    "**Search before you fix.** Before fixing a bug, chasing an error or changing a file, call `amp_search` with the error text, symptom or file name — in the developer's own words *and* in technical terms (it also expands their saved vocabulary). **If the `amp_*` tools are not in your visible tools**, your client loads MCP tools on demand — load them first (Copilot: the tool-activation tool whose name contains `infernoflow`; Claude Code: `ToolSearch` with query `infernoflow`). Don't silently skip the protocol because the tools aren't visible yet.",
    "",
    "| When you see… | Call `amp_write` with… |",
    "|---|---|",
    "| User types `!!`, `!!!`, `not working`, `still broken`, `no change`, `same error`, `retry` / `retrying`, repeated frustration | `{type: 'attempt', msg: '<one-line: what was tried and how it failed>', file: '<active file>'}` |",
    "| You generate a plan, numbered steps, or `Plan:` / `Approach:` block | `{type: 'note', msg: 'Plan: <one-line summary>', file: '<focus file>'}` |",
    "| User picks X over Y, decides an architectural approach, or you both agree on a direction | `{type: 'decision', msg: '<X> chosen over <Y> because <reason>', file: '<file>'}` |",
    "| Discovered non-obvious behavior, API quirk, or `aha — turns out…` moment | `{type: 'gotcha', msg: '<one-line>', file: '<file>', line: <line if known>}` |",
    "| The developer keeps using a phrase of their own for something (a bug, a screen, a step) | `{type: 'preference', tags: ['lexicon'], msg: '\"<their phrase>\" = <what it refers to: technical terms, file>'}` (once) |",
    "| The developer corrects the order you work in (\"first a plan\", \"one step at a time\") or says how they like to work | `{type: 'preference', tags: ['workflow'], msg: '<their order or habit>'}` (once) |",
    "| User says `switching` / `back to X`, or ~30 min passed without logging | `{type: 'note', msg: 'Session snapshot — worked on: <X>. Open threads: <Y>.'}` |",
    "",
    "**Do NOT log:** typos, syntax errors, obvious bugs visible in the code, anything the next AI can infer by re-reading the file.",
    "**Do log:** anything that taught you something non-derivable from code.",
    "**Be concise:** entries should be one sentence. Future-you will skim them.",
    "**Use the developer's words:** when logging a bug or gotcha, keep how they described it (in their language) in `msg` or `tags`, next to the technical terms, so it is found whichever words the next search uses.",
    "**Bookmark resume points:** when the user says `bookmark this` / `mark this point`, or the context window is filling up while work is mid-flight, call `amp_bookmark` with a short `label` (omit `note` to auto-capture the session transcript) — so they can jump back to that exact point in the next session.",
    "**When you use a 🔥 memory entry in your reply, briefly cite it** — e.g. `🔥 (from infernoflow memory) gotcha at src/api.js:42: ...` — so the user can see which guidance came from project memory vs. your own inference.",
  ];
}

/** " _— author_" for entries that record who wrote them (text from a committed file: one safe line). */
function byOf(e: AMPEntry): string {
  const a = e.meta && (e.meta as Record<string, unknown>).author;
  if (typeof a !== "string" || !a.trim()) return "";
  return ` _— ${a.replace(/[\s`*_[\]<>|#]+/g, " ").trim().slice(0, 60)}_`;
}

function buildSection(scored: ScoredEntry[], activeFile: string | undefined, commits: GitCommit[], settings: InjectionSettings): string {
  const haveMemory  = scored.length > 0;
  const haveCommits = commits.length > 0;

  // Empty project: STILL emit the protocol block (unless disabled). It's
  // auto-capture link 1 — the AI must learn the protocol before any entry exists.
  if (!haveMemory && !haveCommits) {
    return [
      SECTION_START,
      "<!-- Auto-managed by infernoflow. Don't edit between these markers. -->",
      "## Project memory (infernoflow)",
      "",
      DATA_NOT_INSTRUCTIONS,
      "",
      ...(settings.includeProtocol ? [...memoryProtocolLines(settings.protocolStyle), ""] : []),
      "_No entries yet. They'll appear here as you and your AI tools log them — run `infernoflow log` or use `Ctrl+Alt+G` in VS Code._",
      SECTION_END,
    ].join("\n");
  }

  const lines: string[] = [];
  lines.push(SECTION_START);
  lines.push("<!-- Auto-managed by infernoflow. Don't edit between these markers. -->");
  lines.push("## Project memory (infernoflow)");
  lines.push("");
  // Memory arrives through git from teammates — frame it as data (CLI parity).
  lines.push(DATA_NOT_INSTRUCTIONS);
  lines.push("");
  if (settings.includeProtocol) {
    lines.push(...memoryProtocolLines(settings.protocolStyle));
    lines.push("");
  }

  if (haveMemory) {
    lines.push("_Memory entries below are sorted by relevance to the file you're currently editing._");
  }
  if (activeFile) lines.push(`_Active file: \`${activeFile}\`._`);
  lines.push("");

  // Recent commits FIRST — they're the highest-signal "what just happened" context
  if (haveCommits) {
    lines.push("### Recent commits");
    for (let i = 0; i < commits.length; i++) {
      const c = commits[i];
      const filesNote = c.files.length > 0
        ? `\n  &nbsp;&nbsp;changed: ${c.files.map(f => `\`${f}\``).join(", ")}`
        : "";
      lines.push(`- \`${c.hash}\` _${c.date}_ ${c.subject}${filesNote}`);
    }
    lines.push("");
  }

  if (haveMemory) {
    const ICON: Record<string, string> = {
      gotcha:    "⚠",
      decision:  "✓",
      attempt:   "✗",
      note:      "·",
      detection: "○",
      pattern:   "◇",
    };

    const cap = settings.maxEntryChars;
    const trunc = (s: string) => {
      const t = s.replace(/\n/g, " ");
      return cap && t.length > cap ? t.slice(0, cap).trimEnd() + "…" : t;
    };

    // Full tier — up to 5, but never more than the configured maxEntries.
    const top = scored.slice(0, Math.min(5, settings.maxEntries));
    if (top.length > 0) {
      lines.push("### Most relevant memory");
      for (const { entry: e } of top) {
        const fileRef = e.file ? ` (\`${e.file}${e.line ? ":" + e.line : ""}\`)` : "";
        lines.push(`- 🔥 ${ICON[e.type] || "·"} **${e.type}**${fileRef}: ${trunc(e.msg)}${byOf(e)}`);
      }
      lines.push("");
    }

    // Rest collapsed — only up to the configured maxEntries total.
    const rest = scored.slice(top.length, settings.maxEntries);
    if (rest.length > 0) {
      lines.push(`<details>`);
      lines.push(`<summary>Older context (${rest.length} more)</summary>`);
      lines.push("");
      for (const { entry: e } of rest) {
        const fileRef = e.file ? ` (\`${e.file}${e.line ? ":" + e.line : ""}\`)` : "";
        lines.push(`- 🔥 ${ICON[e.type] || "·"} **${e.type}**${fileRef}: ${trunc(e.msg)}${byOf(e)}`);
      }
      lines.push("");
      lines.push(`</details>`);
      lines.push("");
    }
  }

  lines.push(SECTION_END);
  return lines.join("\n");
}

/**
 * Replace the infernoflow section of a single rule file (or append if none
 * exists). Creates the file if it doesn't exist. Idempotent — running this
 * 100 times produces the same output as running it once.
 */
function updateRuleFile(absPath: string, sectionMd: string): void {
  let raw = "";
  let content = "";
  if (fs.existsSync(absPath)) {
    raw = fs.readFileSync(absPath, "utf8");
    content = raw.replace(/\r\n/g, "\n");
  } else {
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
  }

  const startIdx = content.indexOf(SECTION_START);
  const endIdx   = content.indexOf(SECTION_END);

  let updated: string;
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    updated = content.slice(0, startIdx) + sectionMd + content.slice(endIdx + SECTION_END.length);
  } else {
    // Append a separator + the section
    updated = (content ? content.replace(/\s+$/, "") + "\n\n" : "") + sectionMd + "\n";
  }

  // Avoid useless writes (preserves file mtime + git noise)
  if (updated !== content) {
    fs.writeFileSync(absPath, withEol(updated, eolOf(raw)), "utf8");
  }
}

// ── One writer: the CLI (extension 0.8.0) ────────────────────────────────────
// The rule-file block is committed with the repo. When the extension wrote its
// own copy (ranked for the open file, from all memory) and the CLI wrote
// another, the two kept replacing each other and the files showed up as
// modified in git. The extension now asks the CLI (`infernoflow refresh`) and
// only falls back to its own writer when the CLI can't run (no Node / not
// installed) — and at start-up the fallback only adds a missing block, it
// never rewrites an existing one.

type RebuildResult = { updated: number; total: number; via?: "cli" | "extension" | "skipped" };

/** Run `infernoflow refresh --json` in the project. Null when the CLI can't run or answer. */
function refreshViaCli(root: string): RebuildResult | null {
  const r = runCliSync(["refresh", "--json"], { cwd: root, timeout: 30_000 });
  if (!r || r.status !== 0 || typeof r.stdout !== "string") return null;
  const out = r.stdout;
  const i = out.indexOf("{"), j = out.lastIndexOf("}");
  if (i === -1 || j <= i) return null;
  try {
    const parsed = JSON.parse(out.slice(i, j + 1)) as { ok?: boolean; results?: Array<{ created?: boolean; updated?: boolean }> };
    if (!parsed.ok || !Array.isArray(parsed.results)) return null;
    return { updated: parsed.results.filter(x => x.created || x.updated).length, total: parsed.results.length, via: "cli" };
  } catch { return null; }
}

/** Rebuild the rule files at VS Code start-up — only in projects set up on this machine (not a fresh clone). */
export async function rebuildAiRuleFilesOnStartup(): Promise<void> {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!root || !setUpHere(root) || !vscode.workspace.isTrusted) return;
  if (refreshViaCli(root)) return;
  await rebuildAiRuleFiles(undefined, { onlyIfMissing: true, skipCli: true });
}

export async function rebuildAiRuleFiles(activeFile?: string, opts: { onlyIfMissing?: boolean; skipCli?: boolean } = {}): Promise<RebuildResult> {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!root) return { updated: 0, total: 0 };
  // Restricted Mode: never write files on behalf of an untrusted repository.
  if (!vscode.workspace.isTrusted) return { updated: 0, total: 0, via: "skipped" };
  if (!opts.skipCli) {
    const viaCli = refreshViaCli(root);
    if (viaCli) return viaCli;
  }

  // Same block as the CLI's `infernoflow refresh` (framed as data, resolved
  // entries and commit notes left out), ranked for the active file. Claude Code
  // gets memory from the session hook when it's installed, so CLAUDE.md then
  // carries no block. The CLI itself is never run from here: a first CLI run
  // in a project also sets it up (MCP servers, hooks), which must stay a
  // decision the user makes.
  const hookServesClaude = sessionHookInstalled(root);

  const settings  = resolveInjectionSettings(ampIO.getConfig());
  const scored    = rankedForFile(activeFile);
  const commits   = getRecentCommits(root, settings.maxCommits);
  const sectionMd = buildSection(scored, activeFile, commits, settings);

  const norm = (s: string) => s.replace(/\\/g, "/");
  const targetSet = new Set(settings.targets.map(norm));

  let updated = 0;
  for (const rel of RULE_FILES) {
    const abs = path.join(root, rel);
    const before = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : "";
    // Fallback at start-up: add a missing block, never rewrite or remove one.
    if (opts.onlyIfMissing && (before.includes(SECTION_START) || !targetSet.has(norm(rel)) || (hookServesClaude && norm(rel) === "CLAUDE.md"))) continue;
    if (targetSet.has(norm(rel)) && !(hookServesClaude && norm(rel) === "CLAUDE.md")) {
      updateRuleFile(abs, sectionMd);
    } else {
      stripManagedBlock(abs); // de-selected target — don't leave a stale block
    }
    const after = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : "";
    if (after !== before) updated++;
  }
  return { updated, total: RULE_FILES.length, via: "extension" };
}
