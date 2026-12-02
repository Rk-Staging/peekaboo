import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from 'pdf-lib'
import type { ReportInput } from '../shared/types'
import { severityLabel } from '../shared/format'

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN = 48

function pdfSafe(value: string): string {
  return value
    .replace(/\u2192/g, '->')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\u00d7/g, 'x')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\n\r\t\x20-\x7E]/g, '?')
}

function wrapLine(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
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
      if (font.widthOfTextAtSize(next, size) <= maxWidth) {
        line = next
        continue
      }
      if (line) lines.push(line)
      if (font.widthOfTextAtSize(word, size) > maxWidth) {
        let chunk = ''
        for (const character of word) {
          if (font.widthOfTextAtSize(chunk + character, size) > maxWidth && chunk) {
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
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)

  let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
  let cursor = PAGE_HEIGHT - MARGIN

  const newPage = () => {
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
    cursor = PAGE_HEIGHT - MARGIN
  }

  const ensure = (height: number) => {
    if (cursor - height < MARGIN) newPage()
  }

  const drawLines = (text: string, size: number, face: PDFFont = font, color = rgb(0.12, 0.14, 0.2), gap = 3) => {
    const lines = wrapLine(text, face, size, PAGE_WIDTH - MARGIN * 2)
    for (const line of lines) {
      ensure(size + gap)
      if (line) {
        page.drawText(line, { x: MARGIN, y: cursor - size, size, font: face, color })
      }
      cursor -= size + gap
    }
  }

  page.drawRectangle({
    x: 0,
    y: PAGE_HEIGHT - 34,
    width: PAGE_WIDTH,
    height: 34,
    color: rgb(0.427, 0.302, 1),
  })
  page.drawText('Peekaboo', {
    x: MARGIN,
    y: PAGE_HEIGHT - 22,
    size: 13,
    font: bold,
    color: rgb(1, 1, 1),
  })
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
    drawLines(`[${entry.level}] ${entry.message}`, 9)
  }
  cursor -= 6
  drawLines('Network', 13, bold)
  if (!input.network.length) drawLines('No network requests captured.', 10)
  for (const entry of input.network.slice(0, 60)) {
    const status = entry.status ? String(entry.status) : 'no response'
    drawLines(
      `${entry.method} ${entry.url} -> ${status} (${entry.duration} ms)${entry.failed ? ' FAILED' : ''}`,
      9,
    )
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
