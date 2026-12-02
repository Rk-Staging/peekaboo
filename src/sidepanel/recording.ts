export type RecordMode = 'max' | 'rolling'

type RecordOptions = {
  mode: RecordMode
  maxMs: number
  onElapsed: (elapsedMs: number) => void
  onAutoStop: (blob: Blob | null) => void
}

export type RecordingHandle = {
  stop: () => Promise<Blob | null>
}

type ChromeMediaTrackConstraints = MediaTrackConstraints & {
  mandatory?: Record<string, string | number>
}

/**
 * Records the active tab with MediaRecorder. Rolling mode restarts the
 * recorder every maxMs so each clip is a valid WebM, then keeps the newest
 * useful clip (the current one, or the previous minute if you stop in the
 * first few seconds of a fresh clip).
 */
export async function recordTab(tab: chrome.tabs.Tab, options: RecordOptions): Promise<RecordingHandle> {
  if (tab.id == null) throw new Error('Open a page to record.')
  await chrome.tabs.update(tab.id, { active: true })
  if (tab.windowId != null) {
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined)
  }
  const stream = await openTabStream(tab.id)
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
    ? 'video/webm;codecs=vp8,opus'
    : MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : 'video/webm'

  let audioContext: AudioContext | null = null
  if (stream.getAudioTracks().length) {
    try {
      audioContext = new AudioContext()
      const source = audioContext.createMediaStreamSource(stream)
      source.connect(audioContext.destination)
    } catch {
      audioContext = null
    }
  }

  let stopped = false
  let rotating = false
  let finishing: Promise<Blob | null> | null = null
  let previous: Blob | null = null
  let chunks: Blob[] = []
  let recorder = createRecorder(stream, mimeType, () => chunks)
  let segmentStarted = Date.now()
  const started = Date.now()

  const timer = window.setInterval(() => {
    if (stopped) return
    const elapsed = Date.now() - started
    options.onElapsed(elapsed)
    if (Date.now() - segmentStarted < options.maxMs) return
    if (options.mode === 'max' || elapsed >= 10 * 60 * 1000) {
      void finish().then((blob) => options.onAutoStop(blob))
      return
    }
    void rotate()
  }, 250)

  async function rotate(): Promise<void> {
    if (stopped || rotating || recorder.state === 'inactive') return
    rotating = true
    try {
      const blob = await stopRecorder(recorder, chunks)
      if (blob.size > 0) previous = blob
      if (stopped) return
      chunks = []
      segmentStarted = Date.now()
      recorder = createRecorder(stream, mimeType, () => chunks)
    } finally {
      rotating = false
    }
  }

  function finish(): Promise<Blob | null> {
    if (finishing) return finishing
    stopped = true
    window.clearInterval(timer)
    finishing = (async () => {
      while (rotating) await new Promise((resolve) => window.setTimeout(resolve, 20))
      const current = recorder.state === 'inactive' ? new Blob(chunks, { type: mimeType }) : await stopRecorder(recorder, chunks)
      stream.getTracks().forEach((track) => track.stop())
      await audioContext?.close().catch(() => undefined)
      if (options.mode === 'rolling' && previous && current.size < 40_000) return previous
      if (current.size > 0) return current
      return previous
    })()
    return finishing
  }

  return { stop: finish }
}

function createRecorder(stream: MediaStream, mimeType: string, chunks: () => Blob[]): MediaRecorder {
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 700_000,
    audioBitsPerSecond: 64_000,
  })
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks().push(event.data)
  }
  recorder.start(1000)
  return recorder
}

function stopRecorder(recorder: MediaRecorder, chunks: Blob[]): Promise<Blob> {
  const type = recorder.mimeType || 'video/webm'
  if (recorder.state === 'inactive') return Promise.resolve(new Blob(chunks, { type }))
  return new Promise((resolve) => {
    recorder.addEventListener(
      'stop',
      () => resolve(new Blob(chunks, { type })),
      { once: true },
    )
    try {
      recorder.requestData()
    } catch {
      /* the final chunk still arrives on stop */
    }
    recorder.stop()
  })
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

async function mediaStreamId(tabId: number): Promise<string> {
  const getter = chrome.tabCapture.getMediaStreamId as unknown as (options: {
    targetTabId: number
  }) => Promise<string>
  try {
    const id = await getter({ targetTabId: tabId })
    if (!id) throw new Error('Chrome did not provide a capture stream')
    return id
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/activeTab|invoked|permission|not allowed|cannot capture/i.test(message)) {
      throw new Error('Chrome blocked tab recording. Click the Peekaboo icon on this tab, then try Record again.')
    }
    throw new Error(message || 'Could not record this tab')
  }
}

async function openStream(streamId: string): Promise<MediaStream> {
  const attempts: MediaStreamConstraints[] = [
    {
      audio: {
        mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId },
      } as ChromeMediaTrackConstraints,
      video: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId,
          maxWidth: 1280,
          maxHeight: 720,
          maxFrameRate: 15,
        },
      } as ChromeMediaTrackConstraints,
    },
    {
      audio: false,
      video: {
        mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId },
      } as ChromeMediaTrackConstraints,
    },
  ]
  let last: unknown
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints)
    } catch (error) {
      last = error
    }
  }
  const message = last instanceof Error ? last.message : 'Could not open the tab stream'
  throw new Error(message)
}
