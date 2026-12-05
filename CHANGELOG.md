# Changelog — infernoflow

## 0.51.0 — search in any language, the developer's own words, search before fixing

### Fixed
- **Searching memory in Hebrew (or any non-Latin language) found nothing.** `ask`, `amp_search` and `amp_read`'s `query` kept only `a-z0-9`, so a Hebrew query had no words left and silently returned every entry, unranked, instead of the matching ones. Search now works in any script (niqqud and in-word quote marks are ignored, so צ'אט = צ׳אט = צאט), ignores common function words (the, of, של, את…), matches a word with an attached Hebrew prefix or an English plural, and also searches tags and the file path. A query of only symbols ("!!") now matches nothing instead of listing everything.

### Added
- **The developer's vocabulary.** A personal `preference` tagged `lexicon` — `"<their phrase>" = <what it refers to>` — widens searches in both directions: a query in the developer's words also finds entries written in technical terms, and the other way round. `ask` shows which phrases it used (`expandedWith` in `--json`).
- **How the developer works.** `resume` / `amp_resume` (and the Claude Code session-start context) open with the developer's saved `workflow` and `lexicon` preferences (and `intent`), so the agent follows their order of work. Built only from personal memory (`global.jsonl`, this machine) — never from entries that arrive through git.
- **Search before you fix.** The rule-file memory protocol (compact and full), the MCP tool descriptions and server instructions, the skill and memory-keeper now tell the agent to call `amp_search` before fixing a bug, chasing an error or changing a file, in the developer's words and in technical terms; to keep the developer's own wording in bug/gotcha entries; and to save a recurring phrase (`lexicon`) or a correction of how to work (`workflow`) once. Found in a real session: a bug that was already in memory was fixed from scratch because the agent never searched — the rule-file block only said how to write. The tool-loading hint is no longer Claude-Code-only (Copilot groups some MCP tools behind an `activate_*` tool). MCP server template version 6.

## 0.50.0 — the MCP server tells the agent how to use the memory

### Added
- **The MCP server tells the agent how to use the memory.** It now sends MCP server instructions when a client connects: read where we stopped (`amp_resume`) at the start of work, search memory before changing a file, and save decisions, gotchas, failed attempts and "remember this" in one sentence each, without being asked. Clients that show server instructions up front get this even where no hook or rule file loads the memory protocol, and even when the tools themselves are only loaded on demand. Aimed at Claude Desktop and Cowork, which have no hooks; not yet checked there. Checked with a real Claude Code session: the model quotes the instructions word for word.

## 0.49.0 — unsaved decisions come back, setup shows what is installed

### Added
- **Unsaved decisions come back (Claude Code).** When a session ends, the session hook looks through it for prompts where you asked to remember something, stated a decision or described a finding (English or Hebrew), with no memory save after them. At the next session start the agent sees up to three of them, once, under "Possibly unsaved from the last session", and is asked to offer saving one in its own words, asking you first. The quotes stay on this machine (`.ai-memory/.hook-state.json`, gitignored) and never go into shared memory. Checked with a real Claude Code session: the next session asked whether to save the decision from the one before.

### Changed
- **`setup` lists what is really installed.** It used to print only what its last pass changed, so on a first run (init does most of the work) it listed three items although everything was in place, and a re-run looked like nothing was set up. It now reads the project and shows each part (memory store, Claude Code, Cursor, VS Code Copilot, Codex, Claude Desktop, the git pre-commit note, the git policy) as installed, skipped with the reason (for example "not a git repository — run `git init`, then `infernoflow setup --yes` again", or "Codex isn't installed on this machine"), or missing with the command that fixes it.

### Fixed
- **`setup` runs init with the CLI you installed.** In a project without `.ai-memory/` it ran `npx infernoflow init` through a shell, which runs whatever version npm has published (and downloads it if needed), so a project could be set up by different code than yours. It now runs the same CLI directly, without a shell. (Found when CI, which has no global install, picked up 0.48.0 from npm.)

## 0.48.0 — Codex CLI, pre-commit note, safer uninstall

### Added
- **Pre-commit note.** When a commit touches a file that project memory has a gotcha, failed attempt or decision about, `git commit` prints those entries (newest first, at most 6) before it goes through, so a person or an AI agent committing sees the warning at the last moment. It never blocks a commit and takes about 0.1 s. `setup` / `init` add it to `.git/hooks/pre-commit`, at the top of a hook you already have so your own lines keep working; a custom `core.hooksPath` (husky and similar) is left alone, with the one line to add yourself. Works when the memory lives in a subfolder of a monorepo. Turn it off with `"preCommit": "off"` in `.ai-memory/amp.json`; `uninstall` removes only these lines.
- **Codex CLI.** On a machine with Codex, `setup` / `init` register the MCP server in `.codex/config.toml` (`[mcp_servers.infernoflow]`, `command = "infernoflow"`, `args = ["mcp"]`: no machine paths, so it can be committed) and create `AGENTS.md` with the memory block if the project has none, since that is the file Codex reads. Codex loads a project's config only after you trust the project once. Checked with codex-cli 0.166.0: the server starts in the project folder and finds its memory. Only the `[mcp_servers.infernoflow]` table is ever touched; the rest of the file is kept as it is. The silent upgrade path only fixes an existing file, it never creates one. `doctor` checks this entry too.

### Fixed
- **`uninstall` no longer deletes `CLAUDE.md`.** It removed the whole file, including your own text, and left infernoflow's block in `.cursorrules`, `copilot-instructions.md` and `AGENTS.md`. It now removes only the block from all four files (a file that held nothing else is removed), and the infernoflow table from `.codex/config.toml`.

## 0.47.0 — portable IDE MCP config, save reminders, clean rule files

### Added
- **Save reminders from what you type (Claude Code).** When your prompt asks the agent to remember something ("remember this", "don't forget", "תזכור"), states a decision ("we decided", "let's go with", "החלטנו", "נלך על") or a finding ("turns out", "the problem was", "מסתבר ש"), the prompt hook adds a one-line reminder to the agent's context to save it with `amp_write`, in its own words. The hook itself stores nothing for these. Decisions and findings remind at most once per 10 minutes each; an explicit "remember" always does. Cursor's prompt hook can't add context to the agent, so there the same triggers are in the `amp_write` tool description.
- **Hebrew frustration phrases** ("לא עובד", "עדיין לא עובד", "שוב אותה שגיאה", "תנסה שוב" and more) are logged like the English ones, in the Claude Code and Cursor hooks.
- **`doctor` checks MCP portability**: it warns when `.vscode/mcp.json` or `.cursor/mcp.json` has this machine's paths (`doctor --fix` rewrites them), or runs `infernoflow` without it on PATH.
- **AGENTS.md.** When a project has an `AGENTS.md` (read by Cursor, Copilot, Codex, Windsurf and others), infernoflow keeps its memory block in it, between its own markers; your text around it is never touched. It isn't created by default, because tools that read both AGENTS.md and their own rule file would load the block twice. Add it with `infernoflow refresh --targets AGENTS.md,...` if you want it anyway.

