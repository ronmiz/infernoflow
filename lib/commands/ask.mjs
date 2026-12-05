/**
 * infernoflow ask
 *
 * Query session memory by keyword, topic, or type.
 * The killer use case: before an AI agent tries something, it asks
 * "what have we already tried for this?" — avoiding repeated mistakes.
 *
 * Ranking:
 *   1. gotcha   (highest — these are landmines, must surface first)
 *   2. decision (architectural choices)
 *   3. attempt  (things tried, especially failed ones)
 *   4. preference
 *   5. theme
 *   6. note / error / handoff
 *
 * Usage:
 *   infernoflow ask "auth"                  Search all entries containing "auth"
 *   infernoflow ask "upload flow"           Multi-word fuzzy search
 *   infernoflow ask --type gotcha           All gotchas, no filter
 *   infernoflow ask "s3" --type attempt     Attempts mentioning S3
 *   infernoflow ask --recent                Last 10 entries regardless of type
 *   infernoflow ask "stripe" --json         Machine-readable results
 *
 * MCP use (agent-facing):
 *   infernoflow_ask({ query: "what did we try for payments?" })
 *   → Returns relevant entries so the agent avoids repeating failed work
 */

import { describeStore } from "../amp/io.mjs";
import * as fs   from "node:fs";
import * as path from "node:path";
import { bold, cyan, gray, green, yellow, red } from "../ui/output.mjs";
import { readEntries as ampRead } from "../amp/io.mjs";
import { tokenise, searchTokens, tokensMatch, readLexicon, expandQuery } from "../devProfile.mjs";

// (Dead INFERNO_DIR / SESSIONS_FILE constants removed in v0.44.1 — `ask`
//  reads via ampRead so it picks up the branch-aware merged layout.)

// ── Type priority (lower = shown first) ──────────────────────────────────────

const TYPE_PRIORITY = {
  gotcha:     0,
  decision:   1,
  attempt:    2,
  preference: 3,
  theme:      4,
  note:       5,
  error:      5,
  handoff:    6,
};

const TYPE_ICONS = {
  gotcha:     "⚠",
  decision:   "✓",
  attempt:    "↺",
  preference: "♦",
  theme:      "🎨",
  note:       "·",
  error:      "✗",
  handoff:    "→",
};

const TYPE_COLORS = {
  gotcha:     yellow,
  decision:   green,
  attempt:    cyan,
  preference: cyan,
  theme:      cyan,
  note:       gray,
  error:      red,
  handoff:    gray,
};

// ── Matching ──────────────────────────────────────────────────────────────────
// Tokens come from lib/devProfile.mjs: any language (pre-0.51 kept only a-z0-9,
// so a Hebrew query had no tokens and returned every entry unranked).

/**
 * Score an entry against query tokens. Searches the summary, the type, the
 * tags and the file path. Returns 0 if no match, >0 otherwise.
 */
function scoreEntry(entry, queryTokens) {
  const summaryTokens = tokenise(entry.summary || "");
  const summaryText   = summaryTokens.join(" ");
  const entryTokens   = summaryTokens.concat(tokenise(entry.type || ""));
  const extraTokens   = (Array.isArray(entry.tags) ? entry.tags : []).flatMap(tokenise)
    .concat(tokenise(entry.file || ""));

  let score = 0;
  for (const qt of queryTokens) {
    // Substring of the (normalised) summary — strongest signal
    if (summaryText.includes(qt)) score += 3;
    // Whole token in the entry text
    if (entryTokens.includes(qt)) score += 1;
    // Same word with a different ending / attached prefix, or a prefix
    // ("auth" → "authentication", "פופאפ" → "הפופאפ")
    if (entryTokens.some(et => tokensMatch(et, qt) || et.startsWith(qt) || qt.startsWith(et))) score += 0.5;
    // Tags and file path
    if (extraTokens.some(et => tokensMatch(et, qt))) score += 1;
  }
  return score;
}

// ── formatters ────────────────────────────────────────────────────────────────

