import type { Shape } from '../shared/types'
import { renumberMarkers } from './annotate'

/** Undo/redo for one attachment's shapes. Pure, so it is unit-tested. */
export type History = { past: Shape[][]; future: Shape[][] }

export const MAX_HISTORY = 50

export const emptyHistory: History = { past: [], future: [] }

/** Records `current` as an undo step and clears redo. Markers are renumbered in the returned shapes. */
export function commit(history: History, current: Shape[], next: Shape[]): { history: History; shapes: Shape[] } {
  return {
    history: { past: [...history.past, current].slice(-MAX_HISTORY), future: [] },
    shapes: renumberMarkers(next),
  }
}

export function undo(history: History, current: Shape[]): { history: History; shapes: Shape[] } | null {
  const previous = history.past[history.past.length - 1]
  if (!previous) return null
  return {
    history: { past: history.past.slice(0, -1), future: [current, ...history.future].slice(0, MAX_HISTORY) },
    shapes: renumberMarkers(previous),
  }
}

export function redo(history: History, current: Shape[]): { history: History; shapes: Shape[] } | null {
  const [next, ...rest] = history.future
  if (!next) return null
  return {
    history: { past: [...history.past, current].slice(-MAX_HISTORY), future: rest },
    shapes: renumberMarkers(next),
  }
}
