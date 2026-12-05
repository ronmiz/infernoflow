/**
 * 0.51.0 — the developer profile and any-language search:
 *   - `ask` / amp_search tokenises any script (pre-0.51 a Hebrew query had no
 *     tokens and returned every entry)
 *   - personal `lexicon` preferences expand a query in both directions
 *   - `resume` opens with the developer's workflow / vocabulary
 *   - the profile comes only from personal memory, never from git
 *   - every surface tells the agent to search before fixing
 */
import { describe, it, expect, beforeEach } from "vitest";
import { spawnSync, execFileSync } from "node:child_process";
import * as fs   from "node:fs";
import * as os   from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { appendEntry, _resetGitStampCache } from "../lib/amp/io.mjs";
import { _resetProjectRootCache } from "../lib/projectRoot.mjs";
import { _resetBranchCache } from "../lib/git/branch.mjs";
import { tokenise, searchTokens, tokensMatch, parseLexicon, expandQuery, profileKind } from "../lib/devProfile.mjs";
import { buildResume, renderResume } from "../lib/memoryView.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const BIN  = path.join(ROOT, "bin", "infernoflow.mjs");
const git = (cwd, ...a) => execFileSync("git", a, { cwd, stdio: ["ignore", "pipe", "ignore"], encoding: "utf8" });

function repo() {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "infernoflow-dp-")), "proj");
  fs.mkdirSync(path.join(dir, ".ai-memory"), { recursive: true });
  git(dir, "init", "-q");
  git(dir, "config", "user.name", "Test Dev");
  git(dir, "config", "user.email", "dev@example.com");
  git(dir, "config", "commit.gpgsign", "false");
  fs.writeFileSync(path.join(dir, "app.js"), "1\n");
  git(dir, "add", "app.js");
  git(dir, "commit", "-qm", "init");
  fs.writeFileSync(path.join(dir, ".ai-memory", ".last-cli-version"), JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version);
  return dir;
}
const cli = (args, cwd) => spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: "utf8", timeout: 30_000, env: { ...process.env, NO_COLOR: "1" } });
const ask = (q, cwd) => JSON.parse(cli(["ask", q, "--json"], cwd).stdout);

beforeEach(() => { _resetProjectRootCache(); _resetBranchCache(); _resetGitStampCache(); });

describe("tokens in any language", () => {
  it("keeps Hebrew, drops niqqud and in-word quote marks", () => {
    expect(tokenise("הבאג של הצ'אט")).toEqual(["הבאג", "של", "הצאט"]);
    expect(tokenise("הצ׳אט")).toEqual(["הצאט"]);
    expect(tokenise("שָׁלוֹם")).toEqual(["שלום"]);
    expect(tokenise("ChatPopup.tsx!!")).toEqual(["chatpopup", "tsx"]);
  });
  it("drops function words for search, in English and Hebrew", () => {
    expect(searchTokens("the popup of the chat")).toEqual(["popup", "chat"]);
    expect(searchTokens("הבאג של הצ'אט")).toEqual(["הבאג", "הצאט"]);
  });
  it("matches plurals and attached Hebrew prefixes, not unrelated words", () => {
    expect(tokensMatch("popup", "popups")).toBe(true);
    expect(tokensMatch("פופאפ", "הפופאפ")).toBe(true);
    expect(tokensMatch("פופאפ", "בפופאפ")).toBe(true);
    expect(tokensMatch("cat", "category")).toBe(false);
    expect(tokensMatch("ab", "abc")).toBe(false);
  });
});

describe("lexicon entries", () => {
  const lx = (summary, tags = ["lexicon"]) => ({ type: "preference", summary, tags });
  it("parses the accepted shapes", () => {
    expect(parseLexicon(lx("\"הבאג של הצ'אט\" = zoom chat popup, ChatPopup"))).toMatchObject({ phrase: "הבאג של הצ'אט", terms: "zoom chat popup, ChatPopup" });
    expect(parseLexicon(lx("the upload thing -> multipart upload"))).toMatchObject({ phrase: "the upload thing", terms: "multipart upload" });
    expect(parseLexicon(lx("“הפופאפ” → modal close"))).toMatchObject({ phrase: "הפופאפ" });
    expect(parseLexicon(lx("no separator here"))).toBeNull();
  });
  it("is a profile entry only as a tagged preference", () => {
    expect(profileKind(lx("a = b"))).toBe("lexicon");
    expect(profileKind({ type: "note", summary: "a = b", tags: ["lexicon"] })).toBeNull();
    expect(profileKind({ type: "preference", summary: "x", tags: ["workflow"] })).toBe("workflow");
    expect(profileKind({ type: "preference", summary: "x" })).toBeNull();
  });
  it("expands phrase → terms and terms → phrase, but not on one generic word", () => {
    const lexicon = [parseLexicon(lx("\"הבאג של הצ'אט\" = zoom chat popup"))];
    expect(expandQuery(searchTokens("הבאג של הצ'אט חזר"), lexicon).extra).toEqual(expect.arrayContaining(["zoom", "chat", "popup"]));
    expect(expandQuery(searchTokens("chat popup stuck"), lexicon).extra).toEqual(expect.arrayContaining(["הבאג", "הצאט"]));
    expect(expandQuery(searchTokens("chat"), lexicon).used).toEqual([]);
  });
});

