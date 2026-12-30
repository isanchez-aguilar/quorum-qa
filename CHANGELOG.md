# Changelog

All notable changes to Quorum are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Until 1.0, a minor version may change
configuration or report formats; each such change is listed here.

## [Unreleased]

### Added
- `runtime.layout` measures every configured flow at common phone and desktop sizes, with no model calls, and reports layout defects that are new at head: words split across lines, cut text, headings that lose part of their text, sideways scroll, lists left with almost no room to scroll and blocks a few pixels off their column. Off by default.
- The UI detail catalogue gains UI-27 to UI-32 (words, headings and page grid) and V-12 to V-15 (screen sizes, checks that cannot fail, accessibility tree versus pixels, screens that measured nothing).
- The UI detail catalogue gains UI-38 and UI-39 (labels over photos, the account's day) and V-17 to V-20 (reading a log's tail, stale baselines, cold first visits, outdated help text). A test keeps its ids unique and every entry checkable.

## [0.1.2]

### Changed
- `--diff <base>...<head>` (and `..`) accepts any existing commit or branch as its head. Diff context, verification, provider worktrees and deterministic checks use that revision; `--trust-head-config` also reads that revision. Non-HEAD ranges fall back to Git context instead of the checkout's CodeGraph index.
- Skipped coverage records per-file causes and counts in Markdown and SARIF: exhausted call budget, run deadline, unavailable providers, unusable responses, or missing diff content. Budget and deadline omissions suggest increasing the relevant limit or reviewing a narrower lane.
- Generated test snapshots (`*.snap` and anything under `__snapshots__/`) are excluded from text review, like binary files: they no longer spend prompt budget or show up as truncated hunks. They are listed under "Generated snapshots" in the coverage section, the warnings and the SARIF notifications, and do not make the run incomplete (a snapshot-only diff exits 0). Set `includeSnapshots: true` in the trusted config to review them.
- A deterministic check that fails with none of the change's files named in its output keeps its FAILED status, count, SARIF error level and late-checks warning, and gains a neutral note, "no changed file named in its output; origin unknown", in the report line and in the evidence sent to the models. It is a hint only: a removed export surfaces in an unchanged consumer, and some runners print no paths. File matching is by whole name, case-insensitive. Setup commands are never annotated.
- When the repository's `package.json` has a `test` script and none of the configured checks runs a test runner or a `test` script, the review warns that a broken test would still report 0 failed deterministic checks, and `quorum doctor` reports it as `checks.tests` with the fix: add a check that runs the affected packages' tests.

### Documentation
- The README opens with an animated demo of a real run on a synthetic repo (`docs/demo/`), with the recorder and renderer that rebuild it.

## [0.1.1]

### Fixed
- `--diff` accepts ranges with ancestry suffixes, such as `HEAD~1...HEAD` and `main~~...HEAD`; `--since` accepts one commit with them, such as `HEAD~1`. `^` stays rejected, because it is the escape character of `cmd.exe` on Windows.
- `--since` given a range now fails with a usage message instead of an unexpected error.

### Documentation
- The README is now a short landing page: the problem, a quick start, a report example, how it works, benchmarks and an FAQ. The full reference moves to `docs/REFERENCE.md`.
- Issue and pull request templates.

## [0.1.0] — first public release

### Review
- `quorum review` runs a cascade of AI reviewers over a git diff (every mode except `runtime` without `--visual` and `refactor --deterministic-only`, which call no model):
  - Gemini through Antigravity (`agy`), Codex, Claude Code and an optional local Qwen server.
  - The stages are triage, review and confirmation by a different model family.
  - It reports only findings whose evidence is verified against the code.
- Modes: `general` (the default), `feature` (acceptance criteria from a spec), `redesign`, `bughunt`, `contract`, `refactor` and `runtime` (locked-down Playwright containers that compare base and head).
- Sensitive chunks (money, auth, permissions) get a second review from another family when triage finds nothing.
- An optional reproduction lane proves a BLOCKER with a failing test in a container with no network.
- Exit codes:
  - `0`: complete with no failing BLOCKER or error-severity rule match; for refactor and runtime, also NO BEHAVIOUR CHANGE FOUND, NO NEW RUNTIME PROBLEMS FOUND or the advisory SUSPECT;
  - `1`: a BLOCKER or error-severity rule match, refactor NOT EQUIVALENT, or NEW RUNTIME PROBLEMS;
  - `2`: incomplete coverage (including a check timeout), refactor or runtime UNKNOWN, nothing to review, or a tool or config error.
  - A failed repository check never changes the exit code.

### Setup and operation
- `quorum init` detects the package manager, scripts and default branch, and writes `quorum.config.json`.
- `quorum doctor` checks providers, logins, permissions, the container runtime and Windows path length.
- Repository checks run in a disposable worktree, in parallel with triage. Each check has a timeout, and a check that a task runner replayed from its cache is labelled as cached.
- `--dry-run` shows models, calls and budget before anything is spent. The call budget scales with the size of the diff.
- Reports come as Markdown, JSON and SARIF 2.1.0.
- `quorum suppress` records reviewed false positives.
- `quorum rules propose` mines recurring verified findings into deterministic rules.
- Model output that was dropped is kept in the report and on disk instead of being lost.

### Safety
- Providers run read-only: the cloud CLIs use your own logins, and Qwen is a local server you run. Quorum never asks for or stores API keys.
- Configuration is read from the merge-base by default, so a pull request cannot change the commands that review it. `--trust-head-config` reads it from HEAD instead, for your own repositories only.
- A checkout guard aborts the run if anything writes to your working tree.
