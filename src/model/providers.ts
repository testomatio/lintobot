export type Wire = 'typesafe' | 'cloudflare' | 'openai'
export type Env = Record<string, string | undefined>

export interface Target {
  provider: string
  model: string
  url: string
  apiKey: string
  wire: Wire
}

interface Provider {
  url: (env: Env) => string | undefined
  urlHint?: string
  key: string
  wire: Wire
}

const cloudflare: Provider = {
  url: env => env.CLOUDFLARE_ACCOUNT_ID && `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run`,
  urlHint: 'CLOUDFLARE_ACCOUNT_ID',
  key: 'CLOUDFLARE_API_TOKEN',
  wire: 'cloudflare',
}

export const PROVIDERS: Record<string, Provider> = {
  openrouter: { url: () => 'https://openrouter.ai/api/alpha/decisions', key: 'OPENROUTER_API_KEY', wire: 'typesafe' },
  aimlapi: { url: () => 'https://api.aimlapi.com/v1/decisions', key: 'AIMLAPI_API_KEY', wire: 'typesafe' },
  typesafe: {
    url: env => env.TYPESAFE_BASE_URL && `${env.TYPESAFE_BASE_URL.replace(/\/$/, '')}/v1/systemone`,
    urlHint: 'TYPESAFE_BASE_URL',
    key: 'TYPESAFE_API_KEY',
    wire: 'typesafe',
  },
  cloudflare,
  gateway: { url: () => 'https://ai-gateway.vercel.sh/v1/decisions', key: 'AI_GATEWAY_API_KEY', wire: 'openai' },
  // The names testeiya and its hub use for the same service.
  'cloudflare-workers-ai': { ...cloudflare, key: 'CLOUDFLARE_API_KEY' },
}

/** What `lintobot init` writes: OpenRouter's alias of the newest Jev. */
export const DEFAULT_MODEL = 'openrouter/~typesafe/jev-latest'

/** `<provider>/<model id>`: everything before the first slash names the provider. */
export function parseModel(value: string | undefined, env: Env = process.env): Target {
  if (!value) throw new Error(`No model set. Use --model or set LINTOBOT_MODEL, for example LINTOBOT_MODEL=${DEFAULT_MODEL}`)
  const slash = value.indexOf('/')
  const name = slash < 0 ? value : value.slice(0, slash)
  const provider = PROVIDERS[name]
  if (!provider || slash < 0 || slash === value.length - 1) {
    throw new Error(`The model must be <provider>/<model>, provider one of: ${Object.keys(PROVIDERS).join(', ')}. Got "${value}"`)
  }
  const url = env.LINTOBOT_BASE_URL || provider.url(env)
  if (!url) throw new Error(`Provider "${name}" needs ${provider.urlHint} (or LINTOBOT_BASE_URL)`)
  const apiKey = env.LINTOBOT_API_KEY || env[provider.key]
  if (!apiKey) throw new Error(`Provider "${name}" needs ${provider.key} (or LINTOBOT_API_KEY)`)
  return { provider: name, model: value.slice(slash + 1), url, apiKey, wire: provider.wire }
}
