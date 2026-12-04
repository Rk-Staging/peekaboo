import type { ComponentChildren, JSX } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { BannerRule, ConsoleEntry, EnvironmentInfo, NetworkEntry, ReportInput, Severity, Shape, Snapshot, Template } from '../shared/types'
import {
  SEVERITIES,
  clip,
  defaultProblem,
  environmentDetails,
  errorCount,
  failedCount,
  networkOutcome,
  formatDuration,
  isWebUrl,
  pageLabel,
  severityLabel,
  slugify,
  stepsFromEntries,
  uniqueName,
} from '../shared/format'
import { buildMarkdown } from '../shared/markdown'
import { cropImage, flattenImage, remapShapesForCrop, toJpegBytes, type CropRect } from '../lib/annotate'
import { commit, emptyHistory, redo as redoHistory, undo as undoHistory, type History } from '../lib/history'
import {
  deleteMedia,
  originalMediaId,
  deleteAllReports,
  deleteDraft,
  deleteReport,
  getDraft,
  getMedia,
  getReport,
  listReports,
  pruneOldDrafts,
  putMedia,
  saveDraft,
  saveReport,
  type DraftAttachment,
  type ReportRow,
} from '../lib/db'
import { captureFullPage, captureVisible, onPermissionPrompt } from '../lib/capture'
import { parseBanners } from '../lib/banner'
import {
  BANNERS_KEY,
  DEFAULT_SETTINGS,
  TEMPLATES_KEY,
  loadLocal,
  loadSettings,
  onLocalChanged,
  onSettingsChanged,
  pullFromSync,
  saveSettings,
  saveSynced,
  type Settings,
} from '../lib/settings'
import { EMPTY_STORE, allTemplates, loadStore, parseStore, saveStore, templateForUrl, type TemplateStore } from '../lib/templates'
import { missingRequired } from '../shared/template'
import { Annotator, type Tool } from './annotator'
import {
  IconArrow,
  IconBlur,
  IconCrop,
  IconMarker,
  IconRedact,
  IconTextBox,
  IconBox,
  IconBrowser,
  IconCamera,
  IconChevron,
  IconConsole,
  IconGear,
  IconNetwork,
  IconPage,
  IconPen,
  IconRecord,
  IconText,
} from './icons'
import { Mascot } from './mascot'
import { SettingsPanel } from './settings-panel'
import { SendPanel } from './send-panel'
import { inputFromReport } from '../lib/report-input'

// original keeps the uncropped image (and its marks) in memory so Reset crop works until the panel closes.
type PanelAttachment = Omit<DraftAttachment, 'original'> & { blob: Blob; url: string; original?: { blob: Blob; shapes: Shape[] } }

type Toast = { id: string; text: string }

type OpenReport = {
  report: ReportRow
  files: { name: string; mime: string; url: string; blob: Blob }[]
}

const TOOLS: { id: Tool; label: string; icon: typeof IconPen; tint: string }[] = [
  { id: 'pen', label: 'Pen', icon: IconPen, tint: 'text-rose-500' },
  { id: 'arrow', label: 'Arrow', icon: IconArrow, tint: 'text-emerald-600' },
  { id: 'rect', label: 'Box', icon: IconBox, tint: 'text-blue-600' },
  { id: 'blur', label: 'Blur', icon: IconBlur, tint: 'text-violet-600' },
  { id: 'redact', label: 'Redact', icon: IconRedact, tint: 'text-slate-800' },
  { id: 'marker', label: 'Marker', icon: IconMarker, tint: 'text-rose-600' },
  { id: 'text', label: 'Text', icon: IconText, tint: 'text-amber-600' },
  { id: 'textbox', label: 'Text box', icon: IconTextBox, tint: 'text-amber-700' },
  { id: 'crop', label: 'Crop', icon: IconCrop, tint: 'text-emerald-700' },
]

const SEVERITY_CLASS: Record<Severity, { on: string; off: string }> = {
  low: { on: 'border-emerald-500 bg-emerald-500 text-white', off: 'border-emerald-200 bg-white text-emerald-700' },
  medium: { on: 'border-orange-500 bg-orange-500 text-white', off: 'border-orange-200 bg-white text-orange-700' },
  high: { on: 'border-rose-500 bg-rose-500 text-white', off: 'border-rose-200 bg-white text-rose-700' },
  critical: { on: 'border-red-700 bg-red-700 text-white', off: 'border-red-200 bg-white text-red-800' },
}

