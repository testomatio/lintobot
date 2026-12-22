import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseConfig } from '../src/config/load.ts'

const CLI = path.resolve(import.meta.dir, '../src/cli.ts')
let dir: string
let server: ReturnType<typeof Bun.serve>
/** How sure the stand-in provider is that every rule is broken (and every info statement false), or the HTTP status it fails with. */
let reply: { broken: number } | { status: number } = { broken: 0.05 }
let requests = 0
let asked = ''

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lintobot-cli-'))
  fs.mkdirSync(path.join(dir, 'src'))
  fs.writeFileSync(path.join(dir, 'src/a.js'), 'export const limit = 42\n')
  fs.writeFileSync(path.join(dir, 'src/b.js'), 'export function b() {\n  return 1\n}\n')
  fs.writeFileSync(path.join(dir, 'src/notes.txt'), 'not code\n')
  server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      requests++
      if ('status' in reply) return Response.json({ error: { code: 'nope', message: 'Not today' } }, { status: reply.status })
      const { questions, model } = (await request.json()) as { questions: Record<string, unknown>; model: string }
      asked = model
      const yes = 1 - reply.broken
      const answers = Object.fromEntries(Object.keys(questions).map(key => [key, { type: 'noul', noul: yes }]))
      return Response.json({ model: 'jev-test', answers, usage: { input_tokens: 100, output_tokens: 2, cost: 0.000004 } })
    },
  })
})
afterAll(() => {
  server.stop(true)
  fs.rmSync(dir, { recursive: true, force: true })
})

