# Quorum reference

Quorum runs several AI coding CLIs over a git diff and reports only findings verified against the repository code. It classifies each finding as introduced, pre-existing, or improvement, dropping reports with hallucinated files, drifted line numbers, or mismatched quotes. For blockers, it can optionally generate and execute reproduction tests in an isolated container.

## Status

The [synthetic benchmark suite](BENCHMARKS.md) measures recall, clean-change noise, severity, calls and wall time. Preview its cost with `node bench/run.mjs --dry-run` after building. Its twelve cases use general review by default; `--mode feature` retains the specifications for feature audits.

Milestones M0 through M6 (v1) are implemented and merged, together with the later bughunt, contract, refactor and runtime modes, suppressions and rule mining.

Verified on a real machine (Windows 11, agy 1.2.x, codex 0.160.0, Claude Code 2.1.285, a local Qwen server):
- `quorum doctor` and `quorum doctor --probe`
- End-to-end `quorum review --mode feature` smoke runs with real providers
- The reproduction lane and escape test under Docker Desktop (engine 29.8.1, Linux): a real BLOCKER was confirmed by a second model family and reproduced by a failing test
- Qwen: doctor probe against a real local server (one chat completion)
- Claude Code: CLI present; review blocked by an expired login on the test machine
- A pnpm + Turbo monorepo (Windows): `quorum init`, setup and checks in a disposable worktree, and general reviews of real pull requests with a cross-family second pass

Not verified:
- a full review through the Qwen or Claude adapters
- Linux and macOS hosts with real providers (automated CI tests run on Windows and Linux)
- Podman
- npm and Yarn repositories

## Requirements

- Node 22 or later
- Git
- pnpm, only to build from source
- Your own logins for the providers you configure: Antigravity (`agy`), OpenAI Codex (`codex`) and optionally Claude Code (`claude`)
- Docker (optional, required for containerized `--reproduce`)
- A local OpenAI-compatible model server such as Qwen at `http://127.0.0.1:8080/v1` (optional, triage only; its findings never stand alone)

## Install

```sh
npm install --global quorum-qa
quorum --help
```

The package is `quorum-qa`; the command it installs is `quorum`. To try it without installing: `npx quorum-qa --help`.

## Install from source

```sh
git clone https://github.com/isanchez-aguilar/quorum-qa.git
cd quorum-qa
pnpm install
pnpm build
node bin/quorum.js --help
```

### Claude Code plugin (optional)

The repo is also a Claude Code plugin marketplace with a `/quorum` skill. It runs `quorum doctor`, always shows a `--dry-run` plan first, and asks before spending provider quota:

```sh
claude plugin marketplace add isanchez-aguilar/quorum-qa
claude plugin install quorum@quorum
```

## Quick start

For a new repository, follow [Using Quorum on a repository](USING-QUORUM-ON-A-REPO.md). From that repository's root, generate the configuration:

```sh
quorum init --dry-run
quorum init
```

Use `npm link` in the Quorum checkout after building, or invoke
`node <quorum-checkout>/bin/quorum.js` from the target repository.
`init` detects the package manager and existing typecheck, lint and test scripts,
adds `.quorum/` to `.gitignore`, prints the agy read permission to add manually,
and runs doctor without probes. It never edits home settings. `--force` replaces
an existing config; `--dry-run` writes nothing and skips diagnostics.
When a test script exists it sets `budget.checkTimeoutSeconds` to 600.
Commit `quorum.config.json` and `.gitignore` **on the base branch first**:
reviews trust configuration from the merge-base. Then preview the first review:

```sh
quorum review --diff origin/main...HEAD --dry-run
```

General review is the default without `--mode` or `--spec`; it reviews real
defects without acceptance criteria. `--spec <file>` alone selects feature mode,
and explicit `--mode feature` still requires a specification.
You can also edit the generated configuration, for example:

