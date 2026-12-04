import { BANNER_KEY, matchBanner, parseBanners } from '../lib/banner'
import { capKeys, cookieNames } from '../lib/env-extra'
import type { BannerRule, ConsoleEntry, EnvironmentInfo, HookState, NetworkEntry, PageMetrics, Snapshot, Step } from '../shared/types'
import { browserName, navLabel, platformName } from '../shared/format'

const INSTALLED = '__peekabooContentInstalled__'

function boot(): void {
  const marker = globalThis as typeof globalThis & { [INSTALLED]?: boolean }
  if (marker[INSTALLED]) return
  marker[INSTALLED] = true

  let steps: Step[] = []
  // Opt-in activity buffer: only raises the step cap. Console and network are already capped in the hook.
  let bufferOn = false
  let banners: BannerRule[] = []
  const memory: HookState = { console: [], network: [], nav: [] }
  let notifyTimer = 0

  function notify(): void {
    if (notifyTimer) return
    notifyTimer = window.setTimeout(() => {
      notifyTimer = 0
      chrome.runtime.sendMessage({ type: 'peekaboo:updated' }).catch(() => undefined)
    }, 160)
  }

  function addStep(text: string): void {
    const cleaned = text.replace(/\s+/g, ' ').trim()
    if (!cleaned) return
    const last = steps[steps.length - 1]
    // Frameworks often fire change twice for one edit: an identical "Entered" step right after itself is dropped.
    if (last && last.text === cleaned && Date.now() - last.at < 2000) return
    // One form fill: the same field entered again (even with other fields between) keeps only its latest step.
    // A click or navigation ends the run, so a later fill stays as its own step.
    if (cleaned.startsWith('Entered ')) {
      let start = steps.length
      while (start > 0 && steps[start - 1].text.startsWith('Entered ')) start -= 1
      steps = steps.filter((step, index) => index < start || step.text !== cleaned.slice(0, 180))
    }
    steps.push({ id: `${Date.now()}-${steps.length}`, text: cleaned.slice(0, 180), at: Date.now() })
    const max = bufferOn ? 100 : 60
    if (steps.length > max) {
      const first = steps[0]
      steps = [first, ...steps.slice(-(max - 1))]
    }
    notify()
  }

  function cap<T>(items: T[]): T[] {
    return items.length > 200 ? items.slice(-200) : items
  }

  function readDom(): HookState | null {
    const node = document.getElementById('peekaboo-buffer')
    if (!node?.textContent) return null
    try {
      const parsed = JSON.parse(node.textContent) as HookState
      if (!parsed || !Array.isArray(parsed.console) || !Array.isArray(parsed.network)) return null
      return {
        v: typeof parsed.v === 'number' ? parsed.v : undefined,
        console: parsed.console,
        network: parsed.network,
        nav: Array.isArray(parsed.nav) ? parsed.nav : [],
      }
    } catch {
      return null
    }
  }

  function prefer<T>(primary: T[], fallback: T[] | undefined): T[] {
    if (!fallback) return primary
    return fallback.length > primary.length ? fallback : primary
  }

  const seenNav = new Set<string>()
  function takeNav(rows: { url: string; at: number }[]): void {
    for (const row of rows) {
      const key = `${row.at}:${row.url}`
      if (seenNav.has(key)) continue
      seenNav.add(key)
      // A redirect while the page loads, or right after "Opened", is the same page, not a new step.
      const last = steps[steps.length - 1]
      if (row.at - performance.timeOrigin < 3000 || (last?.text.startsWith('Opened ') && row.at - last.at < 3000)) continue
      addStep(navLabel(row.url))
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return
    const data = event.data as { source?: string; kind?: string; payload?: unknown } | null
    if (!data || data.source !== 'peekaboo') return
    if (data.kind === 'console') {
      memory.console = cap([...memory.console, data.payload as ConsoleEntry])
      notify()
    } else if (data.kind === 'network') {
      memory.network = cap([...memory.network, data.payload as NetworkEntry])
      notify()
    } else if (data.kind === 'nav') {
      memory.nav = cap([...memory.nav, data.payload as { url: string; at: number }])
      takeNav([data.payload as { url: string; at: number }])
    } else if (data.kind === 'sync') {
      const payload = data.payload as HookState
      memory.console = payload.console ?? []
      memory.network = payload.network ?? []
      memory.nav = payload.nav ?? []
      takeNav(memory.nav)
      notify()
    }
  })

  window.postMessage({ source: 'peekaboo', kind: 'request-sync' }, '*')

  function environment(): EnvironmentInfo {
    const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
    const platform = uaData?.platform || navigator.platform || ''
    return {
      userAgent: navigator.userAgent,
      browser: browserName(navigator.userAgent),
      platform: platformName(navigator.userAgent, platform),
      language: navigator.language,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      screen: { width: screen.width, height: screen.height },
      devicePixelRatio: window.devicePixelRatio || 1,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      url: location.href,
      title: document.title,
      zoom: Math.round((window.visualViewport?.scale ?? 1) * 100) / 100,
      locale: (navigator.languages?.length ? navigator.languages : [navigator.language]).join(', '),
      colorScheme: window.matchMedia ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : 'unknown',
      ...storageKeys(),
      ...(bannerRule ? { environmentLabel: { name: bannerRule.name, color: bannerRule.color } } : {}),
    }
  }

  // Names only. Never read a value (no getItem, no cookie values). A page that blocks storage throws.
  function storageKeys(): Pick<EnvironmentInfo, 'cookieKeys' | 'localStorageKeys' | 'sessionStorageKeys' | 'storageKeysUnavailable'> {
    try {
      return {
        cookieKeys: cookieNames(document.cookie),
        localStorageKeys: capKeys(Object.keys(window.localStorage)),
        sessionStorageKeys: capKeys(Object.keys(window.sessionStorage)),
      }
    } catch {
      return { storageKeysUnavailable: true }
    }
  }

  function buildSnapshot(): Snapshot {
    applyBanner()
    const dom = readDom()
    if (dom) takeNav(dom.nav)
    return {
      url: location.href,
      title: document.title,
      steps,
      console: prefer(memory.console, dom?.console),
      network: prefer(memory.network, dom?.network),
      environment: environment(),
      // a buffer without a version was written by the first hook, which cannot be replaced
      hookStale: dom ? dom.v == null : false,
    }
  }

  function tidy(value: string): string {
    return value.replace(/\s+/g, ' ').trim().slice(0, 80)
  }

  function labelFor(element: Element): string {
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement
    ) {
      const labels = element.labels
      if (labels && labels.length > 0) {
        const text = tidy(labels[0].innerText || labels[0].textContent || '')
        if (text) return text
      }
    }
    const aria = element.getAttribute('aria-label')
    if (aria) return tidy(aria)
    if (element.id) {
      const explicit = document.querySelector(`label[for="${CSS.escape(element.id)}"]`)
      const text = tidy(explicit?.textContent || '')
      if (text) return text
    }
    const own = tidy((element as HTMLElement).innerText || element.textContent || '')
    if (own) return own
    const labelledBy = element.getAttribute('aria-labelledby')
    if (labelledBy) {
      const text = tidy(labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' '))
      if (text) return text
    }
    const placeholder = element.getAttribute('placeholder')
    if (placeholder) return tidy(placeholder)
    const name = element.getAttribute('name')
    if (name) return tidy(name)
    const title = element.getAttribute('title')
    if (title) return tidy(title)
    if (element.id) return element.id
    return cssHint(element)
  }

  /** A short CSS-like description for a field with no label at all, for example `input[type=search].q-box`. */
  function cssHint(element: Element): string {
    const tag = element.tagName.toLowerCase()
    const type = element instanceof HTMLInputElement && element.type !== 'text' ? `[type=${element.type}]` : ''
    const className = [...element.classList].find((name) => !/^(ng-|is-|has-)/.test(name))
    return `${tag}${type}${className ? `.${className}` : ''}`.slice(0, 60)
  }

  const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/

  /**
   * Fields whose value identifies a person: email, user name / login, phone. Their value is not recorded,
   * the same way passwords are not. Also any typed value that looks like an email address.
   */
  function personalKind(element: HTMLElement, value: string): string | null {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return null
    const type = element instanceof HTMLInputElement ? element.type.toLowerCase() : ''
    const autocomplete = (element.getAttribute('autocomplete') || '').toLowerCase()
    const hint = `${element.name} ${element.id} ${element.getAttribute('aria-label') || ''} ${element.getAttribute('placeholder') || ''} ${labelFor(element)}`.toLowerCase()
    if (type === 'email' || /email/.test(autocomplete) || /e-?mail/.test(hint) || EMAIL.test(value)) return 'an email'
    if (type === 'tel' || /^tel/.test(autocomplete) || /phone|mobile/.test(hint)) return 'a phone number'
    if (/username|nickname/.test(autocomplete) || /user|login|account/.test(hint)) return 'a user name'
    return null
  }

  function isSecret(element: HTMLElement): boolean {
    if (!(element instanceof HTMLInputElement)) return false
    const type = element.type.toLowerCase()
    if (type === 'password' || type === 'hidden') return true
    const autocomplete = (element.autocomplete || '').toLowerCase()
    if (/password|cc-number|cc-csc|cc-exp/.test(autocomplete)) return true
    const hint = `${element.name} ${element.id} ${element.getAttribute('aria-label') || ''}`.toLowerCase()
    return /password|passwd|secret|cvc|cvv|cardnumber|card-number/.test(hint)
  }

  function onClick(event: MouseEvent): void {
    const target = event.target
    if (!(target instanceof Element)) return
    const element = target.closest('button, a, [role="button"], summary')
    if (!(element instanceof HTMLElement)) return
    if (element.id === 'peekaboo-buffer') return
    addStep(`Clicked "${labelFor(element)}"`)
  }

  function onChange(event: Event): void {
    const element = event.target
    if (!(element instanceof HTMLElement)) return
    const label = labelFor(element)
    if (isSecret(element)) {
      addStep(`Entered a password in "${label}"`)
      return
    }
    if (element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio')) {
      addStep(`${element.checked ? 'Checked' : 'Unchecked'} "${label}"`)
      return
    }
    if (element instanceof HTMLSelectElement) {
      const selected = element.selectedOptions[0]?.text || element.value
      if (selected) addStep(`Selected "${tidy(selected)}" in "${label}"`)
      return
    }
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const value = tidy(element.value)
      if (!value) return
      const personal = personalKind(element, element.value)
      if (personal) {
        addStep(`Entered ${personal} in "${label}"`)
        return
      }
      addStep(`Entered "${value}" in "${label}"`)
    }
  }

  // ---- environment banner (isolated world, shadow DOM so page CSS cannot restyle it) ----
  const BANNER_ID = 'peekaboo-env-banner'
  let bannerRule: BannerRule | null = null

  function readableText(color: string): string {
    const n = parseInt(color.slice(1), 16)
    const luminance = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
    return luminance > 0.62 ? '#1b1230' : '#ffffff'
  }

  function applyBanner(): void {
    bannerRule = matchBanner(banners, location.href)
    const existing = document.getElementById(BANNER_ID)
    if (!bannerRule) {
      existing?.remove()
      return
    }
    const text = `${bannerRule.name} - ${location.host}`
    const host = existing ?? document.createElement('div')
    if (!existing) {
      host.id = BANNER_ID
      host.style.cssText = 'all:initial;position:fixed;top:0;left:0;right:0;z-index:2147483646;pointer-events:none;'
      host.attachShadow({ mode: 'open' })
      document.documentElement.appendChild(host)
    }
    const root = host.shadowRoot as ShadowRoot
    const signature = `${text}|${bannerRule.color}`
    if (host.dataset.sig === signature) return
    host.dataset.sig = signature
    root.textContent = ''
    const bar = document.createElement('div')
    bar.textContent = text
    bar.setAttribute('style', `background:${bannerRule.color};color:${readableText(bannerRule.color)};font:700 12px/22px system-ui,sans-serif;text-align:center;height:22px;letter-spacing:.04em;text-transform:uppercase;box-shadow:0 1px 4px rgba(0,0,0,.3)`)
    root.appendChild(bar)
  }

  chrome.storage.local.get([BANNER_KEY, 'settings']).then((stored) => {
    banners = parseBanners(stored[BANNER_KEY])
    bufferOn = (stored.settings as { bufferOn?: boolean } | undefined)?.bufferOn === true
    applyBanner()
  }).catch(() => undefined)
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return
    if (changes[BANNER_KEY]) {
      banners = parseBanners(changes[BANNER_KEY].newValue)
      applyBanner()
    }
    if (changes.settings) bufferOn = (changes.settings.newValue as { bufferOn?: boolean } | undefined)?.bufferOn === true
  })

  document.addEventListener('click', onClick, true)
  document.addEventListener('change', onChange, true)

  const opened = () => addStep(`Opened "${document.title || location.pathname || location.href}"`)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', opened, { once: true })
  else opened()

  let savedScroll: { x: number; y: number; behavior: string } | null = null

  function freezeFixed(): void {
    if (!document.body) return
    const viewportHeight = window.innerHeight
    const viewportWidth = window.innerWidth
    for (const node of document.body.querySelectorAll<HTMLElement>('*')) {
      const position = getComputedStyle(node).position
      if (position !== 'fixed' && position !== 'sticky') continue
      const rect = node.getBoundingClientRect()
      if (rect.width > viewportWidth * 0.9 && rect.height > viewportHeight * 0.6) continue
      node.dataset.peekabooFreeze = '1'
    }
    if (!document.getElementById('peekaboo-freeze-style')) {
      const style = document.createElement('style')
      style.id = 'peekaboo-freeze-style'
      style.textContent = '[data-peekaboo-freeze="1"]{visibility:hidden !important}'
      document.documentElement.appendChild(style)
    }
  }

  function unfreeze(): void {
    document.querySelectorAll<HTMLElement>('[data-peekaboo-freeze]').forEach((node) => {
      delete node.dataset.peekabooFreeze
    })
    document.getElementById('peekaboo-freeze-style')?.remove()
  }

  function metrics(): PageMetrics {
    const root = document.documentElement
    return {
      scrollWidth: root.scrollWidth,
      scrollHeight: Math.max(root.scrollHeight, document.body?.scrollHeight || 0),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1,
    }
  }

  function clearAll(): void {
    steps = []
    memory.console = []
    memory.network = []
    memory.nav = []
    seenNav.clear()
    document.dispatchEvent(new CustomEvent('peekaboo-clear'))
    const node = document.getElementById('peekaboo-buffer')
    if (node) node.textContent = '{"console":[],"network":[],"nav":[]}'
    notify()
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const msg = message as { type?: string; y?: number; hideFixed?: boolean; ms?: number }
    if (!msg.type?.startsWith('peekaboo:')) return undefined
    if (msg.type === 'peekaboo:get-snapshot') {
      sendResponse(buildSnapshot())
      return true
    }
    if (msg.type === 'peekaboo:get-window') {
      // Only the events of the last ms milliseconds. The page's own lists are not changed.
      const since = Date.now() - Math.max(1000, Math.min(msg.ms ?? 30_000, 120_000))
      const snap = buildSnapshot()
      sendResponse({
        steps: snap.steps.filter((row) => row.at >= since),
        console: snap.console.filter((row) => row.at >= since),
        network: snap.network.filter((row) => row.at >= since),
      })
      return true
    }
    if (msg.type === 'peekaboo:clear') {
      clearAll()
      sendResponse({ ok: true })
      return true
    }
    if (msg.type === 'peekaboo:metrics') {
      sendResponse(metrics())
      return true
    }
    if (msg.type === 'peekaboo:scroll') {
      if (!savedScroll) {
        savedScroll = {
          x: window.scrollX,
          y: window.scrollY,
          behavior: document.documentElement.style.scrollBehavior,
        }
        document.documentElement.style.scrollBehavior = 'auto'
      }
      if (msg.hideFixed) freezeFixed()
      else unfreeze()
      window.scrollTo(0, msg.y ?? 0)
      window.setTimeout(() => sendResponse({ ok: true }), 80)
      return true
    }
    if (msg.type === 'peekaboo:restore-scroll') {
      unfreeze()
      if (savedScroll) {
        window.scrollTo(savedScroll.x, savedScroll.y)
        document.documentElement.style.scrollBehavior = savedScroll.behavior
        savedScroll = null
      }
      sendResponse({ ok: true })
      return true
    }
    return undefined
  })
}

boot()