async function lintobot(args: string[], env: Record<string, string> = {}, cwd = dir) {
  const connection = { LINTOBOT_MODEL: 'openrouter/typesafe/jev-1.14', LINTOBOT_API_KEY: 'test', LINTOBOT_BASE_URL: `http://127.0.0.1:${server.port}/decisions` }
  const child = Bun.spawn(['bun', '--no-env-file', CLI, ...args], {
    cwd,
    env: { PATH: process.env.PATH, LINTOBOT_RULES: 'no magic numbers;names are clear', ...connection, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  const jsonl = stdout.trim().split('\n').every(line => line.startsWith('{"'))
  const records = jsonl ? stdout.trim().split('\n').map(line => JSON.parse(line)) : []
  return { stdout, stderr, code, records }
}

describe('exit codes', () => {
  test('0 when clean; a pipe gets jsonl', async () => {
    reply = { broken: 0.05 }
    const { code, records } = await lintobot(['src', '--no-cache'], { LINTOBOT_RULES: 'no magic numbers' })
    expect(code).toBe(0)
    expect(records.map(record => record.type)).toEqual(['check', 'check', 'summary'])
    expect(records[0]).toMatchObject({ file: 'src/a.js', rule: 'no magic numbers', severity: 'ok', confidence: 0.05, model: 'jev-test' })
    expect(records[2]).toMatchObject({ files: 2, errors: 0, calls: 2, tokens: 204, cost: 0.000008 })
  })

  test('1 on errors', async () => {
    reply = { broken: 0.95 }
    const { code, records } = await lintobot(['src', '--no-cache'])
    expect(code).toBe(1)
    expect(records.filter(record => record.severity === 'error').map(record => record.rule)).toEqual(['no magic numbers', 'names are clear', 'no magic numbers', 'names are clear'])
  })

  test('warnings pass unless over --max-warnings', async () => {
    reply = { broken: 0.75 }
    const env = { LINTOBOT_RULES: 'no magic numbers' }
    expect((await lintobot(['src', '--no-cache'], env)).code).toBe(0)
    expect((await lintobot(['src', '--no-cache', '--max-warnings', '2'], env)).code).toBe(0)
    expect((await lintobot(['src', '--no-cache', '--max-warnings', '1'], env)).code).toBe(1)
  })

  test('2 without a model, with the variable to set', async () => {
    const { code, stderr, stdout } = await lintobot(['src'], { LINTOBOT_MODEL: '' })
    expect(code).toBe(2)
    expect(JSON.parse(stderr)).toMatchObject({ type: 'error', message: expect.stringContaining('LINTOBOT_MODEL') })
    expect(stdout).toBe('')
  })

  test('2 on an unknown provider, a missing key, bad flags, a bad config or nothing to lint', async () => {
    expect((await lintobot(['src'], { LINTOBOT_MODEL: 'acme/jev' })).code).toBe(2)
    expect((await lintobot(['src'], { LINTOBOT_API_KEY: '' })).stderr).toContain('OPENROUTER_API_KEY')
    expect((await lintobot(['src', '--format', 'xml'])).code).toBe(2)
    expect((await lintobot(['src', '--nope'])).code).toBe(2)
    expect((await lintobot(['src', '-c', 'missing.yml'])).code).toBe(2)
    expect((await lintobot([])).code).toBe(2)
    fs.writeFileSync(path.join(dir, 'bad.yml'), 'files:\n  - pattern: "src/*.js"\n    rules:\n      - "a rule":\n          error!: confidense > 1\n')
    const bad = await lintobot(['-c', 'bad.yml'], { LINTOBOT_RULES: '' })
    expect(bad.code).toBe(2)
    expect(bad.stderr).toContain('bad.yml:5')
  })

  test('3 when the model cannot be asked; nothing is reported as passed', async () => {
    reply = { status: 401 }
    requests = 0
    const { code, records } = await lintobot(['src', '--no-cache'])
    expect(code).toBe(3)
    expect(records.filter(record => record.type === 'check').every(record => record.severity === 'skipped')).toBe(true)
    expect(records[0].reason).toContain('Not today')
    expect(records.at(-1)).toMatchObject({ skipped: 4, calls: 0 })
    expect(requests).toBeLessThanOrEqual(2)
  })
})

describe('running', () => {
  test('--model wins over LINTOBOT_MODEL, which wins over the config', async () => {
    reply = { broken: 0.05 }
    fs.writeFileSync(path.join(dir, 'model.yml'), 'model: openrouter/from/config\n')
    const ask = async (args: string[], env: Record<string, string>) => {
      expect((await lintobot(['src', '--no-cache', '-c', 'model.yml', ...args], env)).code).toBe(0)
      return asked
    }
    expect(await ask([], { LINTOBOT_MODEL: '' })).toBe('from/config')
    expect(await ask([], { LINTOBOT_MODEL: 'openrouter/from/env' })).toBe('from/env')
    expect(await ask(['--model', 'openrouter/~from/flag'], { LINTOBOT_MODEL: 'openrouter/from/env' })).toBe('~from/flag')
  })

  test('--dry-run sends nothing and needs no model', async () => {
    requests = 0
    const { code, records } = await lintobot(['src', '--dry-run'], { LINTOBOT_MODEL: '' })
    expect(code).toBe(0)
    expect(requests).toBe(0)
    expect(records[0]).toMatchObject({ type: 'plan', file: 'src/a.js', calls: 1 })
    expect(records[0].rules[0]).toEqual({ rule: 'no magic numbers', question: 'A code rule says: "no magic numbers". Does the code in the `code` section follow this rule?' })
    expect(records.at(-1)).toMatchObject({ type: 'plan-summary', files: 2, calls: 2 })
  })

  test('a config file picks files by pattern; --rule, --format, -o and the cache work', async () => {
    reply = { broken: 0.95 }
    fs.writeFileSync(
      path.join(dir, 'lintobot.yml'),
      'defaults: { error: 0.9 }\nignore: ["src/b.js"]\nfiles:\n  - pattern: "src/**"\n    rules:\n      - "no magic numbers": { id: magic }\n      - "no secrets"\n',
    )
    const env = { LINTOBOT_RULES: '' }
    const first = await lintobot(['--rule', 'magic', '--format', 'pretty', '-o', 'report.txt'], env)
    expect(first.code).toBe(1)
    expect(first.stdout).toBe('')
    const report = fs.readFileSync(path.join(dir, 'report.txt'), 'utf8')
    expect(report).toContain('src/a.js\n  ❌ no magic numbers (magic)')
    expect(report).not.toContain('src/b.js')
    expect(report).not.toContain('no secrets')
    expect(report).toContain('src/notes.txt')
    expect(report).toContain('2 files · 2 errors · 0 warnings · 2 calls')

    requests = 0
    const second = await lintobot(['--rule', 'magic', '--format', 'json'], env)
    expect(requests).toBe(0)
    expect(JSON.parse(second.stdout).summary).toMatchObject({ errors: 2, calls: 0, cached: 2 })
    expect(fs.existsSync(path.join(dir, '.lintobot/cache'))).toBe(true)
    fs.rmSync(path.join(dir, 'lintobot.yml'))
  })
})

describe('the project', () => {
  const CONFIG = 'files:\n  - pattern: "app/**/*.js"\n    rules:\n      - "no magic numbers"\n      - "file is short":\n          error!: file.lines > 2\n'
  const env = { LINTOBOT_RULES: '' }
  let project: string
  let elsewhere: string
  const files = (records: any[]) => [...new Set(records.filter(record => record.type === 'check').map(record => record.file))]

  beforeAll(() => {
    project = path.join(dir, 'project')
    elsewhere = path.join(dir, 'elsewhere')
    fs.mkdirSync(path.join(project, 'app/deep'), { recursive: true })
    fs.mkdirSync(path.join(project, 'other'))
    fs.mkdirSync(elsewhere)
    fs.writeFileSync(path.join(project, 'lintobot.yml'), CONFIG)
    fs.writeFileSync(path.join(project, 'app/a.js'), 'a()\n')
    fs.writeFileSync(path.join(project, 'app/deep/b.js'), 'b()\nb()\nb()\n')
    fs.writeFileSync(path.join(project, 'other/c.js'), 'c()\n')
  })

  test('--files narrows the run to paths relative to the project', async () => {
    reply = { broken: 0.05 }
    expect(files((await lintobot(['--no-cache'], env, project)).records)).toEqual(['app/a.js', 'app/deep/b.js'])
    expect(files((await lintobot(['--no-cache', '--files', 'app/deep'], env, project)).records)).toEqual(['app/deep/b.js'])
    expect(files((await lintobot(['--no-cache', '--files', 'app/a.js', '--files', 'other'], env, project)).records)).toEqual(['app/a.js'])
  })

  test('the config is found above a named path, and paths are reported from its folder', async () => {
    reply = { broken: 0.05 }
    const { records, code } = await lintobot(['project/app/deep', '--no-cache'], env)
    expect(files(records)).toEqual(['app/deep/b.js'])
    expect(records.find(record => record.rule === 'file is short')).toMatchObject({ severity: 'error', formula: 'file.lines > 2' })
    expect(code).toBe(1)
    expect(files((await lintobot(['project/app/a.js', '--no-cache'], env)).records)).toEqual(['app/a.js'])
  })

  test('runs from another directory: the project folder, --files, -o and the cache', async () => {
    reply = { broken: 0.05 }
    expect(files((await lintobot([project, '--no-cache'], env, elsewhere)).records)).toEqual(['app/a.js', 'app/deep/b.js'])
    expect(files((await lintobot([project, '--no-cache', '--files', 'app/deep'], env, elsewhere)).records)).toEqual(['app/deep/b.js'])
    expect(files((await lintobot(['-c', path.join(project, 'lintobot.yml'), '--no-cache', '--files', 'app/a.js'], env, elsewhere)).records)).toEqual(['app/a.js'])

    await lintobot([path.join(project, 'app/a.js'), '-o', 'report.jsonl'], env, elsewhere)
    expect(fs.readFileSync(path.join(elsewhere, 'report.jsonl'), 'utf8')).toContain('"file":"app/a.js"')
    expect(fs.existsSync(path.join(project, '.lintobot/cache'))).toBe(true)
    expect(fs.existsSync(path.join(elsewhere, '.lintobot'))).toBe(false)
  })

  test('--cwd takes the code from one folder and the config from another', async () => {
    reply = { broken: 0.05 }
    const shared = path.join(dir, 'shared')
    fs.mkdirSync(shared, { recursive: true })
    fs.writeFileSync(path.join(shared, 'lint.yml'), 'files:\n  - pattern: "other/**/*.js"\n    rules:\n      - "no magic numbers"\n')
    const config = path.join(shared, 'lint.yml')
    expect(files((await lintobot(['-c', config, '--cwd', project, '--no-cache'], env, elsewhere)).records)).toEqual(['other/c.js'])
    // Relative paths are from where lintobot is run; named files are narrowed from there too.
    expect(files((await lintobot(['-c', '../shared/lint.yml', '--cwd', '../project', 'project/other', '--no-cache'], env, path.join(dir, 'elsewhere'))).records)).toEqual([])
    expect(files((await lintobot(['-c', 'shared/lint.yml', '--cwd', 'project', 'project/other/c.js', '--no-cache'], env, dir)).records)).toEqual(['other/c.js'])
    // Without -c, the config is the one at or above --cwd.
    expect(files((await lintobot(['--cwd', project, '--no-cache'], env, elsewhere)).records)).toEqual(['app/a.js', 'app/deep/b.js'])
    expect(fs.existsSync(path.join(shared, '.lintobot'))).toBe(false)
    expect((await lintobot(['--cwd', path.join(dir, 'nowhere')], env, elsewhere)).code).toBe(2)
  })

  test("the project's .env is loaded, and does not replace what is already set", async () => {
    reply = { broken: 0.05 }
    fs.writeFileSync(path.join(project, '.env'), 'LINTOBOT_API_KEY="from-env-file"\nLINTOBOT_FORMAT=json\n')
    const fromFile = await lintobot([project, '--no-cache'], { ...env, LINTOBOT_API_KEY: '' }, elsewhere)
    expect(fromFile.code).toBe(1)
    expect(JSON.parse(fromFile.stdout).summary).toMatchObject({ files: 2, skipped: 0 })
    const kept = await lintobot([project, '--no-cache'], { ...env, LINTOBOT_FORMAT: 'jsonl' }, elsewhere)
    expect(kept.records.at(-1)).toMatchObject({ type: 'summary' })
    fs.rmSync(path.join(project, '.env'))
  })

  test('no model is needed when no rule asks it', async () => {
    requests = 0
    const none = { ...env, LINTOBOT_MODEL: '', LINTOBOT_API_KEY: '' }
    const facts = await lintobot(['--rule', 'file is short'], none, project)
    expect(facts.code).toBe(1)
    expect(facts.records.map(record => record.severity ?? record.type)).toEqual(['ok', 'error', 'summary'])
    expect(requests).toBe(0)

    fs.writeFileSync(path.join(project, 'facts.yml'), 'files:\n  - pattern: "app/**/*.js"\n    rules:\n      - "file is short":\n          warning!: file.lines > 2\n')
    expect((await lintobot(['-c', 'facts.yml'], none, project)).code).toBe(0)

    const asks = await lintobot([], none, project)
    expect(asks.code).toBe(2)
    expect(asks.stderr).toContain('LINTOBOT_MODEL')
  })
})

describe('info', () => {
  test('LINTOBOT_INFO notes never change the exit code and are not warnings', async () => {
    reply = { broken: 0.05 }
    const env = { LINTOBOT_RULES: '', LINTOBOT_INFO: 'reads files; uses the network' }
    const { code, records } = await lintobot(['src', '--no-cache', '--max-warnings', '0'], env)
    expect(code).toBe(0)
    expect(records.filter(record => record.type === 'info')).toHaveLength(4)
    expect(records[0]).toMatchObject({ type: 'info', file: 'src/a.js', statement: 'reads files', confidence: 0.95, shown: true })
    expect(records.at(-1)).toMatchObject({ errors: 0, warnings: 0, notes: 4, calls: 2 })

    const pretty = await lintobot(['src', '--no-cache', '--format', 'pretty'], env)
    expect(pretty.stdout).toContain('src/a.js\nReads files, uses the network')
    expect(pretty.stdout).toContain('0 warnings · 4 notes · 2 calls')
    expect((await lintobot(['src', '--no-cache', '--format', 'pretty', '--quiet'], env)).stdout).not.toContain('😻')
  })

  test('an info item that could not be asked is skipped: exit 3', async () => {
    reply = { status: 401 }
    const { code, records } = await lintobot(['src', '--no-cache'], { LINTOBOT_RULES: '', LINTOBOT_INFO: 'reads files' })
    expect(code).toBe(3)
    expect(records[0]).toMatchObject({ type: 'info', shown: false, skipped: true })
  })
})

describe('init', () => {
  test('writes a starter config that loads, for the code found, and does not replace one', async () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'lintobot-init-'))
    const write = (file: string, text: string) => {
      fs.mkdirSync(path.join(project, path.dirname(file)), { recursive: true })
      fs.writeFileSync(path.join(project, file), text)
    }
    const config = () => fs.readFileSync(path.join(project, 'lintobot.yml'), 'utf8')
    const env = { LINTOBOT_RULES: '', LINTOBOT_MODEL: '' }
    write('app/models/user.rb', 'class User\nend\n')
    write('app/models/post.rb', 'class Post\nend\n')
    write('lib/tool.js', 'a()\n')
    write('dist/tool.js', 'a()\n')

    const first = await lintobot(['init'], env, project)
    expect(first.code).toBe(0)
    expect(first.stdout).toContain('Created lintobot.yml for 4 code files')
    expect(config()).toContain('model: openrouter/~typesafe/jev-latest\n')
    expect(config()).toContain('  - pattern: "**/*.{rb,js}"')
    expect(config()).toContain('ignore:\n  - "dist/**"')
    expect(parseConfig(config()).entries[0]).toMatchObject({ patterns: ['**/*.{rb,js}'] })

    const second = await lintobot(['init'], env, project)
    expect(second.code).toBe(2)
    expect(second.stderr).toContain('already exists')
    fs.writeFileSync(path.join(project, 'lintobot.yml'), 'old')
    expect((await lintobot(['init', '--force'], env, project)).code).toBe(0)
    expect(config()).toStartWith('model: ')
    expect((await lintobot(['init', '--force', '--model', 'gateway/typesafe-ai/jev'], env, project)).code).toBe(0)
    expect(config()).toStartWith('model: gateway/typesafe-ai/jev\n')

    const plan = await lintobot(['--dry-run'], env, project)
    expect(plan.records.at(-1)).toMatchObject({ type: 'plan-summary', files: 3 })
    fs.rmSync(project, { recursive: true, force: true })
  })
})