```json
{
  "setup": [["pnpm", "install", "--frozen-lockfile", "--prefer-offline"]],
  "checks": [["pnpm", "typecheck"], ["pnpm", "test"]],
  "tiers": {
    "triage": ["agy:gemini-4-hydrogen-low", "qwen"],
    "review": ["agy:gemini-4-carbon-high", "claude:sonnet"],
    "confirm": ["codex", "claude:opus"],
    "visual": ["agy:gemini-4-carbon-high"]
  }
}
```

Optional `setup` argv commands install dependencies in the fresh HEAD worktree before checks. A failed setup fails the checks phase and still permits review. Setup executes install scripts unless the command disables them; `--no-checks` skips both setup and checks. `budget.maxCallSeconds` defaults to 300 (30–1800), capped further by remaining run time.

`budget.checkTimeoutSeconds` sets the limit for **each** setup/check command
(integer 30–3600, default 120), including checks running alongside triage.
For longer suites, use `"budget": { "checkTimeoutSeconds": 600 }`, as this repo does.
A timeout reports `TIMED OUT after <N>s` using the configured limit, counts
separately from failures and makes coverage **INCOMPLETE** (exit 2 unless a
BLOCKER or error-severity rule match requires exit 1; a check that exits non-zero is shown in the report but never changes the exit code).
The warning says `check "<argv>" timed out after <N>s; raise budget.checkTimeoutSeconds`.
Confirmation prompts identify the timeout; JSON and SARIF retain `timedOut` and
include `timeoutMs` on every check. SARIF also includes timeout notifications.
When a task runner replayed its cache (a Turbo `Cached: N cached` summary or `>>> FULL TURBO`,
Nx "read the output from the cache"), a passed check reads
`passed (exit 0; cached: N of M tasks replayed from the Turbo cache)`. Detection reads the full
output; a failed check is never labelled. A shared cache (for example a
main checkout's `.turbo/cache`) is hash-correct; add `--force` to the check command in
`quorum.config.json` if the repository wants a fresh run every time.
Refactor uses `refactor.timeoutSeconds`; runtime keeps its own timeouts.

Review speed: `budget.concurrency` is an integer from 1 to 6 (default 3).
Independent chunks' first triage passes overlap; results are merged in chunk
order. Fallbacks, local-model second passes and confirmation remain sequential.
Each wave reserves the worst-case triage, retry and review-fallback calls for
every chunk. When the remaining triage budget cannot cover at least two chunks,
the next chunk runs sequentially with its usual retries and fallbacks.
Set `budget.concurrency: 1` for the previous triage schedule.

Setup and checks run sequentially in their own disposable worktree, concurrently
with triage by default. Triage prompts say that checks are running and omit their
output; escalation and confirmation wait for the failed-check summary. Failed
checks add a warning that triage ran without that context. A failed check whose output names none of the change's files is annotated "no changed file named in its output; origin unknown"; that is a hint, not a verdict. The timeout and exit
policy above applies in both modes. `--sequential-checks` (or `budget.sequentialChecks: true`)
restores checks before triage and the previous prompt text. Refactor still waits
for its evidence; runtime and `--no-checks` retain their existing behavior.

Markdown and JSON include `durations` for checks, triage, escalation,
confirmation and total (milliseconds in JSON). The CLI prints elapsed time on
stderr only when stderr is an interactive terminal or `--verbose` is passed.
Overlapping phases are not added to calculate total. The new prompt text
makes the prompt-keyed cache cold after upgrading in parallel-checks mode.

The default call budget is `clamp(3 x review chunks, 12, 40)`. An explicit
`budget.maxCalls` in the trusted config always pins the limit (1–200), including
an explicit 12; a `budget` section without `maxCalls` still scales automatically.
Runtime and refactor `--deterministic-only` keep the plain default of 12.
`--dry-run` shows the resolved limit and its source; real runs announce auto limits
above 12 on stderr, and Markdown/JSON reports include the resolved number and
whether it was automatic. `--no-cache` does not affect scaling. Time limits,
the confirmation reserve and provider quota-floor skipping are unchanged.

Generated snapshots (`*.snap`, anything under `__snapshots__/`, and Drizzle migration metadata `**/meta/*_snapshot.json` and `**/meta/_journal.json`) are excluded from text review by default, listed under "Generated snapshots" in the coverage section, the warnings and the SARIF notifications, and do not make a run incomplete. They are excluded before the raw diff's 512 KiB cap, preserving that budget for source files. Set `includeSnapshots: true` in the trusted config to review them like any other file; their bytes then count toward the cap.

`context.provider` defaults to `"git"`; set it to `"codegraph"` to add bounded, possibly stale symbol/caller context from an existing `.codegraph/` index and a shell-free CodeGraph executable on PATH (Quorum never creates or updates the index and falls back to git when unavailable).

Check provider and model availability:

```sh
node bin/quorum.js doctor
node bin/quorum.js doctor --probe
```

Review a large range by area with repeatable `--paths <pathspec>` in general or feature mode:

```sh
quorum review --diff origin/main...HEAD --paths apps/api --paths 'apps/web/src/**'
```

Paths and globs are repository-relative Git pathspecs passed after `--` to both diff commands, before size limits. Empty patterns, absolute paths and `..` segments are rejected. The report header records the selection; COMPLETE covers only selected files. Checks still run at repository scope, and feature criteria still come from the supplied spec. Other modes reject `--paths`. It also works with `--since`.

Review diffs:

```sh
# Plan the review and estimate budget without calling providers
node bin/quorum.js review --mode feature --diff origin/main...HEAD --spec docs/spec.md --dry-run

# Feature review against acceptance criteria
node bin/quorum.js review --mode feature --diff origin/main...HEAD --spec docs/spec.md

# Check business rules against code and UI copy
node bin/quorum.js review --mode contract --rules docs/business-rules.md --copy src/ui --diff origin/main...HEAD

# Hunt pre-existing bugs in unchanged code around the diff (default radius: 40 lines)
node bin/quorum.js review --mode bughunt --diff origin/main...HEAD --radius 40

# Compare tests, public exports and dependents without provider calls or logins
node bin/quorum.js review --mode refactor --diff origin/main...HEAD --deterministic-only

# Add the normal model cascade to the refactor evidence
node bin/quorum.js review --mode refactor --diff origin/main...HEAD

# Redesign review auditing feature parity and visual assets
node bin/quorum.js review --mode redesign --diff origin/main...HEAD --inventory docs/old-features.md --images shots/

# Propose rules from recurring verified findings, without calling a model
node bin/quorum.js rules propose --min 3 --days 90 --out proposed-rules.md
```

Review a proposal's examples and noise estimate, then manually add accepted entries
to `quorum.rules.json` at the repository root:

```json
{
  "rules": [
    { "id": "no-debug-call", "pattern": "console\\.log\\(", "message": "Remove debug output", "severity": "warning", "paths": ["src/**"] }
  ]
}
```

Rules run on added lines before models. They are read from the merge-base, so
deleting or weakening a rule in a PR does not bypass it. `--trust-head-config`
uses committed HEAD; `--no-checks` skips rules. Each pattern has a one-second
worker timeout; lines over 2000 characters are skipped with a note. Timeouts warn.
Error-severity matches exit 1; warnings do not change the exit code.

`.quorum/findings.jsonl` contains local verified-finding history **including code
quotes**. Keep it local and git-ignored. It is capped at 5 MiB and retains the
newest half when full. `rules propose` requires findings from at least two runs
and two files; it never writes `quorum.rules.json` or calls a model. The default
90-day window and minimum of three can be changed; `--json` prints structured
proposals. Generated rules start as warnings and still need human review.

## How a review works

Refactor mode runs setup and the test command in separate merge-base and HEAD
worktrees. Optional `refactor` configuration accepts `testCommand` (an argv array)
and `timeoutSeconds` (default 600, range 30–3600). Without an explicit command,
the reproduction command supplies the suite runner with file-specific selectors
removed: positional test paths/names, `{file}`/`{testFile}`, `-t`,
`--testNamePattern`, `--testPathPattern(s)`, `--runTestsByPath`, and old
`--outputFile` destinations. Launcher prefixes and common suite options such as
`--config` are preserved; use an explicit command for custom launchers, for
example `"refactor": { "testCommand": ["pnpm", "vitest", "run"], "timeoutSeconds": 600 }`.
Both runners must write Vitest/Jest-compatible JSON; console prose is
never treated as test evidence. Configure setup to install each revision's own
dependencies. `--no-checks` is incompatible with refactor and exits 2.

Refactor reports **NOT EQUIVALENT** (exit 1), **SUSPECT** (exit 0),
**NO BEHAVIOUR CHANGE FOUND** (exit 0), or **UNKNOWN** (exit 2).
Tests and model review cannot prove equivalence. Test edits/removals and missing
test dependents remain suspect; tests fixed at HEAD are reported without implying
equivalence. `--allow-api-change` lists API breakage as an allowed note.
Use `--mutation` to sample changed source lines deterministically in the disposable
HEAD worktree. It adds up to `maxMutants` suite runs (default 8), with no provider
calls of its own. Combine it with `--deterministic-only` for zero provider quota.
Optional configuration: `"mutation": { "maxMutants": 8, "budgetSeconds": 300 }`
inside `refactor`; ranges are 1–25 mutants and 30–3600 seconds. Configuration
alone does not enable sampling. Survivors warn that tests do not pin the changed
code and yield SUSPECT, never NOT EQUIVALENT by themselves. Invalid mutants,
skips and budget exhaustion are notes only. This is lexical sampling, not proof
of equivalence; ambiguous syntax, interpolated templates and long lines may be
omitted.

- **Deterministic checks:** Configured linters, typecheckers, and test suites run in a separate disposable worktree alongside triage; escalation and confirmation wait for their evidence. Use `--sequential-checks` to run them first.
- **Cascade:** Diff chunks go to a cheap triage model first. A finding escalates to the confirm tier when it is a BLOCKER, touches a focus area (money, auth, permissions), has low confidence, or comes only from a local model; unparseable answers go to the review tier.
- **Verifier:** Every finding must point at a real file inside the repo, and its quote must match the code (exactly, or near-exactly with the same operators, literals and identifiers). Anything else is dropped.
- **Dedupe:** Findings merge only on a strong textual match a few lines apart. Similar-looking findings are kept separate and marked as possibly related, and the confirm tier decides whether they are the same defect. Only independent agreement across model families raises confidence.
- **Coverage:** Quorum tracks reviewed files, skipped files, truncated hunks, and lost findings, failing closed if limits prevent full diff coverage. Each skipped file records its cause, with a one-line count per cause in Markdown. JSON exposes `coverage.skippedFileReasons` as `{ file, reason }` entries; SARIF includes these entries and `skipReasonCounts` under `runs[].properties.coverage`. Causes are `budget-exhausted`, `run-deadline-reached`, `no-provider-available`, `no-usable-response`, and `no-diff-content` (nothing fits the prompt or the diff is missing). Counts include each file once per cause; different chunks of one file can have different causes. A blocked fallback records the budget or deadline that prevented it; otherwise invalid responses take precedence over an exhausted provider list. Budget omissions suggest raising `budget.maxCalls`; deadline omissions suggest raising `budget.maxMinutes` (the run-time setting, not `maxRunMinutes`). Both suggest reviewing per lane with a narrower `--diff`.
- **Reproduction:** For confirmed blockers, `--reproduce` attempts to generate and run an isolated test that fails at HEAD and passes at base.

## Safety model

- **Read-only providers in disposable worktrees:** Reviewers run in isolated git worktrees under `.quorum/worktrees/` and never write to the working checkout.
- **Checkout guard:** Quorum snapshots `git status` and HEAD before and after provider calls, aborting immediately if working tree changes occur.
- **Config read from the merge-base:** `quorum.config.json` is loaded from the merge-base of the diff range to prevent untrusted PR branches from defining check commands. Use `--trust-head-config` only for your own repos.
- **Checks run the change's code:** Configured deterministic checks execute the reviewed revision's code in a disposable worktree; use `--no-checks` for untrusted changes.
- **Reproduction in an isolated container:** Untrusted reproduction tests execute inside Docker or Podman with a read-only root, read-only dependencies, dropped capabilities, and no network access.
- **Host execution only with confirmation:** Without a container, reproduction runs on the host only after an interactive per-test confirmation; `--no-host-prompt` defaults to no.

## Exit codes

- `0` = complete coverage with no failing BLOCKER or error-severity rule match
- `1` = a BLOCKER or error-severity rule match remains
- `2` = incomplete coverage (including check timeouts) without an exit-1 condition, nothing to review, or tool/config/usage error

## Flags

`--diff <base>...<head>` reviews from the merge-base to the selected head;
`<base>..<head>` uses the exact base (refactor mode always uses the merge-base).
For example, `--diff main...lane-branch` reviews one lane without switching your
checkout. Code reads, verification, provider worktrees and deterministic checks
use the selected head commit. The default and `--since` still end at `HEAD`.
Non-HEAD reviews use Git context rather than a potentially unrelated CodeGraph
index in the current checkout. Explicit attachments (`--spec`, `--inventory`,
`--rules`, `--copy`, `--images`) still come from the paths you supply.
Missing head refs fail before checks or provider calls.

| Command | Flag | Description |
|---|---|---|
| `review` | `--mode <general\|feature\|redesign\|bughunt\|contract\|refactor\|runtime>` | Default general; `--spec` alone selects feature. Runtime: deterministic base/head comparison; optional advisory visual review |
| `review` | `--deterministic-only` | Refactor evidence without provider calls |
| `review` | `--mutation` | Refactor only: up to maxMutants extra suite runs (default 8); survivors yield SUSPECT |
| `review` | `--allow-api-change` | List refactor API breakage without failing for it |
| `review` | `--radius <n>` | Bughunt lines before/after each hunk; default 40, clamped to 1-200 |
| `review` | `--paths <pathspec>` | Repeatable Git pathspec; limits diff, files, chunks and coverage in general/feature modes |
| `review` | `--diff <range>` | Git range to review, e.g. origin/main...HEAD or main...lane-branch; the head can be any existing commit or branch |
| `review` | `--spec <file>` | Spec with the acceptance criteria (feature) |
| `review` | `--inventory <file>` | Inventory of the old features (redesign) |
| `review` | `--images <dir>` | Screenshots to review (redesign) |
| `review` | `--rules <file>` | Glossary and copy rules |
| `review` | `--copy <file-or-dir>` | UI copy to check against the rules (contract; up to 50 files of 64 KiB each, no symlinks) |
| `review` | `--author <name>` | Who wrote the change: claude, codex, gemini, qwen or a family (anthropic, openai, google, local) |
| `review` | `--since <sha>` | Re-review only the changes since this commit |
| `review` | `--dry-run` | Print the plan and spend nothing |
| `review` | `--reproduce` | Try to reproduce BLOCKERs with a failing test |
| `review` | `--allow-unproven` | Waive BLOCKERs only without cross-family confirmation. Cross-family BLOCKERs fail even when reproduction is unproven |
| `review` | `--no-host-prompt` | Never authorizes host execution; automatic "no" (unproven) |
| `review` | `--out <report.md>` | Markdown output (default .quorum/reports/<runId>.md) |
| `review` | `--strict-flows` | Runtime only: newly broken stable steps fail with exit 1 |
| `review` | `--visual` | Runtime only: capture and send screenshots to selected image-capable providers; advisory only |
| `review` | `--format json` | Runtime only: full comparison and verdict as JSON (also `--json`) |
| `review` | `--sarif <file>` | SARIF 2.1.0 output |
| `review` | `--json` | Print the full review result |
| `review` | `--no-cache` | Bypass cache reads and writes |
| `review` | `--no-checks` | Skip deterministic checks; use with untrusted changes |
| `review` | `--verbose` | Print completion timing on non-interactive stderr; durations always remain in Markdown/JSON metadata |
| `review` | `--sequential-checks` | Finish setup and checks before triage; also configurable as `budget.sequentialChecks: true` |
| `review` | `--trust-head-config` | Use config committed at the reviewed head (own repos only) |
| `doctor` | `--probe` | Run one read probe per provider (spends quota) |
| `doctor` | `--json` | Print the diagnostic check list as JSON |
| `init` | `--dry-run` | Print the proposed config and gitignore change without writing or diagnostics |
| `init` | `--force` | Replace an existing config; preserve existing gitignore entries |
| General | `--help` | Print this help |
| General | `--version` | Print the version |

## Runtime review (R0–R3, R5 V0–V1)

`quorum review --mode runtime --dry-run` validates the trusted config's `runtime`
block and prints the start argv, readiness URL, flow/step counts, timeouts, image
and resource limits. It never prints fill values. `start`, `readyUrl` and `flows`
are required only in runtime mode; a block alone does not select the mode.
See [RUNTIME-PLAN.md](RUNTIME-PLAN.md) for the declarative flow format.
Use synthetic test data and idempotent flows.

`quorum review --mode runtime --diff main...HEAD` runs each configured flow twice
at merge-base and head inside the pinned Playwright container. It compares stable
observations deterministically, with no provider calls. New browser problems
produce **NEW RUNTIME PROBLEMS** (exit 1); pre-existing problems and blocked
external hosts are informational. A newly broken step or flaky flow produces
**SUSPECT** (exit 0). Use runtime-only `--strict-flows` to make newly broken steps
fail with exit 1. Unavailable or incomplete evidence produces **UNKNOWN** (exit 2),
unless a confirmed new problem already requires exit 1; both reasons are listed.
**NO NEW RUNTIME PROBLEMS FOUND** (exit 0) names only the covered flows.

Markdown is printed and saved with `--out <report.md>` (default
`.quorum/reports/<runId>.md`); `--sarif <file>` adds SARIF. `--json` or runtime-only
`--format json` prints the full result, including `runtime.comparison`, verdict,
reasons and a bounded JSON model summary. Fill values are redacted from evidence.
The app must work offline with loopback services; flows must be idempotent.
`--no-checks` is incompatible because runtime mode must run the app.
`--spec`, `--inventory`, `--images`, `--rules`, `--deterministic-only`,
`--allow-api-change` and `--mutation` are rejected in runtime mode. Provider/cache/
reproduction options (`--author`, `--probe`, `--no-cache`, `--reproduce`,
`--allow-unproven`, `--no-host-prompt`) are also rejected.

`runtime.screenshots: true` captures JPEGs locally; it calls no model. Images are
kept under `.quorum/runtime-shots/<runId>/<base|head>/` (which must be git-ignored),
with up to 10 per flow, 300 KiB each and a fair share of 6 MiB per side. Markdown
and JSON list paths, sizes and hashes; unpaired images are flagged, never embedded.
Both runs capture at 1280x800; only run 1 is stored. Capture failures and image
caps add notes without changing deterministic coverage. Use test data only:
pixel content is not redacted. Omit this setting or set `false` to disable capture
unless `--visual` is present.
Infrastructure failures and truncated evidence make a flow incomplete. Run notes appear in the
comparison and report. Published text removes URL queries, fragments, userinfo,
absolute filesystem directories and long token-like values before display caps.
HTTP resource paths retain their route identity.

`runtime.layout: true` measures the page after every step that can change it, at ten
common sizes (seven phones from 320 to 414 px wide, three desktops), and calls no
model. Set `"layout": { "viewports": [[360, 800], [1366, 768]] }` for your own 1–20
sizes, each side 240–3840. It reports a word split across lines, text cut without an
ellipsis, a heading that loses words even with one, a page that scrolls sideways, a list
left with almost no room to scroll on a page that cannot scroll either, and
a block a few pixels off the left edge of
its column inside `main`. Only defects that are new at head fail the review. Sizes
change the width, not the device: touch and user agent stay those of a desktop.
More than ten problems in one measurement, or a size that could not be measured,
makes the flow incomplete.

`--visual` is the only switch that sends runtime screenshots to models. It implies
capture even with `runtime.screenshots: false`. Run
`quorum review --mode runtime --diff main...HEAD --visual --dry-run` first: it
prints the maximum calls and images, allowed families and screenshot recipients
without running the app or providers. The live consent line names the providers
and families that may receive screenshots. Use stable pages and synthetic data;
screenshots can expose everything visible in the app.

Optional configuration (the block alone enables nothing):

```json
"visual": { "maxCalls": 4, "allowedFamilies": ["google", "anthropic"] }
```

Place this block under `runtime`. `maxCalls` accepts 1–40, defaulting to
`min(2 × flows, 40)`; the global call/deadline budget also applies. The default
allows `anthropic`, `google`, `openai` and `local`; `['local']` excludes cloud
families and requires an image-capable local entry in the visual tier.

Each flow sends at most ten before/after pairs to the primary family. A second
family receives the same prompt and images only if the primary found something.
Providers read an isolated temporary directory containing only the paired JPEGs;
the prompt contains actions and selectors, never fill values, diffs or code.
Unpaired images are listed but never reviewed. The report keeps both claims and
labels agreement on the same pair as corroborated. A corroborated visual claim
can raise a clean verdict to **SUSPECT** (exit 0). It never creates **NEW RUNTIME
PROBLEMS**, changes an exit code, or overrides **UNKNOWN**. Missing providers,
errors and exhausted caps produce visual coverage notes only. Markdown and JSON
include the advisory section; SARIF uses config/logical locations with warning
or note severity, never invented source lines. Without the flag: `Visual review: off`.

With `setup`, each side pays for a private copy of the ready dependency volume;
setup can modify only that copy, and the app mounts it read-only. Without setup,
the shared ready volume is mounted read-only without copying. Preparation is
serialized per volume within the process; a cross-process preparation conflict
reports the volume as in use. Known limit: `budget.maxMinutes` does not bound
Git/worktree preparation.

## Suppress reviewed false positives

Save the full `quorum review ... --json` output to a JSON file, then:

```sh
quorum suppress add --from report.json --finding 1 --reason "Reviewed: the caller already validates this input." --expires 2027-01-01
quorum suppress list
quorum suppress list --from report.json
quorum suppress remove <id>
```

These commands make no provider calls and only edit `quorum.suppress.json` in the
working tree; commit it yourself. Finding numbers are 1-based in the JSON's
`findings` order followed by `unconfirmed`. Reports must be regular, non-symlink
files of at most 8 MiB. Duplicate file/quote fingerprints are refused.

```json
{
  "suppressions": [
    {
      "id": "validated-input",
      "file": "src/example.ts",
      "quote": "const result = compute(input);",
      "reason": "Reviewed: the caller already validates this input.",
      "created": "2026-10-22",
      "expires": "2027-01-01"
    }
  ]
}
```

`file`, `quote` (1–2000 characters), and `reason` (10–500 characters) are required.
IDs are optional and otherwise generated from the normalized file/quote. Dates
are optional ISO calendar dates; expiration is inclusive through that UTC date.
There is no default expiration. At most 400 entries are allowed; unknown keys,
control characters and duplicate IDs or fingerprints are rejected. `add` keeps
up to 400 characters of the evidence quote, collapsing whitespace for multiline
evidence, and records today's UTC date.

Reviews load the trusted config commit (the range's merge-base), so an entry
added by the change under review cannot suppress itself. The report notes changes
to the suppression file and counts added entries. `--trust-head-config` explicitly
opts into committed HEAD entries. Working-tree edits never affect a review.
Matching uses the same normalized path and a normalized quote contained in the
other quote, with at least 12 characters in the shorter quote. Line moves and
quote-style changes still match; changed code can stop matching and findings
return. `doctor` warns about expired or unused entries and reports branch additions.
`list --from` marks entries unused when the report contains no matching finding.

Suppressed findings remain visible in Markdown's **Suppressed (N)** section and
JSON's `suppressed` array, including location, severity, provider, ID and reason.
They do not affect verdicts, summary counts or SARIF results. A reproduced BLOCKER
confirmed by two different families stays active, with an ignored-suppression
warning. `.quorum/findings.jsonl` retains suppressed findings with
`suppressed: true`; rule mining ignores those rows. `--no-cache` does not change
suppression behavior. Suppressions apply to code findings, not deterministic
rule matches or runtime flow/visual results.

## Your logins, not ours

Quorum calls each vendor's own CLI, signed in with your own subscription. It never stores, requests or proxies API keys.

## License

[Apache-2.0](../LICENSE). "Quorum" as a project name is reserved; see [TRADEMARKS.md](../TRADEMARKS.md). Contributions are accepted under the DCO; see [CONTRIBUTING.md](../CONTRIBUTING.md).

## Docs

- [Plan](PLAN.md): the problem, architecture, modes, token strategy and v1 scope
- [Roadmap](ROADMAP.md)
- [Lessons from real use](LESSONS.md)
- [Implementation](IMPLEMENTATION.md)
- [UI detail checks](UI-DETAIL-CHECKS.md): small visual and interaction defects tests miss, as checks with a pass criterion
- [Naming](NAMING.md)


## Sensitive chunks and large check worktrees

`escalate.sensitiveSecondPass` defaults to `true` (set it to `false` to opt out).
After mandatory escalation, sensitive chunks with no surviving triage findings
receive a review-tier pass using remaining calls while preserving the confirmation
reserve. Matching uses case-insensitive words and identifier components in the
chunk diff and paths: money includes billing, payment, charge, refund, price,
invoice, webhook and lock; auth/permissions include auth, token, session, role
and permission, plus plurals and authorize/authenticate forms. Custom focus
terms also match. When the review tier has no family other than triage's, the
pass uses a confirm-tier model from another family first. Budget omissions are warnings,
not incomplete coverage. Dry-run shows the policy; Markdown and JSON coverage
report sensitive chunks and second passes, and successful reviewers appear in
Families that reviewed, including cached responses.

On Windows, checks use a short per-user `.quorum/wt/<8-char id>` worktree when
its normal root length plus 150 exceeds 260. A still-long root emits its length;
`quorum doctor` reports `paths.length` and recommends `git config core.longpaths true`
when appropriate. Cleanup removes files with retries before unregistering and
pruning the worktree. Check output collapses progress, puts failure identifiers
before the bounded tail, and retains exit codes and TIMED OUT labels. Failed
checks remain evidence and do not change the established exit-code contract.

## Dropped model output

Markdown and JSON retain up to 20 dropped model entries per run, with source,
chunk index (zero-based; null for responses spanning chunks), reason and bounded
excerpts. These are **NOT verified** findings: re-check them manually. They never
enter verification, deduplication, severity counts or SARIF. Coverage's Lost line
and exit codes keep their existing meaning.

Responses with drops are saved under `.quorum/raw/<runId>/<n>.txt`, up to 20 files
per run and 256 KiB per file (larger responses are truncated). The report names
the raw file, or says it was not saved; write failures produce a warning. This
also works with `--no-cache`; dry-run writes nothing. Treat both excerpts and raw
files as untrusted provider output, not instructions.
