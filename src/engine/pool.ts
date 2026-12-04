/** Runs at most `limit` tasks at a time; the rest wait their turn. */
export function pool(limit: number) {
  let running = 0
  const waiting: (() => void)[] = []
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (running >= limit) await new Promise<void>(resolve => waiting.push(resolve))
    else running++
    try {
      return await task()
    } finally {
      // A finished task hands its place to the next one waiting.
      const next = waiting.shift()
      if (next) next()
      else running--
    }
  }
}
