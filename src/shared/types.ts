export type Severity = 'low' | 'medium' | 'high' | 'critical'

export type ConsoleLevel = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'rejection'

export type ConsoleEntry = {
  level: ConsoleLevel
  message: string
  at: number
  /** Thrown, not logged: window.onerror or an unhandled rejection. */
  uncaught?: boolean
  /** Origin of the script that threw, when the browser tells us. */
  source?: string
}

export type NetworkEntry = {
  method: string
  url: string
  status: number
  duration: number
  failed: boolean
  /** Why it ended. 'abort' = the page cancelled it; not counted as failed. Missing on rows from older hooks. */
  reason?: 'http' | 'error' | 'abort' | 'timeout'
  kind: 'fetch' | 'xhr'
  at: number
}

export type Step = {
  id: string
  text: string
  at: number
}

export type EnvironmentInfo = {
  userAgent: string
  browser: string
  platform: string
  language: string
  viewport: { width: number; height: number }
  screen: { width: number; height: number }
  devicePixelRatio: number
  timezone: string
  url: string
  title: string
  /** Page zoom: visualViewport.scale (pinch), else 1. */
  zoom?: number
  /** navigator.languages joined. */
  locale?: string
  /** Key NAMES only, never values. Cookie names are non-HttpOnly ones from document.cookie. */
  cookieKeys?: string[]
  localStorageKeys?: string[]
  sessionStorageKeys?: string[]
  /** Set when the page blocks storage access (SecurityError). */
  storageKeysUnavailable?: boolean
  colorScheme?: 'light' | 'dark' | 'unknown'
  /** Set by a matching environment banner rule (Staging, Production, ...). */
  environmentLabel?: { name: string; color: string }
}

export type Snapshot = {
  url: string
  title: string
  steps: Step[]
  console: ConsoleEntry[]
  network: NetworkEntry[]
  environment: EnvironmentInfo
  /** An older Peekaboo hook is still running in this page: it must be refreshed. */
  hookStale?: boolean
}

export type PageMetrics = {
  scrollWidth: number
  scrollHeight: number
  viewportWidth: number
  viewportHeight: number
  devicePixelRatio: number
}

export type AttachmentKind = 'screenshot' | 'fullpage' | 'video'

export type Shape =
  | { type: 'redact'; color: string; x: number; y: number; w: number; h: number }
  | { type: 'marker'; n: number; color: string; x: number; y: number }
  | { type: 'textbox'; color: string; size: number; x: number; y: number; w: number; h: number; text: string }
  | { type: 'pen'; color: string; size: number; points: { x: number; y: number }[] }
  | { type: 'arrow'; color: string; size: number; x1: number; y1: number; x2: number; y2: number }
  | { type: 'rect'; color: string; size: number; x: number; y: number; w: number; h: number }
  | { type: 'blur'; x: number; y: number; w: number; h: number }
  | { type: 'text'; color: string; size: number; x: number; y: number; text: string }

export type ReportInput = {
  title: string
  severity: Severity
  steps: string
  expected: string
  actual: string
  url: string
  environment: EnvironmentInfo | null
  console: ConsoleEntry[]
  network: NetworkEntry[]
  createdAt: number
  attachmentNames: string[]
  /** Active template. Missing means the built-in default. */
  template?: Template
  customFields?: Record<string, string>
}

export type FieldType = 'text' | 'select' | 'number' | 'url' | 'date'

export type TemplateField = {
  id: string
  label: string
  type: FieldType
  required: boolean
  options?: string[]
  placeholder?: string
  default?: string
}

export type Template = {
  id: string
  name: string
  body: string
  fields: TemplateField[]
  /** Use this template automatically when the page URL matches this glob. */
  urlPattern?: string
  builtin?: boolean
}

export type BannerRule = {
  id: string
  name: string
  color: string
  pattern: string
  enabled: boolean
}

export type HookState = {
  v?: number
  console: ConsoleEntry[]
  network: NetworkEntry[]
  nav: { url: string; at: number }[]
}
