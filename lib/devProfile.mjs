/**
 * lib/devProfile.mjs — how THIS developer talks and works (0.51.0).
 *
 * Built only from the developer's personal memory (`global.jsonl`: gitignored,
 * written on this machine) — never from entries that arrive through git, so a
 * teammate's entry can't change how your agent searches or behaves.
 *
 * A profile entry is a `preference` entry tagged with one of:
 *   - `lexicon`  — a phrase the developer keeps using and what it refers to
 *                  ("הבאג של הצ'אט" = zoom chat popup, ChatPopup.tsx)
 *   - `workflow` — the order the developer works in
 *                  (report → plan for approval → build → tests → verify the publish)
 *   - `intent`   — what a recurring request really means
 *                  ("check it shipped" = verify the published tarball, not the local build)
 *
 * Used by `ask` / `amp_search` / `amp_read` (lexicon query expansion, both
 * directions) and by `resume` / `amp_resume` / the SessionStart context.
 */
import { readPersonalEntries } from "./amp/io.mjs";

export const PROFILE_KINDS = ["workflow", "intent", "lexicon"];

// ── Tokens (any language) ────────────────────────────────────────────────────

/**
 * Lower-cased word tokens in ANY script. Diacritics / niqqud are dropped and a
 * quote mark inside a word is removed, so צ'אט, צ׳אט and צאט are one token.
 * Pre-0.51 `ask` kept only [a-z0-9], so a Hebrew (or any non-Latin) query had
 * no tokens at all and silently returned every entry instead of matches.
 */
export function tokenise(str) {
  return String(str == null ? "" : str)
    .normalize("NFKD").replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/(\p{L})['’׳״"](?=\p{L})/gu, "$1")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(t => t.length > 1);
}

// Function words that match almost every entry. Kept small on purpose: the
// goal is "don't rank on 'של' / 'the'", not linguistic completeness.
const STOPWORDS = new Set([
  // English
  "the", "an", "and", "or", "of", "to", "in", "on", "at", "for", "is", "it", "its", "be", "was", "are",
  "with", "from", "by", "as", "this", "that", "these", "not", "no", "but", "if", "so", "we", "you", "my",
  "again", "still", "do", "does", "did", "have", "has",
  // Hebrew
  "של", "את", "על", "עם", "זה", "זו", "זאת", "גם", "כי", "אם", "לא", "יש", "אין", "הוא", "היא", "הם",
  "אני", "אתה", "מה", "איך", "כל", "עוד", "שוב", "כבר", "רק", "אבל", "או", "אז", "לי", "לו", "לה", "בו",
  "בה", "אל", "מן", "כמו", "היה", "הייתה", "אותו", "אותה", "שלי", "שלו", "שלה",
]);

/** tokenise() minus function words — what search ranks on. */
export function searchTokens(str) {
  return tokenise(str).filter(t => !STOPWORDS.has(t));
}

/**
 * Two tokens name the same word: equal, or one contains the other at either
 * end and they differ by at most 2 characters — covers English plurals
 * (popup/popups) and Hebrew attached prefixes (פופאפ/הפופאפ/בפופאפ).
 */
export function tokensMatch(a, b) {
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length < 3 || l.length - s.length > 2) return false;
  return l.startsWith(s) || l.endsWith(s);
}

// ── Profile entries ──────────────────────────────────────────────────────────

/** "lexicon" | "workflow" | "intent" | null */
export function profileKind(e) {
  if (!e || e.type !== "preference") return null;
  const tags = Array.isArray(e.tags) ? e.tags.map(t => String(t).toLowerCase()) : [];
  return PROFILE_KINDS.find(k => tags.includes(k)) || null;
}

const isLive = (e) => !(e.meta && e.meta.resolved);
const tsOf = (e) => (typeof e.ts === "number" ? e.ts : Date.parse(e.ts || 0)) || 0;

