import type { Template, TemplateField } from './types'

/** Substitution only. A template never runs code. */
export const PLACEHOLDERS = [
  'title',
  'severity',
  'url',
  'when',
  'browser',
  'viewport',
  'env',
  'envLabel',
  'steps',
  'expected',
  'actual',
  'console',
  'network',
  'attachments',
] as const

export const MAX_BODY = 20_000

export const DEFAULT_BODY = `# {{title}}

- **Severity:** {{severity}}
- **URL:** {{url}}
- **When:** {{when}}
- **Browser:** {{browser}}
- **Viewport:** {{viewport}}
{{env}}

## Steps to reproduce
{{steps}}

## Expected
{{expected}}

## Actual
{{actual}}

## Console
{{console}}

## Network
{{network}}

## Attachments
{{attachments}}

_Captured locally with Peekaboo. This report was not uploaded._
`

export const DEFAULT_TEMPLATE: Template = {
  id: 'default',
  name: 'Peekaboo default',
  body: DEFAULT_BODY,
  fields: [],
  builtin: true,
}

const TOKEN = /\{\{\s*([A-Za-z_][\w.]*)\s*\}\}/g

/**
 * Replaces `{{name}}` and `{{field.id}}`. One rule for unknown names:
 * a preview keeps them visible as `{{name}}`, an export drops them (empty string).
 */
export function renderTemplate(body: string, values: Record<string, string>, mode: 'preview' | 'export'): string {
  const out = body.replace(TOKEN, (whole, name: string) => {
    const value = values[name]
    if (value !== undefined) return value
    return mode === 'preview' ? whole : ''
  })
  // An empty placeholder on its own line must not leave a gap of blank lines.
  return out.replace(/\n{3,}/g, '\n\n')
}

/** Field ids start with a letter, then letters, digits or underscore, at most 32 characters. */
export function sanitizeFieldId(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^[^A-Za-z]+/, '')
    .replace(/_+$/g, '')
  return cleaned.slice(0, 32)
}

export function missingRequired(template: Template, values: Record<string, string>): TemplateField[] {
  return template.fields.filter((field) => field.required && !(values[field.id] ?? '').trim())
}

/** Builds the `field.<id>` placeholder values, using each field's default when nothing was typed. */
export function fieldValues(template: Template, values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const field of template.fields) out[`field.${field.id}`] = (values[field.id] ?? field.default ?? '').trim()
  return out
}

const FIELD_TYPES = ['text', 'select', 'number', 'url', 'date']

/** Checks one imported or loaded template. Returns a clean copy or null. Never trusts the input. */
export function parseTemplate(raw: unknown): Template | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  if (typeof item.name !== 'string' || !item.name.trim() || typeof item.body !== 'string') return null
  if (item.body.length > MAX_BODY) return null
  const fields: TemplateField[] = []
  const seen = new Set<string>()
  if (item.fields !== undefined && !Array.isArray(item.fields)) return null
  for (const entry of (item.fields as unknown[] | undefined) ?? []) {
    if (!entry || typeof entry !== 'object') return null
    const f = entry as Record<string, unknown>
    const id = typeof f.id === 'string' ? sanitizeFieldId(f.id) : ''
    if (!id || seen.has(id) || typeof f.label !== 'string' || !FIELD_TYPES.includes(String(f.type))) return null
    seen.add(id)
    fields.push({
      id,
      label: f.label.slice(0, 80),
      type: f.type as TemplateField['type'],
      required: f.required === true,
      options: Array.isArray(f.options) ? f.options.filter((o): o is string => typeof o === 'string').map((o) => o.slice(0, 80)).slice(0, 50) : undefined,
      placeholder: typeof f.placeholder === 'string' ? f.placeholder.slice(0, 120) : undefined,
      default: typeof f.default === 'string' ? f.default.slice(0, 200) : undefined,
    })
  }
  return {
    id: typeof item.id === 'string' && item.id ? item.id.slice(0, 64) : crypto.randomUUID(),
    name: item.name.trim().slice(0, 80),
    body: item.body,
    fields,
    urlPattern: typeof item.urlPattern === 'string' && item.urlPattern.trim() ? item.urlPattern.trim().slice(0, 200) : undefined,
  }
}
