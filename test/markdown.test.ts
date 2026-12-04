import { expect, test } from 'bun:test'
import type { FileResult, Summary } from '../src/engine/types.ts'
import { createReporter } from '../src/report/index.ts'

const SUMMARY: Summary = { type: 'summary', files: 3, errors: 1, warnings: 1, skipped: 0, notes: 1, calls: 4, cached: 0, tokens: 2400, cost: 0.0001, ms: 1200 }
const CLEAN: FileResult = { file: 'src/ok.ts', lines: 10, parts: 1, records: [{ type: 'check', file: 'src/ok.ts', rule: 'no magic numbers', severity: 'ok', confidence: 0.1 }] }
const BAD: FileResult = {
  file: 'src/<bad>.ts',
  lines: 700,
  parts: 3,
  records: [
    { type: 'check', file: 'src/<bad>.ts', rule: 'is a @project scoped', severity: 'error', confidence: 0.97, min: 0.2, max: 0.97, areas: [{ start: 1, end: 300 }], parts: 3 },
    { type: 'check', file: 'src/<bad>.ts', rule: 'no secrets', id: 'sec', severity: 'ok', confidence: 0.1, min: 0.03, max: 0.1, areas: [], parts: 3 },
    { type: 'check', file: 'src/<bad>.ts', rule: 'file is not too long', severity: 'warning', formula: 'file.lines > 500' },
    { type: 'info', file: 'src/<bad>.ts', statement: 'reads files', shown: true, confidence: 0.95 },
    { type: 'info', file: 'src/<bad>.ts', statement: 'runs shell', shown: false, confidence: 0.1 },
  ],
}
const ADDED: FileResult = { file: 'src/new.ts', lines: 50, parts: 1, added: 2, records: [{ type: 'check', file: 'src/new.ts', rule: 'no magic numbers', severity: 'warning', confidence: 0.8, areas: [{ start: 7, end: 7 }], parts: 1 }] }

function report(results: FileResult[], quiet = false): string {
  const out: string[] = []
  const reporter = createReporter('markdown', text => void out.push(text), { quiet })
  results.forEach(result => reporter.file(result))
  reporter.end(SUMMARY)
  return out.join('')
}

test('totals first, then one collapsed block per file, files with problems first', () => {
  expect(report([CLEAN, ADDED, BAD])).toBe(`### ❌ lintobot: 3 files · 1 error · 1 warning · 1 note

<details>
<summary>❌ <code>src/&lt;bad&gt;.ts</code> — 1 error, 1 warning · 700 lines</summary>

*Reads files*

|  | Check | Confidence | Lines |
| --- | --- | ---: | --- |
| ❌ | **is a @\u200bproject scoped** | 97% | 1–300 |
| ✅ | no secrets (sec) | 3–10% |  |
| ⚠️ | **file is not too long** | \`file.lines > 500\` |  |

</details>

<details>
<summary>⚠️ <code>src/new.ts</code> — 1 warning · 2 added lines</summary>

|  | Check | Confidence | Lines |
| --- | --- | ---: | --- |
| ⚠️ | **no magic numbers** | 80% | 7 |

</details>

<details>
<summary>✅ <code>src/ok.ts</code> — 1 rule</summary>

|  | Check | Confidence |
| --- | --- | ---: |
| ✅ | no magic numbers | 10% |

</details>

<sub>4 calls · 2k tokens · $0.0001 · 1.2s</sub>
`)
})

test('quiet leaves out clean files, passed checks and notes', () => {
  const text = report([CLEAN, BAD], true)
  expect(text).not.toContain('src/ok.ts')
  expect(text).not.toContain('no secrets')
  expect(text).not.toContain('Reads files')
  expect(text).toContain('| ❌ | **is a @\u200bproject scoped** | 97% | 1–300 |')
})
