import { preview } from '../src/model/debug.ts'
import { describe, expect, test } from 'bun:test'
import { adapterFor } from '../src/model/adapters.ts'
import { createClient } from '../src/model/client.ts'
import { ModelError } from '../src/model/errors.ts'
import { FakeClient, fakeProbability } from '../src/model/fake.ts'
import { parseModel, type Target } from '../src/model/providers.ts'

describe('LINTOBOT_MODEL', () => {
  test('the provider is everything before the first slash', () => {
    expect(parseModel('openrouter/typesafe/jev-1.14', { OPENROUTER_API_KEY: 'k' })).toEqual({
      provider: 'openrouter', model: 'typesafe/jev-1.14', url: 'https://openrouter.ai/api/alpha/decisions', apiKey: 'k', wire: 'typesafe',
    })
    expect(parseModel('aimlapi/typesafe/jev-1.14', { AIMLAPI_API_KEY: 'k' })).toMatchObject({ url: 'https://api.aimlapi.com/v1/decisions', wire: 'typesafe' })
    expect(parseModel('gateway/typesafe-ai/jev', { AI_GATEWAY_API_KEY: 'k' })).toMatchObject({
      model: 'typesafe-ai/jev', url: 'https://ai-gateway.vercel.sh/v1/decisions', wire: 'openai',
    })
    expect(parseModel('typesafe/jev-latest', { TYPESAFE_API_KEY: 'k', TYPESAFE_BASE_URL: 'https://ts.example/' })).toMatchObject({
      model: 'jev-latest', url: 'https://ts.example/v1/systemone',
    })
    expect(parseModel('cloudflare/@cf/cloudflare/clef', { CLOUDFLARE_API_TOKEN: 'k', CLOUDFLARE_ACCOUNT_ID: 'acc' })).toEqual({
      provider: 'cloudflare', model: '@cf/cloudflare/clef', url: 'https://api.cloudflare.com/client/v4/accounts/acc/ai/run', apiKey: 'k', wire: 'cloudflare',
    })
    expect(parseModel('cloudflare-workers-ai/@cf/cloudflare/clef', { CLOUDFLARE_API_KEY: 'k', CLOUDFLARE_ACCOUNT_ID: 'acc' })).toEqual({
      provider: 'cloudflare-workers-ai', model: '@cf/cloudflare/clef', url: 'https://api.cloudflare.com/client/v4/accounts/acc/ai/run', apiKey: 'k', wire: 'cloudflare',
    })
  })

  test('LINTOBOT_API_KEY and LINTOBOT_BASE_URL override the provider', () => {
    const env = { OPENROUTER_API_KEY: 'theirs', LINTOBOT_API_KEY: 'mine', LINTOBOT_BASE_URL: 'http://localhost:1/x' }
    expect(parseModel('openrouter/typesafe/jev-1.14', env)).toMatchObject({ apiKey: 'mine', url: 'http://localhost:1/x' })
  })

  test('says what to set', () => {
    expect(() => parseModel(undefined, {})).toThrow(/LINTOBOT_MODEL/)
    expect(() => parseModel('jev', {})).toThrow(/<provider>\/<model>/)
    expect(() => parseModel('acme/jev', {})).toThrow(/openrouter, aimlapi, typesafe, cloudflare, gateway/)
    expect(() => parseModel('openrouter/', { OPENROUTER_API_KEY: 'k' })).toThrow(/<provider>\/<model>/)
    expect(() => parseModel('openrouter/typesafe/jev-1.14', {})).toThrow(/OPENROUTER_API_KEY/)
    expect(() => parseModel('typesafe/jev-latest', { TYPESAFE_API_KEY: 'k' })).toThrow(/TYPESAFE_BASE_URL/)
    expect(() => parseModel('cloudflare/@cf/cloudflare/clef', { CLOUDFLARE_API_TOKEN: 'k' })).toThrow(/CLOUDFLARE_ACCOUNT_ID/)
  })
})

const typesafe: Target = { provider: 'openrouter', model: 'typesafe/jev-1.14', url: 'http://model.test/decisions', apiKey: 'k', wire: 'typesafe' }
const cloudflare: Target = { ...typesafe, provider: 'cloudflare', model: '@cf/cloudflare/clef', wire: 'cloudflare' }
const gateway: Target = { ...typesafe, provider: 'gateway', model: 'typesafe-ai/jev', wire: 'openai' }
const questions = {
  magic: { instructions: 'Magic numbers?' },
  secrets: { instructions: 'Secrets?', criteria: { true: 'a literal key', false: 'only names' } },
}

