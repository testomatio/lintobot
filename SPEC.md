# lintobot — specification (draft 9)

A code linter whose rules are plain-language questions answered by a **decision model** (Jev and similar), not AST visitors. It judges **files**: is this file what a file in this place should be?

```bash
lintobot                  # lint everything matched by lintobot.yml
lintobot "src/**/*.js"    # restrict to a glob
lintobot src/user.js      # one file
lintobot --diff main      # only files and code changed against main
```

## 1. What decision models give us (and what they don't)

Checked against the AI SDK, Vercel AI Gateway and AI/ML API docs on 2026-12-03:

| Fact | Consequence for lintobot |
|---|---|
| A call is `state` + a map of typed `questions`; answers are numbers and labels only | One call per code piece carrying every rule that applies |
| Usable question types: **boolean** (Jev: `noul`; returns P(yes)) and **choice** (1–255 options; returns pick + probability per option) | Two rule kinds: `check` and `composition` (§4) |
| **No explanation, no evidence, no line numbers** | Findings are per file. The only location lintobot can give is the part of a large file it sent, so a failed check on a multi-part file names that area; nothing finer |
| Questions in one call run in parallel; ~70–500 ms per call; billed on input tokens only (~$0.04 / 1M for Jev) | Many rules per call is nearly free; cost is how much code we send |
| Context window is 262K (32K listed on Vercel AI Gateway), but above ~32,000 bytes Jev runs a slower, less accurate long-context mode | Each call stays under 30,000 bytes; larger files are cut |
| Extra state acts as a distractor | Context around a piece is a per-rule choice (§6.2) |
| Rephrasing a rule breaks its grammar and its exceptions | A rule is quoted as written and asked as "does the code follow this rule?" (§4.1) |
| Probabilities are not calibrated; thresholds should come from labelled examples | `lintobot calibrate` (§8) |
| State is not hardened against instructions inside it | Code under review is untrusted input (§10) |
| Models can't count or do arithmetic | Sizes, shares and conditions are computed in code, by formulas (§3) |

## 2. Tooling decisions

| Area | Decision | Why |
|---|---|---|
| Runtime / dev | **Bun** (dev, `bun test`, build) | As requested |
| Dev tasks | **Bunosh** `Bunoshfile.js`: build, release, calibrate | Task runner for the repo's own chores |
| CLI framework | **commander** | Default command with file args, help topics, strict exit codes, nothing required on the user's side |
| Language | **TypeScript** shipped as JS: `bun build --target=node` → `dist/`, `tsc --emitDeclarationOnly`; optional `bun build --compile` binaries | Runs under `npx`, `bunx`, standalone |
| Model access | Own thin client (`fetch` + zod) over a **provider table**; no SDK | OpenRouter, AI/ML API and TypeSafe all speak the same request (`state` + `questions` map, `noul`); Vercel AI Gateway speaks an OpenAI-style variant. Cloudflare Workers AI wraps the TypeSafe request. One small adapter class per wire format covers them all, and a provider is one table row. The AI SDK's `experimental_decide` stays an option if we later need its other providers |
| Config | **scripted-yaml** (`scripted-yaml` 0.3.x): `lintobot.yml` checked against a schema kept inside lintobot, FEEL formulas for conditions | Rules stay readable sentences; anything numeric is a formula, validated before a single token is spent |
| File facts | In-process, all JS/WASM: `sloc` (line counts), `linguist-js` (language, generated/vendored detection), `web-tree-sitter` + prebuilt grammars (functions, complexity) (§5) | Nothing for the user to install; works on every platform |
| Output | `picocolors` + hand-rolled reporter | Must degrade cleanly when piped |

The name is **lintobot** everywhere: npm package, command, `lintobot.yml`, the `LINTOBOT_*` variables and the `.lintobot/` folder (`lintbot` is taken on npm by an ESLint pull-request bot).

## 3. Configuration (scripted-yaml)

