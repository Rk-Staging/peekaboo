import type { PageMetrics } from '../shared/types'

const MAX_SLICES = 40
// Pages taller than this (device pixels) are cut into several full-width images so text stays readable.
const PART_HEIGHT = 8000
// A last part shorter than this is merged into the one before it (parts stay well under the canvas limit).
const MIN_LAST_PART = 1000

let permissionNotice: (() => void) | null = null

/** Called when Chrome shows its permission prompt, so the panel can say why the buttons are waiting. */
export function onPermissionPrompt(callback: (() => void) | null): void {
  permissionNotice = callback
}

async function send<T>(tabId: number, message: unknown): Promise<T> {
  return chrome.tabs.sendMessage(tabId, message) as Promise<T>
}

async function grab(windowId: number): Promise<string> {
  let last: unknown
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
      if (dataUrl) return dataUrl
    } catch (error) {
      last = error
      if (/all_urls|activeTab/i.test(String(error instanceof Error ? error.message : error))) break
      await wait(500)
    }
  }
  const message = last instanceof Error ? last.message : 'Chrome did not return a screenshot'
  if (/all_urls|activeTab/i.test(message)) {
    // Not allowed on this tab yet. Ask once, from the user's click, for the optional permission.
    // The buttons stay off while the prompt is open, so never wait on it for more than 30 s.
    const answer = chrome.permissions.request({ origins: ['<all_urls>'] }).catch(() => false)
    permissionNotice?.()
    const granted = await Promise.race([answer, wait(30_000).then(() => false)])
    if (granted) return chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
    throw new Error('Peekaboo needs your OK to capture this tab. Press the button again and choose Allow, or click the Peekaboo icon on this tab.')
  }
  throw new Error(message)
}

export async function captureVisible(tab: chrome.tabs.Tab): Promise<Blob> {
  if (tab.id == null || tab.windowId == null) throw new Error('Open a page to capture.')
  await focusTab(tab)
  const dataUrl = await grab(tab.windowId)
  return fetch(dataUrl).then((response) => response.blob())
}

export async function captureFullPage(
  tab: chrome.tabs.Tab,
  onProgress: (done: number, total: number) => void,
): Promise<{ blobs: Blob[]; truncated: boolean }> {
  if (tab.id == null || tab.windowId == null) throw new Error('Open a page to capture.')
  await focusTab(tab)
  const metrics = await send<PageMetrics>(tab.id, { type: 'peekaboo:metrics' })
  const positions = slicePositions(metrics)
  const slices: { y: number; dataUrl: string }[] = []
  try {
    for (let index = 0; index < positions.length; index += 1) {
      onProgress(index + 1, positions.length)
      await send(tab.id, {
        type: 'peekaboo:scroll',
        y: positions[index],
        hideFixed: index > 0,
      })
      await wait(250)
      slices.push({ y: positions[index], dataUrl: await grab(tab.windowId) })
    }
  } finally {
    await send(tab.id, { type: 'peekaboo:restore-scroll' }).catch(() => undefined)
  }
  const truncated = metrics.scrollHeight > positions[positions.length - 1] + metrics.viewportHeight + 2
  if (slices.length === 1) {
    const blob = await fetch(slices[0].dataUrl).then((response) => response.blob())
    return { blobs: [blob], truncated }
  }
  return { blobs: await stitch(slices, metrics), truncated }
}

function slicePositions(metrics: PageMetrics): number[] {
  const view = Math.max(1, metrics.viewportHeight)
  const total = Math.max(view, metrics.scrollHeight)
  if (total <= view + 2) return [0]
  const positions: number[] = []
  let y = 0
  while (positions.length < MAX_SLICES - 1 && y + view < total - 1) {
    positions.push(y)
    y += view
  }
  const last = Math.max(0, total - view)
  if (positions[positions.length - 1] !== last) positions.push(last)
  return positions
}

async function stitch(slices: { y: number; dataUrl: string }[], metrics: PageMetrics): Promise<Blob[]> {
  const images = await Promise.all(slices.map((slice) => load(slice.dataUrl)))
  const first = images[0]
  const scale = first.height / Math.max(1, metrics.viewportHeight)
  const total = Math.max(1, Math.round(metrics.scrollHeight * scale))
  const blobs: Blob[] = []
  for (let top = 0; top < total; ) {
    let height = Math.min(PART_HEIGHT, total - top)
    if (total - top - height < MIN_LAST_PART) height = total - top
    const next = top + height
    // OffscreenCanvas works in a page and in the service worker alike (quick capture).
    const canvas = new OffscreenCanvas(first.width, height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not stitch the full-page screenshot')
    images.forEach((image, index) => {
      const y = Math.round(slices[index].y * scale) - top
      if (y >= height || y + image.height <= 0) return
      ctx.drawImage(image, 0, y)
    })
    blobs.push(await canvas.convertToBlob({ type: 'image/png' }))
    top = next
  }
  images.forEach((image) => image.close())
  return blobs
}

function load(src: string): Promise<ImageBitmap> {
  return fetch(src)
    .then((response) => response.blob())
    .then((blob) => createImageBitmap(blob))
    .catch(() => {
      throw new Error('Could not read a screenshot slice')
    })
}

async function focusTab(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id == null) return
  await chrome.tabs.update(tab.id, { active: true })
  if (tab.windowId != null) {
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined)
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await chrome.tabs.get(tab.id)
    if (current.active) return
    await wait(40)
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
