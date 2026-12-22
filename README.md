# lintobot

[![npm](https://img.shields.io/npm/v/lintobot.svg)](https://www.npmjs.com/package/lintobot)

A code linter whose rules are plain-language sentences answered by a **decision model** (Jev and similar). No AST rules to write: you state what must be true of a file, the model says how sure it is that it isn't.

```
lib/helper/Playwright.js  (5025 lines, 17 parts)
Executes JavaScript inside the browser page, reads or writes files on disk
  ❌ no deprecated methods                                99%   lines 3229–4048
  ⚠️  no direct CDP access                                 82%   lines 3901–4480
  ✅ no secret values exposed                            5–6%

lib/helper/FileSystem.js
Reads or writes files on disk
  ✅ 5 rules

2 files · 1 error · 1 warning · 3 notes · 18 calls · 66k tokens · $0.0028 · 1.8s
```

❌ and ⚠️ are rules that look broken, ✅ rules that hold. The plain line under a file name lists observations that are true of it.

## What it is for

`lintobot.yml` is where you describe what good code is for you. Its rules are **intentions**, the code you would like to see, not laws.

- **It knows what a file is for.** Name the purposes a file may have and lintobot says which one it serves, and fails the file that serves the wrong one: a job doing a controller's work, a project-scoped controller that is not about one project. See [Composition](#composition).
- **Smarter than a linter, cheaper than an agent.** It can tell whether a comment matches the code under it, whether a function belongs in its file, whether a file is about one thing. It answers in a fraction of the time and cost of a subagent reading the same file.
- **Signals, not problems.** A finding is advice to look, not a call to action. Hand findings to an agent or a reviewer, who reads the code and decides whether there is anything to fix.
- **Not deterministic.** The answer is a probability; it can move a few points between runs. Results are not strict and should not be read as proof.
- **Flexible.** Every rule has its own thresholds. Lower `error` on a rule you want enforced hard, raise it or switch it off on one you only want to hear about. The exit code follows what you set.
- **Strict rules go to the real linter.** What must hold exactly and can be read from syntax ("all methods are private except perform") is better checked by RuboCop, ESLint or Biome. The `linto-lint` skill finds such rules in `lintobot.yml`, sets them up in the linter and comments them out.

Start every code file with a few basic checks and add your own intentions on top:

```yaml
rules:
  - "no duplicated code"
  - "no magic numbers"
  - "no comments that restate the code"
```

If the project has a `CLAUDE.md` or `AGENTS.md`, the intentions are already written down. The `lintobot` skill (`lintobot skill --install`) tells an agent to read them and turn every statement about how the code should look into a rule.

It pairs well with a coding agent: run it from a hook after the agent edits a file, or on a pull request over the changed files, and give the output to the agent as things to review.

```bash
lintobot --diff                # what changed since the last commit: after an agent's edits
lintobot --diff origin/main    # what this branch changes: on a pull request
lintobot --staged              # what is staged: in a pre-commit hook
```

Only the lines a change adds are checked, in files the config's patterns match; no change means nothing is checked. See [Changed code only](#changed-code-only).

> Early version. Yes/no rules, formulas, file facts, context and large-file handling work. Calibration and the other items of the roadmap are specified in [SPEC.md](SPEC.md) but not built yet.

## Install

Requires Node 22+ or Bun.

```bash
npm install -g lintobot      # or run once: npx lintobot
```

Pick a model and give the provider's key, in the environment or in a `.env` file where you run it:

```bash
LINTOBOT_MODEL=openrouter/~typesafe/jev-latest
OPENROUTER_API_KEY=...
```

Then, in any project:

```bash
lintobot init                 # writes a starter lintobot.yml for this folder
lintobot src/                 # or: built-in rules, no config needed
lintobot src/ --dry-run       # see what would be sent and the exact questions; nothing is sent
```

## Models

`LINTOBOT_MODEL` is `<provider>/<model id>`:

| `LINTOBOT_MODEL` | Key |
|---|---|
| `openrouter/~typesafe/jev-latest` | `OPENROUTER_API_KEY` |
| `aimlapi/typesafe/jev-1.14` | `AIMLAPI_API_KEY` |
| `typesafe/jev-latest` | `TYPESAFE_API_KEY` and `TYPESAFE_BASE_URL` |
| `cloudflare/@cf/cloudflare/clef` | `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` |
| `cloudflare-workers-ai/@cf/cloudflare/clef` | `CLOUDFLARE_API_KEY` and `CLOUDFLARE_ACCOUNT_ID` |
| `gateway/typesafe-ai/jev` | `AI_GATEWAY_API_KEY` |

Only OpenRouter has been run against the real service so far. `LINTOBOT_API_KEY` and `LINTOBOT_BASE_URL` override the provider's defaults.

The model is taken from `--model`, then `LINTOBOT_MODEL`, then `model:` in `lintobot.yml`:

```bash
lintobot src/ --model openrouter/typesafe/jev-1.14
```

`~typesafe/jev-latest` is OpenRouter's alias of the newest Jev. A new version can move confidences: pin one (`openrouter/typesafe/jev-1.14`) when thresholds must stay put. Cached answers are kept by the name you give, so after the alias moves, unchanged code keeps its old answers until you delete `.lintobot/cache/`.

## Rules

`lintobot.yml`:

```yaml
model: openrouter/~typesafe/jev-latest

files:
  - pattern: "src/**/*.js"
    rules:
      - "file is focused on a single thing":
          whole: true
      - "no magic numbers"
      - "no secret values exposed":
          error: 0.6
      - "comments explain intent and not the code":
          $if!: file.comment_lines > 5
      - "no direct database access":
          ask: Does the code open a database connection or run a query itself?
          criteria:
            yes: Calls a driver or builds SQL in this file
            no: Goes through a repository or service
      - "file is too long":
          error!: file.lines > 800
```

A rule is a sentence that must hold. The result is the confidence, 0 to 1, that it is **broken**.

| Option | Meaning |
|---|---|
| `error`, `warning` | A number: threshold on the confidence (defaults 0.9 and 0.7). `false` switches that level off. Or a formula giving true/false |
| `$if!` | Formula deciding whether the rule applies to a file; reads only `file` |
| `except` | A glob or a list of globs: files the rule does not apply to |
| `ask` | The question to send instead of the generated one |
| `criteria` | `yes:` / `no:` descriptions of what counts. Under a `no X` sentence `yes` describes X being there; under any other, the sentence being true |
| `hint` | your advice, printed as `Hint: …` under the rule when it is an error or a warning; never sent to the model |
| `whole: true` | The rule is about the file as a whole: asked once, no area reported |
| `max_lines` | Part size for this rule alone, 20 or more: it is asked on its own cutting of the file (below). Not with `whole: true` |
| `id` | Short name, printed and usable with `--rule` |
| `context` | Extra material for this rule (below) |

A hint tells the reader what to do about a finding. It is your own text, printed as written:

```yaml
- "no direct calls to redis or rails cache":
    hint: Go through CacheService, it handles expiry and namespaces.
```

```
app/models/project.rb
  ❌ no direct calls to redis or rails cache              96%   lines 301–600
     Hint: Go through CacheService, it handles expiry and namespaces.
```

The markdown report shows it under the check's name, and the `json` and `jsonl` records carry it as `hint`. A composition takes `hint` too.

**How a rule is asked.** Your sentence is quoted as written, never rephrased, and every rule gets the same question:

```
A code rule says: "no direct calls to redis or rails cache". Does the code in the `code` section follow this rule?
```

Write it as you would tell a colleague: `no …`, `all …`, `does not …` and exceptions (`no magic numbers except in styles`) all work. Name what to look for when you can: `log_request` is easier to judge than "proper logging". `--dry-run` shows the questions, `--verbose` the answers too.

`ask` replaces that question, and the sentence decides how its answer is read. Under a `no …` sentence a *yes* means broken, under any other sentence a *yes* means fine, so write `ask` to match.

### Exceptions

`except` takes a glob or a list of globs, relative to the config's folder like `pattern`. On a `files` entry, matching files are not part of the entry: none of its rules, context or settings apply to them. On a rule, only that rule skips them. Both are settled before the model is asked.

```yaml
files:
  - pattern: "app/controllers/**/*.rb"
    except: "app/controllers/legacy/**"
    rules:
      - "no magic numbers":
          except: ["app/controllers/api/**", "**/*_concern.rb"]
```

### Info

Observations about a file, in an `info:` list beside `rules:`. Nothing is wrong when one is true: all that are true of a file are printed as one dim sentence under its name, so you can see what kind of file this is, and it never changes the exit code.

```yaml
files:
  - pattern: "src/**/*.ts"
    rules:
      - "no magic numbers"
    info:
      - "has I/O interactions"
      - "talks to the database":
          show: 0.8
          ask: Does the code run a database query or open a connection?
      - "is a large module":
          show!: file.lines > 400
```

The confidence is how sure the model is that the statement is **true**. The statement is quoted as written: ``Does the code in the `code` section do or have this: "launches a job"?`` (start it with a verb: "launches a job", "calls a service", "is project scoped"); `ask` replaces the question, and a precise one that names what to look for scores highest. A statement is shown when the model is at least 90% sure; change that for all of them with `defaults: { info: 0.8 }` or `LINTOBOT_INFO_CONFIDENCE`. `show` sets one item's own threshold or, as `show!`, a formula over `confidence` and `file`; one that reads only `file` makes no model call. Below the threshold nothing is printed. The other options are those of a rule (`ask`, `criteria`, `$if!`, `except`, `max_lines`, `context`, `whole`, `id`), except `error`, `warning` and `hint`.

Info items are asked in the same calls as the rules. On a file sent in parts the percent is the highest among them; the areas where the statement holds are in the `json` and `jsonl` records. `--quiet` hides them; `json` and `jsonl` have a record `"type":"info"` for every item, with `"shown"` true or false, and the summary counts `notes`. An entry needs `rules` or `info`, either alone is enough.

### Formulas

The config is [scripted-yaml](https://www.npmjs.com/package/scripted-yaml): a key ending in `!` holds a FEEL formula. Formulas read `confidence` and the facts of the file:

```yaml
- "no long tangled file":
    error!: confidence > 0.8 and file.lines > 300
- "controllers do not import the database layer":
    error!: some i in file.imports satisfies starts with(i, "../db")
```

`file` has `path`, `dir`, `name`, `ext`, `lines`, `code_lines`, `comment_lines`, `blank_lines`, `longest_line`, `max_depth`, `complexity`, and the lists `imports` and `exports`. A rule whose formulas never read `confidence` makes no model call.

### Composition

A composition measures what a file is made of. You name the categories; the result is the share of the file in each, and formulas over `share` say which mix is wrong:

```yaml
files:
  - pattern: "app/controllers/**/*.rb"
    rules:
      - composition:
          code: Ordinary Ruby logic
          sql: Raw SQL strings or query fragments
          template: HTML or other markup built in code
          error!: share.sql > 0.1
          warning!: share.template > 0.05
```

```
app/controllers/orders_controller.rb
  ❌ Ordinary Ruby logic (51%)  sql|template  sql 31% > 10%   lines 31–45

app/controllers/users_controller.rb
  ✅ Ordinary Ruby logic (100%)  sql|template
```

One line per composition: the largest category, in the words of its description (its name when it has none), with its percent, then the names of the other categories, separated by `|`. The same names joined by `|` are the composition's name in the records and for `--rule`, unless it has an `id`. A failed one adds the comparison that is true and the lines where that category is. All the shares are in the `json` and `jsonl` record.

Every key is a category and its value an optional description for the model; a name that says enough needs none. `other` is always added, so a piece is never forced into a wrong category: do not add your own `neither` or `none`. Formulas read it like any category (`error!: share.other > 0.3`), and writing `other: <description>` yourself tells the model what belongs there. Category names are identifiers: `raw_sql`, not `raw-sql`.

The file is cut into pieces of about 15 lines and each is asked which category it mostly is. A share is the model's probabilities weighted by the size of the piece, so a piece that is half SQL counts as half. Shares run from 0 to 1 and add up to 1.

| Key beside the categories | Meaning |
|---|---|
| `error!`, `warning!` | Formulas over `share.<category>` and `file`. Without either, the composition is only shown and never fails |
| `$if!`, `except` | Which files it applies to, as on a rule |
| `max_lines` | Piece size, 5 or more (default 15). Smaller pieces give finer shares for more calls |
| `ask` | The question to send instead of "which of these is most of the code?" |
| `id` | Short name, printed and usable with `--rule` |
| `context` | Extra material, as on a rule |

A composition has no `confidence` and no thresholds: `share.sql > 0.1` is the rule. Useful shapes: `share.exports > 0.9 and file.lines > 300`, `share.assertions < 0.1` for a test file, `share.state > 0.4 and share.template < 0.3` for a component.

#### The purpose of a file

The categories do not have to be kinds of code. Make them the **purposes** a file may have, described as statements about the file, and a composition tells you what each file is for, and fails the ones in the wrong place:

```yaml
files:
  - pattern: "app/controllers/projects/**/*.rb"
    rules:
      - composition:
          project: focused on a single Project and has a @project instance
          nonproject: works across projects or without any project
          error!: share.project < 0.7

  - pattern: "app/jobs/**_job.rb"
    rules:
      - composition:
          bulk: processes many records in batches
          external: calls an outside service or API
          io: reads or writes files
          error!: share.other > 0.7      # a job that does none of the things a job is for
```

```
app/controllers/projects/runs_controller.rb
  ✅ focused on a single Project and has a @project instance (93%)  nonproject

app/controllers/projects/search_controller.rb
  ❌ works across projects or without any project (64%)  project  project 31% < 70%

app/jobs/cleanup_job.rb
  ❌ other (94%)  bulk|external|io  other 94% > 70%   lines 1–47
```

The report reads as a sentence about the file because the largest category is printed by its description, so write descriptions that way. Two ways to fail a wrong purpose: require the right one (`share.project < 0.7`) or cap the catch-all (`share.other > 0.7`). With no formula at all you get a map of what every file is for and nothing fails.

It is always listed in the report, passed or not; `--quiet` drops the passed ones. The `json` and `jsonl` record has `"type":"composition"` with `share`, and `areas`: per category, the lines of the pieces that are mostly it. One call is made per piece, so a long file costs more calls than a check does. With `--diff`, a composition is measured only on new files: added lines alone cannot say what a file is made of. It needs a provider on the TypeSafe wire (OpenRouter, AI/ML API, TypeSafe, Cloudflare Workers AI); the Vercel gateway is not supported for it yet.

### Context

Named extra material sent beside the code, at the top of the config, on a `files` entry, or on one rule:

```yaml
context:
  style!file: docs/conventions.md
files:
  - pattern: "lib/helper/*.js"
    context:
      recent!sh: git log -5 --format=%s -- "$FILE"
    rules:
      - "every public command is documented in the `docs` section":
          context:
            docs!file: docs/helpers/$STEM.md
```

`!file` reads a file, `!sh` runs a command, plain text is sent as is. `$FILE`, `$DIR`, `$STEM`, `$EXT` describe the file being linted. Paths and commands are relative to the config's folder, even under `--cwd`. Each entry is cut to 4,000 bytes. `--no-shell` turns `!sh` off.

### Large files

A file over 300 lines is sent in parts and the answers are squashed into one line per check: a failed check shows the line ranges of the parts that failed, a passed one the lowest–highest confidence. Change the size at the top for every file, with `max_lines` on a `files` entry for its rules, or on one rule:

```yaml
parts:
  max_lines: 200
files:
  - pattern: "app/controllers/api/**_controller.rb"
    max_lines: 600
    rules:
      - "thin controller"
      - "no direct SQL":
          max_lines: 150
```

The rule wins over the entry it is written in, the entry over the top level. Smaller parts give finer areas and catch what a large part dilutes, for more calls. Rules with the same size and context share calls; a rule with its own `max_lines` gets its own cutting and its own calls, and its `parts` and areas are counted on that cutting. The file's header shows `(N lines, M parts)` when all its checks share one cutting and `(N lines)` when they differ. `LINTOBOT_PART_LINES` overrides the top-level default only.

## Without a config

```bash
LINTOBOT_RULES="no magic numbers; no secret values exposed" lintobot src/
LINTOBOT_INFO="reads or writes files on disk; talks to the network" lintobot src/
```

With no rules at all, a built-in set applies: single focus, global state, magic numbers, comments, secrets, one export per file, logic easy to follow.

Other variables: `LINTOBOT_ERROR`, `LINTOBOT_WARNING`, `LINTOBOT_PART_LINES`, `LINTOBOT_FORMAT`, `LINTOBOT_CONCURRENCY`, `LINTOBOT_CACHE_DIR`.

## Command line

```
lintobot [files...]        files, folders or globs; everything in lintobot.yml when omitted
  --model <provider/model>     wins over LINTOBOT_MODEL and the config
  --format pretty|json|jsonl|markdown   pretty on a terminal, jsonl when piped
  -o, --output <file>
  --files <path>               relative to the project; repeatable
  --rule <id or sentence>      a rule or an info item; repeatable
  --diff [ref]                 only added lines: since the branch left <ref>, or since the last commit
  --staged                     only lines staged for the next commit
  --dry-run
  --quiet                      problems only
  --no-cache                   answers are cached in .lintobot/cache/
  --no-shell
  --concurrency <n>
  -c, --config <path>
  --cwd <dir>                  the project folder, when the config lives elsewhere
  --max-warnings <n>

lintobot init [--force]    write a starter lintobot.yml into the current folder
lintobot skill [name] [--install]  print an agent skill (lintobot, linto-lint), or write them to .claude/skills/
```

The folder of the config is the project: patterns, context paths, the cache and reported paths are relative to it, and its `.env` is loaded. The config is found like git finds a repository: the nearest `lintobot.yml` at or above the first path you name, or above where you stand.

`--cwd <dir>` separates the two: the folder is the project (patterns, the cache, reported paths and its `.env`), while context paths stay relative to the config; the config is the one `-c` names, or the nearest `lintobot.yml` at or above that folder. Use it to lint a checkout with a config kept somewhere else.

```bash
lintobot app/controllers                  # inside the project: only that folder
lintobot path/to/project/app/controllers  # from anywhere: same, config found above it
lintobot path/to/project                  # the whole project
lintobot path/to/project --files app/controllers   # paths relative to the project
lintobot -c path/to/other-config.yml      # a config with another name
lintobot -c shared/lintobot.yml --cwd path/to/project   # config from one place, code from another
```

Naming a folder or file narrows the run to the files in it that the config's patterns match.

Exit codes: `0` clean · `1` errors · `2` bad usage or config · `3` model unreachable or checks skipped.

### Markdown report

`--format markdown` writes a report for a pull request comment or a CI job summary. Each file is one collapsed line with the mark of its worst result; opening it shows a table of its checks. Files with problems come first.

```bash
lintobot --diff origin/main --format markdown -o lintobot.md
```

```markdown
### ❌ lintobot: 3 files · 1 error · 2 warnings

<details>
<summary>❌ <code>src/config/load.ts</code> — 1 error, 1 warning · 491 lines</summary>

*Reads or writes files on disk*

|  | Check | Confidence | Lines |
| --- | --- | ---: | --- |
| ✅ | no secret values exposed | 4–5% |  |
| ❌ | **no magic numbers** | 97% | 1–491 |
| ⚠️ | **no global state polluted** | 71% | 295–491 |

</details>

<details>
<summary>✅ <code>src/engine/pool.ts</code> — 7 rules</summary>
...
```

With `--quiet`, clean files and passed checks are left out. In GitHub Actions, `lintobot --format markdown >> "$GITHUB_STEP_SUMMARY"` puts it on the run's page.

### Changed code only

```bash
lintobot --diff                  # lines added since the last commit, staged or not, and new untracked files
lintobot --diff origin/main      # lines added since this branch left origin/main, uncommitted work included
lintobot --staged                # lines `git commit` would add
lintobot app/jobs --diff main    # the same, inside one folder
```

The ref is a branch, tag or commit. The changed files are narrowed by the config's patterns and by any paths you name; deleted files are left out. When nothing changed, nothing is checked and the exit code is `0`. It works from any folder of the repository, and when the project is a subfolder of it.

Only the lines the change **adds** are sent to the model, so a problem that was already in the file stays quiet:

```
src/engine/cache.ts  (3 added lines)
  ❌ no magic numbers                                     96%   lines 41–43
```

- A changed line counts as added; a file that only lost lines is not checked. A new file is checked whole.
- Findings name the added lines they come from.
- Rules marked `whole: true` and rules settled from facts alone (`warning!: file.lines > 500`) are not run on an existing file: added lines cannot answer for the whole file. Conditions such as `$if!: file.lines > 100` still see the whole file.
- A rule that says what a file must have ("has a @project attribute") reads a few added lines as a file without it. Mark such rules `whole: true`; rules about what must not appear ("no …") work on added lines as they are.

`--diff <ref>` needs the commit where the branch left the ref. A shallow clone does not have it: in GitHub Actions set `fetch-depth: 0` on the checkout step.

## What to expect from the model

- It returns probabilities only: no explanation, no line. The area of a large file is the closest it gets.
- Answers are not deterministic: close between runs (a few points) but not identical, and not calibrated: vague rules such as "no magic numbers" fire on most files until given `criteria`. Treat thresholds as something to tune on your own code.
- Code is sent to the provider you chose. `--dry-run` lists exactly which files.

## Development

```bash
bun install
./bin/lintobot           # run from source
bun test
bun run build            # writes dist/cli.js for Node
bunosh bench:clone     # CodeceptJS and the Testomat.io reporter into benchmarks/repos
bunosh probe <file>    # five questions about one file, raw probabilities
```

### Releasing

Publish a GitHub release with a tag such as `v0.2.0`. The `Release to npm` workflow takes the version from the tag, runs the type check, the tests and the build, and publishes to npm with provenance (a pre-release goes to the `next` tag).

No npm token is stored. The workflow uses npm trusted publishing: on npmjs.com the package lists this repository and the workflow file `release.yml` as its trusted publisher.
