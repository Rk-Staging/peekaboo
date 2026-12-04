/**
 * Main-world hook. No extension APIs: the page's own console, fetch, and XHR
 * are wrapped so failures can be copied into a local bug report.
 * Installed at document_start. Guarded so a second injection is a no-op.
 */
import { redactUrl as redactShared } from '../lib/redact'

const FLAG = '__PEEKABOO_HOOKED__'
// Bump when the hook changes. A newer hook takes over from an older versioned one (the old one goes inert).
// The first release stored `true` here: it cannot be switched off, so a page that still runs it needs a refresh.
const HOOK_VERSION = 3

type Level = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'rejection'

// uncaught: from window.onerror / unhandledrejection; source: origin of the script that threw ('' when unknown)
type ConsoleRow = { level: Level; message: string; at: number; uncaught?: boolean; source?: string }
type NetworkRow = {
  method: string
  url: string
  status: number
  duration: number
  failed: boolean
  reason: 'http' | 'error' | 'abort' | 'timeout'
  kind: 'fetch' | 'xhr'
  at: number
}
type NavRow = { url: string; at: number }

type HookState = { v?: number; console: ConsoleRow[]; network: NetworkRow[]; nav: NavRow[] }
type HookHandle = { v: number; off: () => void; state: HookState }

function installPeekabooHook(): void {
  const root = globalThis as typeof globalThis & { [FLAG]?: HookHandle | true }
  const previous = root[FLAG]
  if (previous === true) return // legacy hook: cannot be replaced, the panel tells the user to refresh
  if (previous) {
    if (previous.v >= HOOK_VERSION) return
    previous.off()
  }
  // Older hooks stay in the call chain but pass everything through once switched off, so nothing is logged twice.
  const off = new AbortController()
  const state: HookState = previous ? previous.state : { console: [], network: [], nav: [] }
  state.v = HOOK_VERSION
  root[FLAG] = { v: HOOK_VERSION, off: () => off.abort(), state }
  const signal = off.signal
  const MAX = 200
  const MAX_MESSAGE = 4000
  let lastUrl = redactUrl(location.href)

  function serialize(value: unknown): string {
    if (value instanceof Error) return `${value.name}: ${value.message}`.slice(0, MAX_MESSAGE)
    if (typeof value === 'string') return value.slice(0, MAX_MESSAGE)
    if (typeof value === 'number' || typeof value === 'boolean' || value == null) return String(value)
    try {
      const json = JSON.stringify(value)
      if (typeof json === 'string') return json.slice(0, MAX_MESSAGE)
    } catch {
      /* circular */
    }
    return String(value).slice(0, MAX_MESSAGE)
  }

  function redactUrl(raw: string): string {
    return redactShared(raw, location.href)
  }

  function emit(kind: 'console' | 'network' | 'nav' | 'sync', payload: unknown): void {
    window.postMessage({ source: 'peekaboo', kind, payload }, '*')
  }

  function flushDom(): void {
    if (!document.body) return
    let node = document.getElementById('peekaboo-buffer')
    if (!node) {
      node = document.createElement('div')
      node.id = 'peekaboo-buffer'
      node.setAttribute('hidden', '')
      node.setAttribute('aria-hidden', 'true')
      node.style.display = 'none'
      document.documentElement.appendChild(node)
    }
    let text = JSON.stringify(state)
    // Hard ceiling on the hidden buffer (about 512 KB): drop the oldest entries first.
    while (text.length > 512 * 1024 && (state.console.length > 1 || state.network.length > 1)) {
      if (state.console.length >= state.network.length) state.console.splice(0, Math.max(1, state.console.length >> 3))
      else state.network.splice(0, Math.max(1, state.network.length >> 3))
      text = JSON.stringify(state)
    }
    node.textContent = text
  }

  function pushConsole(level: Level, message: string, extra: { uncaught?: boolean; source?: string } = {}): void {
    if (signal.aborted) return
    state.console.push({ level, message: message.slice(0, MAX_MESSAGE), at: Date.now(), ...extra })
    if (state.console.length > MAX) state.console.splice(0, state.console.length - MAX)
    emit('console', state.console[state.console.length - 1])
    flushDom()
  }

  function pushNetwork(entry: Omit<NetworkRow, 'at'>): void {
    if (signal.aborted) return
    if (!/^https?:/i.test(entry.url)) return
    state.network.push({ ...entry, at: Date.now() })
    if (state.network.length > MAX) state.network.splice(0, state.network.length - MAX)
    emit('network', state.network[state.network.length - 1])
    flushDom()
  }

  function pushNav(raw: string): void {
    if (signal.aborted) return
    const url = redactUrl(raw)
    if (url === lastUrl) return
    lastUrl = url
    const row = { url, at: Date.now() }
    state.nav.push(row)
    if (state.nav.length > 50) state.nav.splice(0, state.nav.length - 50)
    emit('nav', row)
    flushDom()
  }

  const consoleMethods: Array<'log' | 'info' | 'warn' | 'error' | 'debug'> = [
    'log',
    'info',
    'warn',
    'error',
    'debug',
  ]
  for (const level of consoleMethods) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      try {
        pushConsole(level, args.map(serialize).join(' '))
      } catch {
        /* never break the page */
      }
      return original(...args)
    }
  }

  window.addEventListener('error', (event) => {
    try {
      const message = event.message || 'Script error'
      let source = ''
      try {
        source = event.filename ? new URL(event.filename, location.href).origin : ''
      } catch {
        source = ''
      }
      pushConsole('error', message, { uncaught: true, source })
    } catch {
      /* ignore */
    }
  }, { signal })

  window.addEventListener('unhandledrejection', (event) => {
    try {
      pushConsole('rejection', serialize(event.reason), { uncaught: true })
    } catch {
      /* ignore */
    }
  }, { signal })

  const originalFetch = window.fetch.bind(window)
  window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
    const method = (
      init?.method ||
      (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')
    ).toUpperCase()
    let raw = ''
    try {
      if (typeof input === 'string') raw = input
      else if (input instanceof URL) raw = input.href
      else raw = input.url
    } catch {
      raw = ''
    }
    const url = redactUrl(raw)
    const started = performance.now()
    return originalFetch(input, init).then(
      (response) => {
        try {
          pushNetwork({
            method,
            url,
            status: response.status,
            duration: Math.round(performance.now() - started),
            failed: response.status >= 400,
            reason: 'http',
            kind: 'fetch',
          })
        } catch {
          /* ignore */
        }
        return response
      },
      (error: unknown) => {
        try {
          const name = (error as { name?: string } | null)?.name
          const reason = name === 'AbortError' ? 'abort' : name === 'TimeoutError' ? 'timeout' : 'error'
          pushNetwork({
            method,
            url,
            status: 0,
            duration: Math.round(performance.now() - started),
            failed: reason !== 'abort',
            reason,
            kind: 'fetch',
          })
        } catch {
          /* ignore */
        }
        throw error
      },
    )
  }

  // Per-XHR hook. Listeners are added in open(), before the page (jQuery etc.) attaches its own
  // handlers, so they run first. The result is pushed at readyState 4 with the real status, because a
  // page handler may call abort() or open() (reuse) there, which resets status to 0 and can skip loadend.
  type XhrCall = { method: string; url: string; started: number; done: boolean }
  type XhrState = { method: string; url: string; call: XhrCall | null; listening: boolean }
  const xhrStates = new WeakMap<XMLHttpRequest, XhrState>()
  const originalOpen = XMLHttpRequest.prototype.open
  const originalSend = XMLHttpRequest.prototype.send
  function finishXhr(call: XhrCall, status: number, reason: NetworkRow['reason']): void {
    if (call.done) return
    call.done = true
    try {
      pushNetwork({
        method: call.method,
        url: call.url,
        status,
        duration: Math.round(performance.now() - call.started),
        // an abort is the page cancelling its own request (e.g. a newer one replaced it), not a failure
        failed: reason === 'error' || reason === 'timeout' || (reason === 'http' && status >= 400),
        reason,
        kind: 'xhr',
      })
    } catch {
      /* ignore */
    }
  }
  XMLHttpRequest.prototype.open = function (
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null,
  ) {
    try {
      let state = xhrStates.get(this)
      if (!state) {
        state = { method: '', url: '', call: null, listening: false }
        xhrStates.set(this, state)
      }
      state.method = String(method || 'GET').toUpperCase()
      state.url = redactUrl(String(url))
      if (!state.listening) {
        state.listening = true
        const st = state
        const xhr = this
        xhr.addEventListener('readystatechange', () => {
          if (xhr.readyState !== 4 || !st.call) return
          const status = xhr.status
          // status 0 at readyState 4 means error/abort/timeout: wait for that event below
          if (status > 0) finishXhr(st.call, status, 'http')
        }, { signal })
        for (const name of ['error', 'abort', 'timeout'] as const) {
          xhr.addEventListener(name, () => {
            if (st.call) finishXhr(st.call, xhr.status, name)
          }, { signal })
        }
        // loadend with status 0 and no error event is not a failure we can prove: record it as status 0, not failed
        xhr.addEventListener('loadend', () => {
          if (st.call) finishXhr(st.call, xhr.status, 'http')
        }, { signal })
      }
    } catch {
      /* ignore */
    }
    return originalOpen.call(this, method, url, async ?? true, username, password)
  }
  XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
    const state = xhrStates.get(this)
    if (state) state.call = { method: state.method || 'GET', url: state.url, started: performance.now(), done: false }
    return originalSend.call(this, body)
  }
  const originalPush = history.pushState.bind(history)
  const originalReplace = history.replaceState.bind(history)
  history.pushState = function (...args: Parameters<History['pushState']>) {
    const result = originalPush(...args)
    try {
      pushNav(location.href)
    } catch {
      /* ignore */
    }
    return result
  }
  history.replaceState = function (...args: Parameters<History['replaceState']>) {
    const result = originalReplace(...args)
    try {
      pushNav(location.href)
    } catch {
      /* ignore */
    }
    return result
  }
  window.addEventListener('popstate', () => {
    try {
      pushNav(location.href)
    } catch {
      /* ignore */
    }
  }, { signal })
  window.addEventListener('hashchange', () => {
    try {
      pushNav(location.href)
    } catch {
      /* ignore */
    }
  }, { signal })

  window.addEventListener('message', (event) => {
    if (event.source !== window) return
    const data = event.data as { source?: string; kind?: string } | null
    if (!data || data.source !== 'peekaboo' || data.kind !== 'request-sync') return
    emit('sync', state)
    flushDom()
  }, { signal })

  document.addEventListener('peekaboo-clear', () => {
    state.console = []
    state.network = []
    state.nav = []
    emit('sync', state)
    flushDom()
  }, { signal })

  const armDom = () => flushDom()
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', armDom, { once: true })
  } else {
    armDom()
  }
}

installPeekabooHook()