export function App() {
  // undefined: not looked up yet; null: no tab found.
  const [tab, setTab] = useState<chrome.tabs.Tab | null | undefined>(undefined)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [pageError, setPageError] = useState<'missing' | null>(null)
  const [view, setView] = useState<'report' | 'history'>('report')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [title, setTitle] = useState('')
  const [titleDirty, setTitleDirty] = useState(false)
  const [steps, setSteps] = useState('')
  const [stepsDirty, setStepsDirty] = useState(false)
  const [expected, setExpected] = useState('')
  const [actual, setActual] = useState('')
  const [actualDirty, setActualDirty] = useState(false)
  const [severity, setSeverity] = useState<Severity>('medium')
  const [templateStore, setTemplateStore] = useState<TemplateStore>(EMPTY_STORE)
  const [banners, setBanners] = useState<BannerRule[]>([])
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [customFields, setCustomFields] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  // When set, the console, network and steps show only what happened after this time (opt-in last-seconds buffer).
  const [windowSince, setWindowSince] = useState<number | null>(null)
  const [attachments, setAttachments] = useState<PanelAttachment[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>('arrow')
  const [hydrated, setHydrated] = useState(false)
  // Set the moment a field is typed in. A default-filling effect from an earlier render can still
  // run after the input event (late on slow machines) and must not overwrite what was typed.
  const typedRef = useRef({ title: false, steps: false, actual: false })
  typedRef.current = { title: titleDirty, steps: stepsDirty, actual: actualDirty }
  // The form is read-only until this tab's draft has loaded, or loading it would wipe what was just typed.
  const formLocked = tab === undefined || (!!tab?.id && !hydrated)
  const [captureState, setCaptureState] = useState<'idle' | 'visible' | 'full'>('idle')
  const [progress, setProgress] = useState('')
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [busy, setBusy] = useState<'pdf' | 'zip' | 'html' | 'save' | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [reports, setReports] = useState<ReportRow[]>([])
  const [opened, setOpened] = useState<OpenReport | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const recorderRef = useRef<{ stop: () => Promise<Blob | null> } | null>(null)
  const attachmentsRef = useRef(attachments)
  attachmentsRef.current = attachments
  const selectedIdRef = useRef(selectedId)
  selectedIdRef.current = selectedId
  const histories = useRef<Record<string, History>>({})

  useEffect(() => {
    void import('./recording')
    pruneOldDrafts().catch(() => undefined)
    listReports().then(setReports).catch(() => undefined)
    // Settings from another Chrome profile win; settings only on this device are pushed once.
    pullFromSync().catch(() => undefined)
    onPermissionPrompt(() => toast('Chrome is asking for permission to capture this tab. Choose Allow in the prompt.'))
    loadSettings().then(setSettings).catch(() => undefined)
    loadStore().then(setTemplateStore).catch(() => undefined)
    loadLocal<unknown>(BANNERS_KEY, []).then((raw) => setBanners(parseBanners(raw))).catch(() => undefined)
    const offs = [onSettingsChanged(setSettings), onLocalChanged(TEMPLATES_KEY, (raw) => setTemplateStore(parseStore(raw))), onLocalChanged(BANNERS_KEY, (raw) => setBanners(parseBanners(raw)))]
    return () => offs.forEach((off) => off())
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const forced = params.get('tabId')
    let stopped = false
    const apply = (next: chrome.tabs.Tab | null) => {
      if (stopped) return
      setTab((current) => {
        if (current?.id === next?.id && current?.url === next?.url && current?.title === next?.title) return current
        return next
      })
    }
    const resolve = async () => {
      try {
        if (forced) {
          apply(await chrome.tabs.get(Number(forced)))
          return
        }
        const [active] = await chrome.tabs.query({ active: true, currentWindow: true })
        apply(active ?? null)
      } catch {
        apply(null)
      }
    }
    void resolve()
    if (forced) return () => { stopped = true }
    const onActivated = () => void resolve()
    const onUpdated = (_id: number, info: { url?: string; title?: string; status?: string }) => {
      if (info.url || info.title || info.status === 'complete') void resolve()
    }
    chrome.tabs.onActivated.addListener(onActivated)
    chrome.tabs.onUpdated.addListener(onUpdated)
    return () => {
      stopped = true
      chrome.tabs.onActivated.removeListener(onActivated)
      chrome.tabs.onUpdated.removeListener(onUpdated)
    }
  }, [])

  useEffect(() => {
    if (!tab?.id) return
    let cancelled = false
    setHydrated(false)
    setOpened(null)
    // The last tab's page data must not refill this tab's form (a PDF or new-tab page has no snapshot of its own).
    setSnapshot(null)
    getDraft(tab.id)
      .then(async (draft) => {
        if (cancelled) return
        if (!draft) {
          setTitle('')
          setTitleDirty(false)
          setSteps('')
          setStepsDirty(false)
          setExpected('')
          setActual('')
          setActualDirty(false)
          setSeverity('medium')
          setTemplateId(null)
          setCustomFields({})
          setAttachments((current) => {
            current.forEach((item) => URL.revokeObjectURL(item.url))
            return []
          })
          setSelectedId(null)
          return
        }
        setTitle(draft.title)
        setTitleDirty(draft.titleDirty)
        setSteps(draft.steps)
        setStepsDirty(draft.stepsDirty)
        setExpected(draft.expected)
        setActual(draft.actual)
        setActualDirty(draft.actualDirty)
        setSeverity(draft.severity)
        setTemplateId(draft.templateId ?? null)
        setCustomFields(draft.customFields ?? {})
        const restored: PanelAttachment[] = []
        for (const ref of draft.attachments) {
          const media = await getMedia(ref.id)
          if (!media) continue
          // A cropped image keeps its uncropped copy so Reset crop still works after the panel was closed.
          const before = ref.original ? await getMedia(originalMediaId(ref.id)) : null
          const original = ref.original && before ? { blob: before.blob, shapes: ref.original.shapes ?? [] } : undefined
          restored.push({ ...ref, shapes: ref.shapes ?? [], original, blob: media.blob, url: URL.createObjectURL(media.blob) })
        }
        if (cancelled) {
          restored.forEach((item) => URL.revokeObjectURL(item.url))
          return
        }
        setAttachments((current) => {
          current.forEach((item) => URL.revokeObjectURL(item.url))
          return restored
        })
        setSelectedId(restored[restored.length - 1]?.id ?? null)
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setHydrated(true)
      })
    return () => {
      cancelled = true
    }
  }, [tab?.id])

  // Quick capture (keyboard shortcut) saves onto this tab's draft while the panel may be closed or open.
  useEffect(() => {
    const tabId = tab?.id
    if (!tabId || !hydrated) return
    const merge = async () => {
      const draft = await getDraft(tabId)
      if (!draft) return
      const known = new Set(attachmentsRef.current.map((item) => item.id))
      const added: PanelAttachment[] = []
      for (const ref of draft.attachments) {
        if (known.has(ref.id)) continue
        const media = await getMedia(ref.id)
        if (media) added.push({ ...ref, original: undefined, shapes: ref.shapes ?? [], blob: media.blob, url: URL.createObjectURL(media.blob) })
      }
      if (!added.length) return
      setAttachments((current) => [...current, ...added])
      setSelectedId(added[added.length - 1].id)
    }
    // A shortcut that could not finish leaves a note for this tab.
    chrome.storage.session
      .get('peekaboo.quick-error')
      .then((stored) => {
        const note = stored['peekaboo.quick-error'] as { tabId: number; message: string } | undefined
        if (note?.tabId === tabId) {
          toast(note.message)
          void chrome.storage.session.remove('peekaboo.quick-error')
        }
      })
      .catch(() => undefined)
    void merge().catch(() => undefined)
    const onMessage = (message: { type?: string; tabId?: number }) => {
      if (message?.type === 'peekaboo:draft-updated' && message.tabId === tabId) void merge().catch(() => undefined)
    }
    chrome.runtime.onMessage.addListener(onMessage)
    return () => chrome.runtime.onMessage.removeListener(onMessage)
  }, [tab?.id, hydrated])

  useEffect(() => {
    if (!hydrated || !tab?.id) return
    const nothingToKeep =
      !attachments.length && !titleDirty && !stepsDirty && !actualDirty && !expected.trim() && severity === 'medium' && !templateId && !Object.keys(customFields).length
    const handle = window.setTimeout(() => {
      if (nothingToKeep) {
        // Nothing to keep, but an earlier save may still hold stepsDirty:true (e.g. after Show all).
        // Clearing it here runs after any in-flight save, so it cannot be overwritten.
        const id = tab.id!
        getDraft(id)
          .then((draft) => (draft?.stepsDirty ? saveDraft({ ...draft, stepsDirty: false, updatedAt: Date.now() }) : undefined))
          .catch(() => undefined)
        return
      }
      const draftAttachments: DraftAttachment[] = attachments.map(({ blob: _blob, url: _url, original, ...meta }) => (original ? { ...meta, original: { shapes: original.shapes } } : meta))
      saveDraft({
        tabId: tab.id!,
        title,
        titleDirty,
        steps,
        stepsDirty,
        expected,
        actual,
        actualDirty,
        severity,
        attachments: draftAttachments,
        updatedAt: Date.now(),
        templateId: templateId ?? undefined,
        customFields: Object.keys(customFields).length ? customFields : undefined,
      }).catch(() => undefined)
    }, 200)
    return () => window.clearTimeout(handle)
  }, [hydrated, tab?.id, title, titleDirty, steps, stepsDirty, expected, actual, actualDirty, severity, attachments, templateId, customFields])

  useEffect(() => {
    if (!tab?.id || !isWebUrl(tab.url)) return
    let stopped = false
    let signature = ''
    const pull = async () => {
      try {
        const next = (await chrome.tabs.sendMessage(tab.id!, { type: 'peekaboo:get-snapshot' })) as Snapshot
        if (stopped || !next?.environment) return
        const key = snapshotKey(next)
        if (key !== signature) {
          signature = key
          setSnapshot(next)
        }
        setPageError(null)
      } catch {
        if (!stopped) setPageError('missing')
      }
    }
    void pull()
    const timer = window.setInterval(() => void pull(), 1000)
    const onMessage = (message: { type?: string }, sender: chrome.runtime.MessageSender) => {
      if (message?.type === 'peekaboo:updated' && sender.tab?.id === tab.id) void pull()
    }
    chrome.runtime.onMessage.addListener(onMessage)
    return () => {
      stopped = true
      window.clearInterval(timer)
      chrome.runtime.onMessage.removeListener(onMessage)
    }
  }, [tab?.id, tab?.url])

  useEffect(() => {
    if (!snapshot || !hydrated || titleDirty) return
    const problem = defaultProblem(snapshot.network, snapshot.console, snapshot.url)
    // Nothing failed: leave the title empty and let the placeholder ask for one.
    const next = problem ? clip(problem, 90) : ''
    setTitle((current) => (current === next || typedRef.current.title ? current : next))
  }, [snapshot, hydrated, titleDirty])

  useEffect(() => {
    if (!snapshot || !hydrated || stepsDirty) return
    const next = stepsFromEntries(snapshot.steps)
    setSteps((current) => (current === next || typedRef.current.steps ? current : next))
  }, [snapshot, hydrated, stepsDirty])

  useEffect(() => {
    if (!snapshot || !hydrated || actualDirty || actual.trim()) return
    const problem = defaultProblem(snapshot.network, snapshot.console, snapshot.url)
    if (problem) setActual((current) => (typedRef.current.actual || current.trim() ? current : problem))
  }, [snapshot, hydrated, actualDirty, actual])

  useEffect(() => {
    if (view !== 'history') return
    listReports().then(setReports).catch(() => undefined)
  }, [view])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return
      event.preventDefault()
      if (key === 'y' || event.shiftKey) stepHistory('redo')
      else stepHistory('undo')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedId])

  // One undo/redo stack per attachment, so switching thumbnails keeps each one.
  function setShapes(id: string, next: Shape[]) {
    const item = attachmentsRef.current.find((entry) => entry.id === id)
    if (!item) return
    const result = commit(histories.current[id] ?? emptyHistory, item.shapes, next)
    histories.current[id] = result.history
    setAttachments((current) => current.map((entry) => (entry.id === id ? { ...entry, shapes: result.shapes } : entry)))
  }

  function stepHistory(direction: 'undo' | 'redo') {
    const item = attachmentsRef.current.find((entry) => entry.id === selectedIdRef.current)
    if (!item) return
    const history = histories.current[item.id] ?? emptyHistory
    const result = direction === 'undo' ? undoHistory(history, item.shapes) : redoHistory(history, item.shapes)
    if (!result) return
    histories.current[item.id] = result.history
    setAttachments((current) => current.map((entry) => (entry.id === item.id ? { ...entry, shapes: result.shapes } : entry)))
  }

  async function applyCrop(crop: CropRect) {
    const item = attachmentsRef.current.find((entry) => entry.id === selectedIdRef.current)
    if (!item) return
    try {
      const blob = await cropImage(item.url, crop)
      await putMedia({ id: item.id, name: item.name, mime: 'image/png', blob })
      const url = URL.createObjectURL(blob)
      URL.revokeObjectURL(item.url)
      histories.current[item.id] = emptyHistory
      const original = item.original ?? { blob: item.blob, shapes: item.shapes }
      if (!item.original) await putMedia({ id: originalMediaId(item.id), name: item.name, mime: item.blob.type || 'image/png', blob: item.blob })
      setAttachments((current) =>
        current.map((entry) =>
          entry.id === item.id
            ? { ...entry, blob, url, mime: 'image/png', original, shapes: remapShapesForCrop(entry.shapes, crop) }
            : entry,
        ),
      )
      toast('Cropped')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not crop the image')
    }
  }

  async function resetCrop() {
    const item = attachmentsRef.current.find((entry) => entry.id === selectedIdRef.current)
    if (!item?.original) return
    const { blob, shapes } = item.original
    await putMedia({ id: item.id, name: item.name, mime: blob.type || 'image/png', blob })
    const url = URL.createObjectURL(blob)
    URL.revokeObjectURL(item.url)
    histories.current[item.id] = emptyHistory
    setAttachments((current) =>
      current.map((entry) => (entry.id === item.id ? { ...entry, blob, url, shapes, original: undefined } : entry)),
    )
    await deleteMedia(originalMediaId(item.id)).catch(() => undefined)
  }

  function toast(text: string) {
    const id = crypto.randomUUID()
    setToasts((current) => [...current, { id, text }])
    window.setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), 3200)
  }

  const selected = attachments.find((item) => item.id === selectedId) ?? null
  const pageUrl = snapshot?.url || tab?.url || ''
  const activeTemplate: Template =
    allTemplates(templateStore).find((item) => item.id === templateId) ?? templateForUrl(templateStore, pageUrl)
  // The page lists, narrowed to the last N seconds after 'Use last seconds' was pressed.
  const shownConsole = (snapshot?.console ?? []).filter((row) => windowSince == null || row.at >= windowSince)
  const shownNetwork = (snapshot?.network ?? []).filter((row) => windowSince == null || row.at >= windowSince)
  const markdown = buildMarkdown(currentInput())
  const consoleErrors = errorCount(shownConsole)
  const networkFailed = failedCount(shownNetwork)

  function currentInput(createdAt = Date.now()): ReportInput {
    return {
      title: title.trim() || 'Untitled bug',
      severity,
      steps,
      expected,
      actual,
      url: snapshot?.url || tab?.url || '',
      environment: snapshot?.environment ?? null,
      console: shownConsole,
      network: shownNetwork,
      createdAt,
      attachmentNames: attachments.map((item) => item.name),
      template: activeTemplate.builtin ? undefined : activeTemplate,
      customFields: activeTemplate.builtin ? undefined : customFields,
    }
  }

  async function rememberImage(kind: 'screenshot' | 'fullpage', blob: Blob) {
    const name = uniqueName(kind === 'fullpage' ? 'full-page' : 'screenshot', 'png', attachmentsRef.current.map((item) => item.name))
    const id = crypto.randomUUID()
    const mime = blob.type || 'image/png'
    await putMedia({ id, name, mime, blob })
    const url = URL.createObjectURL(blob)
    const next: PanelAttachment = { id, kind, name, mime, blob, url, shapes: [], createdAt: Date.now() }
    setAttachments((current) => [...current, next])
    setSelectedId(id)
  }

  async function onScreenshot() {
    if (!tab || captureState !== 'idle') return
    setCaptureState('visible')
    try {
      const blob = await captureVisible(tab)
      await rememberImage('screenshot', blob)
      toast('Screenshot captured')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not capture the tab')
    } finally {
      setCaptureState('idle')
    }
  }

  async function onFullPage() {
    if (!tab || captureState !== 'idle') return
    setCaptureState('full')
    setProgress('Preparing full page…')
    try {
      const result = await captureFullPage(tab, (done, total) => setProgress(`Capturing ${done} of ${total}`))
      for (const blob of result.blobs) await rememberImage('fullpage', blob)
      toast(
        result.truncated
          ? 'Captured the top of a long page'
          : result.blobs.length > 1
            ? `Full page captured in ${result.blobs.length} parts`
            : 'Full page captured',
      )
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not capture the full page')
    } finally {
      setCaptureState('idle')
      setProgress('')
    }
  }

  async function onRecord() {
    if (!tab) return
    if (recorderRef.current) {
      const handle = recorderRef.current
      recorderRef.current = null
      setRecording(false)
      try {
        const blob = await handle.stop()
        if (blob && blob.size) await rememberVideo(blob)
        else toast('Recording was empty')
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Could not stop the recording')
      }
      return
    }
    if (progress) return
    setProgress('Choose this tab in the Chrome window that opened.')
    try {
      const { recordTab } = await import('./recording')
      const handle = await recordTab(tab, {
        mode: settings.recordMode,
        maxMs: settings.recordSeconds * 1000,
        onElapsed: setElapsed,
        onAutoStop: (blob) => {
          if (!recorderRef.current) return
          recorderRef.current = null
          setRecording(false)
          if (blob && blob.size) void rememberVideo(blob)
          toast(settings.recordMode === 'rolling' ? 'Kept the latest clip' : 'Recording reached the time limit')
        },
      })
      recorderRef.current = handle
      setElapsed(0)
      setRecording(true)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not record this tab')
    } finally {
      setProgress('')
    }
  }

  async function rememberVideo(blob: Blob) {
    const name = uniqueName('recording', 'webm', attachmentsRef.current.map((item) => item.name))
    const id = crypto.randomUUID()
    const mime = blob.type || 'video/webm'
    await putMedia({ id, name, mime, blob })
    const url = URL.createObjectURL(blob)
    const next: PanelAttachment = { id, kind: 'video', name, mime, blob, url, shapes: [], createdAt: Date.now() }
    setAttachments((current) => [...current, next])
    setSelectedId(id)
    toast('Recording added')
  }

  async function removeAttachment(id: string) {
    const found = attachments.find((item) => item.id === id)
    if (found) URL.revokeObjectURL(found.url)
    setAttachments((current) => current.filter((item) => item.id !== id))
    if (selectedId === id) setSelectedId(null)
    await deleteMedia(id).catch(() => undefined)
  }

  async function renderedBlob(item: PanelAttachment): Promise<Blob> {
    if (!item.mime.startsWith('image/') || !item.shapes.length) return item.blob
    return flattenImage(item.url, item.shapes)
  }

  async function filesForExport() {
    const files: { name: string; blob: Blob; mime: string }[] = []
    for (const item of attachmentsRef.current) {
      const blob = await renderedBlob(item)
      files.push({ name: item.name, blob, mime: blob.type || item.mime })
    }
    return files
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(markdown)
    } catch {
      const area = document.createElement('textarea')
      area.value = markdown
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    }
    toast('Copied Markdown')
  }

  async function exportPdf(input: ReportInput, files: { name: string; blob: Blob; mime: string }[]) {
    setBusy('pdf')
    try {
      const { buildPdf } = await import('../lib/pdf')
      const images = []
      for (const file of files) {
        if (!file.mime.startsWith('image/')) continue
        const bytes = await toJpegBytes(file.blob).catch(async () => new Uint8Array(await file.blob.arrayBuffer()))
        images.push({ name: file.name, bytes })
      }
      const bytes = await buildPdf(input, images)
      downloadBytes(bytes, 'application/pdf', `peekaboo-${slugify(input.title)}.pdf`)
      toast('PDF downloaded')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not export the PDF')
    } finally {
      setBusy(null)
    }
  }

  async function exportZip(input: ReportInput, files: { name: string; blob: Blob }[], environment: EnvironmentInfo | null, logs: ConsoleEntry[], network: NetworkEntry[]) {
    setBusy('zip')
    try {
      const { buildReportZip } = await import('../lib/zip-report')
      const packed = []
      for (const file of files) {
        packed.push({ name: file.name, data: new Uint8Array(await file.blob.arrayBuffer()) })
      }
      const bytes = buildReportZip(input, packed, { console: logs, network, environment })
      downloadBytes(bytes, 'application/zip', `peekaboo-${slugify(input.title)}.zip`)
      toast('ZIP downloaded')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not export the ZIP')
    } finally {
      setBusy(null)
    }
  }

  const bufferMs = settings.bufferSeconds * 1000
  const bufferCounts = {
    steps: (snapshot?.steps ?? []).filter((row) => row.at >= Date.now() - bufferMs).length,
    errors: errorCount((snapshot?.console ?? []).filter((row) => row.at >= Date.now() - bufferMs)),
  }

  async function useLastSeconds() {
    if (!tab?.id) return
    try {
      const win = (await chrome.tabs.sendMessage(tab.id, { type: 'peekaboo:get-window', ms: bufferMs })) as { steps: { text: string }[] }
      setWindowSince(Date.now() - bufferMs)
      setSteps(stepsFromEntries(win.steps))
      setStepsDirty(true)
      toast(`Using the last ${settings.bufferSeconds} seconds`)
    } catch {
      toast('Could not read the last seconds. Refresh the page and try again.')
    }
  }

  function showAll() {
    setWindowSince(null)
    setStepsDirty(false)
    toast('Showing everything captured')
  }

  async function exportHtml(input: ReportInput, files: { name: string; blob: Blob; mime: string }[]) {
    setBusy('html')
    try {
      const { buildHtml } = await import('../lib/html-report')
      const html = await buildHtml(input, files)
      downloadBytes(new TextEncoder().encode(html), 'text/html', `peekaboo-${slugify(input.title)}-${new Date(input.createdAt).toISOString().slice(0, 10)}.html`)
      toast(html.length > 30_000_000 ? 'HTML downloaded. It is large because of the images.' : 'HTML downloaded')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not export the HTML')
    } finally {
      setBusy(null)
    }
  }

  // A value for every field: what was typed, else the field's default.
  function fieldInputs(template: Template = activeTemplate): Record<string, string> {
    return Object.fromEntries(template.fields.map((field) => [field.id, customFields[field.id] ?? field.default ?? '']))
  }

  async function onSave() {
    if (busy) return
    if (!snapshot && !attachments.length && !title.trim() && !steps.trim() && !expected.trim() && !actual.trim()) {
      toast('Nothing to save on this tab. Switch to the page tab where you started the report.')
      return
    }
    const missing = missingRequired(activeTemplate, fieldInputs())
    if (missing.length) {
      setFormError(`Fill in: ${missing.map((field) => field.label).join(', ')}`)
      return
    }
    setFormError('')
    setBusy('save')
    try {
      const stored = []
      for (const item of attachments) {
        const blob = await renderedBlob(item)
        const id = crypto.randomUUID()
        const mime = blob.type || item.mime
        await putMedia({ id, name: item.name, mime, blob })
        stored.push({ id, kind: item.kind, name: item.name, mime })
      }
      const createdAt = Date.now()
      const input = currentInput(createdAt)
      await saveReport({
        id: crypto.randomUUID(),
        createdAt,
        title: input.title,
        severity,
        steps,
        expected,
        actual,
        url: input.url,
        environment: input.environment,
        console: input.console,
        network: input.network,
        attachments: stored,
        templateId: activeTemplate.builtin ? undefined : activeTemplate.id,
        customFields: activeTemplate.builtin ? undefined : fieldInputs(),
      })
      // Saved copies have their own media ids, so the draft can start fresh.
      await resetReport()
      toast('Saved on this device')
      setView('history')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not save the report')
    } finally {
      setBusy(null)
    }
  }

  async function openSaved(id: string) {
    const report = await getReport(id)
    if (!report) return
    const files: OpenReport['files'] = []
    for (const attachment of report.attachments) {
      const media = await getMedia(attachment.id)
      if (!media) continue
      files.push({
        name: attachment.name,
        mime: media.mime,
        blob: media.blob,
        url: URL.createObjectURL(media.blob),
      })
    }
    setOpened((current) => {
      current?.files.forEach((file) => URL.revokeObjectURL(file.url))
      return { report, files }
    })
  }

  async function onDelete(id: string) {
    await deleteReport(id)
    if (opened?.report.id === id) {
      opened.files.forEach((file) => URL.revokeObjectURL(file.url))
      setOpened(null)
    }
    setConfirmId(null)
    setReports(await listReports())
    toast('Report deleted')
  }

  async function startCapturing() {
    if (!tab?.id) return
    const response = (await chrome.runtime.sendMessage({ type: 'peekaboo:inject', tabId: tab.id })) as { ok?: boolean; error?: string }
    if (!response?.ok) {
      toast(response?.error || 'Refresh the page to start capturing')
      return
    }
    toast('Capturing this page')
    window.setTimeout(() => {
      chrome.tabs.sendMessage(tab.id!, { type: 'peekaboo:get-snapshot' }).then((next) => {
        if (next) {
          setSnapshot(next as Snapshot)
          setPageError(null)
        }
      }).catch(() => undefined)
    }, 200)
  }

  async function clearCaptured(everything = false) {
    if (tab?.id && isWebUrl(tab.url)) {
      await chrome.tabs.sendMessage(tab.id, { type: 'peekaboo:clear' }).catch(() => undefined)
    }
    setWindowSince(null)
    const keepSteps = stepsDirty && !everything
    if (!keepSteps) setSteps('')
    setSnapshot((current) =>
      current ? { ...current, console: [], network: [], steps: keepSteps ? current.steps : [] } : current,
    )
    if (!everything) toast('Cleared logs and steps on this page')
  }

  const hasContent =
    attachments.length > 0 ||
    titleDirty ||
    stepsDirty ||
    actualDirty ||
    expected.trim() !== '' ||
    severity !== 'medium' ||
    !!snapshot?.console.length ||
    !!snapshot?.network.length ||
    !!snapshot?.steps.length

  // Empties the whole Report view and this tab's draft. Saved reports are not touched.
  async function resetReport() {
    const old = attachments
    old.forEach((item) => URL.revokeObjectURL(item.url))
    setAttachments([])
    setSelectedId(null)
    setTitle('')
    setTitleDirty(false)
    setSteps('')
    setStepsDirty(false)
    setExpected('')
    setActual('')
    setActualDirty(false)
    setSeverity('medium')
    setTemplateId(null)
    setCustomFields({})
    setFormError('')
    setWindowSince(null)
    setConfirmId(null)
    await clearCaptured(true)
    for (const item of old) await deleteMedia(item.id).catch(() => undefined)
    if (tab?.id) await deleteDraft(tab.id).catch(() => undefined)
  }

  async function onClearAll() {
    await resetReport()
    toast('Started a new report')
  }

  async function onDeleteAll() {
    await deleteAllReports()
    if (opened) opened.files.forEach((file) => URL.revokeObjectURL(file.url))
    setOpened(null)
    setConfirmId(null)
    setReports([])
    toast('All reports deleted')
  }

  const banner = !tab
    ? 'Looking for the active tab…'
    : !isWebUrl(tab.url)
      ? 'Peekaboo captures http and https pages. Open the site you are testing.'
      : pageError
        ? 'This page is not sharing logs yet. Refresh it, or start capturing.'
        : null

  return (
    <div data-testid="panel" className="min-h-full pb-8">
      <div className="px-3 pt-3">
        <header
          className="relative overflow-hidden rounded-[28px] px-4 pb-4 pt-3 text-white shadow-[0_12px_30px_rgba(109,77,255,0.28)]"
          style={{ background: 'linear-gradient(115deg,#6d4dff 0%,#b44bff 42%,#ff5b8a 72%,#ff8a3d 100%)' }}
        >
          <button
            type="button"
            className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"
            aria-label="Settings"
            onClick={() => setSettingsOpen(true)}
          >
            <IconGear className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-3 pr-10">
            <Mascot className="h-16 w-16 shrink-0" />
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-white/80">Local and private</p>
              <h1 className="text-[28px] font-extrabold leading-none tracking-tight">Peekaboo</h1>
              <p className="mt-1 text-[12.5px] font-semibold leading-snug text-white/92">
                Capture. Annotate. Report. Squash bugs faster.
              </p>
            </div>
          </div>
        </header>
        <div className="mt-3 grid grid-cols-2 gap-1 rounded-2xl bg-white p-1 shadow-sm">
          <button
            type="button"
            className={segmentClass(view === 'report')}
            aria-pressed={view === 'report'}
            onClick={() => setView('report')}
          >
            Report
          </button>
          <button
            type="button"
            className={segmentClass(view === 'history')}
            aria-pressed={view === 'history'}
            onClick={() => setView('history')}
          >
            History{reports.length ? ` (${reports.length})` : ''}
          </button>
        </div>
      </div>

      {view === 'history' ? (
        <HistoryView
          reports={reports}
          opened={opened}
          confirmId={confirmId}
          busy={busy}
          onOpen={(id) => void openSaved(id)}
          onAskDelete={setConfirmId}
          onDelete={(id) => void onDelete(id)}
          onDeleteAll={() => void onDeleteAll()}
          onBack={() => {
            opened?.files.forEach((file) => URL.revokeObjectURL(file.url))
            setOpened(null)
          }}
          onPdf={() => {
            if (!opened) return
            const input = inputFromReport(opened.report, templateStore)
            void exportPdf(input, opened.files)
          }}
          sendSlot={opened ? <SendPanel key={opened.report.id} reportId={opened.report.id} onToast={toast} /> : null}
          onHtml={() => {
            if (!opened) return
            void exportHtml(inputFromReport(opened.report, templateStore), opened.files)
          }}
          onZip={() => {
            if (!opened) return
            const input = inputFromReport(opened.report, templateStore)
            void exportZip(input, opened.files, opened.report.environment, opened.report.console, opened.report.network)
          }}
          onCopy={() => {
            if (!opened) return
            void navigator.clipboard.writeText(buildMarkdown(inputFromReport(opened.report, templateStore))).then(
              () => toast('Copied Markdown'),
              () => toast('Could not copy'),
            )
          }}
        />
      ) : (
        <main className="space-y-3 px-3 pt-3">
          <section className="rounded-[24px] bg-white p-3 shadow-sm">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-extrabold">Capture</h2>
              <button
                type="button"
                data-testid="clear-all"
                className="rounded-full bg-violet-50 px-3 py-1 text-xs font-extrabold text-violet-700 disabled:bg-slate-50 disabled:text-slate-300"
                disabled={!hasContent || recording}
                onClick={() => setConfirmId('clear-all')}
              >
                New report
              </button>
            </div>
            {confirmId === 'clear-all' && (
              <div className="mb-2 rounded-2xl bg-rose-50 px-3 py-2 text-xs font-extrabold text-rose-800" role="alert">
                <p>Clear all screenshots, videos, notes and logs for this tab?</p>
                <div className="mt-1 flex gap-4">
                  <button type="button" data-testid="clear-all-confirm" className="text-rose-600" onClick={() => void onClearAll()}>
                    Yes, clear all
                  </button>
                  <button type="button" className="text-slate-500" onClick={() => setConfirmId(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
            <div className="mb-2 flex justify-end">
              <p className="truncate text-[11px] font-bold text-slate-400" data-testid="page-label">
                {pageLabel(tab?.url)}
              </p>
            </div>
            {banner && (
              <div className="mb-3 rounded-2xl bg-amber-50 px-3 py-2 text-xs font-semibold leading-relaxed text-amber-900">
                <p>{banner}</p>
                {pageError && isWebUrl(tab?.url) && (
                  <button type="button" className="mt-2 font-extrabold text-violet-700 underline" onClick={() => void startCapturing()}>
                    Start capturing
                  </button>
                )}
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <CaptureButton label="Screenshot" tint="border border-slate-200 bg-white text-slate-800 shadow-sm" disabled={captureState !== 'idle' || !isWebUrl(tab?.url)} onClick={() => void onScreenshot()}>
                <IconCamera className="h-5 w-5" />
              </CaptureButton>
              <CaptureButton
                label={recording ? 'Stop' : 'Record'}
                tint={recording ? 'bg-rose-600 text-white' : 'bg-rose-500 text-white'}
                disabled={!isWebUrl(tab?.url) && !recording}
                onClick={() => void onRecord()}
              >
                <IconRecord className="h-4 w-4" />
              </CaptureButton>
              <CaptureButton label="Full page" tint="bg-violet-600 text-white" disabled={captureState !== 'idle' || !isWebUrl(tab?.url)} onClick={() => void onFullPage()}>
                <IconPage className="h-5 w-5" />
              </CaptureButton>
            </div>
            {(recording || progress) && (
              <div className="mt-3 flex items-center gap-2 rounded-2xl bg-rose-50 px-3 py-2 text-sm font-extrabold text-rose-700" data-testid="capture-status">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-600" />
                </span>
                {progress || `${formatDuration(elapsed)} Recording…`}
              </div>
            )}
            <div className="mt-3 flex gap-2 overflow-x-auto" data-testid="thumbnails">
              {attachments.length === 0 && (
                <p className="py-2 text-xs font-semibold text-slate-400">Screenshots and video land here.</p>
              )}
              {attachments.map((item) => (
                <div key={item.id} className="relative shrink-0">
                  <button
                    type="button"
                    className={`block h-[68px] w-[88px] overflow-hidden rounded-xl border-2 bg-slate-100 ${selectedId === item.id ? 'border-violet-500' : 'border-transparent'}`}
                    onClick={() => setSelectedId(item.id)}
                    aria-label={`Select ${item.name}`}
                  >
                    {item.mime.startsWith('video/') ? (
                      <span className="grid h-full place-items-center text-[11px] font-extrabold text-violet-700">Video</span>
                    ) : (
                      <img src={item.url} alt="" className="h-full w-full object-cover" />
                    )}
                  </button>
                  <button
                    type="button"
                    className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-slate-900 text-[11px] font-bold text-white"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => void removeAttachment(item.id)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-[24px] bg-white p-3 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold">Annotation</h2>
              <div className="flex gap-3">
                {selected?.original && (
                  <button type="button" data-testid="reset-crop" className="text-xs font-extrabold text-violet-700" onClick={() => void resetCrop()}>
                    Reset crop
                  </button>
                )}
                <button
                  type="button"
                  data-testid="undo"
                  className="text-xs font-extrabold text-violet-700 disabled:text-slate-300"
                  disabled={!selected || !(histories.current[selected.id]?.past.length)}
                  onClick={() => stepHistory('undo')}
                >
                  Undo
                </button>
                <button
                  type="button"
                  data-testid="redo"
                  className="text-xs font-extrabold text-violet-700 disabled:text-slate-300"
                  disabled={!selected || !(histories.current[selected.id]?.future.length)}
                  onClick={() => stepHistory('redo')}
                >
                  Redo
                </button>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-5 gap-1.5" role="toolbar" aria-label="Annotation tools">
              {TOOLS.map((item) => {
                const Icon = item.icon
                const active = tool === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    className={`flex flex-col items-center gap-1 rounded-2xl border px-1 py-2 text-[10px] font-extrabold ${active ? 'border-violet-300 bg-violet-50' : 'border-slate-100 bg-slate-50'} ${item.tint}`}
                    onClick={() => setTool(item.id)}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </button>
                )
              })}
            </div>
            {selected?.mime.startsWith('image/') ? (
              <Annotator
                url={selected.url}
                shapes={selected.shapes}
                tool={tool}
                onChange={(shapes: Shape[]) => setShapes(selected.id, shapes)}
                onCrop={(crop) => void applyCrop(crop)}
              />
            ) : selected?.mime.startsWith('video/') ? (
              <video data-testid="recording-preview" className="mt-3 w-full rounded-2xl bg-black" src={selected.url} controls />
            ) : (
              <p className="mt-3 text-xs font-semibold text-slate-400">Capture a screenshot, then mark it up. Blur hides secrets.</p>
            )}
          </section>

          <InfoCard
            testId="console-card"
            icon={<IconConsole className="h-4 w-4 text-sky-600" />}
            title="Console"
            summary={consoleErrors ? `${consoleErrors} ${consoleErrors === 1 ? 'error' : 'errors'}` : 'No errors'}
            summaryTestId="console-summary"
            badge={consoleErrors > 0}
          >
            <LogList
              testId="console-list"
              empty="No console messages yet."
              rows={shownConsole.filter((entry) => entry.level === 'error' || entry.level === 'warn' || entry.level === 'rejection')}
              render={(entry) => (
                <span>
                  <span className={entry.level === 'warn' ? 'text-amber-600' : 'text-rose-600'}>{entry.level}</span> {entry.message}
                </span>
              )}
            />
          </InfoCard>
          {snapshot?.hookStale && (
            <p data-testid="stale-hook" className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">
              This page still runs an older Peekaboo. Refresh the page to use the new version. Network data may be wrong until then.
            </p>
          )}
          <InfoCard
            testId="network-card"
            icon={<IconNetwork className="h-4 w-4 text-violet-600" />}
            title="Network"
            summary={networkSummary(shownNetwork)}
            summaryTestId="network-summary"
            badge={networkFailed > 0}
          >
            <LogList
              testId="network-list"
              empty="No requests captured yet."
              rows={shownNetwork}
              render={(entry) => (
                <span>
                  <span className="font-extrabold">{entry.method}</span> {shortUrl(entry.url)}{' '}
                  <span className={entry.failed ? 'text-rose-600' : entry.reason === 'abort' ? 'text-slate-500' : 'text-emerald-600'}>{networkOutcome(entry)}</span>{' '}
                  <span className="text-slate-400">{entry.duration} ms</span>
                </span>
              )}
            />
          </InfoCard>
          <InfoCard
            testId="browser-card"
            icon={<IconBrowser className="h-4 w-4 text-slate-600" />}
            title="Browser"
            summary={snapshot ? `${snapshot.environment.browser}` : 'Waiting for the page'}
            summaryTestId="browser-summary"
          >
            {snapshot && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
                <dt className="font-extrabold text-slate-400">OS</dt>
                <dd>{snapshot.environment.platform}</dd>
                <dt className="font-extrabold text-slate-400">Viewport</dt>
                <dd>
                  {snapshot.environment.viewport.width}×{snapshot.environment.viewport.height}
                </dd>
                <dt className="font-extrabold text-slate-400">Screen</dt>
                <dd>
                  {snapshot.environment.screen.width}×{snapshot.environment.screen.height} · {formatRatio(snapshot.environment.devicePixelRatio)}
                </dd>
                {environmentDetails(snapshot.environment).map((row) => (
                  <>
                    <dt className="font-extrabold text-slate-400">{row.label}</dt>
                    <dd className="break-all" data-testid={`env-${row.label.toLowerCase().replace(/\W+/g, '-')}`}>{row.value}</dd>
                  </>
                ))}
                <dt className="font-extrabold text-slate-400">URL</dt>
                <dd className="break-all">{snapshot.url}</dd>
              </dl>
            )}
          </InfoCard>

          <section className="rounded-[24px] bg-white p-3 shadow-sm">
            <h2 className="text-sm font-extrabold">Steps to reproduce</h2>
            {settings.bufferOn && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl bg-violet-50 px-3 py-2" data-testid="buffer-bar">
                <p className="text-[11px] font-bold text-violet-800" data-testid="buffer-hint">
                  Buffer live: {bufferCounts.steps} steps, {bufferCounts.errors} errors in the last {settings.bufferSeconds}s. Steps and logs, not video.
                </p>
                {windowSince == null ? (
                  <button type="button" data-testid="use-last-seconds" className="rounded-xl bg-violet-600 px-2 py-1 text-[11px] font-extrabold text-white" onClick={() => void useLastSeconds()}>
                    Use last {settings.bufferSeconds} seconds
                  </button>
                ) : (
                  <button type="button" data-testid="show-all" className="rounded-xl bg-slate-200 px-2 py-1 text-[11px] font-extrabold text-slate-700" onClick={showAll}>
                    Show all
                  </button>
                )}
              </div>
            )}
            <textarea
              data-testid="steps"
              className="mt-2 min-h-28 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold leading-relaxed outline-none focus:border-violet-400"
              value={steps}
              readOnly={formLocked}
              placeholder={'1. Opened the page\n2. Clicked the control that failed'}
              onInput={(event) => {
                typedRef.current.steps = true
                setStepsDirty(true)
                setSteps(event.currentTarget.value)
              }}
            />
            <label className="mt-3 block text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
              Title
              <input
                data-testid="title"
                className="mt-1 w-full rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold normal-case tracking-normal text-slate-800 outline-none focus:border-violet-400"
                placeholder="Nothing failed yet. Describe the bug in a few words"
                value={title}
                readOnly={formLocked}
                onInput={(event) => {
                  typedRef.current.title = true
                  setTitleDirty(true)
                  setTitle(event.currentTarget.value)
                }}
              />
            </label>
            <label className="mt-3 block text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
              Expected
              <textarea
                data-testid="expected"
                className="mt-1 min-h-16 w-full rounded-2xl border border-slate-200 px-3 py-2 text-sm font-semibold normal-case tracking-normal outline-none focus:border-violet-400"
                value={expected}
                readOnly={formLocked}
                placeholder="What should have happened"
                onInput={(event) => setExpected(event.currentTarget.value)}
              />
            </label>
            <label className="mt-3 block text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
              Actual
              <textarea
                data-testid="actual"
                className="mt-1 min-h-16 w-full rounded-2xl border border-slate-200 px-3 py-2 text-sm font-semibold normal-case tracking-normal outline-none focus:border-violet-400"
                value={actual}
                readOnly={formLocked}
                placeholder="What happened instead"
                onInput={(event) => {
                  typedRef.current.actual = true
                  setActualDirty(true)
                  setActual(event.currentTarget.value)
                }}
              />
            </label>
          </section>

          <section className="rounded-[24px] bg-white p-3 shadow-sm">
            <h2 className="text-sm font-extrabold">Severity</h2>
            <div className="mt-2 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Severity">
              {SEVERITIES.map((level) => (
                <button
                  key={level}
                  type="button"
                  role="radio"
                  aria-checked={severity === level}
                  data-testid={`severity-${level}`}
                  disabled={formLocked}
                  className={`rounded-full border px-1 py-1.5 text-[11px] font-extrabold ${severity === level ? SEVERITY_CLASS[level].on : SEVERITY_CLASS[level].off}`}
                  onClick={() => setSeverity(level)}
                >
                  {severityLabel(level)}
                </button>
              ))}
            </div>
          </section>

          {(templateStore.items.length > 0 || activeTemplate.fields.length > 0) && (
            <section className="rounded-[24px] bg-white p-3 shadow-sm" data-testid="template-section">
              <h2 className="text-sm font-extrabold">Template</h2>
              <select
                data-testid="template-select"
                aria-label="Report template"
                className="mt-2 w-full rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"
                value={activeTemplate.id}
                onChange={(event) => setTemplateId(event.currentTarget.value)}
              >
                {allTemplates(templateStore).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              {activeTemplate.fields.map((field) => {
                const value = customFields[field.id] ?? field.default ?? ''
                const set = (next: string) => setCustomFields((current) => ({ ...current, [field.id]: next }))
                return (
                  <label key={field.id} className="mt-3 block text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                    {field.label}
                    {field.required ? ' *' : ''}
                    {field.type === 'select' ? (
                      <select
                        data-testid={`field-${field.id}`}
                        className="mt-1 w-full rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold normal-case tracking-normal text-slate-800"
                        value={value}
                        onChange={(event) => set(event.currentTarget.value)}
                      >
                        <option value="">Choose…</option>
                        {(field.options ?? []).map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        data-testid={`field-${field.id}`}
                        type={field.type as 'text'}
                        className="mt-1 w-full rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold normal-case tracking-normal text-slate-800 outline-none focus:border-violet-400"
                        value={value}
                        placeholder={field.placeholder}
                        onInput={(event) => set(event.currentTarget.value)}
                      />
                    )}
                  </label>
                )
              })}
            </section>
          )}

          {formError && (
            <p role="alert" data-testid="form-error" className="rounded-2xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
              {formError}
            </p>
          )}
          <button
            type="button"
            data-testid="save-report"
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 via-fuchsia-500 to-orange-400 px-4 py-3 text-base font-extrabold text-white shadow-lg disabled:opacity-60"
            disabled={busy !== null}
            onClick={() => void onSave()}
          >
            <Mascot className="h-7 w-7" />
            {busy === 'save' ? 'Saving…' : 'Save report'}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={secondaryButton} onClick={() => void copyMarkdown()}>
              Copy Markdown
            </button>
            <button
              type="button"
              className={secondaryButton}
              disabled={busy !== null}
              onClick={() => void filesForExport().then((files) => exportPdf(currentInput(), files))}
            >
              {busy === 'pdf' ? 'Exporting…' : 'Export PDF'}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-extrabold text-slate-800 shadow-sm disabled:opacity-60"
              disabled={busy !== null}
              onClick={() =>
                void filesForExport().then((files) =>
                  exportZip(currentInput(), files, snapshot?.environment ?? null, shownConsole, shownNetwork),
                )
              }
            >
              {busy === 'zip' ? 'Packing…' : 'Download ZIP'}
            </button>
            <button
              type="button"
              className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-extrabold text-slate-800 shadow-sm disabled:opacity-60"
              disabled={busy !== null}
              onClick={() => void filesForExport().then((files) => exportHtml(currentInput(), files))}
            >
              {busy === 'html' ? 'Building…' : 'Export HTML'}
            </button>
          </div>
          <p className="px-1 text-center text-[11px] font-semibold leading-relaxed text-slate-400">
            Exports stay on this device. Hand the ZIP or PDF to whatever tracker you use.
          </p>
          <pre data-testid="markdown-preview" className="sr-only">
            {markdown}
          </pre>
        </main>
      )}

      {settingsOpen && (
        <SettingsPanel
          settings={settings}
          onChange={(next) => void saveSettings(next)}
          onClose={() => setSettingsOpen(false)}
          onClearCaptured={() => void clearCaptured()}
          templates={templateStore}
          onTemplates={(next) => {
            setTemplateStore(next)
            void saveStore(next)
          }}
          banners={banners}
          onBanners={(next) => {
            setBanners(next)
            void saveSynced(BANNERS_KEY, next)
          }}
          tabUrl={pageUrl}
          preview={currentInput()}
        />
      )}

      <div className="pointer-events-none fixed bottom-3 left-3 right-3 z-30 flex flex-col gap-2" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} role="status" className="pointer-events-auto rounded-2xl bg-slate-900 px-3 py-2 text-sm font-bold text-white shadow-lg">
            {item.text}
          </div>
        ))}
      </div>
    </div>
  )
}

function HistoryView(props: {
  reports: ReportRow[]
  opened: OpenReport | null
  confirmId: string | null
  busy: 'pdf' | 'zip' | 'html' | 'save' | null
  onOpen: (id: string) => void
  onAskDelete: (id: string | null) => void
  onDelete: (id: string) => void
  onDeleteAll: () => void
  onBack: () => void
  onPdf: () => void
  onZip: () => void
  onHtml: () => void
  onCopy: () => void
  sendSlot?: ComponentChildren
}) {
  if (props.opened) {
    const { report, files } = props.opened
    return (
      <div className="space-y-3 px-3 pt-3">
        <button type="button" className="text-sm font-extrabold text-violet-700" onClick={props.onBack}>
          Back to history
        </button>
        <article className="rounded-[24px] bg-white p-4 shadow-sm">
          <p className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-extrabold ${SEVERITY_CLASS[report.severity].on}`}>
            {severityLabel(report.severity)}
          </p>
          <h2 className="mt-2 text-lg font-extrabold leading-tight">{report.title}</h2>
          <p className="mt-1 break-all text-xs font-semibold text-slate-400">{report.url}</p>
          <h3 className="mt-4 text-xs font-extrabold uppercase tracking-wide text-slate-400">Steps</h3>
          <pre className="mt-1 whitespace-pre-wrap text-sm font-semibold">{report.steps || 'No steps recorded.'}</pre>
          <h3 className="mt-3 text-xs font-extrabold uppercase tracking-wide text-slate-400">Expected</h3>
          <p className="text-sm font-semibold">{report.expected || 'Not specified.'}</p>
          <h3 className="mt-3 text-xs font-extrabold uppercase tracking-wide text-slate-400">Actual</h3>
          <p className="text-sm font-semibold">{report.actual || 'Not specified.'}</p>
          <div className="mt-3 space-y-2">
            {files.map((file) =>
              file.mime.startsWith('video/') ? (
                <video key={file.name} src={file.url} controls className="w-full rounded-2xl bg-black" />
              ) : (
                <img key={file.name} src={file.url} alt={file.name} className="w-full rounded-2xl border border-slate-100" />
              ),
            )}
          </div>
        </article>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={secondaryButton} onClick={props.onCopy}>Copy Markdown</button>
          <button type="button" className={secondaryButton} disabled={props.busy !== null} onClick={props.onPdf}>Export PDF</button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-extrabold" disabled={props.busy !== null} onClick={props.onZip}>
            Download ZIP
          </button>
          <button type="button" className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-extrabold" disabled={props.busy !== null} onClick={props.onHtml}>
            Export HTML
          </button>
        </div>
        {props.sendSlot}
      </div>
    )
  }

  return (
    <div className="space-y-2 px-3 pt-3" data-testid="history">
      {props.reports.length === 0 && (
        <div className="rounded-[24px] bg-white px-4 py-8 text-center shadow-sm">
          <Mascot className="mx-auto h-16 w-16" />
          <p className="mt-2 text-sm font-extrabold">No saved reports yet</p>
          <p className="mt-1 text-xs font-semibold leading-relaxed text-slate-500">
            Capture a bug and save it. The report, screenshots, and video stay in IndexedDB on this device.
          </p>
        </div>
      )}
      {props.reports.length > 0 && (
        <div className="flex justify-end">
          {props.confirmId === 'all' ? (
            <span className="flex gap-3 text-xs font-extrabold">
              <span className="text-slate-600">Delete all saved reports and their media?</span>
              <button type="button" data-testid="delete-all-confirm" className="text-rose-600" onClick={props.onDeleteAll}>
                Yes, delete all
              </button>
              <button type="button" className="text-slate-400" onClick={() => props.onAskDelete(null)}>
                Cancel
              </button>
            </span>
          ) : (
            <button type="button" data-testid="delete-all" className="text-xs font-extrabold text-slate-400" onClick={() => props.onAskDelete('all')}>
              Delete all
            </button>
          )}
        </div>
      )}
      {props.reports.map((report) => (
        <article key={report.id} className="rounded-[22px] bg-white p-3 shadow-sm">
          <button type="button" className="block w-full text-left" onClick={() => props.onOpen(report.id)}>
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${SEVERITY_CLASS[report.severity].on}`}>
                {severityLabel(report.severity)}
              </span>
              <span className="text-[11px] font-bold text-slate-400">{timeAgo(report.createdAt)}</span>
            </div>
            <h3 className="mt-1 text-sm font-extrabold leading-snug">{report.title}</h3>
            <p className="truncate text-[11px] font-semibold text-slate-400">{pageLabel(report.url)}</p>
          </button>
          <div className="mt-2 flex justify-end">
            {props.confirmId === report.id ? (
              <button type="button" className="text-xs font-extrabold text-rose-600" onClick={() => props.onDelete(report.id)}>
                Confirm delete
              </button>
            ) : (
              <button type="button" className="text-xs font-extrabold text-slate-400" aria-label={`Delete ${report.title}`} onClick={() => props.onAskDelete(report.id)}>
                Delete
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  )
}

function InfoCard(props: {
  testId: string
  icon: JSX.Element
  title: string
  summary: string
  summaryTestId: string
  badge?: boolean
  children: ComponentChildren
}) {
  const [open, setOpen] = useState(false)
  return (
    <section className="overflow-hidden rounded-[24px] bg-white shadow-sm">
      <button
        type="button"
        data-testid={props.testId}
        className="flex w-full items-center gap-2 px-3 py-3 text-left"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-slate-50">{props.icon}</span>
        <span className="text-sm font-extrabold">{props.title}</span>
        <span
          data-testid={props.summaryTestId}
          className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-extrabold ${props.badge ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-500'}`}
        >
          {props.summary}
        </span>
        <IconChevron className="h-4 w-4 text-slate-400" open={open} />
      </button>
      {open && <div className="border-t border-slate-100 px-3 py-2">{props.children}</div>}
    </section>
  )
}

function LogList<T>(props: { testId: string; empty: string; rows: T[]; render: (row: T) => ComponentChildren }) {
  const [all, setAll] = useState(false)
  if (!props.rows.length) return <p className="py-1 text-xs font-semibold text-slate-400">{props.empty}</p>
  const limit = 30
  const shown = all ? props.rows : props.rows.slice(-limit)
  return (
    <>
      {props.rows.length > limit && (
        <p className="mb-1 flex items-center justify-between gap-2 text-[11px] font-bold text-slate-500" data-testid={`${props.testId}-count`}>
          <span>
            {all ? `All ${props.rows.length}` : `Latest ${limit} of ${props.rows.length}`}, all rows are in the export
          </span>
          <button type="button" className="text-violet-700 underline" onClick={() => setAll((value) => !value)}>
            {all ? 'Show latest' : 'Show all'}
          </button>
        </p>
      )}
      <ul data-testid={props.testId} className={`${all ? 'max-h-96' : 'max-h-40'} space-y-1 overflow-auto`}>
        {shown.map((row, index) => (
          <li key={index} className="break-words text-[11px] font-semibold leading-snug text-slate-700">
            {props.render(row)}
          </li>
        ))}
      </ul>
    </>
  )
}

function CaptureButton(props: {
  label: string
  tint: string
  disabled?: boolean
  onClick: () => void
  children: ComponentChildren
}) {
  return (
    <button
      type="button"
      disabled={props.disabled}
      onClick={props.onClick}
      className={`flex flex-col items-center gap-1 rounded-2xl px-1 py-2.5 text-[11px] font-extrabold disabled:opacity-50 ${props.tint}`}
    >
      {props.children}
      {props.label}
    </button>
  )
}

function snapshotKey(snapshot: Snapshot): string {
  const lastConsole = snapshot.console[snapshot.console.length - 1]
  const lastNetwork = snapshot.network[snapshot.network.length - 1]
  const lastStep = snapshot.steps[snapshot.steps.length - 1]
  return [snapshot.url, snapshot.console.length, lastConsole?.at ?? 0, snapshot.network.length, lastNetwork?.at ?? 0, snapshot.steps.length, lastStep?.at ?? 0].join('|')
}


function networkSummary(entries: NetworkEntry[]): string {
  const failed = entries.filter((entry) => entry.failed)
  if (!failed.length) return entries.length ? 'All good' : 'No requests'
  if (failed.length === 1) return `1 failed (${networkOutcome(failed[0])})`
  return `${failed.length} failed`
}

function formatRatio(value: number): string {
  const rounded = Math.round(value * 100) / 100
  return `${rounded}x`
}

function shortUrl(value: string): string {
  try {
    const url = new URL(value)
    return `${url.pathname}${url.search}` || url.host
  } catch {
    return value
  }
}

function downloadBytes(bytes: Uint8Array, mime: string, filename: string) {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const blob = new Blob([copy], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function timeAgo(timestamp: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} hr ago`
  return `${Math.round(hours / 24)} day ago`
}

function segmentClass(active: boolean): string {
  return `rounded-xl px-3 py-2 text-sm font-extrabold ${active ? 'bg-slate-900 text-white' : 'text-slate-500'}`
}

const secondaryButton =
  'rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-extrabold text-slate-800 shadow-sm disabled:opacity-60'
