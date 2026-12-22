import { adapterFor, type Reply } from './adapters.ts'
import { ModelError } from './errors.ts'
import type { Target } from './providers.ts'

export interface Question {
  instructions: string
  criteria?: { true: string; false: string }
  /** A choice question: the options by name, each with what counts as it (may be empty). Without it the question is yes/no. */
  options?: Record<string, string>
}

/** P(yes) of a yes/no question, or the probability of every option of a choice question. */
export type Answer = number | Record<string, number>

export interface Usage {
  input_tokens: number
  output_tokens: number
  cost?: number
}

export interface Decision {
  /** The answer per question key; null when the model did not answer it. */
  answers: Record<string, Answer | null>
  usage: Usage
  model: string
  ms: number
}

export interface DecisionClient {
  readonly model: string
  decide(state: unknown, questions: Record<string, Question>): Promise<Decision>
}

export interface ClientOptions {
  retries?: number
  backoffMs?: number
  timeoutMs?: number
  fetch?: typeof fetch
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export function createClient(target: Target, options: ClientOptions = {}): DecisionClient {
  const { retries = 3, backoffMs = 500, timeoutMs = 60_000 } = options
  const send = options.fetch ?? fetch
  const adapter = adapterFor(target)

  async function attempt(body: string, keys: string[]): Promise<Reply> {
    let response: Response
    let text: string
    try {
      response = await send(target.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${target.apiKey}`, 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      })
      text = await response.text()
    } catch (error) {
      throw new ModelError(`${target.provider} is unreachable: ${(error as Error).message}`)
    }
    if (!response.ok) throw new ModelError(`${target.provider} answered ${response.status}: ${adapter.errorMessage(text)}`, response.status)
    try {
      return adapter.response(JSON.parse(text), keys)
    } catch {
      throw new ModelError(`${target.provider} sent an answer lintobot cannot read: ${text.slice(0, 200)}`, response.status)
    }
  }

  return {
    model: target.model,
    async decide(state, questions) {
      const body = JSON.stringify(adapter.request(state, questions))
      const keys = Object.keys(questions)
      const started = performance.now()
      for (let tries = 0; ; tries++) {
        try {
          const result = await attempt(body, keys)
          return { ...result, ms: Math.round(performance.now() - started) }
        } catch (error) {
          const status = (error as ModelError).status
          const again = status === undefined || status === 429 || (status >= 500 && status < 600)
          if (!again || tries >= retries) throw error
          await sleep(backoffMs * 2 ** tries)
        }
      }
    },
  }
}