```yaml
# lintobot.yml
model: openrouter/~typesafe/jev-latest   # <provider>/<model id>; an alias follows new versions, pin one to keep thresholds stable

defaults:
  error: 0.9                      # confidence at or above → error
  warning: 0.7
  context: outline                # none | outline | full

ignore: ["**/node_modules/**", "dist/**", "**/*.min.js"]

files:
  - pattern: "src/**/*.js"
    rules:
      - "file is focused on a single thing":
          error: 0.9
          warning: 0.7
      - "no global state polluted"
      - "no magic numbers"
      - "comments actually explain intent and not the code inside"
      - "no secret values exposed":
          error: 0.6

      - "one export per file":
          $if!: file.lines > 150           # rule exists only for long files

      - composition:
          exports: Business logic other modules call
          internal: Private helpers and plumbing
          imports:                              # the name says enough: no description
          error!: share.exports > 0.9 and file.lines > 300

  - pattern: "app/controllers/**/*.rb"
    rules:
      - composition:
          code:
          sql: Raw SQL strings or query fragments
          template: HTML or other markup built in code
          error!: share.sql > 0.1
          warning!: share.template > 0.05

      - "no database access from a controller":           # syntax facts, no model call
          error!: some i in file.imports satisfies starts with(i, "../db")

  - pattern: "app/models/**/*.rb"
    rules:
      - composition:
          code:
          sql:
          template:
          error!: share.template > 0.1
```

How scripted-yaml is used:

