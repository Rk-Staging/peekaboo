import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from 'pdf-lib'
import devanagariUrl from '@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-400-normal.woff?url'
import type { ReportInput } from '../shared/types'
import { environmentDetails, errorCount, failedCount, networkOutcome, severityLabel } from '../shared/format'

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN = 48
const INK = rgb(0.12, 0.14, 0.2)
const RED = rgb(0.8, 0.1, 0.1)
const GREEN = rgb(0.1, 0.55, 0.2)
const AMBER = rgb(0.85, 0.45, 0)
const GREY = rgb(0.5, 0.5, 0.55)

function pdfSafe(value: string): string {
  return value
    .replace(/\u2192/g, '->')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\u00d7/g, 'x')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\n\r\t\x20-\x7E\u0900-\u097F\u200C\u200D]/g, '?')
}

// A face draws Latin text with a standard font and Devanagari (Hindi, Marathi)
// with an embedded Noto font. shortcut: other scripts (CJK, Arabic) still print '?'.
type Face = { latin: PDFFont; deva: PDFFont | null }
const DEVA = /([\u0900-\u097F\u200C\u200D]+)/

function runs(text: string, face: Face): { text: string; font: PDFFont }[] {
  return text
    .split(DEVA)
    .filter(Boolean)
    .map((part, index) =>
      index % 2 === 1 && face.deva
        ? { text: part, font: face.deva }
        : { text: part.replace(/[\u0900-\u097F\u200C\u200D]/g, '?'), font: face.latin },
    )
}

function widthOf(text: string, face: Face, size: number): number {
  return runs(text, face).reduce((sum, run) => sum + run.font.widthOfTextAtSize(run.text, size), 0)
}

function drawText(page: PDFPage, text: string, face: Face, x: number, y: number, size: number, color: ReturnType<typeof rgb>): void {
  let cursorX = x
  for (const run of runs(text, face)) {
    page.drawText(run.text, { x: cursorX, y, size, font: run.font, color })
    cursorX += run.font.widthOfTextAtSize(run.text, size)
  }
}

function wrapLine(text: string, font: Face, size: number, maxWidth: number): string[] {
  const paragraphs = pdfSafe(text).split(/\n/)
  const lines: string[] = []
  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean)
    if (!words.length) {
      lines.push('')
      continue
    }
    let line = ''
    for (const word of words) {
      const next = line ? `${line} ${word}` : word
      if (widthOf(next, font, size) <= maxWidth) {
        line = next
        continue
      }
      if (line) lines.push(line)
      if (widthOf(word, font, size) > maxWidth) {
        let chunk = ''
        for (const character of word) {
          if (widthOf(chunk + character, font, size) > maxWidth && chunk) {
            lines.push(chunk)
            chunk = character
          } else {
            chunk += character
          }
        }
        line = chunk
      } else {
        line = word
      }
    }
    if (line) lines.push(line)
  }
  return lines.length ? lines : ['']
}

