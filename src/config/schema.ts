import YAML, { isMap, isScalar, isSeq } from 'yaml'

/**
 * The format of lintobot.yml, as a scripted-yaml schema. It is never written in a user's file:
 * `withSchema` appends it to the text that is validated.
 *
 * `parts` on an entry and `max_bytes` on the model are listed only so that the loader can answer
 * them with where they moved to.
 */
const SCHEMA = `
$schema:
  optional: [model, defaults:Defaults, parts:Parts, ignore+, context, files*:Entry]
  Defaults:
    optional: [error, warning, info, context:Mode]
    rules:
      - valid!: error = null or (error >= 0 and error <= 1)
        message: error must be a number from 0 to 1
      - valid!: warning = null or (warning >= 0 and warning <= 1)
        message: warning must be a number from 0 to 1
      - valid!: info = null or (info >= 0 and info <= 1)
        message: info must be a number from 0 to 1
  Mode: [none, outline, full]
  Parts:
    optional: [max_lines, max_bytes]
    rules:
      - valid!: max_lines = null or max_lines >= 1
        message: max_lines must be a number, 1 or more
      - valid!: max_bytes = null or max_bytes >= 1
        message: max_bytes must be a number, 1 or more
  Entry:
    required: [pattern+]
    optional: [rules*:RuleItem, info*:InfoItem, except+, max_lines, context, parts]
    rules:
      - valid!: rules != null or info != null
        message: an entry needs rules or info
      - valid!: max_lines = null or max_lines >= 20
        message: max_lines must be a whole number, 20 or more
  RuleItem:
    optional: [rule:Rule, composition]
  Rule:
    optional: [error, warning, id, ask, hint, criteria, whole:Bool, except+, max_lines, context]
    rules:
      - valid!: error = null or error = false or (error >= 0 and error <= 1)
        message: error must be a number from 0 to 1, or false to switch it off
      - valid!: warning = null or warning = false or (warning >= 0 and warning <= 1)
        message: warning must be a number from 0 to 1, or false to switch it off
      - valid!: max_lines = null or max_lines >= 20
        message: max_lines must be a whole number, 20 or more
      - valid!: not(whole = true and max_lines != null)
        message: "whole: true asks about the file as a whole, max_lines about its parts; give one of them"
  InfoItem:
    optional: [rule:Info]
  Info:
    optional: [show, id, ask, criteria, whole:Bool, except+, max_lines, context]
    rules:
      - valid!: show = null or (show >= 0 and show <= 1)
        message: show must be a number from 0 to 1
      - valid!: max_lines = null or max_lines >= 20
        message: max_lines must be a whole number, 20 or more
      - valid!: not(whole = true and max_lines != null)
        message: "whole: true asks about the file as a whole, max_lines about its parts; give one of them"
  Bool: [true, false]
`

/** The key every sentence of `rules` and `info` is replaced with, so one shape describes all items of a list. */
export const RULE_KEY = 'rule'

/**
 * The config text with the schema appended, and every rule's sentence replaced in place: a bare
 * sentence by `{}`, a sentence with options by the key `rule`. A schema cannot describe a map whose
 * key is free text. Nothing moves to another line, so problems keep the line of the user's file.
 */
export function withSchema(text: string): string {
  const document = YAML.parseDocument(text)
  const edits: { from: number; to: number; text: string }[] = []
  const files = isMap(document.contents) ? document.contents.get('files', true) : undefined

  const lists = (isSeq(files) ? files.items : []).flatMap(entry => (isMap(entry) ? [entry.get('rules', true), entry.get('info', true)] : []))
  for (const list of lists) {
    for (const item of isSeq(list) ? list.items : []) {
      if (isScalar(item) && typeof item.value === 'string' && item.range) {
        edits.push({ from: item.range[0], to: item.range[1], text: '{}' })
      } else if (isMap(item) && item.items.length === 1) {
        const { key, value } = item.items[0]!
        if (!isScalar(key) || !key.range || key.value === 'composition') continue
        const empty = value === null || (isScalar(value) && value.value === null)
        if (empty) edits.push({ from: key.range[0], to: text.indexOf(':', key.range[1]) + 1, text: '{}' })
        else edits.push({ from: key.range[0], to: key.range[1], text: RULE_KEY })
      }
    }
  }

  let result = text
  for (const edit of edits.sort((a, b) => b.from - a.from)) {
    const lines = result.slice(edit.from, edit.to).split('\n').length - 1
    result = result.slice(0, edit.from) + edit.text + '\n'.repeat(lines) + result.slice(edit.to)
  }
  return `${result}\n${SCHEMA}`
}
