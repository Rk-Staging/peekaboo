import { useEffect, useRef, useState } from 'preact/hooks'
import type { Shape } from '../shared/types'
import { PEN_COLOR, loadImage, normalizeBox, paintShapes } from '../lib/annotate'

export type Tool = 'pen' | 'arrow' | 'rect' | 'blur' | 'text'

type Props = {
  url: string
  shapes: Shape[]
  tool: Tool
  onChange: (shapes: Shape[]) => void
}

type Point = { x: number; y: number }

export function Annotator({ url, shapes, tool, onChange }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imageRef = useRef<HTMLImageElement | null>(null)
  const shapesRef = useRef(shapes)
  const draftRef = useRef<Shape | null>(null)
  const originRef = useRef<Point | null>(null)
  const [aspect, setAspect] = useState('16 / 10')
  const [editing, setEditing] = useState<Point | null>(null)
  const textGuard = useRef(false)
  shapesRef.current = shapes

  function paint() {
    const canvas = canvasRef.current
    const image = imageRef.current
    if (!canvas || !image) return
    const width = canvas.clientWidth
    if (!width) return
    const ratio = image.naturalHeight / Math.max(1, image.naturalWidth)
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const bitmapWidth = Math.max(1, Math.round(width * dpr))
    const bitmapHeight = Math.max(1, Math.round(width * ratio * dpr))
    if (canvas.width !== bitmapWidth || canvas.height !== bitmapHeight) {
      canvas.width = bitmapWidth
      canvas.height = bitmapHeight
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const drawn = draftRef.current ? [...shapesRef.current, draftRef.current] : shapesRef.current
    paintShapes(ctx, image, canvas.width, canvas.height, drawn)
  }

  useEffect(() => {
    let cancelled = false
    loadImage(url)
      .then((image) => {
        if (cancelled) return
        imageRef.current = image
        setAspect(`${image.naturalWidth} / ${image.naturalHeight}`)
        paint()
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [url])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const observer = new ResizeObserver(() => paint())
    observer.observe(canvas)
    paint()
    return () => observer.disconnect()
  }, [shapes, aspect])

  function locate(event: PointerEvent): Point {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: clamp((event.clientX - rect.left) / Math.max(1, rect.width)),
      y: clamp((event.clientY - rect.top) / Math.max(1, rect.height)),
    }
  }

  function onPointerDown(event: PointerEvent) {
    if (tool === 'text' || editing) return
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.setPointerCapture(event.pointerId)
    const start = locate(event)
    originRef.current = start
    if (tool === 'pen') draftRef.current = { type: 'pen', color: PEN_COLOR, size: 0.008, points: [start] }
    else if (tool === 'arrow') {
      draftRef.current = { type: 'arrow', color: PEN_COLOR, size: 0.007, x1: start.x, y1: start.y, x2: start.x, y2: start.y }
    } else if (tool === 'rect') {
      draftRef.current = { type: 'rect', color: '#6d4dff', size: 0.006, x: start.x, y: start.y, w: 0, h: 0 }
    } else {
      draftRef.current = { type: 'blur', x: start.x, y: start.y, w: 0, h: 0 }
    }
    paint()
  }

  function onPointerMove(event: PointerEvent) {
    const draft = draftRef.current
    const origin = originRef.current
    if (!draft || !origin) return
    const next = locate(event)
    if (draft.type === 'pen') {
      const last = draft.points[draft.points.length - 1]
      if (Math.hypot(next.x - last.x, next.y - last.y) < 0.004) return
      draft.points = [...draft.points, next]
    } else if (draft.type === 'arrow') {
      draftRef.current = { ...draft, x2: next.x, y2: next.y }
    } else if (draft.type === 'rect') {
      draftRef.current = { type: 'rect', color: draft.color, size: draft.size, ...normalizeBox(origin.x, origin.y, next.x, next.y) }
    } else if (draft.type === 'blur') {
      draftRef.current = { type: 'blur', ...normalizeBox(origin.x, origin.y, next.x, next.y) }
    }
    paint()
  }

  function onPointerUp(event: PointerEvent) {
    const here = locate(event)
    if (tool === 'text') {
      textGuard.current = false
      setEditing(here)
      return
    }
    const draft = draftRef.current
    draftRef.current = null
    originRef.current = null
    if (!draft) return
    const bigEnough =
      (draft.type === 'pen' && draft.points.length > 0) ||
      (draft.type === 'arrow' && Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > 0.01) ||
      ((draft.type === 'rect' || draft.type === 'blur') && draft.w > 0.01 && draft.h > 0.01)
    if (bigEnough) onChange([...shapesRef.current, draft])
    else paint()
  }

  function commitText(value: string) {
    if (textGuard.current) return
    textGuard.current = true
    const at = editing
    setEditing(null)
    const text = value.trim()
    if (!at || !text) return
    onChange([...shapesRef.current, { type: 'text', color: '#241b38', size: 0.05, x: at.x, y: at.y, text }])
  }

  return (
    <div className="relative mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-[repeating-conic-gradient(#f8f7fb_0%_25%,#fff_0%_50%)] bg-[length:16px_16px]">
      <canvas
        ref={canvasRef}
        data-testid="annotator"
        className="block w-full touch-none"
        style={{ aspectRatio: aspect }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          draftRef.current = null
          originRef.current = null
          paint()
        }}
      />
      {editing && (
        <input
          autoFocus
          aria-label="Annotation text"
          className="absolute z-10 w-36 rounded-lg border border-violet-400 bg-white px-2 py-1 text-sm font-semibold shadow"
          style={{ left: `${editing.x * 100}%`, top: `${editing.y * 100}%`, maxWidth: '70%' }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitText(event.currentTarget.value)
            if (event.key === 'Escape') {
              textGuard.current = true
              setEditing(null)
            }
          }}
          onBlur={(event) => commitText(event.currentTarget.value)}
        />
      )}
    </div>
  )
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value))
}
