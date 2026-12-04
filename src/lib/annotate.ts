import type { Shape } from '../shared/types'

export const PEN_COLOR = '#ff2d6a'

export async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.decoding = 'async'
  const ready = new Promise<HTMLImageElement>((resolve, reject) => {
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not read the screenshot'))
  })
  image.src = src
  return ready
}

export function paintShapes(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  width: number,
  height: number,
  shapes: Shape[],
): void {
  ctx.clearRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, width, height)
  for (const shape of shapes) drawShape(ctx, shape, width, height)
}

function drawShape(ctx: CanvasRenderingContext2D, shape: Shape, width: number, height: number): void {
  switch (shape.type) {
    case 'pen':
      return drawPen(ctx, shape, width, height)
    case 'arrow':
      return drawArrow(ctx, shape, width, height)
    case 'rect':
      return drawRect(ctx, shape, width, height)
    case 'text':
      return drawText(ctx, shape, width, height)
    case 'blur':
      return drawBlur(ctx, shape, width, height)
    case 'redact':
      return drawRedact(ctx, shape, width, height)
    case 'marker':
      return drawMarker(ctx, shape, width, height)
    case 'textbox':
      return drawTextbox(ctx, shape, width, height)
    default:
      // A new Shape type that is not drawn here fails to compile, so exports cannot silently drop it.
      return assertNever(shape)
  }
}

export function assertNever(value: never): never {
  throw new Error(`Unknown annotation shape: ${JSON.stringify(value)}`)
}

function drawPen(
  ctx: CanvasRenderingContext2D,
  shape: Extract<Shape, { type: 'pen' }>,
  width: number,
  height: number,
): void {
  if (!shape.points.length) return
  ctx.save()
  ctx.strokeStyle = shape.color
  ctx.fillStyle = shape.color
  ctx.lineWidth = Math.max(2, shape.size * width)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  const first = shape.points[0]
  ctx.moveTo(first.x * width, first.y * height)
  if (shape.points.length === 1) {
    ctx.arc(first.x * width, first.y * height, ctx.lineWidth / 2, 0, Math.PI * 2)
    ctx.fill()
  } else {
    for (let index = 1; index < shape.points.length; index += 1) {
      const point = shape.points[index]
      ctx.lineTo(point.x * width, point.y * height)
    }
    ctx.stroke()
  }
  ctx.restore()
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  shape: Extract<Shape, { type: 'arrow' }>,
  width: number,
  height: number,
): void {
  const x1 = shape.x1 * width
  const y1 = shape.y1 * height
  const x2 = shape.x2 * width
  const y2 = shape.y2 * height
  const lineWidth = Math.max(2, shape.size * width)
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const head = Math.max(12, lineWidth * 4)
  ctx.save()
  ctx.strokeStyle = shape.color
  ctx.fillStyle = shape.color
  ctx.lineWidth = lineWidth
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x2, y2)
  ctx.lineTo(x2 - head * Math.cos(angle - 0.38), y2 - head * Math.sin(angle - 0.38))
  ctx.lineTo(x2 - head * Math.cos(angle + 0.38), y2 - head * Math.sin(angle + 0.38))
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function drawRect(
  ctx: CanvasRenderingContext2D,
  shape: Extract<Shape, { type: 'rect' }>,
  width: number,
  height: number,
): void {
  ctx.save()
  ctx.strokeStyle = shape.color
  ctx.lineWidth = Math.max(2, shape.size * width)
  ctx.strokeRect(shape.x * width, shape.y * height, shape.w * width, shape.h * height)
  ctx.restore()
}

function drawText(
  ctx: CanvasRenderingContext2D,
  shape: Extract<Shape, { type: 'text' }>,
  width: number,
  height: number,
): void {
  const fontSize = Math.max(14, shape.size * width)
  ctx.save()
  ctx.font = `700 ${fontSize}px Nunito, sans-serif`
  // Keep the whole text on the image: slide left when it would run past the right edge.
  const x = Math.max(2, Math.min(shape.x * width, width - ctx.measureText(shape.text).width - 4))
  const y = Math.min(shape.y * height, height - fontSize * 1.3)
  ctx.textBaseline = 'top'
  ctx.lineWidth = Math.max(3, fontSize / 7)
  ctx.strokeStyle = 'rgba(255,255,255,0.92)'
  ctx.strokeText(shape.text, x, y)
  ctx.fillStyle = shape.color
  ctx.fillText(shape.text, x, y)
  ctx.restore()
}

