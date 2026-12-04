import { DEFAULT_TEMPLATE, MAX_BODY, parseTemplate } from '../shared/template'
import type { Template } from '../shared/types'
import { matchPattern } from './banner'
import { TEMPLATES_KEY, loadLocal, saveSynced } from './settings'

/** What is stored under `peekaboo.templates`. The built-in default is never stored. */
export type TemplateStore = { v: 1; defaultId: string; items: Template[] }

export const EMPTY_STORE: TemplateStore = { v: 1, defaultId: DEFAULT_TEMPLATE.id, items: [] }

const MAX_TEMPLATES = 30

export function parseStore(raw: unknown): TemplateStore {
  if (!raw || typeof raw !== 'object') return EMPTY_STORE
  const value = raw as Partial<TemplateStore>
  const items = (Array.isArray(value.items) ? value.items : [])
    .map(parseTemplate)
    .filter((item): item is Template => !!item && item.id !== DEFAULT_TEMPLATE.id)
    .slice(0, MAX_TEMPLATES)
  const defaultId = typeof value.defaultId === 'string' && items.some((item) => item.id === value.defaultId) ? value.defaultId : DEFAULT_TEMPLATE.id
  return { v: 1, defaultId, items }
}

export async function loadStore(): Promise<TemplateStore> {
  return parseStore(await loadLocal<unknown>(TEMPLATES_KEY, null))
}

export function saveStore(store: TemplateStore): Promise<void> {
  return saveSynced(TEMPLATES_KEY, parseStore(store))
}

/** The built-in default first, then the user's presets. */
export function allTemplates(store: TemplateStore): Template[] {
  return [DEFAULT_TEMPLATE, ...store.items]
}

/** A preset whose URL pattern matches wins; otherwise the user's default; otherwise the built-in one. */
export function templateForUrl(store: TemplateStore, url: string): Template {
  const byUrl = store.items.find((item) => item.urlPattern && matchPattern(item.urlPattern, url))
  if (byUrl) return byUrl
  return allTemplates(store).find((item) => item.id === store.defaultId) ?? DEFAULT_TEMPLATE
}

export function exportTemplatesJson(store: TemplateStore): string {
  return JSON.stringify({ peekaboo: 'templates', v: 1, templates: store.items }, null, 2)
}

/**
 * Reads an exported file. Returns the merged store, or an error and no change.
 * A name that already exists gets " (imported)"; the built-in default is never replaced.
 */
export function importTemplatesJson(text: string, store: TemplateStore): { store: TemplateStore; added: number } | { error: string } {
  if (text.length > MAX_BODY * MAX_TEMPLATES) return { error: 'That file is too large to be a Peekaboo template export.' }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { error: 'That is not valid JSON.' }
  }
  const list = (data as { peekaboo?: unknown; templates?: unknown } | null)?.templates
  if ((data as { peekaboo?: unknown } | null)?.peekaboo !== 'templates' || !Array.isArray(list)) {
    return { error: 'That file is not a Peekaboo template export.' }
  }
  const parsed = list.map(parseTemplate)
  if (!parsed.length || parsed.some((item) => !item)) return { error: 'Some templates in the file are invalid. Nothing was imported.' }
  const items = [...store.items]
  const names = new Set([DEFAULT_TEMPLATE.name, ...items.map((item) => item.name)])
  let added = 0
  for (const template of parsed as Template[]) {
    let name = template.name
    while (names.has(name)) name = `${name} (imported)`
    names.add(name)
    items.push({ ...template, id: crypto.randomUUID(), name })
    added += 1
  }
  if (items.length > MAX_TEMPLATES) return { error: `At most ${MAX_TEMPLATES} templates fit.` }
  return { store: { ...store, items }, added }
}