describe('--diff and --staged', () => {
  let repo: string
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo })
    if (result.exitCode !== 0) throw new Error(result.stderr.toString())
  }
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
    fs.writeFileSync(path.join(repo, file), text)
  }
  const planned = async (args: string[], cwd = repo) => {
    const result = await lintobot([...args, '--dry-run'], { LINTOBOT_RULES: '' }, cwd)
    return { ...result, files: result.records.filter(record => record.type === 'plan').map(record => record.file) }
  }

  beforeAll(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'lintobot-diff-'))
    write('app/lintobot.yml', 'files:\n  - pattern: "src/**/*.js"\n    rules: ["no magic numbers"]\n')
    for (const name of ['same', 'edited', 'removed', 'later']) write(`app/src/${name}.js`, `export const ${name} = 1\n`)
    write('app/docs/notes.md', 'notes\n')
    write('app/src/trimmed.js', 'export const trimmed = 1\nexport const extra = 2\n')
    write('other/src/outside.js', 'export const outside = 1\n')
    git('init', '-q', '-b', 'main')
    git('add', '-A')
    git('commit', '-qm', 'base')
    git('checkout', '-qb', 'feature')
    write('app/src/edited.js', 'export const edited = 2\n')
    write('app/src/added.js', 'export const added = 1\n')
    write('app/src/trimmed.js', 'export const trimmed = 1\n')
    write('app/src/same.js', 'export const same = 1\n')
    write('app/docs/notes.md', 'more notes\n')
    write('other/src/outside.js', 'export const outside = 2\n')
    git('rm', '-q', 'app/src/removed.js')
    git('add', '-A')
    git('commit', '-qm', 'change')
  })
  afterAll(() => fs.rmSync(repo, { recursive: true, force: true }))

  test('a ref gives what the branch changed: no deleted file, nothing outside the patterns or the project', async () => {
    const { code, files } = await planned(['--diff', 'main'], path.join(repo, 'app'))
    expect(code).toBe(0)
    expect(files).toEqual(['src/added.js', 'src/edited.js'])
  })

  test('only the lines a change adds are sent: a new file whole, a file that only lost lines not at all', async () => {
    write('app/src/edited.js', 'export const edited = 2\nexport const more = 3\nexport const last = 4\n')
    const { records } = await planned(['--diff', 'main'], path.join(repo, 'app'))
    git('checkout', '-q', '--', 'app/src/edited.js')
    const sent = Object.fromEntries(records.filter(record => record.type === 'plan').map(record => [record.file, record.sent[0]]))
    expect(Object.keys(sent)).toEqual(['src/added.js', 'src/edited.js'])
    expect(sent['src/edited.js'].added).toEqual([{ start: 1, end: 3 }])
    expect(sent['src/added.js'].added).toBeUndefined()
    const staged = await planned(['--staged'], path.join(repo, 'app'))
    expect(staged.files).toEqual([])
  })

  test('works from the repository root and from a subfolder, and narrows to the named paths', async () => {
    expect((await planned(['app', '--diff', 'main'])).files).toEqual(['src/added.js', 'src/edited.js'])
    expect((await planned(['--diff', 'main'], path.join(repo, 'app/src'))).files).toEqual(['src/added.js', 'src/edited.js'])
    expect((await planned(['src/added.js', '--diff', 'main'], path.join(repo, 'app'))).files).toEqual(['src/added.js'])
  })

  test('no change means no file, never the whole project', async () => {
    const { code, files, records } = await planned(['--diff'], path.join(repo, 'app'))
    expect(code).toBe(0)
    expect(files).toEqual([])
    expect(records.at(-1)).toMatchObject({ type: 'plan-summary', files: 0 })
  })

  test('without a ref: uncommitted and untracked files; --staged: only what is staged', async () => {
    write('app/src/later.js', 'export const later = 2\n')
    write('app/src/fresh.js', 'export const fresh = 1\n')
    write('app/src/staged.js', 'export const staged = 1\n')
    git('add', 'app/src/staged.js')
    const app = path.join(repo, 'app')
    expect((await planned(['--diff'], app)).files).toEqual(['src/fresh.js', 'src/later.js', 'src/staged.js'])
    expect((await planned(['--staged'], app)).files).toEqual(['src/staged.js'])
    expect((await planned(['--diff', 'main'], app)).files).toEqual(['src/added.js', 'src/edited.js', 'src/fresh.js', 'src/later.js', 'src/staged.js'])
    // A folder after --diff is a folder, not a ref.
    expect((await planned(['--diff', 'src'], app)).files).toEqual(['src/fresh.js', 'src/later.js', 'src/staged.js'])
  })

  test('2 on an unknown ref, on both flags, and outside a repository', async () => {
    const app = path.join(repo, 'app')
    const unknown = await planned(['--diff', 'no-such-branch'], app)
    expect(unknown.code).toBe(2)
    expect(unknown.stderr).toContain('git does not know \\"no-such-branch\\"')
    expect((await planned(['--diff', '--staged'], app)).code).toBe(2)
    const outside = await planned(['src', '--diff'], dir)
    expect(outside.code).toBe(2)
    expect(outside.stderr).toContain('need a git repository')
  })
})

describe('--verbose', () => {
  test('prints each request and answer on stderr; stdout keeps the report', async () => {
    reply = { broken: 0.25 }
    const { code, stderr, records } = await lintobot(['src/a.js', '--no-cache', '--verbose'], { LINTOBOT_RULES: 'no magic numbers' })
    expect(code).toBe(0)
    expect(records.map(record => record.type)).toEqual(['check', 'summary'])
    expect(stderr).toContain('── request src/a.js')
    expect(stderr).toContain('   code: export const limit = 42')
    expect(stderr).toContain('? no_magic_numbers: A code rule says: "no magic numbers". Does the code in the `code` section follow this rule?')
    expect(stderr).toContain('   no_magic_numbers: P(yes) 0.7500')
  })
})
