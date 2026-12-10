import { describe, expect, test } from 'bun:test'
import { parseConfig } from '../src/config/load.ts'
import { planFile } from '../src/engine/plan.ts'
import { lint } from '../src/engine/run.ts'
import type { FileResult } from '../src/engine/types.ts'
import { addedLines } from '../src/files/diff.ts'
import { packAdded } from '../src/files/pieces.ts'
import { FakeClient } from '../src/model/fake.ts'
import { createReporter } from '../src/report/index.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const PATCH = `diff --git a/src/a.js b/src/a.js
index 1111111..2222222 100644
--- a/src/a.js
+++ b/src/a.js
@@ -2 +2,2 @@ function a() {
-  old()
+  one()
+  two()
@@ -9,2 +9,0 @@
-  gone()
-  gone()
@@ -20,0 +19 @@
+++ counter
\\ No newline at end of file
`

describe('the added lines of a patch', () => {
  test('are kept with their place in the new file; removed lines and the header are not', () => {
    expect(addedLines(PATCH)).toEqual([
      { start: 2, end: 3, text: '  one()\n  two()\n' },
      { start: 19, end: 19, text: '++ counter\n' },
    ])
  })

  test('a file that did not exist is null, a change that adds nothing is empty', () => {
    expect(addedLines('diff --git a/n.js b/n.js\nnew file mode 100644\n--- /dev/null\n+++ b/n.js\n@@ -0,0 +1 @@\n+x\n')).toBeNull()
    expect(addedLines('')).toEqual([])
    expect(addedLines('diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +0,0 @@\n-x\n')).toEqual([])
    expect(addedLines('diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n')).toEqual([])
  })
})

describe('packing added lines', () => {
  const hunks = [
    { start: 2, end: 3, text: 'one()\ntwo()\n' },
    { start: 4, end: 4, text: 'three()\n' },
    { start: 40, end: 40, text: 'far()\n' },
  ]

  test('one piece when they fit, with dots between lines that are apart', () => {
    expect(packAdded(hunks, 10_000)).toEqual([{ code: 'one()\ntwo()\nthree()\n...\nfar()\n', added: [{ start: 2, end: 4 }, { start: 40, end: 40 }] }])
  })

  test('more pieces when they do not, and a long run of added lines is cut', () => {
    expect(packAdded(hunks, 10_000, 3).map(piece => piece.added)).toEqual([[{ start: 2, end: 4 }], [{ start: 40, end: 40 }]])
    const long = [{ start: 10, end: 15, text: 'a()\n'.repeat(6) }]
    expect(packAdded(long, 10_000, 4).map(piece => piece.added)).toEqual([[{ start: 10, end: 13 }], [{ start: 14, end: 15 }]])
  })
})

describe('a run on a change', () => {
  const CONFIG = `
files:
  - pattern: "**/*.js"
    rules:
      - "no magic numbers"
      - "file is focused on a single thing":
          whole: true
      - "file is not too long":
          warning!: file.lines > 1
    info:
      - "reads files"
`
  const TEXT = 'a()\none()\ntwo()\nb()\n'
  const hunks = [{ start: 2, end: 3, text: 'one()\ntwo()\n' }]

  test('only the added lines are sent, and only rules they can answer are asked', () => {
    const plan = planFile('src/a.js', TEXT, parseConfig(CONFIG), [], hunks)!
    expect(plan.applied.map(item => item.rule.sentence)).toEqual(['no magic numbers', 'reads files'])
    expect(plan.calls).toHaveLength(1)
    expect(plan.calls[0]!.state.code).toBe('one()\ntwo()\n')
    expect(plan.calls[0]!.added).toEqual([{ start: 2, end: 3 }])
    expect(plan).toMatchObject({ added: 2, parts: 1 })
  })

  test('a change that adds nothing gives no plan; without hunks the whole file is planned', () => {
    expect(planFile('src/a.js', TEXT, parseConfig(CONFIG), [], [])).toBeNull()
    const whole = planFile('src/a.js', TEXT, parseConfig(CONFIG))!
    expect(whole.applied).toHaveLength(4)
    expect(whole.calls[0]!.state.code).toBe(TEXT)
    expect(whole.added).toBeUndefined()
  })

  test('a finding names the added lines, and the report says how many were checked', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lintobot-added-'))
    const file = path.join(dir, 'a.js')
    fs.writeFileSync(file, TEXT)
    const results: FileResult[] = []
    const lines: string[] = []
    const pretty = createReporter('pretty', text => void lines.push(text), {})
    const client = new FakeClient(key => (key === 'reads_files' ? 0.95 : 0.05))
    await lint([file], { config: parseConfig(CONFIG), client, added: () => hunks }, { file: result => (results.push(result), pretty.file(result)), end: () => {} })
    fs.rmSync(dir, { recursive: true, force: true })

    expect(results[0]).toMatchObject({ added: 2 })
    expect(results[0]!.records[0]).toMatchObject({ rule: 'no magic numbers', severity: 'error', areas: [{ start: 2, end: 3 }] })
    expect(lines.join('')).toContain('a.js  (2 added lines)\nReads files\n')
    expect(lines.join('')).toContain('95%   lines 2–3')
  })
})
