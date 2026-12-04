import fs from 'node:fs'
import { parseModel, createClient } from './src/model/index.ts'

const { exec, task } = global.bunosh
const { say, yell } = global.bunosh

const BENCH_DIR = 'benchmarks/repos'

/**
 * Build the CLI into dist/ for Node
 */
export async function build() {
  task.stopOnFailures()
  fs.rmSync('dist', { recursive: true, force: true })
  await exec`bun build src/cli.ts --target=node --packages=external --outdir=dist`
  fs.chmodSync('dist/cli.js', 0o755)
}

// Pinned to a tag so benchmark numbers stay comparable between runs.
const BENCH_REPOS = {
  codeceptjs: { url: 'https://github.com/codeceptjs/CodeceptJS.git', ref: '4.2.7' },
  reporter: { url: 'https://github.com/testomatio/reporter.git', ref: '2.27.0' },
}

/**
 * Shallow-clone the benchmark projects into benchmarks/repos
 * @param {string} name - one project (codeceptjs, reporter); all when omitted
 * @param {object} options
 * @param {boolean} options.force - delete and clone again
 */
export async function benchClone(name = '', options = { force: false }) {
  task.stopOnFailures()
  const names = name ? [name] : Object.keys(BENCH_REPOS)
  fs.mkdirSync(BENCH_DIR, { recursive: true })

  for (const repo of names) {
    const source = BENCH_REPOS[repo]
    if (!source) throw new Error(`Unknown benchmark project "${repo}". Known: ${Object.keys(BENCH_REPOS).join(', ')}`)

    const dir = `${BENCH_DIR}/${repo}`
    if (fs.existsSync(dir)) {
      if (!options.force) {
        say(`${repo} already cloned, use --force to clone again`)
        continue
      }
      fs.rmSync(dir, { recursive: true, force: true })
    }
    await exec`git clone --depth 1 --branch ${source.ref} ${source.url} ${dir}`
  }
}

/**
 * Remove the cloned benchmark projects
 */
export function benchClean() {
  fs.rmSync(BENCH_DIR, { recursive: true, force: true })
  say('Benchmark projects removed')
}

const PROBE_QUESTIONS = {
  single_focus: 'In the `code` section, is the file focused on a single thing?',
  magic_numbers: 'In the `code` section, does the code contain magic numbers?',
  global_state: 'In the `code` section, does the code modify global state?',
  secrets: 'In the `code` section, is a secret value such as a password, token or API key hardcoded?',
  comments_intent: 'In the `code` section, do the comments explain intent rather than restate the code?',
}

/**
 * Send one file to the model in LINTOBOT_MODEL and print the yes-probabilities
 * @param {string} file - file to ask about
 */
export async function probe(file = 'Bunoshfile.js') {
  let target
  try {
    target = parseModel(process.env.LINTOBOT_MODEL)
  } catch (error) {
    yell(error.message)
    process.exitCode = 2
    return
  }

  const code = fs.readFileSync(file, 'utf8')
  say(`${target.provider} · ${target.model} · ${file} (${code.length} bytes)`)

  try {
    const questions = Object.fromEntries(Object.entries(PROBE_QUESTIONS).map(([key, instructions]) => [key, { instructions }]))
    const result = await createClient(target).decide({ path: file, code }, questions)
    for (const [key, value] of Object.entries(result.answers)) {
      console.log(`  ${key.padEnd(16)} ${value === null ? 'no answer' : `${Math.round(value * 100)}% yes`}`)
    }
    console.log(`  ${result.model} · ${result.ms} ms · ${JSON.stringify(result.usage)}`)
  } catch (error) {
    yell(error.message)
    process.exitCode = 3
  }
}