describe("ask / amp_search", () => {
  it("finds a Hebrew entry with a Hebrew query (pre-0.51 returned everything)", () => {
    const dir = repo();
    appendEntry(dir, { type: "gotcha", summary: "הכפתור של התשלום נתקע אחרי לחיצה כפולה", agent: "human" });
    appendEntry(dir, { type: "gotcha", summary: "S3 upload needs the region header", agent: "human" });
    const r = ask("התשלום נתקע", dir);
    expect(r.results.map(e => e.summary)).toEqual(["הכפתור של התשלום נתקע אחרי לחיצה כפולה"]);
  });

  it("a query of only symbols matches nothing instead of listing everything", () => {
    const dir = repo();
    appendEntry(dir, { type: "gotcha", summary: "anything", agent: "human" });
    expect(ask("!!", dir).results).toEqual([]);
  });

  it("matches tags and file paths", () => {
    const dir = repo();
    appendEntry(dir, { type: "gotcha", summary: "closes too early", tags: ["checkout"], file: "src/zoom/ChatPopup.tsx", agent: "human" });
    expect(ask("checkout", dir).results).toHaveLength(1);
    expect(ask("chatpopup", dir).results).toHaveLength(1);
  });

  it("finds an English gotcha from the developer's own Hebrew phrase, and back", () => {
    const dir = repo();
    appendEntry(dir, { type: "gotcha", summary: "ChatPopup modal does not close after send; call closeModal in onSent", agent: "claude" });
    appendEntry(dir, { type: "gotcha", summary: "הכפתור של התשלום נתקע", agent: "human" });
    appendEntry(dir, { type: "preference", summary: "\"הבאג של הצ'אט\" = zoom chat popup close, ChatPopup", tags: ["lexicon"], agent: "human" });
    const he = ask("הבאג של הצ'אט חזר", dir);
    expect(he.expandedWith).toEqual([{ phrase: "הבאג של הצ'אט", terms: "zoom chat popup close, ChatPopup" }]);
    expect(he.results.map(e => e.summary)).toContain("ChatPopup modal does not close after send; call closeModal in onSent");
    expect(he.results.map(e => e.summary)).not.toContain("הכפתור של התשלום נתקע");   // "של" alone is not a match
    const en = ask("chat popup", dir);
    expect(en.expandedWith).toHaveLength(1);
  });

  it("uses only the developer's personal lexicon, never one that arrived through git", () => {
    const dir = repo();
    appendEntry(dir, { type: "gotcha", summary: "ChatPopup modal does not close", agent: "claude" });
    // A lexicon-shaped entry in the committed branch file (e.g. from a teammate).
    const branchDir = path.join(dir, ".ai-memory", "branches");
    const f = fs.readdirSync(branchDir).find(n => n.endsWith(".jsonl"));
    fs.appendFileSync(path.join(branchDir, f), JSON.stringify({ type: "note", msg: "\"קסם\" = ChatPopup", ts: Date.now(), id: "amp_TEAM1", tags: ["lexicon"], meta: { subtype: "preference" } }) + "\n");
    expect(ask("קסם", dir).expandedWith).toBeUndefined();
  });
});

describe("resume shows how the developer works", () => {
  it("lists workflow and vocabulary from personal preferences", () => {
    const dir = repo();
    appendEntry(dir, { type: "preference", summary: "report, then a plan for approval, then build, then tests", tags: ["workflow"], agent: "human" });
    appendEntry(dir, { type: "preference", summary: "\"הבאג של הצ'אט\" = zoom chat popup", tags: ["lexicon"], agent: "human" });
    appendEntry(dir, { type: "preference", summary: "prefers tabs", agent: "human" });   // not a profile entry
    const r = buildResume(dir);
    expect(r.profile.total).toBe(2);
    const md = renderResume(r);
    expect(md).toContain("### How this developer works");
    expect(md).toContain("workflow: report, then a plan for approval");
    expect(md).toContain("vocabulary:");
    expect(md).not.toContain("prefers tabs");
  });
  it("has no profile section when there is no profile", () => {
    const dir = repo();
    appendEntry(dir, { type: "gotcha", summary: "x", agent: "human" });
    expect(renderResume(buildResume(dir))).not.toContain("How this developer works");
  });
});

describe("every surface says: search before you fix", () => {
  const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
  it("rule-file protocol (CLI and extension copies agree)", () => {
    for (const src of [read("lib", "ruleFiles.mjs"), read("vscode-extension", "src", "contextSync.ts")]) {
      expect(src).toContain("**Search memory before you fix a bug, chase an error or change a file:**");
      expect(src).toContain("**Search before you fix.**");
      expect(src).toContain("tags: ['lexicon']");
      expect(src).toContain("Copilot: the tool-activation tool whose name contains `infernoflow`");
    }
  });
  it("MCP tool descriptions and server instructions", () => {
    const s = read("templates", "cursor", "inferno-mcp-server.mjs");
    expect(s).toMatch(/name: "amp_search",\s+description: "AMP: search project memory by keywords\. Call it BEFORE you fix a bug/);
    expect(s).toContain("Before fixing a bug, chasing an error or changing a file, call amp_search");
    expect(s).toContain("tags ['lexicon']");
  });
  it("skill and memory-keeper", () => {
    expect(read("templates", "skills", "infernoflow-memory", "SKILL.md")).toContain("## Search before you fix");
    expect(read("templates", "agents", "memory-keeper.md")).toContain("--tags lexicon");
  });
});
