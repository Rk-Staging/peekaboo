import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Shape } from '../shared/types'
import { MARKER_COLOR, PEN_COLOR, REDACT_COLOR, loadImage, normalizeBox, paintShapes, type CropRect } from '../lib/annotate'

export type Tool = 'pen' | 'arrow' | 'rect' | 'blur' | 'redact' | 'marker' | 'text' | 'textbox' | 'crop'

type Props = {
  url: string
  shapes: Shape[]
  tool: Tool
  onChange: (shapes: Shape[]) => void
  onCrop: (crop: CropRect) => void
}

type Point = { x: number; y: number }
type Box = { x: number; y: number; w: number; h: number }

export function Annotator({ url, shapes, tool, onChange, onCrop }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imageRef = useRef<HTMLImageElement | null>(null)
  const shapesRef = useRef(shapes)
  const draftRef = useRef<Shape | null>(null)
  const cropRef = useRef<Box | null>(null)
  const originRef = useRef<Point | null>(null)
  const [aspect, setAspect] = useState('16 / 10')
  const [editing, setEditing] = useState<Point | null>(null)
  const [boxEditing, setBoxEditing] = useState<Box | null>(null)
  const [crop, setCrop] = useState<Box | null>(null)
  const textGuard = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  shapesRef.current = shapes

  // The autofocus attribute does nothing for an element added after page load, so focus by hand.
  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [editing])
  useEffect(() => {
    if (!boxEditing) return
    areaRef.current?.focus()
    // The pointer's own mouseup/click can land after the effect; focus once more on the next frame.
    const frame = requestAnimationFrame(() => areaRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [boxEditing])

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
    const box = cropRef.current
    if (box && box.w > 0 && box.h > 0) {
      // Dim everything outside the crop and outline what stays.
      const x = box.x * canvas.width
      const y = box.y * canvas.height
      const w = box.w * canvas.width
      const h = box.h * canvas.height
      ctx.save()
      ctx.fillStyle = 'rgba(15,10,30,0.55)'
      ctx.beginPath()
      ctx.rect(0, 0, canvas.width, canvas.height)
      ctx.rect(x, y, w, h)
      ctx.fill('evenodd')
      ctx.strokeStyle = '#ffffff'
      ctx.setLineDash([8, 6])
      ctx.lineWidth = 2
      ctx.strokeRect(x, y, w, h)
      ctx.restore()
    }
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

  // Leaving the crop tool, or switching image, drops an unconfirmed crop.
  useEffect(() => {
    cropRef.current = null
    setCrop(null)
    paint()
  }, [tool, url])

  // Layout effect: the key listener is in place before the check button is painted, so an
  // Enter pressed right after the crop appears is never lost (seen on slow CI).
  useLayoutEffect(() => {
    if (!crop) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return
      // Enter on a focused toolbar button would also "click" it; take the key for the crop instead.
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Enter') confirmCrop(crop)
      else cancelCrop()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [crop])

  // The latest onCrop, so a key handler made in an earlier render never calls a stale one.
  const onCropRef = useRef(onCrop)
  onCropRef.current = onCrop

  function confirmCrop(fallback?: Box | null) {
    const box = cropRef.current ?? fallback ?? null
    cropRef.current = null
    setCrop(null)
    if (box && box.w > 0.02 && box.h > 0.02) onCropRef.current(box)
    else paint()
  }

  function cancelCrop() {
    cropRef.current = null
    setCrop(null)
    paint()
  }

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
    if (tool === 'text' || editing || boxEditing) return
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
    } else if (tool === 'redact') {
      draftRef.current = { type: 'redact', color: REDACT_COLOR, x: start.x, y: start.y, w: 0, h: 0 }
    } else if (tool === 'textbox') {
      draftRef.current = { type: 'rect', color: '#6d4dff', size: 0.004, x: start.x, y: start.y, w: 0, h: 0 }
    } else if (tool === 'crop') {
      cropRef.current = { x: start.x, y: start.y, w: 0, h: 0 }
      setCrop(null)
    } else if (tool === 'blur') {
      draftRef.current = { type: 'blur', x: start.x, y: start.y, w: 0, h: 0 }
    }
    paint()
  }

  function onPointerMove(event: PointerEvent) {
    const origin = originRef.current
    if (!origin) return
    const next = locate(event)
    if (tool === 'crop') {
      cropRef.current = normalizeBox(origin.x, origin.y, next.x, next.y)
      paint()
      return
    }
    const draft = draftRef.current
    if (!draft) return
    if (draft.type === 'pen') {
      const last = draft.points[draft.points.length - 1]
      if (Math.hypot(next.x - last.x, next.y - last.y) < 0.004) return
      draft.points = [...draft.points, next]
    } else if (draft.type === 'arrow') {
      draftRef.current = { ...draft, x2: next.x, y2: next.y }
    } else if (draft.type === 'rect') {
      draftRef.current = { type: 'rect', color: draft.color, size: draft.size, ...normalizeBox(origin.x, origin.y, next.x, next.y) }
    } else if (draft.type === 'redact') {
      draftRef.current = { type: 'redact', color: draft.color, ...normalizeBox(origin.x, origin.y, next.x, next.y) }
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
    if (tool === 'marker') {
      // A click drops a numbered marker. The number is set when the shapes are committed.
      if (originRef.current) onChange([...shapesRef.current, { type: 'marker', n: 0, color: MARKER_COLOR, x: here.x, y: here.y }])
      originRef.current = null
      return
    }
    if (tool === 'crop') {
      originRef.current = null
      const box = cropRef.current
      if (box && box.w > 0.02 && box.h > 0.02) setCrop(box)
      else {
        cropRef.current = null
        paint()
      }
      return
    }
    const draft = draftRef.current
    draftRef.current = null
    originRef.current = null
    if (!draft) return
    if (tool === 'textbox' && draft.type === 'rect') {
      // A drag sizes the box; a plain click opens a default-size one. Either way it is ready to type in.
      const dragged = draft.w > 0.04 && draft.h > 0.03
      const w = dragged ? draft.w : 0.36
      const h = dragged ? draft.h : 0.1
      textGuard.current = false
      setBoxEditing({ x: Math.min(draft.x, 1 - w), y: Math.min(draft.y, 1 - h), w, h })
      paint()
      return
    }
    const bigEnough =
      (draft.type === 'pen' && draft.points.length > 0) ||
      (draft.type === 'arrow' && Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > 0.01) ||
      ((draft.type === 'rect' || draft.type === 'blur' || draft.type === 'redact') && draft.w > 0.01 && draft.h > 0.01)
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

  function commitBox(value: string) {
    if (textGuard.current) return
    textGuard.current = true
    const box = boxEditing
    setBoxEditing(null)
    const text = value.trim()
    if (!box || !text) return
    onChange([...shapesRef.current, { type: 'textbox', color: '#241b38', size: 0.028, text, ...box }])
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
          ref={inputRef}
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
      {boxEditing && (
        <textarea
          ref={areaRef}
          aria-label="Text box content"
          placeholder="Type, Enter to add"
          className="absolute z-10 resize-none overflow-hidden rounded-lg border-2 border-violet-500 bg-white p-1 font-semibold leading-tight shadow"
          style={{
            left: `${boxEditing.x * 100}%`,
            top: `${boxEditing.y * 100}%`,
            width: `${boxEditing.w * 100}%`,
            minHeight: `${boxEditing.h * 100}%`,
            fontSize: `${Math.max(12, 0.028 * (canvasRef.current?.clientWidth ?? 300))}px`,
          }}
          onInput={(event) => {
            // Grow with the text so nothing is hidden while typing.
            const area = event.currentTarget
            area.style.height = 'auto'
            area.style.height = `${area.scrollHeight}px`
          }}
          onKeyDown={(event) => {
            // Enter adds the box; Shift+Enter starts a new line.
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              commitBox(event.currentTarget.value)
            }
            if (event.key === 'Escape') {
              textGuard.current = true
              setBoxEditing(null)
            }
          }}
          onBlur={(event) => commitBox(event.currentTarget.value)}
        />
      )}
      {crop && (
        <div className="absolute bottom-2 right-2 z-10 flex gap-2" role="group" aria-label="Crop">
          <button type="button" data-testid="crop-confirm" className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-extrabold text-white shadow" onClick={() => confirmCrop()}>
            ✓ Crop
          </button>
          <button type="button" data-testid="crop-cancel" className="rounded-full bg-slate-800 px-3 py-1 text-xs font-extrabold text-white shadow" onClick={cancelCrop}>
            Cancel
          </button>
        </div>
      )}
    </div>
  )
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value))
}
