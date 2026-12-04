/**
 * Every runtime message Peekaboo sends, in one place so the background, content script,
 * side panel and offscreen document stay aligned. All types start with `peekaboo:`.
 */
export type PeekabooMessage =
  // panel -> background
  | { type: 'peekaboo:inject'; tabId: number }
  // background -> panel (a quick capture or recording changed a tab's draft)
  | { type: 'peekaboo:draft-updated'; tabId: number }
  // background/panel -> content script
  | { type: 'peekaboo:get-snapshot' }
  | { type: 'peekaboo:get-window'; ms: number }
  | { type: 'peekaboo:clear' }
  | { type: 'peekaboo:metrics' }
  | { type: 'peekaboo:scroll'; y: number; hideFixed?: boolean }
  | { type: 'peekaboo:restore-scroll' }
  // content script -> panel
  | { type: 'peekaboo:updated' }
  // panel -> background: send queued tracker reports that are due
  | { type: 'peekaboo:flush-outbox' }
  // background -> offscreen document
  | { type: 'peekaboo:offscreen-record-start'; streamId: string; tabId: number; maxMs: number; mode: 'max' | 'rolling' }
  | { type: 'peekaboo:offscreen-record-stop' }
  // offscreen document -> background
  | { type: 'peekaboo:record-finished'; tabId: number; mediaId: string | null; error?: string }

export type PeekabooMessageType = PeekabooMessage['type']

export function isPeekabooMessage(value: unknown): value is PeekabooMessage {
  return !!value && typeof value === 'object' && typeof (value as { type?: unknown }).type === 'string' && (value as { type: string }).type.startsWith('peekaboo:')
}