describe('wire formats', () => {
  test('TypeSafe request', () => {
    expect(adapterFor(typesafe).request({ code: 'x' }, questions)).toEqual({
      model: 'typesafe/jev-1.14',
      state: { code: 'x' },
      questions: {
        magic: { type: 'noul', instructions: 'Magic numbers?' },
        secrets: { type: 'noul', instructions: 'Secrets?', criteria: { true: 'a literal key', false: 'only names' } },
      },
    })
  })

  test('gateway request', () => {
    expect(adapterFor(gateway).request({ code: 'x' }, questions)).toEqual({
      model: 'typesafe-ai/jev',
      input: '{"code":"x"}',
      questions: [
        { type: 'predicate', name: 'magic', instructions: 'Magic numbers?' },
        { type: 'predicate', name: 'secrets', instructions: 'Secrets?\nYes when: a literal key\nNo when: only names' },
      ],
    })
  })

  test('TypeSafe response: a refusal, a missing key or another type is not answered', () => {
    const data = {
      model: 'jev-1.14.0',
      answers: { a: { type: 'noul', noul: 0.94 }, b: { type: 'refusal' }, c: { type: 'choice', noul: 0.5 }, e: { type: 'noul', noul: 7 } },
      usage: { input_tokens: 120, output_tokens: 4, cost: 0.00001 },
    }
    expect(adapterFor(typesafe).response(data, ['a', 'b', 'c', 'd', 'e'])).toEqual({
      answers: { a: 0.94, b: null, c: null, d: null, e: null },
      usage: { input_tokens: 120, output_tokens: 4, cost: 0.00001 },
      model: 'jev-1.14.0',
    })
  })

  test('Workers AI: the TypeSafe request as the run input, the answer under result', () => {
    const { model, ...input } = adapterFor({ ...typesafe, model: '@cf/cloudflare/clef' }).request({ code: 'x' }, questions) as Record<string, unknown>
    expect(adapterFor(cloudflare).request({ code: 'x' }, questions)).toEqual({ model, input })
    const result = { model: 'clef', answers: { a: { type: 'noul', noul: 0.94 }, mix: { type: 'choice', probabilities: { sql: 1 } } }, usage: { input_tokens: 120, output_tokens: 0 } }
    const decision = { answers: { a: 0.94, mix: { sql: 1 } }, usage: { input_tokens: 120, output_tokens: 0 }, model: 'clef' }
    expect(adapterFor(cloudflare).response({ success: true, result }, ['a', 'mix'])).toEqual(decision)
    expect(adapterFor(cloudflare).response({ success: true, result: { state: 'Completed', result } }, ['a', 'mix'])).toEqual(decision)
    expect(() => adapterFor(cloudflare).response({ success: true, result: { state: 'Queued' } }, ['a'])).toThrow()
  })

  test('gateway response', () => {
    const data = {
      model: 'jev',
      answers: [{ type: 'predicate', name: 'a', probability: 0.2 }, { type: 'refusal', name: 'b' }, { type: 'predicate', name: 'other', probability: 1 }],
      usage: { input_tokens: 10, output_tokens: 1 },
      provider_metadata: { gateway: { cost: '0.0004' } },
    }
    expect(adapterFor(gateway).response(data, ['a', 'b'])).toEqual({
      answers: { a: 0.2, b: null },
      usage: { input_tokens: 10, output_tokens: 1, cost: 0.0004 },
      model: 'jev',
    })
  })
})