export async function buildPdf(
  input: ReportInput,
  images: { name: string; bytes: Uint8Array }[],
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(pdfSafe(input.title || 'Peekaboo report'))
  doc.setAuthor('Peekaboo')
  doc.setCreator('Peekaboo')
  let deva: PDFFont | null = null
  if (DEVA.test(JSON.stringify(input))) {
    // Loaded only for reports with Devanagari text, so other exports stay light.
    // fontkit's Indic shaping was compiled with generators that expect this global.
    await import('regenerator-runtime/runtime')
    const { default: fontkit } = await import('@pdf-lib/fontkit')
    doc.registerFontkit(fontkit)
    const bytes = await fetch(devanagariUrl).then((response) => response.arrayBuffer())
    deva = await doc.embedFont(bytes, { subset: true })
  }
  const font: Face = { latin: await doc.embedFont(StandardFonts.Helvetica), deva }
  const bold: Face = { latin: await doc.embedFont(StandardFonts.HelveticaBold), deva }

  let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
  let cursor = PAGE_HEIGHT - MARGIN

  const newPage = () => {
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
    cursor = PAGE_HEIGHT - MARGIN
  }

  const ensure = (height: number) => {
    if (cursor - height < MARGIN) newPage()
  }

  const drawLines = (text: string, size: number, face: Face = font, color = INK, gap = 3) => {
    const lines = wrapLine(text, face, size, PAGE_WIDTH - MARGIN * 2)
    for (const line of lines) {
      ensure(size + gap)
      if (line) {
        drawText(page, line, face, MARGIN, cursor - size, size, color)
      }
      cursor -= size + gap
    }
  }

  const drawParts = (parts: { text: string; color: ReturnType<typeof rgb> }[]) => {
    ensure(13)
    let x = MARGIN
    for (const part of parts) {
      drawText(page, part.text, bold, x, cursor - 10, 10, part.color)
      x += widthOf(part.text, bold, 10)
    }
    cursor -= 13
  }

  page.drawRectangle({
    x: 0,
    y: PAGE_HEIGHT - 34,
    width: PAGE_WIDTH,
    height: 34,
    color: rgb(0.427, 0.302, 1),
  })
  drawText(page, 'Peekaboo', bold, MARGIN, PAGE_HEIGHT - 22, 13, rgb(1, 1, 1))
  cursor = PAGE_HEIGHT - 56

  drawLines(input.title || 'Untitled bug', 18, bold, rgb(0.1, 0.12, 0.18), 8)
  const environment = input.environment
  drawLines(`Severity: ${severityLabel(input.severity)}`, 11, bold)
  drawLines(`URL: ${input.url || 'Unknown'}`, 10)
  drawLines(`When: ${new Date(input.createdAt).toISOString()}`, 10)
  if (environment) {
    drawLines(
      `${environment.browser} / ${environment.platform} / ${environment.viewport.width}x${environment.viewport.height} / ${environment.devicePixelRatio}x`,
      10,
    )
  }
  for (const row of environmentDetails(environment)) drawLines(`${row.label}: ${row.value}`, 9)
  for (const field of input.template?.fields ?? []) {
    drawLines(`${field.label}: ${(input.customFields?.[field.id] ?? field.default ?? '').trim() || '-'}`, 10, bold)
  }
  const failed = failedCount(input.network)
  const errors = errorCount(input.console)
  drawParts([
    { text: `Network: ${input.network.length} calls, `, color: INK },
    { text: `${failed} failed`, color: failed ? RED : INK },
  ])
  drawParts([
    { text: 'Console: ', color: INK },
    { text: errors ? `${errors} error${errors === 1 ? '' : 's'}` : 'no errors', color: errors ? RED : INK },
  ])
  cursor -= 8
  drawLines('Steps to reproduce', 13, bold)
  drawLines(input.steps.trim() || 'No steps recorded.', 10)
  cursor -= 6
  drawLines('Expected', 13, bold)
  drawLines(input.expected.trim() || 'Not specified.', 10)
  cursor -= 6
  drawLines('Actual', 13, bold)
  drawLines(input.actual.trim() || 'Not specified.', 10)
  cursor -= 6
  drawLines('Console', 13, bold)
  if (!input.console.length) drawLines('No console messages captured.', 10)
  for (const entry of input.console.slice(0, 60)) {
    const color = entry.level === 'error' || entry.level === 'rejection' ? RED : entry.level === 'warn' ? AMBER : INK
    drawLines(`[${entry.level}] ${entry.message}`, 9, font, color)
  }
  cursor -= 6
  drawLines('Network', 13, bold)
  if (!input.network.length) drawLines('No network requests captured.', 10)
  for (const entry of input.network.slice(0, 60)) {
    // Only the status badge is colored; the rest of the line stays ink so it is readable.
    const outcome = entry.status ? String(entry.status) : networkOutcome(entry)
    const badge = `[${outcome}]`
    const color = entry.failed ? RED : entry.reason === 'abort' || !entry.status ? GREY : entry.status < 400 ? GREEN : RED
    const indent = widthOf(badge, bold, 9) + 6
    const lines = wrapLine(`${entry.method} ${entry.url} (${entry.duration} ms)`, font, 9, PAGE_WIDTH - MARGIN * 2 - indent)
    lines.forEach((line, index) => {
      ensure(12)
      if (index === 0) drawText(page, badge, bold, MARGIN, cursor - 9, 9, color)
      drawText(page, line, font, MARGIN + indent, cursor - 9, 9, INK)
      cursor -= 12
    })
  }
  if (input.attachmentNames.some((name) => name.endsWith('.webm'))) {
    cursor -= 6
    drawLines('The screen recording is included in the ZIP export.', 10)
  }

  for (const image of images) {
    let embedded: PDFImage
    try {
      embedded = await doc.embedPng(image.bytes)
    } catch {
      try {
        embedded = await doc.embedJpg(image.bytes)
      } catch {
        continue
      }
    }
    newPage()
    drawLines(image.name, 12, bold)
    cursor -= 8
    const maxWidth = PAGE_WIDTH - MARGIN * 2
    const maxHeight = cursor - MARGIN
    const scale = Math.min(maxWidth / embedded.width, maxHeight / embedded.height, 1)
    const width = embedded.width * scale
    const height = embedded.height * scale
    page.drawImage(embedded, { x: MARGIN, y: cursor - height, width, height })
    cursor -= height
  }

  // `page` is reassigned as the document grows; reference it so the binding stays live.
  void (page as PDFPage)
  return doc.save()
}
