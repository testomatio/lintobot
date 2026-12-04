---
name: lintobot
description: Lint code with plain-language rules answered by a decision model. Use when asked to run lintobot, read its report, add or tune a rule in lintobot.yml, or find out why a file failed a rule.
---

# lintobot

lintobot asks a decision model yes/no questions about each file. A rule is a sentence that must hold for the file. The model returns only a probability, so a result is a **confidence that the rule is broken** (0–100%), never an explanation.

## Run

```bash
lintobot                          # every file matched by lintobot.yml
lintobot src/user.js "lib/**/*.ts" # only these
lintobot src --rule "no magic numbers"
lintobot src --dry-run            # what would be sent and the exact questions; sends nothing
lintobot src --format jsonl       # one JSON record per check (default when piped)
```

It needs `LINTOBOT_MODEL` (for example `openrouter/typesafe/jev-1.14`) and the provider's key (`OPENROUTER_API_KEY`), from the environment or a `.env` file in the working directory.

Exit codes: `0` clean, `1` errors found, `2` bad usage or config, `3` the model could not be reached or some checks were skipped.

## Read the report

```
lib/helper/Playwright.js  (5025 lines, 17 parts)
  ❌ no deprecated methods              99%   lines 3229–4048
  ⚠️  no direct CDP access               75%   lines 4049–4896
  ✅ no secret values exposed          5–6%
```

- ❌ error, ⚠️ warning, ✅ passed, ⏭️ skipped (the reason follows).
- A dim sentence directly under the file name lists the info items that are true of the file: observations, not problems, shown when the model is at least 90% sure. Nothing to fix; use it to know what the file does. The confidence is in the `jsonl` record.
- For rules, the percent is how sure the model is that the rule is **broken**.
- A large file is sent in parts. A failed check names the line ranges of the parts that failed: look there, the model cannot say more. A passed check shows the lowest–highest value across parts.
- In `jsonl`, each check record has `file`, `rule`, `severity`, `confidence`, `question`, and for multi-part files `min`, `max`, `areas`, `parts`. An info record has `"type":"info"`, `statement`, `confidence` and `shown` (true or false) instead of a severity.

To act on a finding: read the named area (or the whole file when there is none), judge it against the rule's sentence yourself, then fix the code or report that the finding looks wrong. Do not treat a finding as proof.

## Write rules

`lintobot.yml` is YAML where `key!:` marks a formula (scripted-yaml, FEEL syntax).

```yaml
model: openrouter/typesafe/jev-1.14

files:
  - pattern: "src/**/*.js"
    rules:
      - "no magic numbers"                       # default thresholds: warning 0.7, error 0.9
      - "no secret values exposed":
          error: 0.6                             # stricter
      - "comments explain intent":
          $if!: file.comment_lines > 5           # only applies to such files
      - "no direct database access":
          ask: Does the code open a database connection or run a query itself?
          criteria:
            yes: Calls a driver or builds SQL in this file
            no: Goes through a repository or service
      - "file is too long":
          error!: file.lines > 800               # no model call at all
```

- A sentence starting with `no ` is asked as "does the code contain …?"; any other sentence as "is it true that …?". `ask:` replaces the wording but not the direction: under a `no …` sentence yes means broken, under any other sentence yes means fine. Prefer questions where yes means the thing is present; avoid negations.
- `error` / `warning`: a number (threshold on confidence), `false` to switch that level off, or a formula giving true/false. Formulas read `confidence` and `file`.
- `$if!`: whether the rule applies; may read only `file`.
- `except`: a glob or a list of globs of files the rule does not apply to. On a `files` entry, beside `pattern`, it takes those files out of the entry altogether.
- `whole: true`: a rule about the file as a whole (asked once, no area).
- `file` facts: `path`, `dir`, `name`, `ext`, `lines`, `code_lines`, `comment_lines`, `blank_lines`, `longest_line`, `max_depth`, `complexity`, lists `imports` and `exports`.
- FEEL reminders: equals is one `=`, `not(x)`, `a and b`, `count(list)`, `some i in file.imports satisfies starts with(i, "../db")`.

Extra material for the model, by name, at the top, on a `files` entry or on a rule:

```yaml
context:
  style!file: docs/conventions.md
  docs!file: docs/$STEM.md
  recent!sh: git log -5 --format=%s -- "$FILE"
```

Refer to it in the sentence: "follows the conventions in the `style` section". Variables: `$FILE`, `$DIR`, `$STEM`, `$EXT`.

Part size: `parts: { max_lines: 300 }` at the top is the default; `max_lines: N` (20 or more) on a `files` entry or on one rule changes it there. The rule wins over its entry, the entry over the top. A rule with its own `max_lines` is asked on its own cutting of the file, so its `parts` and areas differ from the other checks of that file; it cannot also be `whole: true`.

```yaml
files:
  - pattern: "app/controllers/**/*.rb"
    except: "app/controllers/legacy/**"
    max_lines: 600
    rules:
      - "no magic numbers":
          except: ["app/controllers/api/**", "**/*_concern.rb"]
      - "no direct SQL":
          max_lines: 150
```

Observations go in an `info:` list beside `rules:`. They are asked as "does the code …?", so start them with a verb ("launches a job"); give `ask:` with what to look for when one stays quiet. They are listed under the file name when true, and never fail the run:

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

The threshold is global: `defaults: { info: 0.9 }` (the default). `show` sets an item's own threshold, `show!` a formula; `error` and `warning` do not belong on an info item, nor `show` on a rule. The other rule options apply. `LINTOBOT_INFO="a; b"` gives statements without a config.

## Tune a rule

1. `lintobot <file> --rule "<sentence>" --dry-run` to see the question as sent and the line range of every call.
2. A rule that fires on most files, or sits near 50% everywhere, is too vague: add `ask:` and `criteria:` that say what counts.
3. Set thresholds from what real good and bad files score, not from a guess.
4. A finding that names a 300-line area, or a rule that misses something small in a long file: give the rule a smaller `max_lines`.
5. Answers are cached in `.lintobot/cache/`; `--no-cache` asks again.