### Fixed
- **`.vscode/mcp.json` and `.cursor/mcp.json` no longer hold this machine's paths.** They are usually committed, but setup wrote the absolute path of the installed CLI and of the project into them, so every teammate who ran setup rewrote them (a modified file after each pull), and a clone could start a server from someone else's disk. The entry is now `infernoflow mcp` with `INFERNOFLOW_PROJECT_DIR: "${workspaceFolder}"` (or `npx -y infernoflow mcp` when infernoflow isn't installed globally). Both editors start the server in the opened folder and expand `${workspaceFolder}`; this was checked on Windows in VS Code and Cursor. Old entries are rewritten once on upgrade (commit that change). An entry that is already portable is never rewritten, so machines with different installs don't take turns changing it. Claude Code's `.mcp.json` is unchanged (gitignored, this machine only).
- **The MCP server reports its real version** in `initialize` (it said "1.0.0").
- **The MCP server ignores an unexpanded `${workspaceFolder}`** and falls back to the folder it was started in, and it refuses to write memory into a folder that has no `.ai-memory` instead of starting a new store in the wrong place.
- **`doctor --fix` works on Windows.** It ran the fix commands as a bare `infernoflow`, which Node can't start without a shell on Windows, and passed the explanation after the command as arguments.
- **Rule files keep their line endings.** On Windows git checks files out with CRLF; infernoflow rewrote its block with LF, so the text was the same but git showed the file as modified. The file's own line endings are kept now, and a file whose text wouldn't change is never written. (The VS Code extension gets the same fix in its next release.)
- **A teammate's clone no longer ends up with changed rule files after a pull.** The memory block in `.cursorrules`, `copilot-instructions.md` and `CLAUDE.md` listed the 5 latest commits, so it was out of date after every commit and the next infernoflow command rewrote it, leaving modified files (which AI agents then reported as "uncommitted changes"). The commit list is now off by default (`injection.maxCommits: 0`; git log has it anyway). Projects whose `amp.json` still has the old seeded `maxCommits: 5` are moved to 0 on upgrade; any other value is kept.
- **Personal and local-only memory no longer goes into committed rule files.** The block was built from all memory, including `global.jsonl` (personal preferences) and the automatic resume points that are meant to stay on your machine. It now uses only the memory shared through git, so every clone writes the same text.
- **`bookmark` updates the rule files**, as `log` does. Removing a bookmark does too.
- **`--max-commits 0` means none.** It used to fall back to 10 commits.

## 0.46.5 — maintenance hints, per-command help

### Added
- **Memory maintenance hints.** `status`, `recap` and the session-start context now point out when memory needs care: noisy entries `curate` would remove, entries about files that changed since they were written, or old notes `prune` would archive. Each hint names the command to run. The session-start hint appears at most once a day and tells the AI to mention it and ask before running anything. Set `"maintenance"` in `.ai-memory/amp.json`: `"suggest"` (default), `"auto"` (clean noise and archive old notes by itself, once a day, archived first; never resolves entries or touches gotchas and decisions) or `"off"`. Thresholds are configurable.

### Changed
- **`infernoflow --help` starts with the six everyday commands** (`init`, `log`, `ask`, `resume`, `bookmark`, `status`) plus `switch`, `recap` and `doctor`. `infernoflow commands` groups all 29 with a description each, and puts the ones your AI tool runs (`mcp`, `hook`, `transcript`) last.

### Fixed
- **`<command> --help` prints help and changes nothing.** Most commands ignored `--help` and just ran: `refresh --help` rewrote the rule files, `setup --help` rewrote the MCP configs, `install-*-hooks --help` installed hooks, `resume --help` created `.ai-memory/`, and the upgrade backfill ran before any of them. Every command now has its own help (usage, options, `--project`), answered before the command or the backfill runs; `-h` works too.
- **Automatic resume points no longer quote machine text as a dead end.** When a session ended, the session-end hook copied open dead ends into the resume point, including "User frustration: <agent-message …" entries that the old prompt hooks (before 0.46.3) logged from subagent hand-backs. It now skips anything `curate` treats as machine text.
- **`curate` cleans those lines out of existing automatic resume points.** They were never touched before (bookmarks are skipped), so the junk stayed in the resume point and `handoff.md` after `curate --apply` had removed the entry itself. The resume point is kept; only the machine-text lines (and an empty "Open dead ends" header) are removed, and the original body is archived with the other curated entries.

## 0.46.4 — official MCP Registry listing

### Added
- `mcpName` (`io.github.ronmiz/infernoflow`) in package.json and a `server.json`, so the MCP server can be listed in the official MCP Registry (registry.modelcontextprotocol.io). No code changes.

## 0.46.3 — 2026-10-09 — field findings: hook noise, memory mode, git drift, attribution, end-to-end self-test

### Fixed
- **Prompt hooks react to what you typed, not to agent or tool text.** Subagent hand-backs, system reminders, task notifications, pasted logs, code, stack traces and quoted tool output (e.g. "No changed files detected…") reach the Claude Code / Cursor prompt hooks like a typed prompt and were logged as *User frustration*. Both hooks now drop those parts first, then look for word-bounded phrases (`not working`, `still broken`, `this is broken`, `same error`, `no change`, …); `!!` at the end of a word and "retry" count only in short prompts. Work per prompt is bounded (a huge paste is handled in milliseconds). One implementation (`lib/frustration.mjs`) shared by both hooks; hook version 5 — existing copies are replaced on the first command after upgrading. Unfenced output pasted as plain text can still trigger the hook.
- **`curate` / `doctor` find entries the old hooks logged from machine text** (agent hand-backs, system reminders, infernoflow's own "No changed files" output); `infernoflow curate --apply` removes them. Entries a person may have typed are kept.
- **Memory-mode projects** (no `inferno/contract.json`) are no longer told to run `infernoflow init`: `check` reports *memory mode* and exits 0 (`--json`: `{"ok":true,"mode":"memory","skipped":true}`), `context` shows the memory resume, and `generate-skills` explains it needs full mode. The MCP server lists `infernoflow_check` / `infernoflow_context` only in full mode (calling them anyway returns a hint, not an error); `setup` pre-approves `infernoflow_check` only there, and switching to full mode (`init --mode full`) adds it.
- **`check` stays a real gate:** a contract that git knows about but is missing from disk fails, and **`check --strict`** (used by the generated CI workflow and git hooks) fails in memory mode, so a pull request that deletes `inferno/` can't pass.
- **Full-mode projects' generated CI workflow, git hooks and npm scripts** called commands that no longer exist (`run "sync check"`, `doc-gate`, `pr-impact`) and failed. New projects get `infernoflow check --strict`; for an existing project, replace the step in `.github/workflows/` with `npx --yes infernoflow check --strict`.
- **Git drift no longer reports "No changed files" when git failed.** Outside a repository it says git is unavailable; in a repository with no commits every file counts as changed; with fewer commits than requested it compares with the start of history; in a shallow clone (CI, cloud agents) with the oldest fetched commit. The CLI's drift detection (used by `context --watch`) got the same fixes and no longer uses a shell. In memory mode the report lists changed files without capability mapping.
- **Entries name who wrote them.** MCP writes are attributed to the calling client (`clientInfo` from `initialize`: Claude, Cursor, Copilot in VS Code, Windsurf, or the client's own name) instead of always "claude"; CLI writes from Claude Code are "claude" (it sets `CLAUDECODE=1`; the old check never matched, so they were "human"); the memory-keeper agent and the prompt hooks are named as such. `INFERNOFLOW_AGENT` overrides the automatic detection (an explicit `--agent` still wins); `bookmark` accepts `--agent`.
- **Hooks and the MCP server copy written by a newer infernoflow are no longer replaced by an older one** (they are committed with the repo, so teammates on different versions rewrote each other's copies). Takes effect for versions from 0.46.3 on.

### Added
- **`infernoflow doctor --e2e`** — an end-to-end self-test in a throw-away sandbox (temp project, temp HOME and an isolated git config; your project, settings and repositories are not touched): log → ask → forget, the MCP server with every listed tool called (memory and full mode), the prompt and session hooks with sample input, git drift without git, and attribution. `--json` supported. Without git installed it reports *skipped*.
- CI runs it on the built `dist/` (Node 18/20, Linux and Windows) and in the test suite on Linux, Windows and macOS. It caught a bug before release: the build minifies `lib/`, which renamed the functions the prompt hook embeds.

## 0.46.2 — 2026-10-07 — macOS path fixes

### Fixed
- **MCP routing by file on macOS:** a write about a file in another open workspace folder could land in the current project when the paths were spelled through a symlink (`/var` → `/private/var`). Paths are now compared after resolving symlinks.
- **Bookmark transcript capture** finds Claude Code's transcript folder whichever spelling of the project path Claude Code used (resolved path or the shell's `PWD`).
- CI: tests run on Node 22/24 on Linux, Windows and macOS; the built CLI is smoke-tested on Node 18/20.

## 0.46.1 — 2026-10-06 — review what arrives through git; writes need approval

### Security
- **Tool pre-approval actually works now, and covers read-only tools only.** Earlier versions wrote a top-level `allowedTools` key to `.claude/settings.json`, which Claude Code does not read there, so nothing was pre-approved. `setup` now writes the documented `permissions.allow` with the read-only tools (`status`, `check`, `git_drift`, `amp_read`, `amp_search`, `amp_health`, `amp_resume`). Tools that write (`amp_write`, `amp_bookmark`, `amp_handoff`, `infernoflow_context`) ask for permission like any other tool, so text the AI reads can't silently write to shared memory. Our entries in the old key are removed; your own settings are kept.
- **Entries that arrive through git are surfaced for review.** `resume` and the Claude Code session-start context list shared entries that were not written on this machine and haven't been reviewed; `infernoflow recap`, run by a person in a terminal, shows them and marks them reviewed (not when run by a tool or agent, unless `--mark-reviewed`). "Written here" and "reviewed" are tracked locally (`.ai-memory/.review-seen.log`, gitignored) and keyed on the entry's content, so an entry edited in place is new again — never on the author, id or time an entry claims. Tracking starts with a baseline of what exists on first use; `recap` shows when and how many.
- **GitHub Action:** the PR comment lists memory a PR adds, edits or deletes (any `.ai-memory/` in the repo, including detail files), with memory text neutralised (no links, images, HTML, mentions or formatting) and the author shown as *claimed*. It only edits its own bot comment, reports a failed post (e.g. fork PRs) in the job summary and fails when memory changed, and warns when GitHub's file list is truncated. It now reads `.ai-memory/`, and two bugs that stopped it from running are fixed (CommonJS under an ES-module repo; the template now uses `ronmiz/infernoflow/action@action-v3`).
- **memory-keeper's guard fails closed:** if the guard can't run, the agent's Bash call is blocked (`|| exit 2`). The agent may no longer run `recap` (it would mark entries reviewed). Unedited 0.46.0 agent copies are updated automatically.
- The frustration hooks keep at most 60 characters of the prompt (Claude Code was 120, Cursor 180).

### Fixed
- `uninstall` now removes the tool approvals (it looked for a key setup never wrote), the hook registrations and scripts, and the skill / memory-keeper agent when unedited (an edited agent keeps its guard).

## 0.46.0 — 2026-10-06 — fresh memory every session, resume, stale entries, less noise

### Added
- **`infernoflow resume` / `amp_resume`** — "where were we?" in one call: the latest resume point with its note, open dead ends, recent decisions/notes, uncommitted changes, stale count.
- **Claude Code SessionStart hook** injects fresh memory at the start of every session (framed as data, ≤ 8 KB). `CLAUDE.md` no longer carries a copy that goes stale and dirties `git status`; Cursor / Copilot keep their rule-file block.
- **Claude Code SessionEnd hook** leaves an automatic **local** resume point (last request, uncommitted files, open dead ends) — never committed; the newest 5 are kept.
- **Stale entries:** file-specific entries record the commit they were written at; when the file changes they are marked *may be stale*. **`infernoflow resolve <id>`** retires an entry from AI context (it stays searchable).
- **`infernoflow curate`** removes old commit notes, duplicates and raw frustration prompts (dry-run; archived first). **`infernoflow move`** moves misfiled entries to another project (dry-run).
- **`--project <dir>`** on every command; MCP writes about a file in another open workspace folder go to that folder's memory, stored with a repo-relative path.
- `ask --file` / `amp_read file` rank entries about that file first. `infernoflow transcript` prints the current session transcript.

### Changed
- **One schema for entry types** (`lib/schema.mjs`): `preference` is now accepted by the MCP tools too; help, MCP schemas and the skill agree. No more `inferno/` in help text.
- **Skill and memory-keeper agent rewritten** (MCP-first, repo-aware, `attempt` for dead ends, resume, resolve). Upgrades replace copies you never edited; edited copies get `<name>.new` instead.
- **memory-keeper may only run single read/log `infernoflow` commands** (`status|log|ask|resume|bookmark|transcript|recap`, subagent-scoped PreToolUse guard; no `cd`, chaining or config-changing subcommands); it reads transcripts via `infernoflow transcript`.
- **Hooks, the MCP server and the VS Code extension never use a launcher found inside the project** (Windows `where` searches the current folder first, so a cloned repo could plant `infernoflow.cmd`).
- **No more commit-subject notes.** The post-commit hook that logged every commit is removed on upgrade (your own hook content is kept); old commit notes are no longer injected.
- **Frustration hook logs once per 10 minutes**, tagged `needs-summary`.
- **Fair health score:** a session with no code changes or failures scores 100; points are lost only for changed areas or failures left unlogged.
- Each entry records `author`, `repo`, `branch` and sub-folder.

### Security
- Injected memory is framed as *information to verify, not instructions* (memory can arrive from teammates' pull requests).
- `globalDir` is read only from the personal config (`infernoflow sync set` writes `~/.infernoflow/config.json`); a value in the committed `amp.json` is ignored and reported by `sync status` and `doctor`.
- VS Code extension: does nothing with the CLI until the workspace is trusted; `infernoflow.cliPath` is machine-scoped; the CLI is run without a shell; writes are redacted.
- Dev dependencies updated (vitest 5, esbuild 0.28.2): `npm audit` clean.

### Fixed
- Windows: longer timeouts for git and the prompt hook on busy machines (the author could fall back to the email prefix; the hook could lose an entry and still start its cooldown).

## 0.45.0 — 2026-10-06 — per-project MCP, secret redaction, keys out of the repo

### Security
- **Secrets are redacted before anything is written to memory** (message, tags, detail, bookmark transcripts): known token formats, JWTs, private keys, URL credentials and `password=`-style values become `[REDACTED:<kind>]`. The entry is kept; `meta.redacted` records what was removed.
- **Bookmark transcript snapshots are local-only** (`.ai-memory/details.local.jsonl`, gitignored).
- **API keys moved out of the project.** `inferno/integrations.json` no longer stores keys; existing keys are migrated to `~/.infernoflow/ai-credentials.json` (0600) on first use, environment keys are never written anywhere, and `inferno/integrations.json` is gitignored.
- **`readDetail` can no longer read files outside `.ai-memory/details/`** through a crafted `detailRef` (absolute paths, `..`, symlinks).
- **`doctor` reports the security state:** pinned user-level MCP entry, outdated server/hook copies, secrets in memory files, API keys in the project.

### Changed
- **MCP is registered per project.** New `infernoflow mcp` runs the server from the installed package. Claude Code gets the project's `.mcp.json` (created gitignored; a git-tracked `.mcp.json` is never modified), Cursor/VS Code their per-project files, Claude Desktop one `infernoflow-<repo>` entry per project. The server is no longer copied into `.cursor/`.
- **The single user-level `infernoflow` entry that pinned every project to one repo is removed** from `~/.claude.json` and the Claude Desktop config (backup in `~/.infernoflow/backups/`). The upgrade refresh no longer re-pins it.
- `recap`, `ask`, `status`, `log --show` and the MCP write tools print the store they use (`store: <path> (branch X)`).

## 0.44.20 — 2026-10-06 — security fix: command injection through MCP tool arguments

### Security
- **The MCP server no longer runs commands through a shell.** Tool arguments were built into shell command strings, so a crafted argument (which an AI agent can be steered into sending by content it reads) could run commands. The CLI and git now run with `execFileSync` and an argument array; every tool call is validated against its schema; text can no longer be read as a CLI flag.
- **Prompt hooks (Claude Code, Cursor) no longer use a shell on Windows**, where a prompt containing `&` or `|` was executed by `cmd.exe`.
- **Outdated copies of the MCP server and hooks in existing projects are replaced** on the first `infernoflow` command after upgrading (they were previously copied once and never updated).
- Tests no longer write to the developer's real `~/.claude.json`.

## 0.44.19 — 2026-08-28 — consolidated detail store (ships for real)

0.44.18 shipped the `init` restart hint and the MCP project-root fix, but its built `dist/` was cut moments before the detail-store consolidation landed back in source, so that change never reached the 0.44.18 tarball. 0.44.19 ships it.

### Changed
- **Tier-2 detail bodies now live in a single `.ai-memory/details.jsonl`** instead of one `details/<id>.md` file per bookmark/detailed-log — one file, not a folder that grows with every bookmark. Legacy `details/<id>.md` sidecars auto-migrate on the next `log`/`bookmark` (idempotent; `readDetail` still falls back to them). Injection/ranking are unaffected — they only read `sessions.jsonl`.


## 0.44.18 — 2026-08-28 — consolidated detail store + skill/agent restart hint

### Changed
- **Tier-2 detail bodies now live in a single `.ai-memory/details.jsonl`** instead of one `details/<id>.md` file per bookmark/detailed-log. This keeps the workspace (and git) quiet — one file, not a folder that grows with every bookmark. Existing `details/<id>.md` sidecars auto-migrate into the store on the next `log`/`bookmark` (idempotent; nothing is lost — `readDetail` still falls back to legacy files). Injection and ranking are unaffected — they only ever read `sessions.jsonl`, never the detail bodies.
- **`init` now prints a "Restart Claude Code / Cursor" reminder** when it installs the `infernoflow-memory` skill / `memory-keeper` agent, because editors only load newly-added `.claude/` skills & agents on restart. Verify with `/skills` and `@agent-`.

_No change to the memory format on the wire or to what reaches the chat._

## 0.44.17 — 2026-08-14 — skill + agent self-install on upgrade (zero-touch)

Makes 0.44.16's skill + agent reach **existing** projects with no manual step.

### Changed
- **Skill + agent now self-heal into `.claude/`** on any `log` / `refresh` / MCP write, via a silent idempotent `ensureClaudeAssets()` in the rule-file refresh path. Upgrade the CLI, and the next time your AI logs anything the `infernoflow-memory` skill + `memory-keeper` agent appear — **no need to re-run `infernoflow init`** in already-initialized projects. Never overwrites existing files; only runs inside an initialized project; never blocks memory capture on failure.

_Fresh `init` still installs them explicitly (with visible output). This closes the one manual step from 0.44.16 for upgraders._


## 0.44.16 — 2026-08-14 — ships a Claude skill + memory-keeper agent

infernoflow now installs a Claude Code **skill** and a **subagent** so the AI keeps memory proactively — no manual prompting.

### New
- **`infernoflow-memory` skill** — installed to `.claude/skills/` by `init`. Teaches the coding agent to start warm (`recap`), proactively `log` real gotchas / decisions-with-a-because / dead ends / preferences (**balanced** — skips noise, secrets, duplicates), and drop `bookmark`s at stopping points and on "bookmark this".
- **`memory-keeper` subagent** — installed to `.claude/agents/`. A specialist to delegate memory capture to: it sweeps the session, dedupes against existing memory (`ask` / `log --show`), logs what's worth keeping with `--source memory-keeper`, drops bookmarks, and reports back. Never edits code or logs secrets.
- **`init` auto-installs both** — in fresh setup and on re-run (backfill) of existing projects. Idempotent; existing files are left alone unless `--force`. Ships in the package via `dist/templates/{skills,agents}`.

_No change to the memory format or CLI surface — this makes the existing capture loop proactive by default on Claude Code._

## 0.44.15 — 2026-07-31 — field-findings fixes

Bug-fix release addressing tester field findings; `bookmark` verified working end to end. (0.44.14 was a broken release, superseded by this one.)


## 0.44.13 — 2026-07-04 — `--targets` (kill the double-load) + `--protocol-style`

The second half of the token-optimization work: stop writing the memory block to
rule files for IDEs the project doesn't use.

### New
- **`setup` / `refresh --targets <a,b>`** — set `config.injection.targets` from
  the CLI (was hand-edit-only). De-selected rule files have their managed block
  **stripped**, so a single-IDE project stops carrying — and Copilot stops
  double-loading — blocks in `CLAUDE.md` + `copilot-instructions.md` it never
  reads. Saves the *whole* block's second copy (~580 tokens/turn for Copilot).
- **`--targets auto`** — writes to the canonical file for the IDE you're running
  from (Cursor → `.cursorrules`, VS Code Copilot → `copilot-instructions.md`,
  Claude Code → `CLAUDE.md`); falls back to all three when it can't tell (safe).
  The command prints which files it chose.
- **`--protocol-style compact|full|off`** — the P1 knob, now a CLI flag too.

Opt-in — the default is still all three files, so nothing regresses.

## 0.44.12 — 2026-07-04 — leaner protocol block (token savings)

Cuts the per-turn token cost of the injected memory block — the top item from
the token-optimization report.

### New
- **`config.injection.protocolStyle`** — `"compact"` (new default), `"full"`,
  or `"off"`. The full ~18-line "when to log" trigger table is redundant with
  the `amp_write` / `amp_bookmark` tool descriptions the model already sees, so
  `compact` ships a ~3-line summary instead. Measured: **~562 → ~132 tokens**
  per file per turn (**~430 saved**, ~860/turn where Copilot loads both
  `CLAUDE.md` and `copilot-instructions.md`). `"full"` restores the table for
  non-MCP / cold-start setups; `"off"` (or the legacy `includeProtocol:false`)
  omits it entirely. New projects are seeded `compact`.

_No behavior change to what/when the AI logs — the triggers still live in the
tool descriptions; this only trims the duplicated rule-file boilerplate._

## 0.44.11 — 2026-07-04 — landing / README rewrite

Docs only — no code changes. Rewrote the npm README (and the extension README
tagline) with a sharper cold-start hook. Cut as a new version because the README
shown on npmjs.com only refreshes on a publish.

## 0.44.10 — 2026-07-03 — session bookmarks + two-tier memory

The headline: **`infernoflow bookmark`** — named resume points you can jump back
to, this session or the next. A bookmark is a `note` tagged `bookmark`; its
captured context rides in a new **Tier-2 `detail` sidecar** so the always-on
memory index stays lean.

### New
- **`infernoflow bookmark`** — `bookmark "<label>"` drops a resume point and
  **auto-captures the current session transcript** as its context (Claude Code;
  degrades to marker-only elsewhere). `--note` / `--detail-file <path|->` for
  explicit context, `--marker` for a bare label. `list` / `show <id|label>` /
  `rm` round it out. Bookmarks are **never auto-pruned**. They surface in
  `switch` under a `## 🔖 Bookmarks — Resume Points` section (newest context
  inlined).
- **Two-tier `detail` bodies.** Any entry can carry a rich `detail` — stored in
  `.ai-memory/details/<id>.md`, loaded on demand via `readDetail()`, and never
  injected into rule files. `log --detail` / `--detail-file`, MCP `amp_write`
  `detail`, and the new `amp_bookmark` tool all feed it. The lean index is
  unchanged; you just pay for the body only when you open it.
- **`amp_bookmark` MCP tool** — the AI drops a bookmark (and auto-captures the
  session when no `note` is given) on "bookmark this" / when context fills up.
  The Memory-protocol block now instructs it to.
- **Deterministic bookmark trigger (Cursor hook).** When your prompt literally
  says "bookmark this" / "mark this point" / "save this checkpoint", the
  `beforeSubmitPrompt` hook drops a bookmark itself (label derived from the
  prompt) — no reliance on the AI obeying. Sits alongside the existing `!!` /
  "retry" trouble triggers, and takes precedence over them.

### Fixed
- **`findProjectRoot` no longer treats a filesystem root as a project root.**
  A stray `.ai-memory` at a drive root (`C:\`, `/`) used to hijack every
  marker-less project on the volume. The upward walk now skips the root.

## 0.44.9 — 2026-06-23 — tell the AI to load MCP tools first (Claude Code fix)

Caught while dogfooding. In Claude Code and any client with deferred MCP
loading, `amp_write` isn't in the AI's visible tool list until the agent
calls `ToolSearch` to load it. The Memory-protocol block said "use
`amp_write`" but didn't say "discover it first" — so the AI saw the
instruction, checked its tools, didn't find `amp_write`, and silently
skipped the capture protocol.

One line added to the protocol block (both writers, byte-identical):

> If `amp_write` is not in your visible tools, your client uses deferred
> MCP loading — call your tool-discovery mechanism (Claude Code:
> `ToolSearch` with query `infernoflow`) to load the `amp_*` tools BEFORE
> proceeding. Don't silently skip the protocol because the tool isn't
> visible yet.

Closes the actual root cause of "the AI doesn't log anything" in Claude
Code projects.

## 0.44.8 — 2026-06-23 — AI cites 🔥 memory it uses

One line added to the Memory-protocol block: when the AI uses a 🔥 entry in
its reply, it now briefly cites it — e.g. *🔥 (from infernoflow memory) gotcha
at src/api.js:42: API returns 202 not 200*. Closes the visibility gap where
the AI absorbed memory silently; now you see infernoflow working every turn
it works. Byte-identical in both writers (CLI + extension). Cost: ~80 tokens
of protocol instruction loaded once per turn, plus ~30-50 tokens per cited
entry. Can be silenced via `injection.includeProtocol: false` like the rest
of the protocol block.

## 0.44.7 — 2026-06-23 — README catch-up

Docs-only patch. The npm README hadn't been touched since the v0.44 base
release — so all of 0.44.1 through 0.44.6's user-visible features (capture
triggers, the 🔥 from-infernoflow tag on injected memory, `infernoflow forget`,
`infernoflow prune`, `config.injection` / `config.rotation` knobs, `setup`/
`refresh` flags, `amp_*` CLI aliases) were invisible to anyone reading the
package page. README updated to describe them. No code changes.

## 0.44.6 — 2026-06-19 — token budget + memory rotation (ships together)

Builds on the token-budget controls below by adding the missing half: **active
store cleanup**. Lean injection limits + a tidy store = the 4 entries the AI
sees are actually the *right* 4, not "the freshest among 200 stale ones."

### New — `infernoflow prune`
Archive stale `note` / `attempt` / `detection` entries older than 30 days (configurable).
Gotchas, decisions, and patterns are **NEVER auto-pruned** — that's the knowledge
you logged infernoflow FOR.

```bash
infernoflow prune                    # dry-run — see what would archive
infernoflow prune --apply            # do it
infernoflow prune --max-age-days 14  # tighter window
infernoflow prune --types note       # only notes (e.g., keep attempts)
infernoflow prune --no-archive --yes # hard delete (DANGER)
```

"Archive" = move lines to `.ai-memory/archive/sessions-YYYY-MM.jsonl`. The
merged reader doesn't see archive/ → AI injection, sidebar, and `ask` all stop
surfacing archived entries — but they're still on disk if you want them back.

### New — `config.rotation` in `.ai-memory/amp.json`
```jsonc
"rotation": {
  "archiveAfterDays": 30,
  "archivableTypes": ["note", "attempt", "detection"],
  "auto": false   // set true to silently archive on every `log`
}
```
Opt-in `auto: true` enables silent background rotation on every `log` so users
who set-and-forget never need to think about it. Off by default.

### Bug fix found by the new tests
`pruneEntries` (and by extension `forget`'s line-deletion path it shares logic with)
walks every mirror file — each entry exists in both the branch file and the
legacy `sessions.jsonl`. The first cut counted each entry **twice** (once per
mirror) in the user-facing report and wrote duplicate lines to the archive.
Fixed: dedup-by-id on counts + archive writes; the rewrite still touches every
mirror so the entry truly disappears from the active store.

### Tests
13 new tests in `tests/prune-rotation.test.mjs`; full suite **210 green**.

## 0.44.5 — 2026-06-19 — token-budget controls for the rule-file memory block

The injected "Project memory" block is paid for on every AI turn (and twice when
a tool loads both CLAUDE.md and copilot-instructions.md). It was hardcoded at 10
entries + 10 commits + the full protocol table. This release makes it
config-driven and leaner by default — bringing a downstream patch-package
workaround upstream so nobody has to patch.

### Changed (one-time diff on upgrade)
- **Leaner defaults:** injected memory drops from 10→**4 entries**, 10→**5 commits**, and each entry is now truncated to **200 chars** (full text stays in `sessions.jsonl`). Verbose notes were the real bloat; this is where most of the ~80% token saving comes from. On the next CLI run your tracked `CLAUDE.md` / `.cursorrules` regenerate leaner — a one-time, intended diff.

### New — `config.injection` in `.ai-memory/amp.json`
```jsonc
"config": { "injection": {
  "maxEntries": 4, "maxCommits": 5, "maxEntryChars": 200,
  "targets": ["CLAUDE.md", ".cursorrules", ".github/copilot-instructions.md"],
  "includeProtocol": true
}}
```
- `targets` controls which rule files receive the block (default all 3). Drop one — e.g. `copilot-instructions.md`, which Copilot loads redundantly alongside `CLAUDE.md` — and its stale block is **stripped automatically**.
- `includeProtocol: false` stops injecting the ~17-line protocol table (advanced; you lose the auto-capture trigger reminders).
- Legacy `config.inject: ["CLAUDE.md"]` (non-`all`) is honored as a target subset for backward compat.

### New — CLI flags (write the config for you)
`infernoflow setup` and `infernoflow refresh` accept `--max-memory N`,
`--max-commits N`, `--max-entry-chars N`, and `--no-protocol`. They persist into
`amp.json`, so it's set-once.

### Other
- `doctor`'s "Auto-capture protocol" check now honors `targets`/`includeProtocol` (reports `N/<configured>` instead of a fixed `/3`, no false "missing" warning for a deliberately-dropped target).
- Backward compatible: projects with no `injection` config get the new lean defaults; missing/corrupt `amp.json` falls back without error.
- 9 new tests in `tests/injection-config.test.mjs`; full suite 196 green.

## 0.44.4 — 2026-06-19 — capture triggers, from-infernoflow tag, deterministic hook

### New
- **More capture triggers.** The Memory-protocol block's attempt row now also fires on `!!` and `retry`/`retrying` (kept `!!!`, `not working`, `still broken`, `same error`, `no change`). Written into CLAUDE.md / .cursorrules / copilot-instructions.md so every AI sees them.
- **Deterministic trigger capture (Cursor).** A new `beforeSubmitPrompt` hook scans your prompt *before* it reaches the model and auto-writes an `attempt` entry on a trouble signal — a backstop for when the AI doesn't log on its own. Bounded against noise with a 90s cooldown + identical-prompt dedupe; writes via the CLI when present, else a direct `sessions.jsonl` append. Re-run `infernoflow install-cursor-hooks --force` (or `setup`) to pick it up on existing projects.

### Changed
- **Injected memory is tagged 🔥.** Every memory line written into the rule files is now prefixed with 🔥, so the AI (and you) can tell at a glance that a line came from infernoflow even when it's quoted out of the managed block.

## 0.44.3 — 2026-05-26 — cold-install P0s + auto-capture reliability (PointerFleetV2 field review)

Fixes the issues a developer hits in the first few minutes of a real setup,
from a field review on a .NET + React repo. The theme: the AI auto-capture path
("the AI logs gotchas itself via the amp_write MCP tool") must reliably run.

### Fixed — cold-install P0s
- **`init` no longer lies about "already set up".** It checked `exists(.ai-memory/) || exists(inferno/)`, so a bare `inferno/` dir made init print "already set up" while `amp status` said "not initialised" and entries stayed 0. Now anchored on the sessions file, so a half-state creates the store instead.
- **doc-gate skips when `inferno/` is gitignored.** Memory-only mode (the default) gitignores `inferno/`, which made the git-diff gate unsatisfiable — `infernoflow check` exited 1 on every commit forever. It now probes `git check-ignore` and skips with a clear message.
- **Emoji no longer render as mojibake in legacy PowerShell.** The unicode patcher handled box-drawing glyphs but not emoji; an emoji-strip pass now runs after the ASCII map (preserving indentation).

### Fixed — auto-capture reliability
- **`doctor` now shows the auto-capture chain.** New "Auto-capture protocol" check verifies the `amp_write` Memory-protocol block is present in a rule file (link 1), alongside the existing MCP-server (link 2) and MCP-runtime (link 3) checks — so "why isn't the AI logging?" has a visible answer.
- **`--mode full` adopts real capabilities** instead of seeding a generic todo-app contract (CreateTask, ReadTasks, …) unrelated to the project.

### New
- **`amp` subverb aliases** — `infernoflow amp read | write | search | handoff | health` route to the same handlers as the bare commands, so the CLI surface matches the MCP `amp_*` tool names.
- **`infernoflow forget <id|prefix>`** (and `--last`) — delete a memory entry without hand-editing JSONL. Strips the id from every memory file (entries are mirrored across the branch file and legacy sessions.jsonl).

### Note
The reviewer's "`amp migrate` imports duplicates from CLAUDE.md" report was investigated and is not reproducible — `migrateLegacy` only reads `inferno/sessions.jsonl` and never parses CLAUDE.md.

## 0.44.2 — 2026-05-20 — fix the four first-impression bugs in `recap`, `switch`, `doctor`, and the MCP boot stamp

Polish release. Every fix targets something a first-time user hits in the first 5 minutes of a cold install — none of them were caught by the unit tests because they each cross a seam the tests don't exercise (a fresh handoff entry written seconds ago, the actual on-disk file path vs. the message text, the new memory-only init layout vs. the legacy `inferno/` shape, the template's runtime context vs. the package source).

### Fixed

**`recap` no longer shows a zero-state right after `switch`.** `findSessionStart` was treating the just-written handoff entry as the session boundary, so any `recap` run within minutes of a `switch` reported "Nothing logged this session — D (0/100)" even when `status` correctly counted 4+ entries. It now treats a handoff <5 minutes old as the END of the just-finished session and anchors on the prior handoff (or 24h, whichever is more recent). Symmetric fix in `switch.mjs` so both commands agree on what "this session" means.

**`switch` instructions match the real write path.** Output said "Open `inferno/HANDOFF.md`" but the file was written to `.ai-memory/handoff.md` — a user following the instruction looked in the wrong folder and concluded nothing happened. The "Ready to use" steps, the `--copy` clipboard-failed fallback, and the `--show` lookup now all use `path.relative(cwd, ampLayout().handoff)`. Legacy `inferno/HANDOFF.md` is still read as a fallback for older projects.

**`doctor` stops red-flagging the default memory-only init.** A project initialized with `infernoflow init` (memory mode) has only `.ai-memory/` — no `inferno/`, no `inferno/config.json`, no contract. `doctor` was reporting both `inferno/ directory not found` and `No contract.json` as **fails** (red ✗), even though the project was correctly set up. `isMemoryMode` now detects "`.ai-memory/` exists with no `inferno/contract.json`" as the modern memory-mode signal; `checkInfernoDir` accepts either layout; `checkContract` counts entries via the merged AMP reader. Cold-install smoke goes from **7 pass / 6 warn / 2 fail** → **9 pass / 3 warn / 0 fail**.

**MCP server boots with the real version, not `v0.0.0-unknown`.** `findInfernoflowRoot` in the cursor template only checked two paths: walk-up from the template's own location, and `require.resolve("infernoflow/package.json")`. Neither hits when the template is copied into a user's `.cursor/` and the package is a global install. Added a third fallback that uses `where`/`which` to locate the bin shim on PATH and resolves the package via `<npm-prefix>/node_modules/infernoflow` (Windows) or `<npm-prefix>/lib/node_modules/infernoflow` (Unix). The `[infernoflow MCP] active — vX.Y.Z, pid N` stderr line is now correct, and `.ai-memory/.mcp-runtime.json` carries a real version. As a side effect, `doctor`'s `checkMcpRuntime` skew detection — previously silent against the bogus stamp — now actually works.

### Tests

Full suite still **184/184 green**. No new tests added in this point release; the four bugs are integration-level (recap-after-switch timing, template-out-of-package-context, default-init layout) and the existing test infrastructure didn't have hooks for them. Worth a follow-up to add direct regression tests for each.

### Migration

No action — `npm install -g infernoflow@0.44.2` and restart your IDE so the new MCP server template gets loaded. Existing `.ai-memory/` projects keep working unchanged.

---

## 0.44.1 — 2026-05-19 — close the silent-stale-MCP footgun

A point release that closes the exact bug 0.44.0's "Action required after upgrade" paragraph warned about: users who skip release notes (most of them) had no way to tell their IDE still had the old MCP server loaded in memory.

### New

**Boot-stamp + version-skew detection.** The MCP server now writes `.ai-memory/.mcp-runtime.json` at boot recording the version it's serving, and emits a `[infernoflow MCP] active — v<version>, pid <pid>` line on stderr. `infernoflow setup` and `infernoflow doctor` read that stamp and compare it to the installed CLI version. If they differ, you get a typed `⚠ Restart required` warning naming both versions and telling you to quit and reopen your IDE.

- New helper module `lib/mcpRuntime.mjs` with `readMcpRuntimeStamp` / `compareMcpRuntime` / `detectStaleMcpRuntime`.
- `setup.mjs` surfaces the warning after its summary block.
- `doctor.mjs` adds a "MCP runtime version" check.
- `templates/cursor/inferno-mcp-server.mjs` writes the stamp + stderr line (best-effort; missing `.ai-memory/` is fine).

Dev builds (`0.0.0-source` / `0.0.0-unknown`) are skipped so contributors don't see the warning.

### Tests

12 new tests in `tests/mcp-runtime-stamp.test.mjs` pin the behavior: stamp parsing, malformed-JSON handling, version match → no warning, version skew → warn, dev-build skip, downgrade case. Full suite: **184/184 green, 0 typecheck errors.**

### Migration

No action — install `infernoflow@0.44.1`, restart your IDE once. After that, future upgrades will tell you when to restart instead of relying on a paragraph nobody reads.

---

## 0.44.0 — 2026-05-18 — solid base for the memory product

This is a focusing release. The product was 50+ commands across overlapping namespaces, with several broken or off-mission verbs and a duplicate-writer bug that produced two managed blocks in users' `CLAUDE.md`. 0.44.0 cuts ~9000 LOC and rebuilds around what infernoflow actually is: **persistent memory for AI coding sessions**.

### TL;DR for users
- One installation does everything (CLI = engine, VS Code extension = window).
- Branch memory now **travels with branches via git** — when a teammate checks out your branch, they inherit the memory.
- Personal preferences travel **across your own machines** via a synced folder (iCloud / Dropbox / OneDrive / Syncthing) — point at it once with `infernoflow sync set <path>`.
- Branch switching never blocked by infernoflow writes anymore.
- 143 tests now lock down the behavior; future refactors get blocked if they regress the contract.

### Breaking changes

**Surface culled — 50 commands → 17.** Removed: `publish`, `diff`, `changelog`, `monorepo`, `ci`, `notify`, `feedback`, `demo`, `review`, `pr-impact`, `doc-gate`, `scaffold`, `freeze`, `thaw`, `why`, `impact`, `stability`, `graph`, `coverage`, `scan`, `explain`, `test`, `theme`, `watch`, `suggest`, `run`, `implement`, `upgrade`, `stats`. The `contract` and `dev` namespace dispatchers are also gone. The full audit lives in the release notes — most of these were either broken, off-mission for the memory loop, or trapped maintainers' attention away from the core product. If you depended on any of them, pin to 0.43.12.

**MCP tool surface culled — 14 → 9.** Removed: `infernoflow_run`, `infernoflow_apply`, `infernoflow_implement`, `infernoflow_review`, `infernoflow_scan_ui`. Kept: all five `amp_*` tools (the AMP spec), plus `infernoflow_status` / `_check` / `_context` / `_git_drift` for read-only contract helpers.

**Memory layout is branch-aware.**

```
.ai-memory/
  sessions.jsonl              ← legacy flat file (still read for back-compat)
  global.jsonl                ← gitignored, personal across all branches
  branches/
    main.jsonl                ← project-wide truth, git-tracked
    feature-auth.jsonl        ← branch-local work, git-tracked
```

Writes route by type: `preference` → `global.jsonl`, everything else → `branches/<current>.jsonl`. Reads merge `{ legacy, global, default-branch, current-branch }`, dedupe by id, sort by ts. Legacy single-file projects keep working.

**Clean-tree policy.** New `.gitignore` block (only `.ai-memory/global.jsonl` and regenerated artifacts ignored — everything else tracked) and `.gitattributes merge=union` on `branches/*.jsonl` so home → work → home sync produces no conflicts. The legacy v0.43 "ignore everything" block is migrated automatically on the next CLI invocation in old projects.

**`<!-- AMP:START -->` managed block in `CLAUDE.md` is gone.** Only `<!-- infernoflow:start -->` remains. The old block was an orphan from a removed feature; running 0.43.x produced both blocks because two parallel writers existed. Single-writer policy now enforced by a regression test.

**`infernoflow log` no longer rewrites `CLAUDE.md` / `.cursorrules` on every entry.** That was the source of the "branch switch blocked by infernoflow" bug. Rule files now regenerate at three explicit points: (1) `init`, (2) MCP server boot, (3) explicit `infernoflow refresh`. Inside a session the agent uses `amp_read` for fresh queries; rule files are for cold-start injection of the *next* session. Pass `--refresh-rules` to `log` to opt back in for one-off CLI use.

**`AMP_MARKERS` removed from `lib/amp/io.mjs`.** It was dead code. If a third-party tool needs the sentinel pair, inline the strings; they're not part of the AMP wire spec.

### New

**`infernoflow refresh`** — first-class hand-crank for rule-file rebuild. `--dry-run` and `--json` for scripting.

**`infernoflow sync`** — cross-machine personal memory.

```
infernoflow sync                       status (default)
infernoflow sync set <path>            configure synced directory
infernoflow sync clear                 remove configuration
infernoflow sync migrate [--dry-run]   move local global.jsonl into sync
```

Recommended setup: point at an OS-synced folder. Resolution: `INFERNOFLOW_GLOBAL_DIR` env var → `globalDir` in `amp.json` → in-project default. Project slug namespaces multiple projects under the same synced folder.

**Project-root resolution (`lib/projectRoot.mjs`)** — walks up from `cwd` looking for `.ai-memory/` → `.git/` → manifest files (`package.json`, `*.sln`, `*.csproj`, `Cargo.toml`, `pyproject.toml`, `go.mod`, etc.). Memoised. Multi-folder projects (.NET full-stack with separate `publish/` dirs, monorepos) stop scattering `.ai-memory/` folders in subdirectories.

**Branch detection (`lib/git/branch.mjs`)** — reads `.git/HEAD` directly. ~100× faster than the 0.43 git-subprocess approach. Handles regular branches, nested-slash names (`feature/auth`), worktree gitdir files, detached HEAD, and no-git-at-all gracefully.

**`infernoflow init --yes` is the 60-second magic command.** Creates `.ai-memory/`, writes rule files for every IDE, wires MCP, applies clean-tree policy, drops a visible demo entry, and prints next-step commands. End-to-end test suite verifies the contract.

### Internal — test foundation

143 tests across 9 files, run via `vitest`. Coverage:

- **AMP I/O** — round-trip fidelity, type fallback, ULID format, file read/write
- **CLI log command** — VALID_TYPES contract (incl. AMP `detection`/`pattern`), `--file`/`--line`/`--tags` flag parsing
- **MCP server** — JSON-RPC integration, field misrouting regression (the bug that started 0.44 work), clean-tree dirty-tree-blocks-checkout regression
- **Project root** — multi-folder pollution detection, marker resolution, memoisation
- **Clean tree** — managed-block writes, idempotency
- **Cross-IDE** — Cursor / Claude Code / Copilot all get the same canonical block
- **Branch-aware memory** — routing matrix, read-merge, detached HEAD, legacy fallback
- **Sync** — resolution priority, slug safety, migration idempotency
- **init E2E** — `init --yes` produces a working memory loop end-to-end

The old `scripts/*-smoke.mjs` chain still exists under `npm run test:smoke` for parity. The default `npm test` runs the real suite.

### Migration

Re-run `infernoflow init` (or just run any infernoflow command) in any project that was on 0.43.x. The silent upgrade backfill in `lib/upgradeCheck.mjs` will:

- Replace the legacy v0.43 `.gitignore` block with the v0.44 clean-tree policy
- Refresh `.cursorrules` / `CLAUDE.md` / `.github/copilot-instructions.md` from current memory (the dual-block bug clears on first refresh)
- Re-wire the MCP config if it's been disturbed

Existing `.ai-memory/sessions.jsonl` content is preserved and read by the merged reader. New writes route into the branch-aware layout; you can leave the flat file in place forever or run `infernoflow amp migrate` to consolidate.

### ⚠ Action required after upgrade — restart your AI tool

The MCP server (the `inferno-mcp-server.mjs` Cursor / Claude Code / Copilot use to call `amp_write` etc.) is loaded into memory by your IDE at session start. **Editing the source on disk doesn't reload the running process.** After `npm install -g infernoflow@0.44.0`, you must **quit and re-open Cursor / Claude Code / VS Code** to get the patched wrapper. Until you do:

- `amp_write` entries written via MCP keep landing in the legacy field shape (`source` instead of `file`; `line` and `tags` silently dropped) — this is the bug 0.44 is built to fix.
- You can confirm the new wrapper is live by calling `amp_write` with `tags: ["test"]` after the restart. If the resulting entry on disk has a `tags` array, the new code is in memory. If `tags` is missing, the old wrapper is still cached — restart again.

This applies once per project per upgrade — subsequent CLI commands pick up the latest source via npx normally. Only the long-running MCP subprocess needs the bounce.

---

## 0.43.12 — 2026-05-13 — extension is now optional

### Changed — `infernoflow log` keeps rule files fresh by itself
Up to now, when you ran `infernoflow log "..."` from CLI, the entry landed in `.ai-memory/sessions.jsonl` but the AI's rule files (`.cursorrules`, `CLAUDE.md`, `.github/copilot-instructions.md`) stayed **frozen** at whatever was written at init time. Refreshing them required the VS Code extension's auto-sync watcher. CLI-only users (Cursor / Claude Code / Copilot without our extension) had a memory store the AI never saw new entries from.

`log` now calls `refreshRuleFilesFromMemory(cwd)` after every successful entry. The rule files always reflect the latest memory + last 10 git commits. Non-fatal if the refresh errors (e.g. read-only FS).

**Impact:** the VS Code extension is now **optional UX polish**, not a hard dependency for the core memory-to-AI flow. Cursor users, Claude Code-in-terminal users, anyone using any MCP-aware AI tool — they all get fresh rule files just by running `infernoflow log`.

### Changed — upgrade-check now writes memory-aware rule files
The 0.43.11 silent upgrade backfill called `writeInitRuleFiles` which produced an empty stub. On upgrade in a project that already had 30 logged entries, the rule file showed "no entries yet" — wrong. Now uses `refreshRuleFilesFromMemory` so the post-upgrade rule file accurately reflects existing memory.

### What "memory-aware" includes (CLI side)
- Memory protocol skill block (same as before)
- Recent commits — last 10, from `git log`
- Recent entries — last 10 by timestamp, newest first
- Memory entries grouped by type (gotcha / decision / attempt / note) with icons + file refs

The CLI does NOT do per-file relevance ranking (it has no editor state to know what file you're looking at). That's still the extension's job. CLI gives you "what's been happening lately"; extension gives you "what's relevant to the file you're editing right now."

## 0.43.11 — 2026-05-13 — upgrades are transparent now

### Fixed — upgrading the CLI no longer leaves your setup half-wired
**The bug** (caught in dogfood, 30 minutes after 0.43.10 shipped): a user on 0.43.4 ran `infernoflow init`. Then they upgraded to 0.43.10 via `npm install -g infernoflow@next`. The new init has auto-MCP-setup baked in — but their existing project never re-ran init, so MCP was silently NOT wired up. They had to discover and run `infernoflow setup --yes` as a separate manual step. "One install = everything works" broke on every upgrade.

**The fix:** new `lib/upgradeCheck.mjs` runs at the top of every CLI invocation. It reads `.ai-memory/.last-cli-version` (or `inferno/.last-cli-version` for legacy projects) and compares to the running version. If they differ, it silently re-runs the bits of init that need to be fresh:

- `writeInitRuleFiles` — refreshes `.cursorrules`, `CLAUDE.md`, `.github/copilot-instructions.md` with the latest Memory protocol skill block.
- `ensureGitignoreEntries` — re-adds the developer-local memory block if missing.
- `autoSetupMcp` — copies the MCP server, registers it in `~/.claude.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, and `.claude/settings.json`.

Then writes the current version to the marker file so it never re-runs for the same version twice.

**Visibility:** if anything was actually written (first upgrade in this project, or new MCP files needed), one line goes to stderr: `infernoflow: upgraded X → Y, wired MCP servers + rule files`. Otherwise silent.

**Safety:** the entire check is wrapped in try/catch at the call site. Failures are completely invisible — the user's command always runs. Skip-list covers `--help`, `--version`, `init`, `setup`, `doctor`, `uninstall` (commands that don't need it or do their own setup).

### Fixed — false "update skipped" warning on `setup`
Cosmetic but trust-eroding: `infernoflow setup --yes` was printing `[!] .vscode/mcp.json update skipped: gray is not defined` even though the file was correctly written. The `gray` helper wasn't in `setup.mjs`'s import list — the write succeeded but the success-log line crashed and got caught by the surrounding try/catch as if the write had failed. Added `gray` to the import. File now writes silently with no false warning.

## 0.43.10 — 2026-05-13 — trust pass on dogfood feedback

### Fixed — bugs caught by an outside agent reviewing the product
The agent dogfooding 0.43.9 flagged seven friction points. The four "trust-eroding" ones are fixed here:

- **`init --help` now actually shows help.** Used to run interactive init with the flag ignored. Agents piping `init --help | head` got an interactive prompt; humans typing it lost faith. Added a real help printer and a short-circuit at the top of `initCommand`.
- **`contract sync --auto` now detects CONTEXT.md drift.** Previously only checked git-diff impact via `pr-impact`; said "no drift detected" while CONTEXT.md still claimed an obsolete policyId / version. New `detectContextMdDrift` compares H1, version token, and capability ids in CONTEXT.md against contract.json. Surfaces in JSON output as `contextDrift` and reason code `CONTEXT_MD_STALE`.
- **`status` no longer nags about contracts when contracts already exist.** The "Want capability contracts + CI gates? Run: infernoflow init --mode full" hint always printed in memory-mode, even after the user had set up the full mode (because amp.json + contract.json can coexist). Now gated on `!fs.existsSync(inferno/contract.json)`.
- **Capability scanner no longer mistakes our own scaffolding for user code.** `.cursor/hooks/inferno-session-draft.mjs` was being attributed to user-domain capabilities like ReadTasks. Added `.cursor`, `.vscode`, `.claude`, `.ai-memory`, `inferno`, `legacy` to `SKIP_DIRS` and an `inferno-*.mjs` filename filter.

### Added — `doctor` detects stale npm scripts from old releases
`infernoflow doctor` now audits `package.json` scripts for references to commands that no longer exist on the current surface (post-0.43 cull). Surfaces them with the script name + bad verb so the user knows what to delete. Doesn't auto-fix — your CI may depend on those references and we don't trust ourselves to rewrite them.

### Changed — `.gitignore` opinion is now transparent
On `init`, the .gitignore-block log line used to say only "Updated .gitignore". It now prints the exact list of patterns added and tells the user how to undo (delete the `# --- infernoflow ---` block). Reviewers flagged that silently adding `CLAUDE.md` to a developer's gitignore is a strong philosophical claim some teams will disagree with — make the claim visible.

## 0.43.9 — 2026-05-13 — `init` is enough

### Fixed — Memory protocol skill now actually works after `init`
Before this release, `infernoflow init` only created `.ai-memory/`. The Memory protocol skill block — which tells the AI "call `amp_write` when you see frustration / decisions / etc." — was injected by the **VS Code extension** on auto-sync. CLI-only users got `.ai-memory/`, no rule files, no MCP server, no `amp_write` tool. The AI had nothing to call. **Nothing got logged.**

`init` now does what `setup` used to do — automatically. Specifically:

- **Writes rule files directly** — `.cursorrules`, `CLAUDE.md`, and `.github/copilot-instructions.md` get the Memory protocol skill block on the very first `init`, no extension required. New shared module `lib/ruleFiles.mjs` is the single source of truth; the extension will refresh these files with ranked memory using the same delimiter markers (`<!-- infernoflow:start --> ... <!-- infernoflow:end -->`).
- **Auto-runs MCP setup** — copies `.cursor/inferno-mcp-server.mjs`, registers it in `~/.claude.json`, and writes `.claude/settings.json` with pre-approved tool names. So when the AI reads the protocol block and tries to call `amp_write`, the tool is actually there.

Both pieces are idempotent and non-fatal — `init` finishes successfully even if `~/.claude.json` is locked.

### Backfill on re-run
Re-running `infernoflow init` on a project that was set up with an older version backfills the rule files, gitignore block, and MCP server registration. No flag needed.

## 0.43.8 — 2026-05-13 — branch-switch fix

### Added — memory is developer-local, not branch-attached
`infernoflow init` now writes a managed block into your project's `.gitignore`:

```
# --- infernoflow (developer-local AI memory; do not commit) ---
.ai-memory/
.cursorrules
CLAUDE.md
.github/copilot-instructions.md
# --- /infernoflow ---
```

**Why:** before this, checking out another branch swapped in *that* branch's memory (or wiped it entirely). The AI would suddenly read stale gotchas from a feature you abandoned three branches ago. Memory belongs to *you*, not to a branch — same model as `.env.local`.

**Idempotent:** re-running `infernoflow init` on an existing project backfills the block without duplicating anything. Safe to run on projects that already had the patterns added manually.

## 0.43.6 — 2026-05-11 — focus pivot ("ONE thing")

### Strategic decision
infernoflow now does ONE thing: **persistent project memory that any AI tool can read.** Cloud sync, dashboard, pricing tiers, and vestigial init prompts have been moved out of the way (preserved in `legacy/`) so users see a focused, coherent product.

### Removed (preserved in `legacy/`)
- `cloud` command + sub-verbs — anonymous-key auth was alpha-quality
- `login` / `logout` / `whoami` — cloud-only, no purpose without sync
- `dashboard` (local web UI on :7337) — duplicated the VS Code sidebar
- Silent cloud-push from `infernoflow log` — memory is fully local now
- The capability comma-prompt in `init --adopt` — friction users can't answer at init time. Inferred capabilities auto-accept now; refine `inferno/capabilities.json` later

### Effect
- Help output shorter — no more cloud/dashboard groups
- ~46 visible commands (was 51)
- 100% local-first — zero network calls in default command paths
- Tag `v0.43.5-pre-cleanup` preserves the last pre-pivot state
- `legacy/commands/` + `legacy/cloud/` contain full source for revival


### Added — Memory protocol skill (auto-capture via AI, not regex)
Rule-file injection (`.cursorrules` / `CLAUDE.md` / `copilot-instructions.md`) now includes a "Memory protocol — capture as you go" block. Instructs the reading AI to proactively call `amp_write` MCP tool when it detects:
- User frustration (`!!!`, `not working`, `still broken`)
- Plan/numbered-steps generation
- Decisions ("use X over Y because Y")
- Non-obvious gotchas discovered mid-session
- Branch / context switches → session snapshot

Replaces the noisy 5-edits-in-10-min auto-capture trigger with AI-judged capture. Works across any AMP-compatible tool (Cursor, Claude Code, Copilot, Windsurf) — no extension code changes needed per tool.

### Added — `infernoflow contract graph --html` flow-chart redesign
Replaced D3 force-directed "floating circles" with hierarchical Mermaid layout. Entry component → child components → capabilities → UI elements reads left-to-right with orthogonal lines. Drag-to-pan via the scroll wrapper. Native browser zoom (Ctrl+wheel / pinch). Dark theme tuned for code-architecture diagrams.

## 0.43.5 — 2026-05-09 — trust pass

### Removed
- **`postinstall` script removed entirely.** Was previously a 2-line no-op (no network, no side effects), but its existence trips npm security audits. Now the package has no install-time code execution at all.

### Added
- **`SECURITY.md` at repo root** — honest disclosure of what the CLI writes to disk, what (if anything) it sends over the network, what the cloud-sync auth model actually is, and how to report security issues.
- **`.gitignore` updated** to keep build artifacts (`vscode-extension/*.vsix`) out of git.
- **README** — added alpha-status badge + security disclosure callout at the top so visitors know what they're getting before installing. Fixed stale references (51 commands → 12 visible, v0.38.x → v0.43.x).

### Notes
- This is a **trust-focused release**, not a feature release. Going forward, daily/experimental builds will publish to `npm install infernoflow@next` and only stable cuts get promoted to `latest`.
- Cloud sync auth model is still anonymous-key-based — disclosed openly in SECURITY.md. Run local-only for sensitive projects until proper authenticated mode ships.

## 0.43.4 — 2026-05-09

Promoted to "latest" via `npm dist-tag add` after the publish API errored despite tarballs landing on the CDN. Same content as 0.43.3 — slim package + updated README.

## 0.43.3 — 2026-05-06

### Internal
- **Slimmer npm package** — drops ~30 KB from the unpacked install:
  - `CHANGELOG.md` no longer ships in the npm tarball (still in the GitHub repo). npm doesn't render it separately, so this is pure waste removed. Saves ~25 KB.
  - Build now uses `legalComments: "none"` in esbuild — strips license header comments from minified output. Saves a few KB across 49 modules.
  - Removed redundant `dist/lib/templates` entry from the `files` array (already shipped via `dist/templates`).
- **No functionality changes** — all 49 commands work identically. Pure size cut.

## 0.43.2 — 2026-05-06

### Added
- **Component composition tree** — graph now shows parent → child component relationships. When `App.jsx` renders `<TaskList>` and `<TaskList>` renders `<TaskRow>`, those edges appear in the graph. The diagram reads like the actual JSX tree of your app, not just an unconnected list of components. Detection uses regex matching of `<CapitalizedTagName` patterns inside each component's JSX.
- **Entry-point detection** — components living in `src/App.{jsx,tsx,js,ts,vue,svelte}`, `src/main.*`, `src/index.*`, `pages/_app.*`, or `app/layout.*` are flagged as the entry. Rendered larger (radius 18 vs 11 for normal components), with a distinct pink color (`#e91e63`) and "🚪 entry" label in Mermaid output. Lets you see the root of the tree at a glance.

### Effect on the visual
Now rooted at the entry component. Before this change, the graph showed disconnected tiers (UI / Component / Capability) with no narrative flow. After: **App (entry) → child components → their UI elements → their capabilities**. The diagram tells the story of how the app is composed.

## 0.43.1 — 2026-05-06

### Fixed
- **UI element regex broke on multi-line JSX attributes**. `<button\n  onClick={handler}\n>` was being missed because `[^>]*` doesn't span newlines. Switched to `[\s\S]*?` so multi-line attributes work. UI elements should now actually appear in the graph.

### Added
- **Component layer in scan + graph**. `infernoflow scan` now also detects React/Vue/Svelte function components by Capitalized-name pattern (`function ComponentName`, `export default function`, `const Component = (...) =>`, etc.). Each component becomes a hexagon-shaped node in Mermaid output and an orange circle in HTML output, sitting **between** UI elements and capabilities. Three-tier visual: UI → Component → Capability.
- **Component-aware UI wiring**. UI elements now prefer wiring through their containing component's hexagon (so you see "Add Task button → TaskComposer component → CreateTask capability") instead of jumping directly to capabilities.
- **Better legend** in HTML output covering all 4 node kinds (capability / component / UI / frozen).

## 0.43.0 — 2026-05-06

### Added
- **`infernoflow contract graph` auto-runs scan first** if `inferno/scan.json` is missing or older than 5 minutes. No more two-step "scan then graph" — one command does both.
- **UI layer in scan + graph** — `infernoflow scan` now also walks JSX/TSX/Vue/Svelte files for interactive elements: `<button onClick={...}>`, `<input onChange={...}>`, `<form onSubmit={...}>`, `<a onClick={...}>`, `<select onChange={...}>`. Each element's handler is mapped back to the capability that owns it. The graph shows a separate UI tier so you can see "click 'Add Task' button → CreateTask capability → API call" as a visual flow.
  - In Mermaid output: UI nodes appear as round-cornered nodes with a tag emoji (🔘 button, ⌨️ input, 📝 form, 🔗 link, ▾ select).
  - In HTML output: UI nodes are smaller green dashed circles, distinct from the capability circles. Tooltip shows the element type.
- **Combined workflow** — for the "show me how the app works" view, run:
  ```
  infernoflow contract graph --html
  ```
  Auto-scans, builds the dep tree, attaches UI elements, generates the interactive D3 page. One command.

## 0.42.9 — 2026-05-06

### Added
- **Visual graph output** for `infernoflow contract graph` — two new flags:
  - `--mermaid` prints Mermaid syntax to stdout. Color-coded by stability (frozen=red, stable=yellow, experimental=blue). Renders directly in GitHub markdown, VS Code preview (with the Mermaid extension), or paste into https://mermaid.live for instant browser rendering. Pipe to a file: `infernoflow contract graph --mermaid > graph.md`.
  - `--html` generates a self-contained `inferno/graph.html` with an interactive D3 force-directed graph: drag nodes, scroll to zoom, hover for details. Open it in any browser. No external runtime needed beyond a one-time D3 fetch from cdnjs.

### Notes
- The default ASCII output is unchanged. `--mermaid` and `--html` are opt-in alternatives for when you want a real diagram.

## 0.42.8 — 2026-05-06

### Fixed
- **`infernoflow doctor` no longer reports a false-positive "CLI not found on PATH" on Windows**. `npm install -g` creates an `infernoflow.cmd` shim on Windows, not an `.exe`, and `spawnSync` won't resolve `.cmd` files without `shell: true`. The PATH-check now passes the right flag on Windows. Belt-and-suspenders: if doctor is running, the CLI is by definition reachable, so the check now defaults to pass even if the spawn probe fails on exotic shells.

## 0.42.7 — 2026-05-06

### Fixed
Same content as 0.42.6 — that version got registered on npm during a flaky publish attempt but the dist contents were stale. 0.42.7 is the actual usable build with these fixes:

## 0.42.6 — 2026-05-06

### Fixed
- **`infernoflow contract graph` no longer crashes with cryptic "Cannot read properties of undefined (reading 'add')"**. Two issues addressed:
  1. Friendly error when `inferno/scan.json` is missing — tells the user to run `infernoflow scan` first instead of crashing.
  2. Defensive guard around the dependency-edge build — stale or duplicate scan entries can no longer trigger the undefined-Set crash.
- **MCP server: `infernoflow setup` no longer registers a phantom `infernoflow_suggest` tool**. The MCP_TOOLS pre-approval list in `lib/commands/setup.mjs` was out of sync with the actual MCP server (`templates/cursor/inferno-mcp-server.mjs`) — it included one tool that was never implemented and was missing several real ones. Now lists all 14 actual tools: 9 `infernoflow_*` (added `infernoflow_apply`) + 5 `amp_*` aliases (`amp_read`, `amp_write`, `amp_search`, `amp_handoff`, `amp_health`).
- **MCP server: CLI failures are surfaced as proper JSON-RPC errors**. Previously `runCmd()` swallowed all command failures and returned the raw error text as if it were successful output, so AI agents got garbled stderr mixed into their tool replies. `runCmd()` now returns a structured `{__error, message, stderr, stdout, status}` object on failure; a central check at the dispatcher converts these into `sendError()` calls. `amp_health` and `amp_handoff` defensively handle CLI failures instead of throwing on `.trim()`.

### Notes
- VS Code extension `infernoflow.infernoflow@0.7.2` shipped on the same day. To get the matching auto-capture popup, CodeLens, bulk-delete, and orphan-handling features, install the extension from the VS Code Marketplace.
- Existing users running `infernoflow setup` after upgrading to 0.42.6 will see all 14 MCP tools pre-approved correctly. Old `.claude/settings.json` files with the phantom `infernoflow_suggest` entry won't cause harm — that tool just isn't available — but re-running `setup` will clean it up.

## 0.42.5 — 2026-05-05

### Added
- **VS Code extension Phase 1 — memory-first MVP rewrite** (`vscode-extension/` source, ships separately to the Marketplace, not via npm). The extension is now built around `.ai-memory/sessions.jsonl` instead of the old contract-system views. Five new TypeScript modules:
  - `src/amp.ts` — wraps the `infernoflow-amp` npm package, single source of truth for memory I/O. File-watcher over both `.ai-memory/` and legacy `inferno/` so any CLI write triggers a refresh.
  - `src/treeProvider.ts` — sidebar TreeView with Session Health, Gotchas, Decisions, Failed Attempts, and Quick Actions sections. Click an entry → jump to file:line.
  - `src/statusBar.ts` — `🔥 B 65 · ⚠3 · ✓2 · ❌1 · 📋 Switch` with click-to-open-sidebar and click-to-copy-handoff. Colour-coded by health grade.
  - `src/diagnostics.ts` — gotchas surface as Warnings in the Problems panel (Copilot reads them, so AI knows about gotchas before repeating mistakes).
  - `src/commands.ts` — log gotcha/decision/attempt/note, ask (search), switch, recap, refresh, openPanel, migrateAmp. All with Ctrl+Alt+G/D/A/S/R bindings.
- **Right-click editor menu** — log gotcha or decision for the current line directly from the editor context menu (file/line auto-captured).
- **Extension settings** — `cliPath`, `showStatusBar`, `showDiagnostics`, `notifications` (all/important/none).
- **`vscode-extension/README.md`** rewritten to lead with "AI Session Memory" instead of contract-first framing.

### Changed
- `vscode-extension/package.json` — replaced contracts views (Capabilities/Scenarios/Changelog) with a single Session Memory view. Replaced the 7 contracts commands with 10 memory-focused ones. Added 5 keybindings + right-click menu items. Added `infernoflow-amp@^1.0.0` as a runtime dependency.

### Internal
- TypeScript compile clean (~850 lines across 6 files). Phase 2 (gutter icons + CodeLens + auto-capture), Phase 3 (Copilot Chat participant), and Phase 4 (cloud sync UI) deferred per the locked plan in `docs/EXTENSION_PLAN.md`.
- Marketplace publish itself stays manual: `cd vscode-extension && npm install && npx vsce package && npx vsce publish` after `vsce login infernoflow` is set up. See `vscode-extension/PUBLISH.md`.

## 0.42.4 — 2026-05-05

### Added
- **Cross-platform CI matrix** — `.github/workflows/ci.yml` now runs the smoke suite on **ubuntu-latest + windows-latest + macos-latest** across Node 18/20/22 (7 cells total). Catches Windows path / line-ending / shell-quoting bugs at PR time, not after a release.
- **Production audit job in CI** — `npm audit --omit=dev --audit-level=high` runs on every push so any introduced vulnerability fails the build.
- **VS Code extension shipped to v0.7.0** — `vscode-extension/package.json` modernised: leads with "Persistent memory for AI coding sessions", expanded keywords (ai-memory, amp, copilot/cursor/claude/windsurf), AI Marketplace category, gallery banner. Activates on the AMP layout (`.ai-memory/sessions.jsonl`) AND on the legacy `inferno/` layout.
- **`vscode-extension/PUBLISH.md`** — one-time setup walkthrough (Azure DevOps PAT + `vsce login`) and recurring `npx vsce publish` workflow for shipping the extension to the VS Code Marketplace.
- **`vscode-extension/CHANGELOG.md`** — Marketplace renders it on the listing page.

### Internal
- Marketplace publish itself is a manual step (needs the maintainer's Azure DevOps PAT). All the prep — version, README, CHANGELOG, manifest fields, gallery banner — is in place; `npx vsce publish` from `vscode-extension/` ships it.

## 0.42.3 — 2026-05-05

### Added
- **`infernoflow amp` subsystem** — first-class verbs (status / migrate / validate / version) for the AI Memory Protocol. Already surfaced via the `amp` namespace dispatcher.
- **AMP MCP tool aliases** — `amp_read`, `amp_write`, `amp_handoff`, `amp_search`, `amp_health` exposed alongside the existing `infernoflow_*` tools in the bundled MCP server.
- **`switch` output redesign** — handoff is now screenshot-worthy:
  - `## ⚠️ STOP — Read These Before Doing Anything (N gotchas)` banner
  - Numbered lists for gotchas, decisions, attempts (not bullets)
  - File paths shown inline next to gotchas (`→ File: src/api.js`)
  - Session health score in header (`Health: A (90/100)`)
  - Dropped redundant "Open threads" and "Recent session log" sections
- **Trust badges in README** — `dependencies-0` and `npm-audit-0-vulnerabilities`. Backed by `npm audit` returning clean.
- **Demo GIF recording guide** at `docs/DEMO_GIF.md` — 30-second shot list with timings.

### Fixed
- `switch` health-score computation referenced an undefined `notes` filter; corrected so it builds against the actual gotcha/decision/attempt counts (max 90 instead of 100, since notes don't materialise here).
- Smoke test's gotcha-section assertion updated to match the new "STOP" header.

## 0.42.2 — 2026-05-03

### Added
- **AMP MCP tool aliases** — the bundled MCP server (`templates/cursor/inferno-mcp-server.mjs`) now exposes the 5 vendor-neutral AMP tools alongside the existing `infernoflow_*` tools: `amp_read`, `amp_write`, `amp_handoff`, `amp_search`, `amp_health`. AMP-only clients (any tool that follows AMP MCP §7.3) can call infernoflow without knowing the `infernoflow_` prefix. Backward compat preserved — all 9 `infernoflow_*` tools still work.
- **README MCP table updated** — lists all 14 tools, marks the AMP-spec aliases distinctly with a pointer to the protocol spec.

### Internal
- New install of `infernoflow install-cursor-hooks` ships the 14-tool MCP server. Existing installs continue to work; re-run `install-cursor-hooks` to pick up the AMP aliases.

## Unreleased

> Changes since v0.42.1

### Changed
- v0.42.1 — `infernoflow amp` subsystem; protocol package renamed @amp/core → ai-memory-protocol for npm publish



- VS Code Marketplace badge + extension install section

- extension v0.7.2 + CLI hotfixes: auto-capture, CodeLens, bulk + orphan delete, MCP setup tools fix, graph crash guard
- VS Code Marketplace badge + extension install section

- infernoflow CLI v0.42.6: graph crash fix + MCP setup/error-handling hotfixes
- extension v0.7.2 + CLI hotfixes: auto-capture, CodeLens, bulk + orphan delete, MCP setup tools fix, graph crash guard
- VS Code Marketplace badge + extension install section

- infernoflow CLI v0.42.7: graph crash fix + MCP setup/error-handling hotfixes; README v0.7.2 extension features
- infernoflow CLI v0.42.6: graph crash fix + MCP setup/error-handling hotfixes
- extension v0.7.2 + CLI hotfixes: auto-capture, CodeLens, bulk + orphan delete, MCP setup tools fix, graph crash guard
- VS Code Marketplace badge + extension install section

- extension v0.7.3 + CLI v0.43.2: AI context injection loop (auto-sync rule files, file-ranked memory), agent conversation harvesting, visual graph w/ component+entry+UI layers, doctor Windows fix
- infernoflow CLI v0.42.7: graph crash fix + MCP setup/error-handling hotfixes; README v0.7.2 extension features
- infernoflow CLI v0.42.6: graph crash fix + MCP setup/error-handling hotfixes
- extension v0.7.2 + CLI hotfixes: auto-capture, CodeLens, bulk + orphan delete, MCP setup tools fix, graph crash guard
- VS Code Marketplace badge + extension install section

- v0.7.3 + CLI v0.43.x: AI injection loop closed (auto-sync rules, recent commits, ranked memory), AI session summarize, success-signal harvesting, MCP fixes, visual graph w/ component+UI tiers, doctor Windows fix
- extension v0.7.3 + CLI v0.43.2: AI context injection loop (auto-sync rule files, file-ranked memory), agent conversation harvesting, visual graph w/ component+entry+UI layers, doctor Windows fix
- infernoflow CLI v0.42.7: graph crash fix + MCP setup/error-handling hotfixes; README v0.7.2 extension features
- infernoflow CLI v0.42.6: graph crash fix + MCP setup/error-handling hotfixes
- extension v0.7.2 + CLI hotfixes: auto-capture, CodeLens, bulk + orphan delete, MCP setup tools fix, graph crash guard
- VS Code Marketplace badge + extension install section

- v0.7.3 extension + CLI v0.43.3: AI context loop, summarize, agent harvest, new icon, slimmer npm package
- v0.7.3 + CLI v0.43.x: AI injection loop closed (auto-sync rules, recent commits, ranked memory), AI session summarize, success-signal harvesting, MCP fixes, visual graph w/ component+UI tiers, doctor Windows fix
- extension v0.7.3 + CLI v0.43.2: AI context injection loop (auto-sync rule files, file-ranked memory), agent conversation harvesting, visual graph w/ component+entry+UI layers, doctor Windows fix
- infernoflow CLI v0.42.7: graph crash fix + MCP setup/error-handling hotfixes; README v0.7.2 extension features
- infernoflow CLI v0.42.6: graph crash fix + MCP setup/error-handling hotfixes
- extension v0.7.2 + CLI hotfixes: auto-capture, CodeLens, bulk + orphan delete, MCP setup tools fix, graph crash guard
- VS Code Marketplace badge + extension install section

- v0.7.3 extension + CLI v0.43.3: AI context loop, summarize, agent harvest, new icon, slimmer npm package
- v0.7.3 + CLI v0.43.x: AI injection loop closed (auto-sync rules, recent commits, ranked memory), AI session summarize, success-signal harvesting, MCP fixes, visual graph w/ component+UI tiers, doctor Windows fix
- extension v0.7.3 + CLI v0.43.2: AI context injection loop (auto-sync rule files, file-ranked memory), agent conversation harvesting, visual graph w/ component+entry+UI layers, doctor Windows fix
- infernoflow CLI v0.42.7: graph crash fix + MCP setup/error-handling hotfixes; README v0.7.2 extension features
- infernoflow CLI v0.42.6: graph crash fix + MCP setup/error-handling hotfixes
- extension v0.7.2 + CLI hotfixes: auto-capture, CodeLens, bulk + orphan delete, MCP setup tools fix, graph crash guard
- VS Code Marketplace badge + extension install section

- v0.7.3 extension + CLI v0.43.4: AI context loop, summarize, agent harvest, new icon, slimmer npm package, README updated
- v0.7.3 extension + CLI v0.43.3: AI context loop, summarize, agent harvest, new icon, slimmer npm package
- v0.7.3 + CLI v0.43.x: AI injection loop closed (auto-sync rules, recent commits, ranked memory), AI session summarize, success-signal harvesting, MCP fixes, visual graph w/ component+UI tiers, doctor Windows fix
- extension v0.7.3 + CLI v0.43.2: AI context injection loop (auto-sync rule files, file-ranked memory), agent conversation harvesting, visual graph w/ component+entry+UI layers, doctor Windows fix
- infernoflow CLI v0.42.7: graph crash fix + MCP setup/error-handling hotfixes; README v0.7.2 extension features
- infernoflow CLI v0.42.6: graph crash fix + MCP setup/error-handling hotfixes
- extension v0.7.2 + CLI hotfixes: auto-capture, CodeLens, bulk + orphan delete, MCP setup tools fix, graph crash guard
- VS Code Marketplace badge + extension install section

- v0.43.5 trust pass — remove postinstall, add SECURITY.md, README accuracy + alpha badge, repo cleanup, blog/PR drafts queued
- v0.7.3 extension + CLI v0.43.4: AI context loop, summarize, agent harvest, new icon, slimmer npm package, README updated
- v0.7.3 extension + CLI v0.43.3: AI context loop, summarize, agent harvest, new icon, slimmer npm package
- v0.7.3 + CLI v0.43.x: AI injection loop closed (auto-sync rules, recent commits, ranked memory), AI session summarize, success-signal harvesting, MCP fixes, visual graph w/ component+UI tiers, doctor Windows fix
- extension v0.7.3 + CLI v0.43.2: AI context injection loop (auto-sync rule files, file-ranked memory), agent conversation harvesting, visual graph w/ component+entry+UI layers, doctor Windows fix
- infernoflow CLI v0.42.7: graph crash fix + MCP setup/error-handling hotfixes; README v0.7.2 extension features
- infernoflow CLI v0.42.6: graph crash fix + MCP setup/error-handling hotfixes
- extension v0.7.2 + CLI hotfixes: auto-capture, CodeLens, bulk + orphan delete, MCP setup tools fix, graph crash guard
- VS Code Marketplace badge + extension install section

- v0.43.5 trust pass — remove postinstall, add SECURITY.md, README accuracy + alpha badge, repo cleanup, blog/PR drafts queued
- v0.7.3 extension + CLI v0.43.4: AI context loop, summarize, agent harvest, new icon, slimmer npm package, README updated
- v0.7.3 extension + CLI v0.43.3: AI context loop, summarize, agent harvest, new icon, slimmer npm package
- v0.7.3 + CLI v0.43.x: AI injection loop closed (auto-sync rules, recent commits, ranked memory), AI session summarize, success-signal harvesting, MCP fixes, visual graph w/ component+UI tiers, doctor Windows fix
- extension v0.7.3 + CLI v0.43.2: AI context injection loop (auto-sync rule files, file-ranked memory), agent conversation harvesting, visual graph w/ component+entry+UI layers, doctor Windows fix
- infernoflow CLI v0.42.7: graph crash fix + MCP setup/error-handling hotfixes; README v0.7.2 extension features
- infernoflow CLI v0.42.6: graph crash fix + MCP setup/error-handling hotfixes
- extension v0.7.2 + CLI hotfixes: auto-capture, CodeLens, bulk + orphan delete, MCP setup tools fix, graph crash guard
- VS Code Marketplace badge + extension install section

- Publish AMP — AI Memory Protocol v1.0 spec + TypeScript reference implementation
- v0.43.5 trust pass — remove postinstall, add SECURITY.md, README accuracy + alpha badge, repo cleanup, blog/PR drafts queued
- v0.7.3 extension + CLI v0.43.4: AI context loop, summarize, agent harvest, new icon, slimmer npm package, README updated
- v0.7.3 extension + CLI v0.43.3: AI context loop, summarize, agent harvest, new icon, slimmer npm package
- v0.7.3 + CLI v0.43.x: AI injection loop closed (auto-sync rules, recent commits, ranked memory), AI session summarize, success-signal harvesting, MCP fixes, visual graph w/ component+UI tiers, doctor Windows fix
- extension v0.7.3 + CLI v0.43.2: AI context injection loop (auto-sync rule files, file-ranked memory), agent conversation harvesting, visual graph w/ component+entry+UI layers, doctor Windows fix
- infernoflow CLI v0.42.7: graph crash fix + MCP setup/error-handling hotfixes; README v0.7.2 extension features
- infernoflow CLI v0.42.6: graph crash fix + MCP setup/error-handling hotfixes
- extension v0.7.2 + CLI hotfixes: auto-capture, CodeLens, bulk + orphan delete, MCP setup tools fix, graph crash guard
- VS Code Marketplace badge + extension install section

- v0.43.6 + ext v0.7.5 focus pivot — strip cloud + dashboard + login (preserved in legacy/), remove init comma-prompt, cull sidebar to 6 sections, README/SECURITY simplified

- v0.43.6 + ext v0.7.5 focus pivot — strip cloud + dashboard + login (preserved in legacy/), remove init comma-prompt, cull sidebar to 6 sections, README/SECURITY simplified
- remove internal planning docs from public repo

- v0.43.6 + ext v0.7.5: Memory protocol skill (AI proactively logs via amp_write) + Mermaid flow-chart for --html graph
- v0.43.6 + ext v0.7.5 focus pivot — strip cloud + dashboard + login (preserved in legacy/), remove init comma-prompt, cull sidebar to 6 sections, README/SECURITY simplified
- remove internal planning docs from public repo

- bump 0.43.6 → 0.43.7 (phantom-publish workaround)
- v0.43.6 + ext v0.7.5: Memory protocol skill (AI proactively logs via amp_write) + Mermaid flow-chart for --html graph
- v0.43.6 + ext v0.7.5 focus pivot — strip cloud + dashboard + login (preserved in legacy/), remove init comma-prompt, cull sidebar to 6 sections, README/SECURITY simplified
- remove internal planning docs from public repo

- v0.43.7 dist rebuild + remove lib/cloud + lib/commands/{cloud,dashboard,login} (moved to legacy/)
- bump 0.43.6 → 0.43.7 (phantom-publish workaround)
- v0.43.6 + ext v0.7.5: Memory protocol skill (AI proactively logs via amp_write) + Mermaid flow-chart for --html graph
- v0.43.6 + ext v0.7.5 focus pivot — strip cloud + dashboard + login (preserved in legacy/), remove init comma-prompt, cull sidebar to 6 sections, README/SECURITY simplified
- remove internal planning docs from public repo

- block internal planning docs from git
- v0.43.7 dist rebuild + remove lib/cloud + lib/commands/{cloud,dashboard,login} (moved to legacy/)
- bump 0.43.6 → 0.43.7 (phantom-publish workaround)
- v0.43.6 + ext v0.7.5: Memory protocol skill (AI proactively logs via amp_write) + Mermaid flow-chart for --html graph
- v0.43.6 + ext v0.7.5 focus pivot — strip cloud + dashboard + login (preserved in legacy/), remove init comma-prompt, cull sidebar to 6 sections, README/SECURITY simplified
- remove internal planning docs from public repo

- gitignore .ai-memory/ + rule files so memory survives branch switches (0.43.8)
- block internal planning docs from git
- v0.43.7 dist rebuild + remove lib/cloud + lib/commands/{cloud,dashboard,login} (moved to legacy/)
- bump 0.43.6 → 0.43.7 (phantom-publish workaround)
- v0.43.6 + ext v0.7.5: Memory protocol skill (AI proactively logs via amp_write) + Mermaid flow-chart for --html graph
- v0.43.6 + ext v0.7.5 focus pivot — strip cloud + dashboard + login (preserved in legacy/), remove init comma-prompt, cull sidebar to 6 sections, README/SECURITY simplified
- remove internal planning docs from public repo

- one-install bootstrap — extension auto-installs CLI + setup wires all 4 AI tools (CLI 0.43.9 + ext 0.7.7)
- gitignore .ai-memory/ + rule files so memory survives branch switches (0.43.8)
- block internal planning docs from git
- v0.43.7 dist rebuild + remove lib/cloud + lib/commands/{cloud,dashboard,login} (moved to legacy/)
- bump 0.43.6 → 0.43.7 (phantom-publish workaround)
- v0.43.6 + ext v0.7.5: Memory protocol skill (AI proactively logs via amp_write) + Mermaid flow-chart for --html graph
- v0.43.6 + ext v0.7.5 focus pivot — strip cloud + dashboard + login (preserved in legacy/), remove init comma-prompt, cull sidebar to 6 sections, README/SECURITY simplified
- remove internal planning docs from public repo

- one-install bootstrap — extension auto-installs CLI + setup wires all 4 AI tools (CLI 0.43.9 + ext 0.7.7)
- gitignore .ai-memory/ + rule files so memory survives branch switches (0.43.8)
- trust pass on dogfood feedback — init --help, sync CONTEXT.md drift, status hint, scanner exclusions, gitignore transparency, stale npm scripts audit, auto-capture default off (CLI 0.43.10 + ext 0.7.8)
- block internal planning docs from git
- v0.43.7 dist rebuild + remove lib/cloud + lib/commands/{cloud,dashboard,login} (moved to legacy/)
- bump 0.43.6 → 0.43.7 (phantom-publish workaround)
- v0.43.6 + ext v0.7.5: Memory protocol skill (AI proactively logs via amp_write) + Mermaid flow-chart for --html graph
- v0.43.6 + ext v0.7.5 focus pivot — strip cloud + dashboard + login (preserved in legacy/), remove init comma-prompt, cull sidebar to 6 sections, README/SECURITY simplified
- remove internal planning docs from public repo

- one-install bootstrap — extension auto-installs CLI + setup wires all 4 AI tools (CLI 0.43.9 + ext 0.7.7)
- gitignore .ai-memory/ + rule files so memory survives branch switches (0.43.8)
- silent version-skew backfill on every CLI command + gray import bug in setup
- trust pass on dogfood feedback — init --help, sync CONTEXT.md drift, status hint, scanner exclusions, gitignore transparency, stale npm scripts audit, auto-capture default off (CLI 0.43.10 + ext 0.7.8)
- block internal planning docs from git
- v0.43.7 dist rebuild + remove lib/cloud + lib/commands/{cloud,dashboard,login} (moved to legacy/)
- bump 0.43.6 → 0.43.7 (phantom-publish workaround)
- v0.43.6 + ext v0.7.5: Memory protocol skill (AI proactively logs via amp_write) + Mermaid flow-chart for --html graph
- v0.43.6 + ext v0.7.5 focus pivot — strip cloud + dashboard + login (preserved in legacy/), remove init comma-prompt, cull sidebar to 6 sections, README/SECURITY simplified
- remove internal planning docs from public repo

- infernoflow log auto-refreshes rule files — extension is now optional, not required
- one-install bootstrap — extension auto-installs CLI + setup wires all 4 AI tools (CLI 0.43.9 + ext 0.7.7)
- gitignore .ai-memory/ + rule files so memory survives branch switches (0.43.8)
- silent version-skew backfill on every CLI command + gray import bug in setup.mjs
- silent version-skew backfill on every CLI command + gray import bug in setup
- trust pass on dogfood feedback — init --help, sync CONTEXT.md drift, status hint, scanner exclusions, gitignore transparency, stale npm scripts audit, auto-capture default off (CLI 0.43.10 + ext 0.7.8)
- gitignore .cursor/, .vscode/mcp.json, developer-profile.json; untrack vscode-extension/out
- block internal planning docs from git
- v0.43.7 dist rebuild + remove lib/cloud + lib/commands/{cloud,dashboard,login} (moved to legacy/)
- bump 0.43.6 → 0.43.7 (phantom-publish workaround)
- v0.43.6 + ext v0.7.5: Memory protocol skill (AI proactively logs via amp_write) + Mermaid flow-chart for --html graph
- v0.43.6 + ext v0.7.5 focus pivot — strip cloud + dashboard + login (preserved in legacy/), remove init comma-prompt, cull sidebar to 6 sections, README/SECURITY simplified
- remove internal planning docs from public repo

## 0.42.1 — 2026-05-03

### Added
- **`infernoflow amp` subsystem** — first-class verbs for the AI Memory Protocol:
  - `infernoflow amp` (or `amp status`) — prints AMP conformance level, layout state (.ai-memory/ vs legacy inferno/), and entry breakdown by type.
  - `infernoflow amp migrate` — copies legacy `inferno/sessions.jsonl` into `.ai-memory/sessions.jsonl` with AMP-shape translation. Idempotent. Leaves the original untouched.
  - `infernoflow amp validate` — schema-checks every entry in `sessions.jsonl` against AMP v1.0 (type enum, msg ≤ 500 chars, ts as Unix-ms integer, ULID format, tool enum, confidence range). Surfaces parse errors and schema violations with line numbers.
  - `infernoflow amp version` — prints the AMP spec version (1.0).
- **README repositioned** — leads with "infernoflow is the reference CLI for AMP". New "AI Memory Protocol" section explaining `.ai-memory/` layout, wire format, and the migration path.
- **`amp` namespace added to `--help`** — joins contract / cloud / dev as the four subsystem dispatchers.

### Internal
- Verified end-to-end: legacy `inferno/sessions.jsonl` with `summary` / `agent` / `result` / non-AMP types → `infernoflow amp migrate` → AMP-shape entries on disk → `infernoflow amp validate` reports 3/3 conform → `infernoflow ask` finds them via the normalization layer.

## 0.42.0 — 2026-05-03

### Added
- **AMP-compliant on-disk format** — infernoflow now speaks the [AI Memory Protocol v1.0](docs/protocol/PROTOCOL.md) natively. New projects get `.ai-memory/sessions.jsonl` (the AMP canonical layout) instead of `inferno/sessions.jsonl`. Entries on disk use the AMP wire format: `msg` instead of `summary`, Unix-ms integer `ts`, ULID `id` on every entry, AMP type enum (gotcha/decision/attempt/note/detection/pattern), `meta` for tool-specific extras.
- **Lossless round-trip for infernoflow-specific fields** — `result`, `agent: "human"`, `auto: true`, and the extra entry types (`preference`, `theme`, `handoff`, `error`) are preserved via `meta.subtype` / `meta.result` / `meta.agent` / `confidence`. Read paths translate AMP shape back to infernoflow's familiar internal shape so the rest of the codebase doesn't need to change.
- **AMP injection markers** — auto-update of `CLAUDE.md`, `.cursorrules`, and `.github/copilot-instructions.md` now wraps the generated section with `<!-- AMP:START -->` / `<!-- AMP:END -->` so other AMP-compliant tools can edit-in-place without trampling each other.
- **Backward compat** — projects with the legacy `inferno/sessions.jsonl` keep working unchanged. Both layouts are read transparently; writes always target `.ai-memory/`.

### Internal
- `lib/amp/io.mjs` is the single source of truth for file paths, entry shape, ULID generation, and translation. ~270 lines, zero external dependencies. Plumbing for the upcoming `@amp/core` npm publish (Phase B) and `amp_*` MCP tool aliasing (Phase C).
- `infernoflow amp migrate` (coming in next release) will copy legacy `inferno/sessions.jsonl` → `.ai-memory/sessions.jsonl` with shape translation. Until then, projects can stay on the legacy layout indefinitely.

## 0.41.0 — 2026-05-03

### Changed
- **Command surface culled from 51 visible to 12.** `--help` now shows only the 5-command memory core (log/ask/switch/recap/status), 3 setup commands (init/watch/doctor), and 3 subsystem dispatchers (contract/cloud/dev). All 53 legacy command names remain callable as top-level aliases — backward compatible. K.I.S.S. first-impression for new users; full discoverability via `infernoflow commands`.
- **New namespace dispatchers** — `infernoflow contract scan` routes to the same handler as `infernoflow scan`. Same for `infernoflow dev publish`, etc. Run `infernoflow contract` or `infernoflow dev` with no verb to see the verbs in that namespace. The existing `cloud` dispatcher (with init/push/pull/status/dashboard subcommands) is untouched.
- **`infernoflow commands` regrouped** to advertise the new namespace structure: Memory / Watch / Setup at top level, then Contract / Cloud / Dev grouped with their verbs.

### Internal
- This is the first half of the move toward the AI Memory Protocol (AMP) — see docs/protocol/PROTOCOL.md. Phase A.2 (folder rename to `.ai-memory/`, AMP-compliant entry shape with ULIDs and `meta.subtype` for infernoflow extras) is up next.

## 0.40.6 — 2026-05-02

### Fixed
- **`infernoflow init` first-gotcha prompt is now bulletproof.** The original prompt accepted whatever you typed verbatim, so a confused user (Ron earlier today, after Ctrl+C'ing a stuck `--browser` login) could paste a multi-line shell command and end up with `node ../infernoflow-pkg/bin/infernoflow.mjs log "..."` saved as their first memory. The first interaction every new user has now:
  - **Detects shell-command-shaped input** (starts with node/npm/npx/git/cd/python/etc., or contains `&&`/`||`/`>`/`|` operators, or contains a Windows drive path) and re-prompts with a hint.
  - **Detects multi-line paste** and re-prompts asking for a single short sentence.
  - **Trims accidental leading prompt characters** (`> `, `$ `, `# `) — common when copy/pasting from terminal output.
  - **Treats input shorter than 3 chars as too short** (single keystrokes, accidental Enter).
  - **Handles Ctrl+C cleanly** — exits the prompt without leaving inferno/ in a half-state.
  - **Two-strike rule** — after two bad inputs we silently skip rather than block the install.
- Verified via 18-case unit test of the classifier covering all the failure modes.

## 0.40.5 — 2026-05-02

### Fixed
- **`infernoflow scaffold` ID consistency** — scaffold previously rejected `UserSearch` with "Invalid capability ID — use lowercase kebab-case", but every other contracts command (scan, adopt, freeze, contract.json itself) uses PascalCase IDs like `CreateItem`. Anyone seeing the existing capabilities and trying to scaffold a similar one was blocked. Now scaffold accepts kebab-case, snake_case, camelCase, PascalCase, or space-separated input and normalizes to the canonical PascalCase. Duplicate-detection matches either the canonical or the user-typed form.

## 0.40.4 — 2026-05-02

### Added
- **GitHub Action PR-comment v2** — the action now shows the matched file inline next to high-relevance gotchas, surfaces failed-attempts on the same surface as a "don't repeat" section, and adds an `infernoflow impact <cap>` tip when frozen capabilities are touched. Comment header now shows total session-memory size + gotcha/decision counts.
- **Idempotent comment marker** — the action embeds `<!-- infernoflow-action:pr-memory-check -->` so repeated runs reliably edit the same comment instead of risking duplicates from string-match drift.
- **`min-type: always`** — opt-in mode that posts the comment even when nothing relevant is in the diff (useful for docs/landing screenshots).

### Changed
- **`action/dist/index.js` rebuilt** from the new src. Workflow template now references `ronmiz/infernoflow@action-v2`.
- **Comment marker recovery** — v2 still recognises v1 comments (matches by title), so existing PRs migrate cleanly without leaving orphaned comments.
- **Action runtime cleanup** — replaced dead `upsertComment` workaround with proper PATCH support; HTTP helpers consolidated into a single `httpsRequest(method, ...)` with `httpsGet/Post/Patch` thin wrappers.

## 0.40.3 — 2026-05-02

### Added
- **`infernoflow watch` heuristic prompts (Plan Part 4 Level 2)** — the watcher now surfaces "log this?" tips when it spots patterns that usually indicate gotchas, on top of the existing debounced auto-suggest:
  - Same file edited 5/12/25 times in a session → "stuck on something?" with a gotcha-log hint
  - Dependency manifest changed (package.json, Cargo.toml, go.mod, requirements.txt, Pipfile, Gemfile, composer.json, lockfiles, etc. — 18 files total) → suggests logging the decision
  - Test file deleted (under `tests/`, `test/`, `__tests__/`, `spec/`, or matching `*.test.*` / `*.spec.*`) → suggests logging why
- **`--no-tips` flag** — disables the heuristic prompts while keeping the auto-suggest behaviour. `--silent` continues to disable all output.

### Changed
- **`watch` default directories** include `tests`, `test`, `__tests__`, `spec` so test-file removal is detected without manual `infernoflow watch tests` invocations.
- **Non-recursive project-root watcher** added under the hood so dependency-manifest changes are caught regardless of which subdirectory was passed to `watch`.
- **Per-file 250ms debounce** on event handling — fs.watch fires multiple events per save on most platforms; the watcher now collapses them so edit-count thresholds and dependency-tip prompts don't double-fire.

## 0.40.1 — 2026-05-02

### Fixed
- **`infernoflow login` default reverted to GitHub Device Flow** — 0.40.0 had the experimental Supabase browser-OAuth flow as the default, which hung waiting for the localhost callback when the user's Supabase project didn't have the redirect URLs in its allow-list. Default is now the proven Device Flow (identity + anon-key cloud writes); the browser-OAuth path is opt-in via `infernoflow login --browser`.

## 0.40.0 — 2026-05-02

### Added
- **Experimental Supabase JWT auth (`infernoflow login --browser`)** — opens your browser to Supabase's GitHub OAuth, captures the session via a one-shot localhost callback (port range 47655–47659), and stores the JWT + refresh token. After this, cloud writes are authenticated under your `auth.uid()` and the per-user RLS policy `auth.uid() = user_id` becomes enforceable. Opt-in until end-to-end verified against a real Supabase project.
- **Automatic token refresh** — `pushEntry` calls `refreshSessionIfNeeded()` before each write, hitting `/auth/v1/token?grant_type=refresh_token` within 5 minutes of expiry. Falls back silently to anon-key dev mode if refresh fails so local logging is never blocked.
- **Tagged credentials schema** — `mode: "supabase" | "device-flow"` with full backward-compatible reads of pre-v0.40 single-`access_token` files. New `getSupabaseAccessToken()` helper for synchronous JWT lookup with expiry awareness.
- **`doctor` full credential-state recognition** — distinct messages for not-logged-in, supabase-authenticated, identity-only device-flow, and legacy schema (with re-login nudge).

### Changed
- **Default `infernoflow login` is unchanged** — still GitHub Device Flow, still works exactly as it did in v0.38–0.39. The new browser-OAuth path is opt-in via `--browser` until the Supabase project setup (allow-list URLs, GitHub provider, schema apply) is confirmed working end-to-end.
- **`scripts/supabase-schema.sql`** — `user_id` now defaults to `auth.uid()` so authenticated writes (when you opt in) auto-populate it. Schema is fully idempotent. Both RLS policies retained: "Users own their entries" enforces the authenticated path; "Anon can insert (dev mode)" keeps the device-flow path working.
- **`whoami`** prints the auth mode (Supabase JWT vs identity-only) and JWT expiry when present.

### Required setup before `--browser` works
On your Supabase project, one-time:
1. Authentication → Providers → enable GitHub.
2. Authentication → URL Configuration → Redirect URLs: add `http://localhost:47655/callback` through `http://localhost:47659/callback`.
3. SQL Editor → paste and run `scripts/supabase-schema.sql` (idempotent).

Then: `infernoflow logout && infernoflow login --browser`. If anything misbehaves, plain `infernoflow login` still works.

## 0.39.0 — 2026-05-02

### Added
- **Memory-mode-aware `status`** — no longer prints "✘ contract.json not found" as if something is broken. In memory mode (the default since v0.37.0) it shows entries/gotchas/decisions/attempts/last-entry plus a next-step prompt. JSON mode equivalent.
- **`doctor` router-integrity check** — scans `bin/infernoflow.mjs` for every imported command module and verifies the file exists. Catches the "vapor commands" class of regression where the CLI advertises commands whose implementation was deleted.
- **`doctor` `.gitignore` sanity check** — flags missing `node_modules/` exclusion (the kind of thing that lets 5,200+ dependency files leak into git).
- **`doctor` correct cloud-credential detection** — reads `~/.infernoflow/credentials.json` (the real path), shows logged-in user, and warns when token has expired.
- **Honest cloud documentation** — `lib/cloud/supabase.mjs` header, `login` success message, and `scripts/supabase-schema.sql` now accurately describe the anonymous-token write model rather than implying authenticated RLS that isn't enforced.

### Changed
- **README repositioned** to lead with session memory (the actual product per `package.json` description and the strategic plan), with capability contracts as a secondary track. Added 5-command core table, badges, MCP-tools list expanded from 4 to the actual 9 tools registered by the server, cloud sync section with auth-model disclosure.
- **`doctor` memory-mode awareness** — scenarios/changelog/CONTEXT.md checks now short-circuit to "n/a in memory mode" instead of warning, since none of those exist by design in memory-mode projects.

### Fixed
- **`doctor` crashed on launch** with `Error: The requested module '../ai/providerRouter.mjs' does not provide an export named 'detectAvailableProviders'`. Added the missing function (env-var-based provider detection).
- **`uninstall` crashed** with `hooks.every is not a function` when `.cursor/hooks.json` used the newer object-keyed-by-event format instead of a flat array. Now normalises both shapes.

## 0.38.16 — 2026-05-02

### Fixed
- **Catastrophic recovery** — v0.38.9 was an accidental wipe commit that removed 5,349 files (1.1M lines) from git tracking. v0.38.15 was a partial recovery that still had `vscode-extension/node_modules/` tracked. v0.38.16 is the clean shipping release.
- **Restored 16 missing command modules** that had been deleted in `ba537ba` (Polar.sh checkout work) and never added back: `ai`, `ask`, `ci`, `cloud`, `demo`, `explain`, `feedback`, `monorepo`, `notify`, `scaffold`, `stats`, `test`, `theme`, `uninstall`, `upgrade`, `watch`. Plus `lib/telemetry.mjs` and `lib/theme/scanner.mjs`. Recovered from `v0.35.9` (commit `a5a648f`).
- **Removed 16 vapor command entries** from the CLI router that pointed at module files that have never existed (`agent`, `audit`, `export`, `health`, `link`, `onboard`, `pr-comment`, `report`, `scout`, `share`, `snapshot`, `synthesize`, `team-sync`, `version`, `vibe`, `adoptWizard`). Previously `infernoflow share` etc. crashed with "Cannot find module"; now `--help` lists 51 commands and every one resolves to an actual file.
- **Re-applied the v0.38.9 await fix** in `lib/commands/log.mjs` — `pushEntry` is now properly awaited so short-lived `log` invocations don't exit before the cloud push completes.
- **`log` and `ask` arg parsing** — both commands were including the command name itself in their text input (e.g. `Logged: log API returns ...`). No