describe('client', () => {
  const ok = { answers: { magic: { type: 'noul', noul: 0.9 } }, usage: { input_tokens: 5, output_tokens: 1 } }
  const respond = (...replies: [number, unknown][]) => {
    const requests: { url: string; init: RequestInit }[] = []
    const send = (async (url: string, init: RequestInit) => {
      requests.push({ url, init })
      const [status, body] = replies[Math.min(requests.length, replies.length) - 1]
      if (status === 0) throw new Error('connection refused')
      return new Response(JSON.stringify(body), { status })
    }) as unknown as typeof fetch
    return { send, requests }
  }

  test('posts the questions with the key and reads the answers', async () => {
    const { send, requests } = respond([200, ok])
    const decision = await createClient(typesafe, { fetch: send }).decide({ code: 'x' }, { magic: questions.magic })
    expect(decision).toMatchObject({ answers: { magic: 0.9 }, usage: { input_tokens: 5, output_tokens: 1 }, model: 'typesafe/jev-1.14' })
    expect(requests[0].url).toBe('http://model.test/decisions')
    expect((requests[0].init.headers as Record<string, string>).Authorization).toBe('Bearer k')
    expect(JSON.parse(requests[0].init.body as string).questions.magic.type).toBe('noul')
  })

  test('tries again on 429, 5xx and a failed connection', async () => {
    const { send, requests } = respond([429, {}], [503, {}], [0, null], [200, ok])
    const decision = await createClient(typesafe, { fetch: send, backoffMs: 1 }).decide({}, { magic: questions.magic })
    expect(decision.answers.magic).toBe(0.9)
    expect(requests).toHaveLength(4)
  })

  test('gives up after its retries, with the provider message', async () => {
    const { send, requests } = respond([500, { error: { code: 'overloaded', message: 'Try later' } }])
    const client = createClient(typesafe, { fetch: send, backoffMs: 1, retries: 2 })
    const error = await client.decide({}, { magic: questions.magic }).catch(e => e)
    expect(error).toBeInstanceOf(ModelError)
    expect(error.message).toBe('openrouter answered 500: Try later (overloaded)')
    expect(error.status).toBe(500)
    expect(requests).toHaveLength(3)
  })

  test('reads the message of a Cloudflare error', async () => {
    const { send } = respond([403, { success: false, errors: [{ code: 10000, message: 'Authentication error' }] }])
    const error = await createClient(cloudflare, { fetch: send }).decide({}, { magic: questions.magic }).catch(e => e)
    expect(error.message).toBe('cloudflare answered 403: Authentication error (10000)')
  })

  test('does not retry a refused request', async () => {
    const { send, requests } = respond([401, { error: { code: 'unauthorized', message: 'Bad key' } }])
    const error = await createClient(typesafe, { fetch: send, backoffMs: 1 }).decide({}, { magic: questions.magic }).catch(e => e)
    expect(error.status).toBe(401)
    expect(requests).toHaveLength(1)
  })
})

test('the fake client is deterministic', async () => {
  const a = await new FakeClient().decide({ code: 'x' }, { magic: questions.magic })
  const b = await new FakeClient().decide({ code: 'x' }, { magic: questions.magic })
  const c = await new FakeClient().decide({ code: 'y' }, { magic: questions.magic })
  expect(a.answers).toEqual(b.answers)
  expect(a.answers.magic).not.toBe(c.answers.magic)
  expect(a.answers.magic).toBe(fakeProbability('Magic numbers?', { code: 'x' }))
  expect(a.answers.magic).toBeGreaterThanOrEqual(0)
  expect(a.answers.magic).toBeLessThanOrEqual(1)
})

describe('choice questions', () => {
  const mix = { mix: { instructions: 'Which is most of the code?', options: { code: '', sql: 'Raw SQL', other: 'None of the other options' } } }

  test('TypeSafe: options go as criteria, the answer is a probability per option', () => {
    expect(adapterFor(typesafe).request({ code: 'x' }, mix)).toEqual({
      model: 'typesafe/jev-1.14',
      state: { code: 'x' },
      questions: { mix: { type: 'choice', instructions: 'Which is most of the code?', criteria: mix.mix.options } },
    })
    const body = { answers: { mix: { type: 'choice', choice: 'sql', probabilities: { code: 0.14, sql: 0.86, other: 0 }, confidence: 0.81 } } }
    expect(adapterFor(typesafe).response(body, ['mix']).answers).toEqual({ mix: { code: 0.14, sql: 0.86, other: 0 } })
  })

  test('the gateway wire does not carry them yet, and says so', () => {
    expect(() => adapterFor(gateway).request({ code: 'x' }, mix)).toThrow(/composition rules are not supported through the gateway provider yet/)
  })
})

describe('preview', () => {
  test('a short line whole, a long text cut with the lines left', () => {
    expect(preview('one line\n')).toBe('one line')
    expect(preview('starting line\nsecond\nthird')).toBe('starting line... +2 lines')
    expect(preview(`${'x'.repeat(80)}\nmore`)).toBe(`${'x'.repeat(60)}... +1 line`)
  })
})
