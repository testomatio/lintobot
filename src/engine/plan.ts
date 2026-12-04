import path from 'node:path'
import { type Applied, type Config, resolveRules } from '../config/load.ts'
import { computeFacts, type Facts } from '../facts/facts.ts'
import { languageOf } from '../facts/language.ts'
import { cutPieces, head, type Lines, lineRanges, outline, packAdded } from '../files/pieces.ts'
import { contextFor } from './context.ts'
import type { Question } from '../model/client.ts'
import { type Asked, compositionQuestion, questionKey, toQuestion } from '../rules/question.ts'

export interface Planned {
  applied: Applied
  key: string
  asked: Asked
  question: Question
}

/** One request to the model: a piece of a file with every question about it. */
export interface Call {
  state: Record<string, unknown>
  planned: Planned[]
  /** The lines of the file this call is about, when the file is sent in several parts. */
  lines?: Lines
  /** In a run on a change: the added lines this call holds, and nothing else of the file. */
  added?: Lines[]
  /** For a piece of a composition: how much of the file it is, in lines that are not blank. */
  weight?: number
}

export interface FilePlan {
  file: string
  facts: Facts
  /** Every rule that applies to the file, in config order; those the model answers are also in `calls`. */
  applied: Applied[]
  calls: Call[]
  /** Rules the model is not asked, with the reason: their own context could not be read. */
  unasked: { applied: Applied; reason: string }[]
  /** How many pieces the file is sent in; undefined when its rules are asked on different cuttings. */
  parts?: number
  /** In a run on a change to an existing file: how many lines the change adds. Only these are asked about. */
  added?: number
}

const MIN_CODE_BYTES = 1000

/** What will be asked about a file. Null when no rule applies to it. */
export function planFile(file: string, text: string, config: Config, only: string[] = [], hunks?: (Lines & { text: string })[]): FilePlan | null {
  const facts = computeFacts(file, text)
  const applied = resolveRules(config, facts)
    .filter(({ rule }) => !only.length || only.includes(rule.sentence) || (rule.id !== undefined && only.includes(rule.id)))
    // Added lines cannot answer for the whole file: its facts and whole-file rules are left to a full run.
    .filter(({ rule }) => !hunks || (rule.asksModel && !rule.whole))
  if (!applied.length || hunks?.length === 0) return null

  // Rules with the same context and part size share calls; a rule whose own context cannot be read is not asked.
  const contextOf = contextFor(file, config)
  const taken = new Set<string>()
  const unasked: FilePlan['unasked'] = []
  type Group = { sections: Record<string, string>; maxLines: number; planned: Planned[] }
  const groups = new Map<string, Group>()
  /** Compositions are asked on their own small pieces, apart from the checks. */
  const mixes = new Map<string, Group>()
  for (const item of applied.filter(({ rule }) => rule.asksModel)) {
    const { sections, missing } = contextOf(item)
    if (missing) {
      unasked.push({ applied: item, reason: missing })
      continue
    }
    const { composition } = item.rule
    if (composition) {
      const question = compositionQuestion(composition.categories, item.rule.ask)
      const group = JSON.stringify([sections, composition.maxLines])
      if (!mixes.has(group)) mixes.set(group, { sections, maxLines: composition.maxLines, planned: [] })
      const key = questionKey(item.rule.id ?? item.rule.sentence, taken)
      mixes.get(group)!.planned.push({ applied: item, key, asked: { instructions: question.instructions, detects: true }, question })
      continue
    }
    const asked = toQuestion(item.rule.sentence, item.rule.ask, item.rule.info)
    const question = { instructions: asked.instructions, ...(item.rule.criteria && { criteria: item.rule.criteria }) }
    const maxLines = item.rule.maxLines ?? item.entry.maxLines ?? config.parts.maxLines
    const group = JSON.stringify([sections, maxLines])
    if (!groups.has(group)) groups.set(group, { sections, maxLines, planned: [] })
    groups.get(group)!.planned.push({ applied: item, key: questionKey(item.rule.id ?? item.rule.sentence, taken), asked, question })
  }

  const language = languageOf(path.extname(file).slice(1).toLowerCase())
  const about = { path: file, ...(language && { language }) }
  const withOutline = { ...about, outline: outline(text) }
  const start = config.defaults.context === 'outline' ? withOutline : about
  const room = (state: object) => Math.max(MIN_CODE_BYTES, config.parts.maxBytes - Buffer.byteLength(JSON.stringify({ ...state, code: '' })))

  const calls: Call[] = []
  const cuttings = new Map<string, number>()
  for (const { sections, maxLines, planned } of groups.values()) {
    const state = { ...start, ...sections }
    if (hunks) {
      const packed = packAdded(hunks, room(state), maxLines)
      cuttings.set(JSON.stringify(packed.map(piece => piece.added)), packed.length)
      for (const { code, added } of packed) calls.push({ state: { ...state, code }, planned, added })
      continue
    }
    const pieces = cutPieces(text, room(state), maxLines)
    const ranges = lineRanges(pieces)
    cuttings.set(JSON.stringify(ranges), pieces.length)
    const perPiece = pieces.length === 1 ? planned : planned.filter(item => !item.applied.rule.whole)
    if (perPiece.length) {
      pieces.forEach((code, i) => calls.push({ state: { ...state, code }, planned: perPiece, ...(pieces.length > 1 && { lines: ranges[i] }) }))
    }
    // A rule about the whole file is asked once: the outline and as much of the code as fits.
    const whole = planned.filter(item => item.applied.rule.whole)
    if (pieces.length > 1 && whole.length) {
      const entire = { ...withOutline, ...sections }
      calls.push({ state: { ...entire, code: head(text, room(entire)) }, planned: whole })
    }
  }

  // A share is only as fine as the pieces: small ones, without the outline, which would pull every piece towards the whole file.
  for (const { sections, maxLines, planned } of mixes.values()) {
    const state = { ...about, ...sections }
    const pieces = cutPieces(text, room(state), maxLines)
    const ranges = lineRanges(pieces)
    pieces.forEach((code, i) => {
      const weight = code.split('\n').filter(line => line.trim()).length
      if (weight) calls.push({ state: { ...state, code }, planned, lines: ranges[i], weight })
    })
  }

  const [parts = 1] = cuttings.size > 1 ? [undefined] : cuttings.values()
  const added = hunks?.reduce((sum, hunk) => sum + hunk.end - hunk.start + 1, 0)
  return { file, facts, applied, calls, unasked, ...(cuttings.size <= 1 && { parts }), ...(added !== undefined && { added }) }
}

export const callBytes = (call: Call) =>
  Buffer.byteLength(JSON.stringify(call.state)) + call.planned.reduce((sum, planned) => sum + Buffer.byteLength(JSON.stringify(planned.question)), 0)
