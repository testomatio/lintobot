import type { Answer, DecisionClient, Question } from './client.ts'

/** Sections printed whole: they are one short line each. */
const WHOLE = ['path', 'language']
const PREVIEW_CHARS = 60

/** `class User < Appl... +120 lines`: the start of a long text and how much of it is left out. */
export function preview(text: string): string {
  const lines = text.replace(/\n$/, '').split('\n')
  const first = lines[0]!.trimEnd()
  const cut = first.length > PREVIEW_CHARS ? `${first.slice(0, PREVIEW_CHARS)}...` : lines.length > 1 ? `${first}...` : first
  const left = lines.length - 1
  return left ? `${cut} +${left} line${left === 1 ? '' : 's'}` : cut
}

const shown = (answer: Answer | null | undefined) =>
  answer === null || answer === undefined
    ? 'no answer'
    : typeof answer === 'number'
      ? `P(yes) ${answer.toFixed(4)}`
      : Object.entries(answer).map(([name, p]) => `${name} ${p.toFixed(4)}`).join(', ')

/** The request one call sends and what came back, as one block, so calls made at once do not mix. */
export function describeCall(state: unknown, questions: Record<string, Question>, outcome: { answers?: Record<string, Answer | null>; error?: string; ms?: number; tokens?: number }): string {
  const out: string[] = []
  const sections = typeof state === 'object' && state ? Object.entries(state as Record<string, unknown>) : [['input', state] as const]
  const file = (state as { path?: string })?.path
  out.push(`── request${file ? ` ${file}` : ''}`)
  for (const [name, value] of sections) {
    const text = typeof value === 'string' ? value : JSON.stringify(value)
    out.push(`   ${name}: ${WHOLE.includes(name) ? text : preview(text)}`)
  }
  for (const [key, q] of Object.entries(questions)) {
    out.push(`   ? ${key}: ${q.instructions}`)
    if (q.criteria) out.push(`       yes when: ${q.criteria.true}`, `       no when: ${q.criteria.false}`)
    for (const [option, meaning] of Object.entries(q.options ?? {})) out.push(`       - ${option}${meaning ? `: ${meaning}` : ''}`)
  }
  if (outcome.error) out.push(`── failed: ${outcome.error}`)
  else {
    out.push(`── answer · ${outcome.ms} ms · ${outcome.tokens} tokens`)
    for (const key of Object.keys(questions)) out.push(`   ${key}: ${shown(outcome.answers?.[key])}`)
  }
  return `${out.join('\n')}\n\n`
}

/** Prints every request and its answer. Answers taken from the cache make no request: run with --no-cache to see them all. */
export function debugClient(client: DecisionClient, write: (text: string) => void): DecisionClient {
  return {
    get model() {
      return client.model
    },
    async decide(state, questions) {
      try {
        const decision = await client.decide(state, questions)
        const tokens = decision.usage.input_tokens + decision.usage.output_tokens
        write(describeCall(state, questions, { answers: decision.answers, ms: decision.ms, tokens }))
        return decision
      } catch (error) {
        write(describeCall(state, questions, { error: (error as Error).message }))
        throw error
      }
    },
  }
}
