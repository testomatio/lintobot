import type { Lines } from '../files/pieces.ts'

export interface Part extends Lines {
  confidence: number
}

/** The line ranges of the parts at or above `threshold`. Parts that follow one another in the file become one range; a part with no answer between two keeps them apart. */
export function areas(parts: Part[], threshold: number): Lines[] {
  const merged: Lines[] = []
  let open: Lines | undefined
  for (const part of [...parts].sort((a, b) => a.start - b.start)) {
    if (part.confidence < threshold) {
      open = undefined
    } else if (open && part.start <= open.end + 1) {
      open.end = part.end
    } else {
      open = { start: part.start, end: part.end }
      merged.push(open)
    }
  }
  return merged
}
