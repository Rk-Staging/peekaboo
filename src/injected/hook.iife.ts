/**
 * Main-world hook. No extension APIs: the page's own console, fetch, and XHR
 * are wrapped so failures can be copied into a local bug report.
 * Installed at document_start. Guarded so a second injection is a no-op.
 */
const FLAG = '__PEEKABOO_HOOKED__'

type Level = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'rejection'

type ConsoleRow = { level: Level; message: string; at: number }
type NetworkRow = {
  method: string
  url: string
  status: number
  duration: number
  failed: boolean
  kind: 'fetch' | 'xhr'
  at: number
}
type NavRow = { url: string; at: number }

type HookState = { console: ConsoleRow[]; network: NetworkRow[]; nav: NavRow[] }

function installPeekabooHook(): void {
  const root = globalThis as typeof globalThis & { [FLAG]?: boolean }
  if (root[FLAG]) return
  root[FLAG] = true

  const state: HookState = { console: [], network: [], nav: [] }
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
    try {
      const url = new URL(raw, location.href)
      if (url.username || url.password) {
        url.username = ''
        url.password = ''
      }
      for (const key of [...url.searchParams.keys()]) {
        if (/token|password|passwd|secret|key|auth|session|code|signature/i.test(key)) {
          url.searchParams.set(key, 'REDACTED')
        }
      }
      return url.href.slice(0, 500)
    } catch {
      return String(raw).slice(0, 500)
    }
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
    node.textContent = JSON.stringify(state)
  }

  function pushConsole(level: Level, message: string): void {
    state.console.push({ level, message: message.slice(0, MAX_MESSAGE), at: Date.now() })
    if (state.console.length > MAX) state.console.splice(0, state.console.length - MAX)
    emit('console', state.console[state.console.length - 1])
    flushDom()
  }

  function pushNetwork(entry: Omit<NetworkRow, 'at'>): void {
    if (!/^https?:/i.test(entry.url)) return
    state.network.push({ ...entry, at: Date.now() })
    if (state.network.length > MAX) state.network.splice(0, state.network.length - MAX)
    emit('network', state.network[state.network.length - 1])
    flushDom()
  }

  function pushNav(raw: string): void {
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
      pushConsole('error', message)
    } catch {
      /* ignore */
    }
  })

  window.addEventListener('unhandledrejection', (event) => {
    try {
      pushConsole('rejection', serialize(event.reason))
    } catch {
      /* ignore */
    }
  })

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
            kind: 'fetch',
          })
        } catch {
          /* ignore */
        }
        return response
      },
      (error: unknown) => {
        try {
          pushNetwork({
            method,
            url,
            status: 0,
            duration: Math.round(performance.now() - started),
            failed: true,
            kind: 'fetch',
          })
        } catch {
          /* ignore */
        }
        throw error
      },
    )
  }

  const originalOpen = XMLHttpRequest.prototype.open
  const originalSend = XMLHttpRequest.prototype.send
  XMLHttpRequest.prototype.open = function (
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null,
  ) {
    ;(this as XMLHttpRequest & { __peekaboo?: { method: string; url: string } }).__peekaboo = {
      method: String(method || 'GET').toUpperCase(),
      url: redactUrl(String(url)),
    }
    return originalOpen.call(this, method, url, async ?? true, username, password)
  }
  XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
    const started = performance.now()
    const meta = (this as XMLHttpRequest & { __peekaboo?: { method: string; url: string } }).__peekaboo
    this.addEventListener('loadend', () => {
      try {
        pushNetwork({
          method: meta?.method || 'GET',
          url: meta?.url || '',
          status: this.status,
          duration: Math.round(performance.now() - started),
          failed: this.status === 0 || this.status >= 400,
          kind: 'xhr',
        })
      } catch {
        /* ignore */
      }
    })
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
  })
  window.addEventListener('hashchange', () => {
    try {
      pushNav(location.href)
    } catch {
      /* ignore */
    }
  })

  window.addEventListener('message', (event) => {
    if (event.source !== window) return
    const data = event.data as { source?: string; kind?: string } | null
    if (!data || data.source !== 'peekaboo' || data.kind !== 'request-sync') return
    emit('sync', state)
    flushDom()
  })

  document.addEventListener('peekaboo-clear', () => {
    state.console = []
    state.network = []
    state.nav = []
    emit('sync', state)
    flushDom()
  })

  const armDom = () => flushDom()
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', armDom, { once: true })
  } else {
    armDom()
  }
}

installPeekabooHook()
