import { z } from 'zod'
import type { Answer, Decision, Question, Usage } from './client.ts'
import { ModelError } from './errors.ts'
import type { Target } from './providers.ts'

export type Reply = Omit<Decision, 'ms'>

/** Translates between lintobot's questions and what one kind of provider sends and answers. */
export abstract class Adapter {
  constructor(protected readonly target: Target) {}

  abstract request(state: unknown, questions: Record<string, Question>): unknown

  /** A refusal, a missing key or an unexpected answer type is null: not answered. */
  abstract response(data: unknown, keys: string[]): Reply

  errorMessage(text: string): string {
    const error = this.errorIn(parseJson(text))
    if (!error?.message) return text.slice(0, 300)
    if (!error.code) return error.message
    return `${error.message} (${error.code})`
  }

  protected errorIn(body: any): ProviderError | undefined {
    return body?.error
  }

  protected reply(body: { model?: string; usage?: ReportedUsage }, answers: Reply['answers'], cost?: number): Reply {
    const usage: Usage = { input_tokens: body.usage?.input_tokens ?? 0, output_tokens: body.usage?.output_tokens ?? 0 }
    const price = body.usage?.cost ?? cost
    if (price !== undefined) usage.cost = price
    return { answers, usage, model: body.model ?? this.target.model }
  }
}

export class TypesafeAdapter extends Adapter {
  request(state: unknown, questions: Record<string, Question>): unknown {
    return { model: this.target.model, ...this.input(state, questions) }
  }

  response(data: unknown, keys: string[]): Reply {
    const body = typesafeResponse.parse(data)
    return this.reply(body, Object.fromEntries(keys.map(key => [key, this.answer(body.answers[key])])))
  }

  protected input(state: unknown, questions: Record<string, Question>): object {
    return { state, questions: Object.fromEntries(Object.entries(questions).map(([key, q]) => [key, this.question(q)])) }
  }

  private question({ instructions, criteria, options }: Question): object {
    if (options) return { type: 'choice', instructions, criteria: options }
    if (criteria) return { type: 'noul', instructions, criteria }
    return { type: 'noul', instructions }
  }

  private answer(value: unknown): Answer | null {
    const { data } = typesafeAnswer.safeParse(value)
    switch (data?.type) {
      case 'noul':
        return data.noul
      case 'choice':
        return data.probabilities
      default:
        return null
    }
  }
}

/** Workers AI: the TypeSafe request as the run's `input`, the answer under `result`. */
export class CloudflareAdapter extends TypesafeAdapter {
  request(state: unknown, questions: Record<string, Question>): unknown {
    return { model: this.target.model, input: this.input(state, questions) }
  }

  /** A third-party model's `result` is a run record holding its own `result`. */
  response(data: unknown, keys: string[]): Reply {
    const { result } = cloudflareResponse.parse(data)
    if ('answers' in result) return super.response(result, keys)
    return super.response(result.result, keys)
  }

  protected errorIn(body: any): ProviderError | undefined {
    return body?.errors?.[0]
  }
}

export class OpenAiAdapter extends Adapter {
  request(state: unknown, questions: Record<string, Question>): unknown {
    if (Object.values(questions).some(q => q.options)) {
      throw new ModelError(`composition rules are not supported through the ${this.target.provider} provider yet`)
    }
    return {
      model: this.target.model,
      input: this.text(state),
      questions: Object.entries(questions).map(([name, q]) => ({ type: 'predicate', name, instructions: this.instructions(q) })),
    }
  }

  response(data: unknown, keys: string[]): Reply {
    const body = openaiResponse.parse(data)
    const answers: Reply['answers'] = Object.fromEntries(keys.map(key => [key, null]))
    for (const item of body.answers) {
      const answer = predicate.safeParse(item)
      if (answer.success && answer.data.name in answers) answers[answer.data.name] = answer.data.probability
    }
    return this.reply(body, answers, body.provider_metadata?.gateway?.cost)
  }

  private text(state: unknown): string {
    if (typeof state === 'string') return state
    return JSON.stringify(state)
  }

  private instructions({ instructions, criteria }: Question): string {
    if (!criteria) return instructions
    return `${instructions}\nYes when: ${criteria.true}\nNo when: ${criteria.false}`
  }
}

export function adapterFor(target: Target): Adapter {
  switch (target.wire) {
    case 'typesafe':
      return new TypesafeAdapter(target)
    case 'cloudflare':
      return new CloudflareAdapter(target)
    case 'openai':
      return new OpenAiAdapter(target)
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const probability = z.number().min(0).max(1)
const usageShape = z
  .object({ input_tokens: z.number(), output_tokens: z.number(), cost: z.number() })
  .partial()
  .optional()

const typesafeAnswer = z.discriminatedUnion('type', [
  z.object({ type: z.literal('noul'), noul: probability }),
  z.object({ type: z.literal('choice'), probabilities: z.record(z.string(), probability) }),
])
const typesafeResponse = z.object({
  model: z.string().optional(),
  answers: z.record(z.string(), z.unknown()).default({}),
  usage: usageShape,
})

const cloudflareResponse = z.object({ result: z.looseObject({ result: z.unknown().optional() }) })

const predicate = z.object({ type: z.literal('predicate'), name: z.string(), probability })
const openaiResponse = z.object({
  model: z.string().optional(),
  answers: z.array(z.unknown()).default([]),
  usage: usageShape,
  provider_metadata: z.object({ gateway: z.object({ cost: z.coerce.number() }).partial() }).partial().optional(),
})

type ReportedUsage = z.infer<typeof usageShape>
type ProviderError = { message?: string; code?: string | number }
