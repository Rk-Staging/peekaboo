import { captureFullPage, captureVisible } from '../lib/capture'
import { addAttachmentToDraft, getDraft, getMedia, putMedia } from '../lib/db'
import { commandAction, type QuickAction } from '../lib/commands'
import { mediaStreamId } from '../lib/recording'
import { loadSettings } from '../lib/settings'
import { isWebUrl, uniqueName } from '../shared/format'
import type { PeekabooMessage } from '../shared/messages'
import type { AttachmentKind } from '../shared/types'

// Quick capture: a keyboard shortcut saves onto the tab's draft without opening the side panel.
// The panel stays the default path for everything else (permission prompt, tab picker).

const OFFSCREEN_URL = 'src/offscreen/index.html'
const RECORDING_KEY = 'peekaboo.recording'
const ERROR_KEY = 'peekaboo.quick-error'

type Mark = 'OK' | '!' | 'REC'

async function badge(text: Mark | '', color = '#6d4dff', clearAfterMs = 0): Promise<void> {
  await chrome.action.setBadgeBackgroundColor({ color }).catch(() => undefined)
  await chrome.action.setBadgeText({ text }).catch(() => undefined)
  if (clearAfterMs) setTimeout(() => void chrome.action.setBadgeText({ text: '' }).catch(() => undefined), clearAfterMs)
}

async function target(tabId?: number): Promise<chrome.tabs.Tab | null> {
  const tab = tabId != null ? await chrome.tabs.get(tabId).catch(() => undefined) : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]
  return tab && tab.id != null && isWebUrl(tab.url) ? tab : null
}

async function fail(tabId: number | undefined, message: string): Promise<void> {
  // The panel shows this the next time it opens on that tab.
  if (tabId != null) await chrome.storage.session.set({ [ERROR_KEY]: { tabId, message } }).catch(() => undefined)
  await badge('!', '#e11d48', 4000)
}

async function attach(tabId: number, kind: AttachmentKind, blob: Blob): Promise<void> {
  const names = ((await getDraft(tabId))?.attachments ?? []).map((item) => item.name)
  const name = kind === 'video' ? uniqueName('recording', 'webm', names) : uniqueName(kind === 'fullpage' ? 'full-page' : 'screenshot', 'png', names)
  const id = crypto.randomUUID()
  const mime = blob.type || (kind === 'video' ? 'video/webm' : 'image/png')
  await putMedia({ id, name, mime, blob })
  await addAttachmentToDraft(tabId, { id, kind, name, mime, createdAt: Date.now(), shapes: [] })
  notifyDraft(tabId)
}

function notifyDraft(tabId: number): void {
  const message: PeekabooMessage = { type: 'peekaboo:draft-updated', tabId }
  chrome.runtime.sendMessage(message).catch(() => undefined)
}

/** Runs one quick-capture command. `tabId` is for tests; Chrome's shortcut always means the active tab. */
export async function runQuickCommand(name: string, tabId?: number): Promise<{ ok: boolean; error?: string }> {
  const action = commandAction(name)
  if (!action) return { ok: false, error: 'Not a Peekaboo capture command' }
  const tab = await target(tabId)
  if (!tab) {
    await fail(undefined, 'Quick capture works on http and https pages.')
    return { ok: false, error: 'Open a web page first' }
  }
  try {
    await perform(action, tab)
    return { ok: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Quick capture failed'
    await fail(tab.id, `${message} Click the Peekaboo icon on this tab, or grant permission, then try again.`)
    return { ok: false, error: message }
  }
}

async function perform(action: QuickAction, tab: chrome.tabs.Tab): Promise<void> {
  const id = tab.id as number
  if (action === 'screenshot') {
    await attach(id, 'screenshot', await captureVisible(tab))
    await badge('OK', '#16a34a', 2000)
  } else if (action === 'fullpage') {
    const result = await captureFullPage(tab, () => undefined)
    for (const blob of result.blobs) await attach(id, 'fullpage', blob)
    await badge('OK', '#16a34a', 2000)
  } else {
    await toggleRecording(tab)
  }
}

async function hasOffscreen(): Promise<boolean> {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType] })
  return contexts.length > 0
}

async function closeOffscreen(): Promise<void> {
  if (await hasOffscreen()) await chrome.offscreen.closeDocument().catch(() => undefined)
}

export async function ensureOffscreen(): Promise<void> {
  if (await hasOffscreen()) return
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ['USER_MEDIA' as chrome.offscreen.Reason],
    justification: 'Record the current tab with a keyboard shortcut while the side panel is closed.',
  })
}

async function toggleRecording(tab: chrome.tabs.Tab): Promise<void> {
  const id = tab.id as number
  const running = (await chrome.storage.session.get(RECORDING_KEY))[RECORDING_KEY] as { tabId: number } | undefined
  if (running) {
    // Stop. The offscreen document answers with peekaboo:record-finished.
    const stop: PeekabooMessage = { type: 'peekaboo:offscreen-record-stop' }
    const reply = (await chrome.runtime.sendMessage(stop).catch(() => undefined)) as { ok?: boolean } | undefined
    if (!reply?.ok) {
      // The recorder is gone (browser restarted it). Forget the stale state.
      await chrome.storage.session.remove(RECORDING_KEY)
      await closeOffscreen()
      await badge('')
    }
    return
  }
  const settings = await loadSettings()
  const streamId = await mediaStreamId(id)
  await ensureOffscreen()
  const start: PeekabooMessage = { type: 'peekaboo:offscreen-record-start', streamId, tabId: id, maxMs: settings.recordSeconds * 1000, mode: settings.recordMode }
  const reply = (await chrome.runtime.sendMessage(start).catch(() => undefined)) as { ok?: boolean; error?: string } | undefined
  if (!reply?.ok) {
    await closeOffscreen()
    throw new Error(reply?.error || 'Could not start recording.')
  }
  await chrome.storage.session.set({ [RECORDING_KEY]: { tabId: id } })
  await badge('REC', '#e11d48')
}

/** The offscreen recorder saved a clip (or failed). Attach it, then close the recorder. */
export async function onRecordFinished(message: Extract<PeekabooMessage, { type: 'peekaboo:record-finished' }>): Promise<void> {
  await chrome.storage.session.remove(RECORDING_KEY)
  await closeOffscreen()
  if (!message.mediaId) {
    await fail(message.tabId, `${message.error || 'The recording failed.'}`)
    return
  }
  const media = await getMedia(message.mediaId)
  if (!media) {
    await fail(message.tabId, 'The recording could not be found.')
    return
  }
  // The recorder stores it as recording.webm; give it a name that is unique in the draft.
  const names = ((await getDraft(message.tabId))?.attachments ?? []).map((item) => item.name)
  const name = uniqueName('recording', 'webm', names)
  await putMedia({ ...media, name })
  await addAttachmentToDraft(message.tabId, { id: media.id, kind: 'video', name, mime: media.mime, createdAt: Date.now(), shapes: [] })
  notifyDraft(message.tabId)
  await badge('OK', '#16a34a', 2000)
}
