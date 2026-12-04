import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Question } from '../model/client.ts'

export interface Answer {
  yes: number
  model: string
}

/** One small file per answered question, named by the hash of everything the answer depends on. */
export class Cache {
  constructor(private readonly dir: string) {}

  static key(model: string, question: Question, state: string): string {
    return createHash('sha256').update(JSON.stringify([model, question.instructions, question.criteria ?? null, state])).digest('hex')
  }

  private file(key: string) {
    return path.join(this.dir, key.slice(0, 2), `${key.slice(2)}.json`)
  }

  get(key: string): Answer | undefined {
    try {
      return JSON.parse(fs.readFileSync(this.file(key), 'utf8'))
    } catch {
      return undefined
    }
  }

  set(key: string, answer: Answer) {
    const file = this.file(key)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(answer))
  }
}