function drawBlur(
  ctx: CanvasRenderingContext2D,
  shape: Extract<Shape, { type: 'blur' }>,
  width: number,
  height: number,
): void {
  const x = Math.round(shape.x * width)
  const y = Math.round(shape.y * height)
  const w = Math.round(shape.w * width)
  const h = Math.round(shape.h * height)
  if (w < 4 || h < 4) return
  const pixel = Math.max(8, Math.round(Math.min(w, h) / 10))
  const sampleWidth = Math.max(1, Math.round(w / pixel))
  const sampleHeight = Math.max(1, Math.round(h / pixel))
  const sample = document.createElement('canvas')
  sample.width = sampleWidth
  sample.height = sampleHeight
  const sampleContext = sample.getContext('2d')
  if (!sampleContext) return
  sampleContext.imageSmoothingEnabled = false
  sampleContext.drawImage(ctx.canvas, x, y, w, h, 0, 0, sampleWidth, sampleHeight)
  ctx.save()
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(sample, 0, 0, sampleWidth, sampleHeight, x, y, w, h)
  ctx.restore()
}

export function normalizeBox(x1: number, y1: number, x2: number, y2: number) {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  }
}

export async function flattenImage(url: string, shapes: Shape[]): Promise<Blob> {
  const image = await loadImage(url)
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth || image.width
  canvas.height = image.naturalHeight || image.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not draw the screenshot')
  paintShapes(ctx, image, canvas.width, canvas.height, shapes)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not export the screenshot')
  return blob
}

// The PDF page is only ~500 pt wide, so wider images are wasted bytes. The ZIP keeps the full PNG.
const PDF_MAX_WIDTH = 1000

