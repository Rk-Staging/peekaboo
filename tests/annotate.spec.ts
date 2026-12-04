import { test, expect } from '@playwright/test'
import { buildSync } from 'esbuild'
import path from 'node:path'
import { commit, emptyHistory, redo, undo, MAX_HISTORY } from '../src/lib/history'
import { remapShapesForCrop, renumberMarkers, wrapText } from '../src/lib/annotate'
import type { Shape } from '../src/shared/types'

const marker = (n: number, x: number, y: number): Shape => ({ type: 'marker', n, color: '#e11d48', x, y })
const arrow = (x1: number, y1: number, x2: number, y2: number): Shape => ({ type: 'arrow', color: '#f00', size: 0.01, x1, y1, x2, y2 })

test.describe('annotation math', () => {
  test('markers are numbered by placement order among markers only', () => {
    const shapes = renumberMarkers([marker(0, 0.1, 0.1), arrow(0, 0, 1, 1), marker(0, 0.5, 0.5), marker(0, 0.9, 0.9)])
    expect(shapes.filter((s) => s.type === 'marker').map((s) => (s as { n: number }).n)).toEqual([1, 2, 3])
  })

  test('crop moves shapes onto the same pixels and drops those outside', () => {
    const crop = { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
    const out = remapShapesForCrop([marker(1, 0.2, 0.2), marker(2, 0.75, 0.75), arrow(0.1, 0.1, 0.2, 0.2), arrow(0.6, 0.6, 0.9, 0.9)], crop)
    expect(out).toHaveLength(2)
    const m = out[0] as Extract<Shape, { type: 'marker' }>
    expect(m).toMatchObject({ type: 'marker', n: 1, x: 0.5, y: 0.5 })
    const a = out[1] as Extract<Shape, { type: 'arrow' }>
    expect(a.x1).toBeCloseTo(0.2)
    expect(a.x2).toBeCloseTo(0.8)
    expect(a.size).toBeCloseTo(0.02)
  })

  test('crop keeps a box that is partly inside and drops one fully outside', () => {
    const crop = { x: 0.5, y: 0, w: 0.5, h: 1 }
    const part: Shape = { type: 'redact', color: '#111', x: 0.4, y: 0.2, w: 0.2, h: 0.2 }
    const gone: Shape = { type: 'blur', x: 0.0, y: 0.2, w: 0.2, h: 0.2 }
    const out = remapShapesForCrop([part, gone], crop)
    expect(out).toHaveLength(1)
    const kept = out[0] as Extract<Shape, { type: 'redact' }>
    expect(kept.x).toBeCloseTo(-0.2)
    expect(kept.w).toBeCloseTo(0.4)
  })

  test('undo then redo restores the exact shapes; a new mark clears redo', () => {
    const a = [marker(1, 0.1, 0.1)]
    const b = [...a, marker(2, 0.2, 0.2)]
    let state = commit(emptyHistory, [], a)
    state = commit(state.history, state.shapes, b)
    expect(state.shapes).toEqual(b)
    const back = undo(state.history, state.shapes)!
    expect(back.shapes).toEqual(a)
    const forward = redo(back.history, back.shapes)!
    expect(forward.shapes).toEqual(b)
    expect(redo(forward.history, forward.shapes)).toBeNull()
    const again = undo(forward.history, forward.shapes)!
    const fresh = commit(again.history, again.shapes, [...a, arrow(0, 0, 1, 1)])
    expect(fresh.history.future).toEqual([])
    expect(undo(emptyHistory, [])).toBeNull()
  })

  test('markers renumber after undo', () => {
    const first = commit(emptyHistory, [], [marker(0, 0.1, 0.1)])
    const second = commit(first.history, first.shapes, [...first.shapes, marker(0, 0.2, 0.2), marker(0, 0.3, 0.3)])
    expect(second.shapes.map((s) => (s as { n: number }).n)).toEqual([1, 2, 3])
    const back = undo(second.history, second.shapes)!
    expect(back.shapes.map((s) => (s as { n: number }).n)).toEqual([1])
  })

  test('history is capped', () => {
    let state = { history: emptyHistory, shapes: [] as Shape[] }
    for (let i = 0; i < MAX_HISTORY + 20; i += 1) state = commit(state.history, state.shapes, [...state.shapes, arrow(0, 0, 0.5, 0.5)])
    expect(state.history.past.length).toBe(MAX_HISTORY)
  })

  test('text wraps inside the width and cuts long words', () => {
    const measure = (text: string) => text.length * 10
    expect(wrapText(measure, 'aa bb cc dd', 50)).toEqual(['aa bb', 'cc dd'])
    expect(wrapText(measure, 'abcdefghij', 50)).toEqual(['abcde', 'fghij'])
  })
})

test.describe('annotation drawing', () => {
  const bundle = buildSync({
    entryPoints: [path.resolve('src/lib/annotate.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
  }).outputFiles[0].text

  test('redact is solid, marker draws a numbered disc, textbox draws its text', async ({ page }) => {
    await page.setContent('<canvas id="c" width="400" height="200"></canvas>')
    const result = await page.evaluate(async (code) => {
      const mod = await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
      const canvas = document.getElementById('c') as HTMLCanvasElement
      const ctx = canvas.getContext('2d')!
      const source = document.createElement('canvas')
      source.width = 400
      source.height = 200
      const sctx = source.getContext('2d')!
      sctx.fillStyle = '#ffffff'
      sctx.fillRect(0, 0, 400, 200)
      mod.paintShapes(ctx, source, 400, 200, [
        { type: 'redact', color: '#111111', x: 0.05, y: 0.1, w: 0.3, h: 0.3 },
        { type: 'marker', n: 7, color: '#e11d48', x: 0.7, y: 0.25 },
        { type: 'textbox', color: '#000000', size: 0.04, x: 0.1, y: 0.6, w: 0.5, h: 0.3, text: 'Total is wrong' },
      ])
      const px = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data)
      const count = (x: number, y: number, w: number, h: number, test: (p: number[]) => boolean) => {
        const d = ctx.getImageData(x, y, w, h).data
        let n = 0
        for (let i = 0; i < d.length; i += 4) if (test([d[i], d[i + 1], d[i + 2]])) n += 1
        return n
      }
      const radius = Math.max(11, 400 * 0.022)
      return {
        redact: px(80, 40),
        outside: px(300, 150),
        discEdge: px(280 - Math.round(radius * 0.8), 50),
        digitPixels: count(280 - 8, 50 - 8, 16, 16, (p) => p[0] > 240 && p[1] > 240 && p[2] > 240),
        textPixels: count(40, 125, 200, 40, (p) => p[0] < 100 && p[1] < 100 && p[2] < 100),
      }
    }, bundle)
    expect(result.redact[0]).toBeLessThan(40)
    expect(result.redact[1]).toBeLessThan(40)
    expect(result.outside).toEqual([255, 255, 255, 255])
    expect(result.discEdge[0]).toBeGreaterThan(180)
    expect(result.discEdge[1]).toBeLessThan(80)
    expect(result.digitPixels).toBeGreaterThan(5)
    expect(result.textPixels).toBeGreaterThan(30)
  })
})
