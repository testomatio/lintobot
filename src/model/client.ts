import { z } from 'zod'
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

export class ModelError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
  }
}

export interface ClientOptions {
  retries?: number
  backoffMs?: number
  timeoutMs?: number
  fetch?: typeof fetch
}

const usageShape = z
  .object({ input_tokens: z.number(), output_tokens: z.number(), cost: z.number() })
  .partial()
  .optional()

const typesafeResponse = z.object({
  model: z.string().optional(),
  answers: z.record(z.string(), z.unknown()).default({}),
  usage: usageShape,
})

const openaiResponse = z.object({
  model: z.string().optional(),
  answers: z.array(z.unknown()).default([]),
  usage: usageShape,
  provider_metadata: z.object({ gateway: z.object({ cost: z.coerce.number() }).partial() }).partial().optional(),
})

/** Workers AI wraps the answer in `result`; a third-party model's is a run record holding its own `result`. */
const cloudflareResponse = z.object({ result: z.looseObject({ result: z.unknown().optional() }) })

const noul = z.object({ type: z.literal('noul'), noul: z.number().min(0).max(1) })
const choice = z.object({ type: z.literal('choice'), probabilities: z.record(z.string(), z.number().min(0).max(1)) })
const predicate = z.object({ type: z.literal('predicate'), name: z.string(), probability: z.number().min(0).max(1) })

export function requestBody(target: Target, state: unknown, questions: Record<string, Question>): unknown {
  if (target.wire !== 'openai') {
    const input = {
      state,
      questions: Object.fromEntries(
        Object.entries(questions).map(([key, q]) => [
          key,
          q.options
            ? { type: 'choice', instructions: q.instructions, criteria: q.options }
            : { type: 'noul', instructions: q.instructions, ...(q.criteria && { criteria: q.criteria }) },
        ]),
      ),
    }
    // Workers AI takes the TypeSafe request as the run's `input`.
    return target.wire === 'cloudflare' ? { model: target.model, input } : { model: target.model, ...input }
  }
  if (Object.values(questions).some(q => q.options)) {
    throw new ModelError(`composition rules are not supported through the ${target.provider} provider yet`)
  }
  return {
    model: target.model,
    input: typeof state === 'string' ? state : JSON.stringify(state),
    questions: Object.entries(questions).map(([name, q]) => ({
      type: 'predicate',
      name,
      instructions: q.criteria ? `${q.instructions}\nYes when: ${q.criteria.true}\nNo when: ${q.criteria.false}` : q.instructions,
    })),
  }
}

/** A refusal, a missing key or an unexpected answer type is null: not answered. */
export function parseResponse(target: Target, data: unknown, keys: string[]): Omit<Decision, 'ms'> {
  const answers: Record<string, Answer | null> = Object.fromEntries(keys.map(key => [key, null]))
  const usage = (u: z.infer<typeof usageShape>, cost?: number): Usage => ({
    input_tokens: u?.input_tokens ?? 0,
    output_tokens: u?.output_tokens ?? 0,
    ...((u?.cost ?? cost) !== undefined && { cost: u?.cost ?? cost }),
  })

  if (target.wire !== 'openai') {
    const body = typesafeResponse.parse(target.wire === 'cloudflare' ? cloudflareResult(data) : data)
    for (const key of keys) {
      const answer = noul.safeParse(body.answers[key])
      if (answer.success) answers[key] = answer.data.noul
      const picked = choice.safeParse(body.answers[key])
      if (picked.success) answers[key] = picked.data.probabilities
    }
    return { answers, usage: usage(body.usage), model: body.model ?? target.model }
  }

  const body = openaiResponse.parse(data)
  for (const item of body.answers) {
    const answer = predicate.safeParse(item)
    if (answer.success && answer.data.name in answers) answers[answer.data.name] = answer.data.probability
  }
  return { answers, usage: usage(body.usage, body.provider_metadata?.gateway?.cost), model: body.model ?? target.model }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export function createClient(target: Target, options: ClientOptions = {}): DecisionClient {
  const { retries = 3, backoffMs = 500, timeoutMs = 60_000 } = options
  const send = options.fetch ?? fetch

  async function attempt(body: string, keys: string[]): Promise<Omit<Decision, 'ms'>> {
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
    if (!response.ok) throw new ModelError(`${target.provider} answered ${response.status}: ${errorMessage(text)}`, response.status)
    try {
      return parseResponse(target, JSON.parse(text), keys)
    } catch {
      throw new ModelError(`${target.provider} sent an answer lintobot cannot read: ${text.slice(0, 200)}`, response.status)
    }
  }

  return {
    model: target.model,
    async decide(state, questions) {
      const body = JSON.stringify(requestBody(target, state, questions))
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

function cloudflareResult(data: unknown): unknown {
  const { result } = cloudflareResponse.parse(data)
  return 'answers' in result ? result : result.result
}

function errorMessage(text: string): string {
  try {
    const body = JSON.parse(text)
    // Cloudflare lists its errors.
    const error = body.error ?? body.errors?.[0]
    if (error?.message) return error.code ? `${error.message} (${error.code})` : error.message
  } catch {}
  return text.slice(0, 300)
}