/** Re-encode an image as JPEG for the PDF, at most PDF_MAX_WIDTH wide. Screenshots have no transparency, and JPEG is far smaller. */
export async function toJpegBytes(blob: Blob): Promise<Uint8Array> {
  const url = URL.createObjectURL(blob)
  try {
    const image = await loadImage(url)
    const canvas = document.createElement('canvas')
    const shrink = Math.min(1, PDF_MAX_WIDTH / image.naturalWidth)
    canvas.width = Math.round(image.naturalWidth * shrink)
    canvas.height = Math.max(1, Math.round(image.naturalHeight * shrink))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not draw the screenshot')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.7))
    if (!jpeg) throw new Error('Could not compress the screenshot')
    return new Uint8Array(await jpeg.arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
  }
}

export const REDACT_COLOR = '#111111'
export const MARKER_COLOR = '#e11d48'

/** Solid fill for emails, tokens and account numbers. Unlike blur, nothing of the original shows through. */
function drawRedact(ctx: CanvasRenderingContext2D, shape: Extract<Shape, { type: 'redact' }>, width: number, height: number): void {
  const w = shape.w * width
  const h = shape.h * height
  if (w < 2 || h < 2) return
  ctx.save()
  ctx.fillStyle = shape.color
  ctx.beginPath()
  ctx.roundRect(shape.x * width, shape.y * height, w, h, Math.min(6, w / 4, h / 4))
  ctx.fill()
  ctx.restore()
}

function drawMarker(ctx: CanvasRenderingContext2D, shape: Extract<Shape, { type: 'marker' }>, width: number, height: number): void {
  const radius = Math.max(11, width * 0.022)
  const x = shape.x * width
  const y = shape.y * height
  ctx.save()
  ctx.fillStyle = shape.color
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = Math.max(2, radius / 6)
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#ffffff'
  ctx.font = `800 ${radius * 1.15}px Nunito, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(shape.n), x, y + radius * 0.06)
  ctx.restore()
}

/** Splits text into lines that fit maxWidth. Long words are cut. */
export function wrapText(measure: (text: string) => number, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (measure(next) <= maxWidth) {
        line = next
        continue
      }
      if (line) lines.push(line)
      let chunk = ''
      for (const character of word) {
        if (chunk && measure(chunk + character) > maxWidth) {
          lines.push(chunk)
          chunk = character
        } else chunk += character
      }
      line = chunk
    }
    lines.push(line)
  }
  return lines
}

function drawTextbox(ctx: CanvasRenderingContext2D, shape: Extract<Shape, { type: 'textbox' }>, width: number, height: number): void {
  const fontSize = Math.max(12, shape.size * width)
  const w = Math.min(shape.w * width, width - 2)
  const x = Math.max(1, Math.min(shape.x * width, width - w - 1))
  const pad = fontSize * 0.4
  ctx.save()
  ctx.font = `700 ${fontSize}px Nunito, sans-serif`
  const lines = wrapText((value) => ctx.measureText(value).width, shape.text, Math.max(1, w - pad * 2))
  // The box grows to fit every wrapped line, and slides up when it would run off the bottom.
  const h = Math.max(shape.h * height, pad * 2 + fontSize * 1.25 * lines.length)
  const y = Math.max(1, Math.min(shape.y * height, height - h - 1))
  ctx.fillStyle = 'rgba(255,255,255,0.92)'
  ctx.strokeStyle = shape.color
  ctx.lineWidth = Math.max(2, fontSize / 9)
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 6)
  ctx.fill()
  ctx.stroke()
  ctx.font = `700 ${fontSize}px Nunito, sans-serif`
  ctx.textBaseline = 'top'
  ctx.fillStyle = shape.color
  lines.forEach((line, index) => ctx.fillText(line, x + pad, y + pad + index * fontSize * 1.25))
  ctx.restore()
}

/** Marker numbers follow placement order among markers only. Call after any add, undo, redo or crop. */
export function renumberMarkers(shapes: Shape[]): Shape[] {
  let n = 0
  return shapes.map((shape) => (shape.type === 'marker' ? { ...shape, n: ++n } : shape))
}

export type CropRect = { x: number; y: number; w: number; h: number }

/**
 * Maps shapes from the old image to a cropped image. `crop` is relative (0-1) to the old image.
 * Shapes that end up fully outside are dropped; the rest keep their place on the same pixels.
 * shortcut: sizes are relative to image width, so they are divided by crop.w; image aspect changes are not corrected for pen widths.
 */
export function remapShapesForCrop(shapes: Shape[], crop: CropRect): Shape[] {
  const px = (x: number) => (x - crop.x) / crop.w
  const py = (y: number) => (y - crop.y) / crop.h
  const inside = (x: number, y: number) => x >= 0 && x <= 1 && y >= 0 && y <= 1
  const box = (s: { x: number; y: number; w: number; h: number }) => {
    const x = px(s.x)
    const y = py(s.y)
    const w = s.w / crop.w
    const h = s.h / crop.h
    return x + w < 0 || y + h < 0 || x > 1 || y > 1 ? null : { x, y, w, h }
  }
  const out: Shape[] = []
  for (const shape of shapes) {
    switch (shape.type) {
      case 'pen': {
        const points = shape.points.map((p) => ({ x: px(p.x), y: py(p.y) }))
        if (points.some((p) => inside(p.x, p.y))) out.push({ ...shape, size: shape.size / crop.w, points })
        break
      }
      case 'arrow': {
        const next = { ...shape, size: shape.size / crop.w, x1: px(shape.x1), y1: py(shape.y1), x2: px(shape.x2), y2: py(shape.y2) }
        if (inside(next.x1, next.y1) || inside(next.x2, next.y2)) out.push(next)
        break
      }
      case 'rect':
      case 'textbox': {
        const b = box(shape)
        if (b) out.push({ ...shape, size: shape.size / crop.w, ...b })
        break
      }
      case 'blur':
      case 'redact': {
        const b = box(shape)
        if (b) out.push({ ...shape, ...b })
        break
      }
      case 'text': {
        const x = px(shape.x)
        const y = py(shape.y)
        if (inside(x, y)) out.push({ ...shape, size: shape.size / crop.w, x, y })
        break
      }
      case 'marker': {
        const x = px(shape.x)
        const y = py(shape.y)
        if (inside(x, y)) out.push({ ...shape, x, y })
        break
      }
      default:
        assertNever(shape)
    }
  }
  return renumberMarkers(out)
}

/** Cuts a rectangle (relative 0-1) out of an image and returns it as a PNG. */
export async function cropImage(url: string, crop: CropRect): Promise<Blob> {
  const image = await loadImage(url)
  const sw = image.naturalWidth || image.width
  const sh = image.naturalHeight || image.height
  const x = Math.round(crop.x * sw)
  const y = Math.round(crop.y * sh)
  const w = Math.max(1, Math.min(sw - x, Math.round(crop.w * sw)))
  const h = Math.max(1, Math.min(sh - y, Math.round(crop.h * sh)))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not crop the screenshot')
  ctx.drawImage(image, x, y, w, h, 0, 0, w, h)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not crop the screenshot')
  return blob
}
