import path from 'node:path'
import { DEFAULT_MODEL } from '../model/providers.ts'

const OUTPUT_DIRS = ['dist', 'build', 'vendor', 'coverage', 'tmp', 'log']
const MAX_EXTENSIONS = 3

/** A starter lintobot.yml for a project, from the code files found in it. */
export function starterConfig(files: string[], model = DEFAULT_MODEL): string {
  const source = files.filter(file => !OUTPUT_DIRS.includes(file.split('/')[0]!))
  const counts = new Map<string, number>()
  for (const file of source) {
    const ext = path.extname(file).slice(1).toLowerCase()
    counts.set(ext, (counts.get(ext) ?? 0) + 1)
  }
  const extensions = [...counts].sort((a, b) => b[1] - a[1]).slice(0, MAX_EXTENSIONS).map(([ext]) => ext)
  const pattern = extensions.length > 1 ? `**/*.{${extensions.join(',')}}` : `**/*.${extensions[0] ?? 'js'}`
  const ignore = OUTPUT_DIRS.filter(dir => files.some(file => file.startsWith(`${dir}/`)))

  return `model: ${model}

defaults:
  error: 0.9
  warning: 0.7
  info: 0.9

${ignore.length ? `ignore:\n${ignore.map(dir => `  - "${dir}/**"`).join('\n')}\n\n` : ''}files:
  - pattern: "${pattern}"
    rules:
      - "no secret values exposed"
      - "no magic numbers"
      - "no global state polluted"
      - "file is focused on a single thing":
          whole: true
      - "no comments that restate the code":
          $if!: file.comment_lines > 5
      - "file is not too long":
          warning!: file.lines > 500
    info:
      - "reads or writes files on disk"
      - "makes network requests"
`
}
