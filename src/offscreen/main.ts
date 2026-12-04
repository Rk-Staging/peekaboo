import { openStream, recordStream, type RecordingHandle } from '../lib/recording'
import { putMedia } from '../lib/db'
import type { PeekabooMessage } from '../shared/messages'

// Records a tab while the side panel is closed (quick capture). Only the background starts and stops it.
// The finished clip goes straight into IndexedDB; the background attaches it to the tab's draft.
let handle: RecordingHandle | null = null
let recordingTab = -1

chrome.runtime.onMessage.addListener((message: PeekabooMessage, _sender, sendResponse) => {
  if (message?.type === 'peekaboo:offscreen-record-start') {
    start(message)
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Could not start recording' }))
    return true
  }
  if (message?.type === 'peekaboo:offscreen-record-stop') {
    const current = handle
    handle = null
    if (!current) {
      sendResponse({ ok: true })
      return undefined
    }
    current
      .stop()
      .then((blob) => finish(recordingTab, blob))
      .finally(() => sendResponse({ ok: true }))
    return true
  }
  return undefined
})

async function start(message: Extract<PeekabooMessage, { type: 'peekaboo:offscreen-record-start' }>): Promise<void> {
  if (handle) throw new Error('A recording is already running')
  const stream = await openStream(message.streamId)
  recordingTab = message.tabId
  handle = recordStream(stream, {
    mode: message.mode,
    maxMs: message.maxMs,
    onElapsed: () => undefined,
    onAutoStop: (blob) => {
      handle = null
      void finish(message.tabId, blob)
    },
  })
}

async function finish(tabId: number, blob: Blob | null): Promise<void> {
  let mediaId: string | null = null
  let error: string | undefined
  if (blob && blob.size) {
    mediaId = crypto.randomUUID()
    try {
      await putMedia({ id: mediaId, name: 'recording.webm', mime: blob.type || 'video/webm', blob })
    } catch (failure) {
      mediaId = null
      error = failure instanceof Error ? failure.message : 'Could not save the recording'
    }
  } else {
    error = 'Recording was empty'
  }
  const done: PeekabooMessage = { type: 'peekaboo:record-finished', tabId, mediaId, error }
  chrome.runtime.sendMessage(done).catch(() => undefined)
}