/** The developer's profile entries, newest first, de-duplicated by text. */
export function readProfileEntries(cwd) {
  let all;
  try { all = readPersonalEntries(cwd); } catch { return []; }
  const seen = new Set();
  const out = [];
  for (const e of [...all].sort((a, b) => tsOf(b) - tsOf(a))) {
    if (!profileKind(e) || !isLive(e)) continue;
    const key = tokenise(e.summary).join(" ");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

/**
 * Parse a lexicon entry into { phrase, terms, phraseTokens, termTokens }.
 * Accepted shapes ("=" can also be "→", "->", "=>" or ":"):
 *   "<phrase>" = <what it refers to>        (quotes: "" “” '' ‘’ ״)
 *   <phrase> = <what it refers to>
 * Extra tags (besides `lexicon`) count as terms too. null when unparseable.
 */
export function parseLexicon(e) {
  const text = String((e && e.summary) || "").trim();
  const m = text.match(/^\s*(?:["“”'‘’״]([^"“”‘’״]+)["“”'‘’״]|([^=→:>]+?))\s*(?:=>|->|→|=|:)\s*(.+)$/u);
  if (!m) return null;
  const phrase = (m[1] || m[2] || "").trim();
  const terms  = (m[3] || "").trim();
  if (!phrase || !terms) return null;
  const phraseTokens = searchTokens(phrase);
  const extraTags = (Array.isArray(e.tags) ? e.tags : []).filter(t => !PROFILE_KINDS.includes(String(t).toLowerCase()));
  const termTokens = [...new Set(searchTokens(terms).concat(extraTags.flatMap(searchTokens)))];
  if (!phraseTokens.length || !termTokens.length) return null;
  return { phrase, terms, phraseTokens, termTokens };
}

/** Every token of `needle` matches some token of `hay`. */
function coversAll(hay, needle) {
  return needle.every(n => hay.some(h => tokensMatch(h, n)));
}

/**
 * Lexicon query expansion. When the query uses one of the developer's phrases,
 * add what it refers to; when the query uses the technical terms, add the
 * developer's phrase — so an entry written in either vocabulary is found.
 * @returns {{ extra: string[], used: {phrase: string, terms: string}[] }}
 */
export function expandQuery(queryTokens, lexicon) {
  const extra = new Set();
  const used = [];
  if (!queryTokens.length) return { extra: [], used };
  for (const lx of lexicon) {
    const fromPhrase = coversAll(queryTokens, lx.phraseTokens);
    // terms → phrase only on a real overlap (2 term tokens, or all when fewer),
    // so one generic word ("bug") doesn't drag every lexicon entry in.
    const hits = lx.termTokens.filter(t => queryTokens.some(q => tokensMatch(q, t))).length;
    const fromTerms = hits >= Math.min(2, lx.termTokens.length);
    if (!fromPhrase && !fromTerms) continue;
    used.push({ phrase: lx.phrase, terms: lx.terms });
    for (const t of fromPhrase ? lx.termTokens : lx.phraseTokens) {
      if (!queryTokens.includes(t)) extra.add(t);
    }
  }
  return { extra: [...extra], used };
}

/** Parsed lexicon for a project (empty when there's none). */
export function readLexicon(cwd) {
  return readProfileEntries(cwd).filter(e => profileKind(e) === "lexicon").map(parseLexicon).filter(Boolean);
}

/**
 * The short "how this developer works" block for resume / SessionStart.
 * @returns {{ workflow: object[], intent: object[], lexicon: object[], total: number }}
 */
export function buildProfile(cwd, { maxPerKind = 5 } = {}) {
  const entries = readProfileEntries(cwd);
  const by = (k) => entries.filter(e => profileKind(e) === k);
  return {
    workflow: by("workflow").slice(0, maxPerKind),
    intent:   by("intent").slice(0, maxPerKind),
    lexicon:  by("lexicon").slice(0, maxPerKind),
    total:    entries.length,
  };
}
