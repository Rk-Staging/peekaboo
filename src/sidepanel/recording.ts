import { mediaStreamId, openStream, recordStream, type RecordOptions, type RecordingHandle } from '../lib/recording'

export type { RecordMode } from '../lib/recording'

/** Records the tab from the side panel. Falls back to Chrome's tab picker when the icon was not clicked on that tab. */
export async function recordTab(tab: chrome.tabs.Tab, options: RecordOptions): Promise<RecordingHandle> {
  if (tab.id == null) throw new Error('Open a page to record.')
  await chrome.tabs.update(tab.id, { active: true })
  if (tab.windowId != null) {
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined)
  }
  return recordStream(await openTabStream(tab.id), options)
}
/**
 * Chrome only hands out a tab stream for the tab where the toolbar icon was
 * clicked (activeTab). For any other tab, fall back to Chrome's own tab picker
 * (getDisplayMedia). No extra permission is needed and nothing leaves the device.
 */
async function openTabStream(tabId: number): Promise<MediaStream> {
  try {
    return await openStream(await mediaStreamId(tabId))
  } catch {
    return pickTab()
  }
}

const PICKER_TIMEOUT_MS = 60_000

/** Chrome's tab picker. Cancel and a 60 s wait both end with a clear message. */
async function pickTab(): Promise<MediaStream> {
  const request = navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 15, displaySurface: 'browser' } as MediaTrackConstraints,
    audio: true,
    preferCurrentTab: false,
    selfBrowserSurface: 'exclude',
  } as DisplayMediaStreamOptions)
  let timer = 0
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('timeout')), PICKER_TIMEOUT_MS)
  })
  try {
    return await Promise.race([request, timeout])
  } catch (error) {
    // A stream that arrives after the timeout must not keep recording.
    void request.then((late) => late.getTracks().forEach((track) => track.stop())).catch(() => undefined)
    if (error instanceof Error && error.message === 'timeout') {
      throw new Error('No tab was chosen. Press Record again and pick a tab, or click the Peekaboo icon on this tab.')
    }
    throw new Error('Recording cancelled. Press Record again and pick a tab, or click the Peekaboo icon on this tab.')
  } finally {
    window.clearTimeout(timer)
  }
}
