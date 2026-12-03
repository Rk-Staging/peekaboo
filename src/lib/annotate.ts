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
  if (shape.type === 'pen') drawPen(ctx, shape, width, height)
  else if (shape.type === 'arrow') drawArrow(ctx, shape, width, height)
  else if (shape.type === 'rect') drawRect(ctx, shape, width, height)
  else if (shape.type === 'text') drawText(ctx, shape, width, height)
  else drawBlur(ctx, shape, width, height)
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
  const x = shape.x * width
  const y = shape.y * height
  ctx.save()
  ctx.font = `700 ${fontSize}px Nunito, sans-serif`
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
