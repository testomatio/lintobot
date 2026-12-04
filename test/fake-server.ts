// A local stand-in for a TypeSafe-shaped provider, answering with the fake client's numbers.
// Run the built CLI against it:
//   bun test/fake-server.ts 4010 &
//   LINTOBOT_MODEL=openrouter/typesafe/jev-1.14 LINTOBOT_API_KEY=fake LINTOBOT_BASE_URL=http://127.0.0.1:4010 node dist/cli.js src/
import { FakeClient } from '../src/model/fake.ts'

const fake = new FakeClient()
const server = Bun.serve({
  port: Number(process.argv[2] ?? 4010),
  hostname: '127.0.0.1',
  async fetch(request) {
    const { model, state, questions } = (await request.json()) as any
    const decision = await fake.decide(state, questions)
    const answers = Object.fromEntries(Object.entries(decision.answers).map(([key, noul]) => [key, { type: 'noul', noul }]))
    return Response.json({ model: `${model}-fake`, answers, usage: { ...decision.usage, cost: decision.usage.input_tokens * 4e-8 } })
  },
})
console.log(`fake decision model on http://127.0.0.1:${server.port}`)