function fmtRelDate(iso) {
  if (iso == null || iso === "") return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  // Calendar-day difference (local midnight to local midnight), NOT
  // elapsed-ms / 86400000. The old rolling-24h math labeled a 25-hour-old entry
  // "yesterday" mid-session and drifted as "now" advanced — so entries written
  // earlier in the SAME session could read "yesterday" while later ones read
  // "today", making "where did I leave off?" hard to reason about. Same-day
  // entries also get an absolute HH:MM anchor so the newest action is obvious.
  const startOfDay = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400000);
  if (days <= 0) return `today ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
  if (days === 1) return "yesterday";
  if (days < 7)  return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

function printEntry(entry, highlight) {
  const type     = entry.type || "note";
  const icon     = TYPE_ICONS[type]  || "·";
  const colorFn  = TYPE_COLORS[type] || gray;
  const result   = entry.result ? gray(` [${entry.result}]`) : "";
  const agent    = entry.agent ? gray(` — ${entry.agent}`) : "";
  const date     = gray(` (${fmtRelDate(entry.ts)})`);

  let summary = entry.summary || "";

  // Bold the matched keyword in the summary
  if (highlight) {
    for (const word of highlight) {
      const re = new RegExp(`(${word})`, "gi");
      summary = summary.replace(re, (m) => bold(m));
    }
  }

  console.log(`  ${colorFn(icon + " " + type.padEnd(11))}${result}${agent}${date}`);
  console.log(`    ${summary}`);
}

// ── load + search ─────────────────────────────────────────────────────────────

function loadSessions(cwd) {
  return ampRead(cwd);
}

/** D16 (0.46.0): 2 = same file, 1 = same folder, 0 = unrelated. */
function fileAffinity(e, file) {
  if (!file || !e.file) return 0;
  const norm = (f) => String(f).replace(/\\/g, "/").replace(/^\.\//, "");
  const a = norm(e.file), b = norm(file);
  if (a === b || a.endsWith("/" + b) || b.endsWith("/" + a)) return 2;
  const da = a.includes("/") ? a.slice(0, a.lastIndexOf("/")) : "";
  const db = b.includes("/") ? b.slice(0, b.lastIndexOf("/")) : "";
  return da && da === db ? 1 : 0;
}

function search(entries, queryTokens, typeFilter, limit, file = null, extraTokens = []) {
  let candidates = entries;

  // Filter by type if specified
  if (typeFilter) {
    candidates = candidates.filter(e => (e.type || "note") === typeFilter);
  }

  // Score and filter
  let scored;
  if (queryTokens.length > 0) {
    scored = candidates
      // Lexicon expansion (the developer's own words ↔ technical terms) counts
      // at half weight, so a direct match still ranks first.
      .map(e => ({ entry: e, score: scoreEntry(e, queryTokens) + (extraTokens.length ? 0.5 * scoreEntry(e, extraTokens) : 0) }))
      .filter(({ score }) => score > 0)
      .map(x => ({ ...x, score: x.score + 3 * fileAffinity(x.entry, file) }))
      .sort((a, b) => {
        // Primary: score descending
        if (b.score !== a.score) return b.score - a.score;
        // Secondary: type priority
        const pa = TYPE_PRIORITY[a.entry.type] ?? 9;
        const pb = TYPE_PRIORITY[b.entry.type] ?? 9;
        if (pa !== pb) return pa - pb;
        // Tertiary: newest first
        return new Date(b.entry.ts || 0).getTime() - new Date(a.entry.ts || 0).getTime();
      });
  } else {
    // No query — sort by type priority then newest
    scored = candidates
      .map(e => ({ entry: e, score: 1 + fileAffinity(e, file) }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const pa = TYPE_PRIORITY[a.entry.type] ?? 9;
        const pb = TYPE_PRIORITY[b.entry.type] ?? 9;
        if (pa !== pb) return pa - pb;
        return new Date(b.entry.ts || 0).getTime() - new Date(a.entry.ts || 0).getTime();
      });
  }

  return scored.slice(0, limit || 20);
}

// ── entry point ───────────────────────────────────────────────────────────────

export async function askCommand(rawArgs = []) {
  const args = rawArgs;

  // Parse flags
  const typeIdx   = args.indexOf("--type");
  const typeFilter = typeIdx !== -1 ? args[typeIdx + 1] : null;
  const limitIdx  = args.indexOf("--limit") !== -1 ? args.indexOf("--limit") : args.indexOf("-n");
  const limit     = limitIdx !== -1 ? parseInt(args[limitIdx + 1] || "20", 10) : 15;
  const jsonMode  = args.includes("--json");
  const recentMode = args.includes("--recent") || args.includes("-r");
  const fileIdx   = args.indexOf("--file");
  const fileArg   = fileIdx !== -1 ? args[fileIdx + 1] : null;

  // Query = all non-flag args joined
  // args[0] is the command name ("ask") — skip it.
  const positional = args.slice(1);
  const queryWords = positional.filter((a, i) => {
    if (a.startsWith("--")) return false;
    if (i > 0 && positional[i - 1].startsWith("--")) return false; // flag value
    return true;
  });
  const queryStr    = queryWords.join(" ").trim();
  // Function words are dropped; a query made only of them keeps them. A
  // non-empty query that yields no tokens at all matches nothing — it must not
  // fall through to "list everything" (what every Hebrew query did pre-0.51).
  let queryTokens = recentMode ? [] : searchTokens(queryStr);
  if (!recentMode && queryStr && !queryTokens.length) queryTokens = tokenise(queryStr);
  const unmatchable = !recentMode && !!queryStr && !queryTokens.length;

  const cwd      = process.cwd();
  const sessions = loadSessions(cwd);

  // The developer's vocabulary (personal `lexicon` preferences) widens the search.
  let expansion = { extra: [], used: [] };
  if (queryTokens.length) {
    try { expansion = expandQuery(queryTokens, readLexicon(cwd)); } catch { /* best effort */ }
  }

  if (sessions.length === 0) {
    if (jsonMode) { console.log(JSON.stringify({ results: [], total: 0 })); return; }
    console.log(gray("\n  No session memory yet."));
    console.log(gray("  Run: infernoflow log \"<what happened>\" --type gotcha\n"));
    return;
  }

  // For --recent: just return last N entries without scoring
  const results = unmatchable ? [] : recentMode
    ? sessions.slice(-limit).reverse().map(e => ({ entry: e, score: 1 }))
    : search(sessions, queryTokens, typeFilter, limit, fileArg, expansion.extra);

  if (jsonMode) {
    console.log(JSON.stringify({
      query:   queryStr,
      type:    typeFilter,
      total:   sessions.length,
      matched: results.length,
      ...(expansion.used.length ? { expandedWith: expansion.used } : {}),
      results: results.map(({ entry, score }) => ({ ...entry, relevanceScore: score })),
    }, null, 2));
    return;
  }

  // ── Header ──────────────────────────────────────────────────────────────
  console.log();
  if (queryStr) {
    console.log(`  ${bold("🔥 infernoflow ask")} ${cyan(`"${queryStr}"`)}${typeFilter ? gray(` [${typeFilter}]`) : ""}`);
  } else if (recentMode) {
    console.log(`  ${bold("🔥 infernoflow ask")} ${gray("— recent entries")}`);
  } else {
    console.log(`  ${bold("🔥 infernoflow ask")} ${gray("— all entries")}${typeFilter ? gray(` [${typeFilter}]`) : ""}`);
  }
  console.log(gray(`  ${describeStore(process.cwd())}`));
  for (const u of expansion.used) console.log(gray(`  also searched (your vocabulary): "${u.phrase}" = ${u.terms}`));
  console.log(gray(`  ${"─".repeat(52)}`));

  if (results.length === 0) {
    console.log();
    if (queryStr) {
      console.log(gray(`  No entries found for "${queryStr}"`));
      if (typeFilter) console.log(gray(`  Try removing --type ${typeFilter} to widen the search`));
    } else {
      console.log(gray("  No entries found."));
    }
    console.log();
    return;
  }

  // ── Group by type for display ────────────────────────────────────────────
  const byType = new Map();
  for (const { entry, score } of results) {
    const t = entry.type || "note";
    if (!byType.has(t)) byType.set(t, []);
    byType.get(t).push({ entry, score });
  }

  // Print in priority order
  const typeOrder = Object.keys(TYPE_PRIORITY).sort((a, b) => TYPE_PRIORITY[a] - TYPE_PRIORITY[b]);

  let printed = 0;
  for (const type of typeOrder) {
    const group = byType.get(type);
    if (!group?.length) continue;

    console.log();
    const colorFn = TYPE_COLORS[type] || gray;
    console.log(colorFn(`  ${TYPE_ICONS[type]} ${type.toUpperCase()}S (${group.length})`));
    console.log(gray("  " + "─".repeat(50)));

    for (const { entry } of group) {
      console.log();
      printEntry(entry, queryTokens);
      printed++;
    }
  }

  console.log();
  console.log(gray(`  ${printed} result${printed !== 1 ? "s" : ""} from ${sessions.length} total entries`));
  if (results.length === limit && sessions.length > limit) {
    console.log(gray(`  Use --limit N to see more`));
  }
  console.log();
}