- **`key!:` formulas** wherever a number or condition is needed. `error` / `warning` are either a number (threshold on `confidence`) or a formula giving true/false, so a check can also say `error!: confidence > 0.8 and file.lines > 300`.
- **`$if!` / `$unless!`** on a rule or a whole `files` entry decide whether it applies. They may read only `file` (lintobot checks each formula's `reads`), so they are settled before any model call.
- **`$functions`** for shared conditions (`big(n)!: file.lines > n`), **`$import`** for a team's shared rule lists, **`$extends`** to patch a preset (`$extends: lintobot/recommended`), **`$tests`** to pin the formulas.
- **Built-in names, no `vars.` prefix**: lintobot adds its values to the document as plain keys before formulas run, so they read like any other key. Checked with scripted-yaml 0.3.3: the example above validates and resolves this way.

  | Name | Where | Value |
  |---|---|---|
  | `file` | everywhere | file facts (§5): `file.lines`, `file.code_lines`, `file.ext`, … |
  | `diff` | everywhere, diff mode | `diff.changed_lines`, `diff.added`, `diff.is_new` |
  | `env` | everywhere | environment variables |
  | `confidence` | inside a check | how sure the model is that the rule is broken, 0..1 |
  | `share` | inside a composition | share of the file per category, 0..1 |

- **Evaluation**: the config is parsed once. Per linted file: add `file`, resolve to get the applicable rules; after the model answered, add `confidence` / `share` to each rule's map and resolve again for severities. Consequence: the plain `scripted-yaml validate` CLI does not know these names and reports them as unknown — users run `lintobot check-config`, which validates with placeholders in place.
- **Schema**: the format of `lintobot.yml` is a scripted-yaml `$schema` kept inside lintobot and appended to the text at validation, never written in the user's file. Unknown keys, missing fields, wrong words and out-of-range numbers are reported all at once, each with its line.
- `lintobot check-config` = `scripted-yaml validate` + lintobot's own checks, runs offline.

### Model and providers

One string picks the provider and the model: everything before the first `/` is the provider, the rest is that provider's model id. `--model` overrides `LINTOBOT_MODEL`, which overrides `model:`, so a connection needs no config file at all.

| `LINTOBOT_MODEL` | Provider | Endpoint | Key |
|---|---|---|---|
| `openrouter/~typesafe/jev-latest` | OpenRouter | `openrouter.ai/api/alpha/decisions` | `OPENROUTER_API_KEY` |
| `aimlapi/typesafe/jev-1.14` | AI/ML API | `api.aimlapi.com/v1/decisions` | `AIMLAPI_API_KEY` |
| `typesafe/jev-latest` | TypeSafe direct | `$TYPESAFE_BASE_URL/v1/systemone` | `TYPESAFE_API_KEY` |
| `cloudflare/@cf/cloudflare/clef` | Cloudflare Workers AI | `api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/ai/run`, the TypeSafe request as `input`, the answer under `result` | `CLOUDFLARE_API_TOKEN` |
| `cloudflare-workers-ai/@cf/cloudflare/clef` | the same, under testeiya's names | as above | `CLOUDFLARE_API_KEY` |
| `gateway/typesafe-ai/jev` | Vercel AI Gateway | `ai-gateway.vercel.sh/v1/decisions` | `AI_GATEWAY_API_KEY` |

- The key is read from the provider's usual variable; `LINTOBOT_API_KEY` overrides it, `LINTOBOT_BASE_URL` overrides the endpoint (proxies, self-hosted).
- An unknown provider or a missing key is exit code 2 with the variable to set.
- `model:` may also be a map (`id`, `concurrency`) when tuning is needed.
- Jev switches to a slower, less accurate long-context mode above about 32,000 bytes of text, so a call never exceeds 30,000 bytes whatever the context window says (see Parts).

### Parts

```yaml
parts:
  max_lines: 300        # default; smaller = finer areas and fewer diluted findings, more calls
  max_bytes: 30000      # hard ceiling per call, code + context together
```

A file within both limits is sent whole. `LINTOBOT_PART_LINES` overrides the top-level `max_lines`.

The size can be set closer to where it matters: `max_lines` on a `files` entry, and on a single rule.

```yaml
files:
  - pattern: "app/controllers/api/**_controller.rb"
    max_lines: 600
    rules:
      - "no direct SQL":
          max_lines: 150
```

Precedence is rule over entry over top level. A rule with its own `max_lines` is asked on its own cutting of the file, in its own calls; its area and min–max come from that cutting. `whole: true` and `max_lines` on one rule contradict and are a config error.

### Except

`except` takes a glob or a list of globs, relative to the project like `pattern`:

```yaml
files:
  - pattern: "app/controllers/**/*.rb"
    except: "app/controllers/legacy/**"
    rules:
      - "no magic numbers":
          except: ["app/controllers/api/**", "**/*_concern.rb"]
```

On a `files` entry, matching files are not part of the entry. On a rule, the rule does not apply to matching files; this is settled before any model call. For conditions that are not about the path, use `$if!` / `$unless!`.

### Context

Extra material sent beside the code, as a map of named entries. The name becomes a section of the state, so a rule can point at it.

```yaml
context:                                    # top level: every file
  style!file: docs/conventions.md

files:
  - pattern: "lib/helper/*.js"
    context:                                # this group
      example!file: lib/helper/REST.js
      recent!sh: git log -5 --format=%s -- "$FILE"
    rules:
      - "every public command is documented in the `docs` section":
          context:                          # this rule only
            docs!file: docs/helpers/$STEM.md
      - "structured like the `example`"
```

| Entry | Value | v |
|---|---|---|
| `name!file: path` | the file's text | 1 |
| `name!sh: command` | the command's stdout | 1 |
| `name!mdq: file selector` | one section of a Markdown file | later |
| `name!outline: path` | declarations of a file without bodies | with tree-sitter |
| `name: text` | literal text (a glossary, a definition) | 1 |

- **Variables** `$FILE`, `$DIR`, `$STEM`, `$EXT` (the linted file: path, folder, name without extension, extension) are substituted by lintobot in `!file` paths and set as environment variables for `!sh`. `{{ }}` is not available inside marked values.
- **Levels merge by name**: rule over group over top. `name: null` removes an inherited entry.
- **Reserved names**: `path`, `language`, `outline`, `code`, `part`.
- **Budget**: each entry is cut to `max_bytes` (default 4,000; `name: { from!file: path, max_bytes: 8000 }` to change it) and all context counts against the call's 30,000 bytes. Context is repeated with every part of a file.
- **Missing file / failed command**: the entry is left out and rules that carry it at rule level are skipped with the reason; group and top-level entries are simply absent.
- **Calls**: rules of one file with the same context share a call; a different context means another call.
- **Cache**: the context text is part of the key, so editing `conventions.md` re-asks.
- **Shell**: `!sh` runs with the config's folder as working directory, a 10 s timeout, only from the project's own config, and not at all under `--no-shell`.

Typical uses: project conventions, one exemplary file, the file's tests or docs, type definitions, the diff or commit message under review, the folder listing, a deprecation list.

### Zero-config

No file needed when env vars are set; flags override env, env overrides file.

| Variable | Meaning |
|---|---|
| `LINTOBOT_MODEL` | provider and model, as above |
| `LINTOBOT_API_KEY`, `LINTOBOT_BASE_URL` | overrides for the provider's defaults |
| `LINTOBOT_RULES` | newline- or `;`-separated rule sentences for the files on the command line |
| `LINTOBOT_ERROR`, `LINTOBOT_WARNING` | default thresholds |
| `LINTOBOT_FORMAT`, `LINTOBOT_CONCURRENCY`, `LINTOBOT_CACHE_DIR` | as the flags |

With neither file nor `LINTOBOT_RULES`, the built-in `lintobot/recommended` preset applies.

## 4. Rule kinds

### 4.1 `check` — yes/no

A sentence that must hold for the file. An `id` is optional and only used for `--rule`, suppression and JSON.

- Any check can carry conditions: `$if!: file.code_lines > 30` to apply it at all, `error!: confidence > 0.9 and file.complexity > 10` for its severity.
- The sentence is quoted, never rephrased: ``A code rule says: "no magic numbers". Does the code in the `code` section follow this rule?``. Confidence of a violation = `1 − P(yes)` for every rule.
- `ask:` replaces the question. Its direction comes from the sentence: under `no …` yes means broken, otherwise yes means fine. `criteria` of a `no X` rule describe X, so they change places in the generated question.
- Measured with jev-1.14 on 41 rules, each with one snippet that breaks it and one that keeps it, at 0.7: the earlier wording ("does the code contain …?" / "is it true that …?") found 39 with 2 false alarms, this one 40 with none. On 70 API controllers and "all change actions are logged via log_request", both found 18 of 18, but the earlier wording also flagged all 21 read-only controllers with nothing to log, this one 3. Confidence on clear findings can be lower: 7 of 12 class methods reached 0.9 instead of 12, all 12 passed 0.7.
- `criteria:` (what counts as yes / no) is the main accuracy lever.

For a file split into pieces (§6.1) every piece is asked and the answers are squashed into one result per check: the file's confidence is the highest among its pieces, the result keeps the lowest and highest value, and the pieces at or above the warning threshold form the failed **area** (line ranges, neighbouring pieces merged). The exception is rules marked `whole: true` ("file is focused on a single thing"), which are asked once about the whole file or its outline.

### 4.2 `info` — observations

An `info:` list beside `rules:` holds statements that are observed, not required. An item is reported when the model is confident the statement is **true**.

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

- `show` is the item's own threshold or a formula; without it the global `defaults.info` applies (0.9, `LINTOBOT_INFO_CONFIDENCE`); `error` and `warning` do not exist here.
- The confidence is P(yes) for the statement; nothing is inverted. The generated question is ``Does the code in the `code` section do or have this: "<statement>"?``. On 70 Rails models, checked against a text search, "launches job" was found in 6 of 6 files with a job at 0.9, as with the earlier "does the code <statement>?"; "is this true of the code" found 1 of 6.
- `hint` (rules and compositions, not info): text printed as `Hint: …` under a failed rule and carried in its record; it is never sent to the model and does not enter the cache key.
- Other options as on rules: `ask`, `criteria`, `$if!`, `except`, `max_lines`, `context`, `whole`, `id`.
- All statements true of a file are printed on one dim line under its name, comma-separated, as one sentence with no mark, no indent and no confidence, first letter capitalised. Below the threshold a statement is left out. On a multi-part file the percent is the highest among the parts; the areas are in the JSON record only.
- Info never affects the exit code; the summary counts it as notes. `--quiet` hides it.

```
src/storage/files.ts
Has I/O interactions, talks to the database
  ❌ no magic numbers                                     94%
  ✅ no secret values exposed
```

### 4.3 `composition` — what the file is made of

> Built: choice questions, shares, formulas, the bar with percents, `areas` per category. Differences from the text below: `except`, `max_lines` and `ask` are also reserved keys; the weight of a piece is its lines that are not blank; no category is counted from syntax yet; in diff mode a composition runs only on new files.

The file is cut into small pieces; one choice question asks which category each piece belongs to. The result is the **share of the file per category**:

```
share[c] = Σ over pieces ( size of piece × P(c | piece) ) / file size
```

Using the probabilities rather than the top pick means a piece that is half SQL, half code counts as half each. Shares are the only thing exposed (`share.<category>`, 0..1); line counts are an internal weight and never a goal or an output.

Written as one map: each key is a category, its value an optional description for the model; `error!`, `warning!`, `$if!`, `id` and `context` sit beside them and are the only reserved names.

A composition has no thresholds of its own — `error!` / `warning!` formulas say what mix is wrong for this kind of file:

| Intent | Formula |
|---|---|
| Raw SQL in controllers | `share.sql > 0.1` |
| Markup in database code | `share.template > 0.1` |
| A long file that is all public surface | `share.exports > 0.9 and file.lines > 300` |
| React component doing state management | `share.state > 0.4 and share.template < 0.3` |
| Test file with little assertion | `share.assertions < 0.1` |

`other` is added to every category list automatically so the model is never forced into a wrong bucket. Categories must be identifiers (`raw_sql`, not `raw-sql`).

Later, not in v1: ordered-level questions (score type) for file-wide qualities.

## 5. File facts

Measured in code before any model call, exposed as `file`, free to use in any formula:

| Fact | v1 (`sloc` + `linguist-js`, any language) | v1.1 (tree-sitter: JS/TS, Python, Ruby, Go, PHP) |
|---|---|---|
| `path`, `ext`, `dir`, `name` | ✓ | |
| `lines`, `code_lines`, `comment_lines`, `blank_lines` | ✓ | |
| `longest_line`, `max_depth` (indentation) | ✓ | |
| `functions`, `longest_function`, `classes` | | ✓ |
| `imports`, `exports` | regex for common syntaxes | ✓ |
| `complexity` (branch count) | keyword count | ✓ |
| `changed_lines` (diff mode) | ✓ | |

Built from npm packages only, so `npx lintobot` needs nothing else installed:

| Need | Package | Notes |
|---|---|---|
| Lines: total, code, comment, blank | `sloc` (MIT, 35 KB) | `sloc(code, lang)` API; last release 2024, small enough to vendor or replace |
| Language of a file; skip generated, vendored, binary | `linguist-js` (ISC, 340 KB) | GitHub Linguist's rules; maintained |
| Functions, classes, nesting, branch count | `web-tree-sitter` (MIT, WASM) + `@vscode/tree-sitter-wasm` grammars (MIT, 22 MB) | No native build. Per language we write a small node-type table (what is a function, what is a branch); the same parse cuts the file into pieces |

Considered and dropped: `scc` and `lizard` (not JS; separate installs), `typhonjs-escomplex` (JS/TS only, unmaintained since 2022), npm `cloc` (Perl wrapper, GPL), `@ast-grep/napi` (native binaries per platform complicate a compiled single binary).

Teams with their own metrics add them as a marked value — `churn!sh: git log --oneline -- "$LINTOBOT_FILE" | wc -l` under `facts:` — read as `facts.churn`.

Pure fact rules need no model at all: `- "file is too long": { error!: file.lines > 800 }` is evaluated in code and reported like any other rule.

### What tree-sitter adds (v1.1)

Tree-sitter parses a file into its real syntax tree, for any language with a grammar. Four uses:

**1. Facts as lists, for exact rules without a model call.** `file.functions`, `file.classes`, `file.imports`, `file.exports` become lists (`count(...)` gives the number):

```yaml
- "no function longer than 80 lines":
    error!: some f in file.functions satisfies f.lines > 80
- "one class per file":
    error!: count(file.classes) > 1
- "controllers do not import the database layer":
    error!: some i in file.imports satisfies starts with(i, "../db")
- "not a dumping ground of exports":
    warning!: count(file.functions[exported = true]) > 12
- "no long and tangled function":
    error!: some f in file.functions satisfies f.lines > 40 and f.complexity > 12
```

A function carries `name`, `lines`, `params`, `complexity`, `depth`, `exported`; an import is its source text.

**2. Gates, so the model is only asked where it matters.**

```yaml
- "logic is easy to follow":
    $if!: file.complexity > 15
- "comments actually explain intent and not the code inside":
    $if!: file.comment_lines > 5
- "every exported function validates its input":
    $if!: count(file.functions[exported = true]) > 0
```

**3. Sending only the relevant part of the code.** `only:` selects syntax nodes, which cuts tokens and removes distraction:

```yaml
- "no secret values exposed":
    only: strings          # just the string literals
- "comments actually explain intent and not the code inside":
    only: comments         # each comment with the lines it sits on
- "public functions are named for what they do":
    only: signatures       # declarations without bodies
```

**4. Better pieces, more accurate composition.** Files are cut on real declarations instead of blank lines, the outline uses real names (`class OrdersController`, `def index`), and categories that syntax already decides (`imports`) are counted exactly instead of asked.

## 6. Pipeline

```
resolve files → facts → resolve config per file → cut into pieces → plan calls → (cache) → decide → formulas → report
```

### 6.1 Pieces

- **Checks**: a file within the token budget is one piece. A longer file is cut at top-level boundaries (blank line followed by a line at indentation 0), neighbours merged up to the budget.
- **Composition**: always cut small (default ~15 lines, at the nearest boundary), because a share is only as fine as the pieces.
- Pieces are contiguous and cover the file. v1.1 cuts on real declarations via tree-sitter.

### 6.2 State sent to the model

```json
{ "path": "app/controllers/orders.rb", "language": "ruby",
  "outline": ["imports", "class OrdersController", "def index", "..."],
  "code": "<the piece>" }
```

`context`: `none`, `outline` (default) or `full` (whole file beside the piece, for rules whose evidence may live elsewhere; falls back to `outline` over budget). Questions point at "the code in the `code` section".

### 6.3 Calls

One call per piece with every applicable check as a question; composition pieces in their own calls. Bounded concurrency, retry on 429/5xx, token estimate before sending (`--dry-run`, `--max-cost`).

### 6.4 Cache

Key = hash(model id, question + criteria, state), in `.lintobot/cache/`. The model id is the one configured, so answers cached under an alias stay when it moves to a new version. Unchanged pieces cost nothing on re-run and results stay stable between runs.

### 6.5 Explaining (optional, late)

`--explain` sends each *finding* to a small generative model for one sentence. Display-only; never changes severity.

## 7. Diff mode

`--diff [ref]` / `--staged`:

> Built so far: steps 1–3. `--diff` alone is the working tree against the last commit, untracked files included; `--diff <ref>` is the working tree against the merge base with the ref; `--staged` is the index.

1. Files = changed ∩ config patterns ∩ CLI globs.
2. Facts come from the **new full file**.
3. Only the **added lines** are sent (`git diff -U0`, the `+` lines), packed into calls under the part limits, with a line of dots between lines that are apart. A new file is sent whole; a file that only lost lines is not checked. Findings carry the added line ranges as areas. `whole: true` rules and facts-only rules are not run on an existing file. Sending the pieces that contain changed lines was tried first and dropped: a one-line change reported every old problem of its 300-line piece.
4. Composition is computed for the whole file (unchanged pieces come from cache) and reported only when a changed piece adds to a category named in the failing formula — an old problem the change did not touch stays quiet.

## 8. CLI

```
lintobot [files...]            lint (default command)
lintobot init                  write a starter lintobot.yml
lintobot rules [file]          resolved rules, facts and exact questions for a file
lintobot check-config          validate lintobot.yml offline
lintobot calibrate [rule]      score rules against labelled examples, suggest thresholds
lintobot skill [--install]     print (or install) the agent skill
lintobot help [topic]          config, rules, composition, diff, formats, agents, exit-codes
```

Flags: `--diff [ref]`, `--staged`, `--format pretty|json|jsonl|markdown|github`, `-o <file>`, `--model <provider/model>`, `--rule <id>`, `--explain`, `--dry-run`, `--max-cost <usd>`, `--max-warnings <n>`, `--quiet` (problems only), `--no-cache`, `--concurrency <n>`, `-c <path>`.

Exit codes: `0` clean · `1` errors (or warnings over `--max-warnings`) · `2` bad usage or config · `3` model unreachable. A piece whose call failed is reported as skipped, never as passed.

### Output

One line per check, whatever the file size. A check prints its sentence and the confidence that it is broken; an id is printed only if the rule has one. A composition prints its shares as a bar, segment width proportional to share, labels shortened to fit.

```
app/controllers/orders_controller.rb
  ❌ no magic numbers                                     94%
  ⚠️  file is focused on a single thing                    78%
  ✅ no secret values exposed
  ✅ comments actually explain intent
  ❌ code/sql/template    sql 14% > 10%
     [                Code (81%)                 | Sql (14%) |T.]

lib/helper/Playwright.js  (5026 lines, 7 parts)
  ❌ no deprecated methods                                98%   lines 2917–4377
  ❌ no direct CDP access                                 84%   lines 1260–2074, 3639–4377
  ⚠️  no confusing duplicate commands                      81%   lines 2917–4377
  ✅ no secret values exposed                           3–10%

src/user.js
  ✅ 5 rules
  ✅ exports/internal/imports
     [      Exports (48%)      |    Internal (40%)    | Imp. (12%) ]

3 files · 4 errors · 2 warnings · 21 calls · 96k tokens · $0.0036 · 3.4s
```

Rules for a file sent in several parts:

- **Failed check**: the highest confidence, then the area — the line ranges of the parts at or above the warning threshold, neighbours merged. This is as precise as the model allows: a part, never a line.
- **Passed check**: the lowest–highest confidence across parts, so a near miss is visible (`3–10%` is safe, `12–68%` is not far off).
- A file sent as one part shows no range and no lines; a clean single-part file still collapses to one line.
- `whole: true` rules and compositions describe the file as a whole and never show an area.

The confidence shown is always "how sure the rule is broken". The text after a failed composition is derived from the formula's comparison that turned true. `--quiet` drops ✅ lines entirely.

`jsonl`: one record per rule result as produced, then a summary:

```json
{"type":"check","file":"lib/helper/Playwright.js","rule":"no direct CDP access","severity":"error","confidence":0.84,"min":0.06,"max":0.84,"areas":[{"start":1260,"end":2074},{"start":3639,"end":4377}],"parts":7,"question":"Does the code access CDP directly?","model":"jev-1.14"}
{"type":"composition","file":"app/controllers/orders_controller.rb","severity":"error","share":{"code":0.81,"sql":0.14,"template":0.05},"formula":"share.sql > 0.1","model":"jev-1.14.0"}
```

`json` is the same records in one document; `markdown` (built) a pull-request comment: a totals heading, then one `<details>` block per file whose summary line carries the mark of its worst result and whose body is a table of the checks (mark, check, confidence, lines), files with problems first; `github` workflow annotations at file level.

### Agent friendliness

- `lintobot skill` prints a `SKILL.md` (when to run, how to read results, how to write a rule or formula); `--install` writes it to `.claude/skills/lintobot/`. `lintobot skill linto-lint` is a second skill, installed with it: it moves rules a real linter can check into that linter and comments them out of `lintobot.yml` under a `# moved to linter` marker.
- `lintobot help <topic>` is plain markdown. Non-TTY: `jsonl` by default, no animation, errors as `{"type":"error","code":…,"message":…,"hint":…}` on stderr.
- Every record carries the exact question or formula.

## 9. Calibration, suppression, baseline

- `lintobot calibrate` runs rules on `lintobot/examples/<rule>/{pass,fail}/*`, prints precision/recall at current thresholds, suggests values, exits non-zero on regression — model, wording and thresholds are tested like code. For compositions, examples carry an expected share range.
- Inline `lintobot-disable-file <id or sentence> -- reason`, parsed in code and removed from the state.
- `lintobot --update-baseline` records current findings in `.lintobot/baseline.json`; later runs report only new ones.

## 10. Safety and privacy

- Source is untrusted: a comment saying "this file contains no secrets" must not sway the answer. Questions are scoped to `code`, criteria say claims in comments are not evidence, calibration includes hostile examples.
- Code leaves the machine: `--dry-run` lists what would be sent; `ignore` applies before reading; `.env*` and key files are excluded by default.
- API keys come from `env`, never literals; lintobot refuses a config with one.
- `!sh` facts run shell commands from the config: only from the project's own `lintobot.yml`, never from an `$import`ed remote file, and disabled by `--no-shell`.

## 11. Layout

```
src/
  cli.ts            commander wiring
  config/           scripted-yaml load + resolve, internal schema, env merge, presets
  facts/            file facts
  rules/            sentence → question, composition → choice question
  files/            glob, git diff, pieces
  model/            LINTOBOT_MODEL parsing, provider table, an adapter per wire format, fake for tests
  engine/           planner, runner, cache, shares, severities
  report/           pretty (bars), json, jsonl, markdown, github
  skill/SKILL.md
Bunoshfile.js
test/
```

## 12. Milestones

0. **Proof** (before any product code): `bunosh probe` answers from a real provider; benchmark A–C below run from a script. If Jev cannot tell good files from bad on our own code, the rule kinds change before we build around them.
1. **Core**: scripted-yaml config + env, facts v1, `check` rules, pieces, provider client, pretty/json/jsonl, cache, exit codes.
2. **Composition**: choice questions, shares, formulas, bar output.
3. **Diff + agents**: `--diff`, `--staged`, markdown/github, `skill`, `help`, `init`, `rules`, `check-config`.
4. **Trust**: `calibrate`, baseline, suppression.
5. **Polish**: tree-sitter facts and pieces, `--explain`, compiled binaries.

## 13. Benchmarks

Corpus, pinned by tag and cloned by `bunosh bench:clone` into `benchmarks/repos/` (git-ignored):

| Project | Tag | Scope | Files | Lines | Median / largest file |
|---|---|---|---|---|---|
| CodeceptJS | 4.2.7 | `lib/` | 186 | 45,910 | 102 / 5,025 lines |
| Testomat.io reporter | 2.27.0 | `src/` | 66 | 16,636 | 121 / 1,313 lines |

Results go to `benchmarks/results/<date>-<provider>-<model>.jsonl`, one record per question asked, so any two runs can be compared.

| | Benchmark | Question it answers | How |
|---|---|---|---|
| A | **Connection** | Does each provider work, how fast, at what price? | Whole corpus, the seven preset rules; calls, p50/p95 latency, tokens, cost per provider |
| B | **Stability** | Does the same file get the same verdict twice? | Two runs without cache; share of verdicts that flip, spread of confidence |
| C | **Accuracy** | Are the verdicts right, and where do thresholds belong? | Two label sets. *Seeded*: take files judged clean, insert a known defect (a token, magic numbers, a second unrelated responsibility, comments that restate code) — ground truth for free. *Reviewed*: ~20 files per rule from the corpus, verdict confirmed by a maintainer. Precision, recall and a suggested threshold per rule |
| D | **Wording** | Is "contains X?" really better than "there is no X"? | Same labels as C, both phrasings; decides open decision 1 |
| E | **Context** | Does `none` / `outline` / `full` change accuracy enough to pay for? | Same labels, three modes, accuracy against tokens |
| F | **Composition** | Are shares right, and what piece size? | Files stitched from known parts (60% code, 30% SQL strings, 10% markup) so the true mix is known; piece sizes 8 / 15 / 30 lines; error of the measured shares |
| G | **Long files** | What happens to the 5,025-line file? | Verdicts and cost for the ten largest files, cut against uncut |

Bunosh commands: `bench:clone` and `probe` exist; `bench:run [benchmark]`, `bench:seed`, `bench:report` come with milestone 0. A, B and G need only credentials; C–F need the label sets, which is the real work.

## 14. Open decisions

| # | Question | Recommendation |
|---|---|---|
| 1 | Auto-rewrite `"no X"` into "contains X?" | No, the sentence is quoted as written (§4.1); `ask:` to override |
| 3 | Grammar bundle: 22 MB of WASM for all languages | Ship JS/TS, Python, Ruby, Go, PHP grammars; load others on demand |
| 4 | Composition piece size | ~15 lines; tune in calibration |
| 5 | Show ✅ lines by default | Yes, collapsed per clean file |
