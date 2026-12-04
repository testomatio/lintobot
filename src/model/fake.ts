import { createHash } from 'node:crypto'
import type { Answer, Decision, DecisionClient, Question } from './client.ts'

/** A stable number in 0..1 for a question about a state: the same input always gives the same answer. */
export function fakeProbability(instructions: string, state: unknown): number {
  const hash = createHash('sha256').update(instructions).update('\0').update(JSON.stringify(state)).digest()
  return hash.readUInt32BE(0) / 0xffffffff
}

/** Stable probabilities over the options of a choice question, adding up to 1. */
export function fakeShares(question: Question, state: unknown): Record<string, number> {
  const weights = Object.keys(question.options ?? {}).map(option => [option, fakeProbability(`${question.instructions}\0${option}`, state)] as const)
  const total = weights.reduce((sum, [, weight]) => sum + weight, 0) || 1
  return Object.fromEntries(weights.map(([option, weight]) => [option, weight / total]))
}

export type FakeAnswer = (key: string, question: Question, state: any) => Answer | null

/** Answers without a network, for tests. `answer` may throw to play a failed call. */
export class FakeClient implements DecisionClient {
  readonly model = 'fake-1'
  readonly calls: { state: any; questions: Record<string, Question> }[] = []

  constructor(private readonly answer: FakeAnswer = (_key, question, state) => (question.options ? fakeShares(question, state) : fakeProbability(question.instructions, state))) {}

  async decide(state: unknown, questions: Record<string, Question>): Promise<Decision> {
    this.calls.push({ state, questions })
    const answers = Object.fromEntries(Object.entries(questions).map(([key, q]) => [key, this.answer(key, q, state)]))
    const input_tokens = Math.ceil(Buffer.byteLength(JSON.stringify({ state, questions })) / 4)
    return { answers, usage: { input_tokens, output_tokens: 0 }, model: this.model, ms: 0 }
  }
}
