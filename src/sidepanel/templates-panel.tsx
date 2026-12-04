import { useState } from 'preact/hooks'
import { exportTemplatesJson, importTemplatesJson, allTemplates, type TemplateStore } from '../lib/templates'
import { DEFAULT_BODY, MAX_BODY, PLACEHOLDERS, renderTemplate, sanitizeFieldId } from '../shared/template'
import { templateValues } from '../shared/markdown'
import type { FieldType, ReportInput, Template, TemplateField } from '../shared/types'

type Props = {
  store: TemplateStore
  onChange: (store: TemplateStore) => void
  /** The current draft, used for the live preview. */
  preview: ReportInput
}

const TYPES: FieldType[] = ['text', 'select', 'number', 'url', 'date']

const input = 'w-full rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold'
const small = 'rounded-xl bg-slate-100 px-2 py-1 text-[11px] font-extrabold text-slate-700 disabled:opacity-40'

export function TemplatesPanel({ store, onChange, preview }: Props) {
  const all = allTemplates(store)
  const [selectedId, setSelectedId] = useState(store.defaultId)
  const [error, setError] = useState('')
  const selected = all.find((item) => item.id === selectedId) ?? all[0]
  const editable = !selected.builtin

  function update(patch: Partial<Template>) {
    onChange({ ...store, items: store.items.map((item) => (item.id === selected.id ? { ...item, ...patch } : item)) })
  }

  function create(from: Template, name: string) {
    const copy: Template = { ...from, id: crypto.randomUUID(), name, builtin: undefined, fields: from.fields.map((f) => ({ ...f })) }
    onChange({ ...store, items: [...store.items, copy] })
    setSelectedId(copy.id)
  }

  function updateField(index: number, patch: Partial<TemplateField>) {
    update({ fields: selected.fields.map((field, i) => (i === index ? { ...field, ...patch } : field)) })
  }

  function addField() {
    let n = selected.fields.length + 1
    while (selected.fields.some((f) => f.id === `field${n}`)) n += 1
    const field: TemplateField = { id: `field${n}`, label: `Field ${n}`, type: 'text', required: false }
    update({ fields: [...selected.fields, field], body: `${selected.body.trimEnd()}\n- **${field.label}:** {{field.${field.id}}}\n` })
  }

  function move(index: number, by: -1 | 1) {
    const fields = [...selected.fields]
    const to = index + by
    if (to < 0 || to >= fields.length) return
    ;[fields[index], fields[to]] = [fields[to], fields[index]]
    update({ fields })
  }

  function download() {
    const blob = new Blob([exportTemplatesJson(store)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'peekaboo-templates.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function upload(file: File | undefined) {
    if (!file) return
    const result = importTemplatesJson(await file.text(), store)
    if ('error' in result) {
      setError(result.error)
      return
    }
    setError('')
    onChange(result.store)
  }

  const previewText = renderTemplate(selected.body, { ...templateValues({ ...preview, template: selected }) }, 'preview')

  return (
    <section className="mt-4" data-testid="templates-panel">
      <h3 className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Report templates</h3>
      <ul className="mt-2 space-y-1" data-testid="tpl-list">
        {all.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={`w-full rounded-xl border px-2 py-1.5 text-left text-xs font-extrabold ${item.id === selected.id ? 'border-violet-500 bg-violet-50 text-violet-800' : 'border-slate-200 text-slate-600'}`}
              onClick={() => setSelectedId(item.id)}
            >
              {item.name}
              {item.id === store.defaultId ? ' (default)' : ''}
              {item.builtin ? ' - built in' : ''}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" data-testid="tpl-new" className={small} onClick={() => create({ id: '', name: '', body: DEFAULT_BODY, fields: [] }, 'New template')}>
          New
        </button>
        <button type="button" data-testid="tpl-duplicate" className={small} onClick={() => create(selected, `${selected.name} copy`)}>
          Duplicate
        </button>
        <button type="button" data-testid="tpl-default" className={small} onClick={() => onChange({ ...store, defaultId: selected.id })}>
          Set default
        </button>
        <button
          type="button"
          data-testid="tpl-delete"
          className={small}
          disabled={!editable}
          onClick={() => {
            onChange({ ...store, defaultId: store.defaultId === selected.id ? 'default' : store.defaultId, items: store.items.filter((item) => item.id !== selected.id) })
            setSelectedId('default')
          }}
        >
          Delete
        </button>
        <button type="button" data-testid="tpl-export" className={small} onClick={download} disabled={!store.items.length}>
          Export JSON
        </button>
        <label className={`${small} cursor-pointer`}>
          Import JSON
          <input type="file" accept="application/json,.json" data-testid="tpl-import" className="sr-only" onChange={(event) => void upload(event.currentTarget.files?.[0]).then(() => { event.currentTarget.value = '' })} />
        </label>
      </div>
      {error && (
        <p role="alert" data-testid="tpl-error" className="mt-2 text-xs font-bold text-rose-600">
          {error}
        </p>
      )}

      {editable ? (
        <div className="mt-3 space-y-2">
          <input className={input} data-testid="tpl-name" aria-label="Template name" value={selected.name} maxLength={80} onInput={(event) => update({ name: event.currentTarget.value })} />
          <input
            className={input}
            data-testid="tpl-url"
            aria-label="Use when the page URL matches"
            placeholder="Use when the URL matches, e.g. *.shop.com/admin*"
            value={selected.urlPattern ?? ''}
            maxLength={200}
            onInput={(event) => update({ urlPattern: event.currentTarget.value || undefined })}
          />
          <div className="flex flex-wrap gap-1">
            {PLACEHOLDERS.map((name) => (
              <button key={name} type="button" className={small} onClick={() => update({ body: `${selected.body}{{${name}}}` })}>
                {`{{${name}}}`}
              </button>
            ))}
          </div>
          <textarea
            className={`${input} h-40 font-mono`}
            data-testid="tpl-body"
            aria-label="Template body"
            maxLength={MAX_BODY}
            value={selected.body}
            onInput={(event) => update({ body: event.currentTarget.value })}
          />
          <p className="text-[11px] font-semibold text-slate-500">Placeholders are only replaced with text. A template never runs code.</p>

          <h4 className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Custom fields</h4>
          {selected.fields.map((field, index) => (
            <div key={index} className="space-y-1 rounded-xl border border-slate-200 p-2" data-testid="tpl-field">
              <div className="grid grid-cols-2 gap-1">
                <input className={input} aria-label="Field id" data-testid="tpl-field-id" value={field.id} onChange={(event) => updateField(index, { id: sanitizeFieldId(event.currentTarget.value) || field.id })} />
                <input className={input} aria-label="Field label" data-testid="tpl-field-label" value={field.label} onInput={(event) => updateField(index, { label: event.currentTarget.value })} />
              </div>
              <div className="grid grid-cols-2 gap-1">
                <select className={input} aria-label="Field type" data-testid="tpl-field-type" value={field.type} onChange={(event) => updateField(index, { type: event.currentTarget.value as FieldType })}>
                  {TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1 text-xs font-bold text-slate-600">
                  <input type="checkbox" data-testid="tpl-field-required" checked={field.required} onChange={(event) => updateField(index, { required: event.currentTarget.checked })} />
                  Required
                </label>
              </div>
              {field.type === 'select' && (
                <input
                  className={input}
                  aria-label="Options, comma separated"
                  data-testid="tpl-field-options"
                  placeholder="Options, comma separated"
                  defaultValue={(field.options ?? []).join(', ')}
                  onChange={(event) => updateField(index, { options: event.currentTarget.value.split(',').map((o) => o.trim()).filter(Boolean) })}
                />
              )}
              <div className="grid grid-cols-2 gap-1">
                <input className={input} aria-label="Placeholder text" placeholder="Placeholder" value={field.placeholder ?? ''} onInput={(event) => updateField(index, { placeholder: event.currentTarget.value || undefined })} />
                <input className={input} aria-label="Default value" placeholder="Default" value={field.default ?? ''} onInput={(event) => updateField(index, { default: event.currentTarget.value || undefined })} />
              </div>
              <div className="flex gap-1.5">
                <button type="button" className={small} onClick={() => move(index, -1)} aria-label="Move field up">
                  Up
                </button>
                <button type="button" className={small} onClick={() => move(index, 1)} aria-label="Move field down">
                  Down
                </button>
                <button type="button" className={small} onClick={() => update({ fields: selected.fields.filter((_, i) => i !== index) })}>
                  Remove field
                </button>
              </div>
            </div>
          ))}
          <button type="button" data-testid="tpl-add-field" className={small} onClick={addField}>
            Add field
          </button>
        </div>
      ) : (
        <p className="mt-3 text-[11px] font-semibold text-slate-500">The built-in template cannot be edited or deleted. Duplicate it to make your own.</p>
      )}

      <h4 className="mt-3 text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Preview with the current draft</h4>
      <pre data-testid="tpl-preview" className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-2 text-[11px]">
        {previewText}
      </pre>
    </section>
  )
}
