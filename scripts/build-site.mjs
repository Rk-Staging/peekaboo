// Builds the GitHub Pages site into site-dist/ with no dependencies:
// copies site/, turns PRIVACY.md into privacy/index.html, and copies three store screenshots and the mascot.
// Usage: node scripts/build-site.mjs   then open site-dist/index.html
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const out = path.join(root, 'site-dist')
fs.rmSync(out, { recursive: true, force: true })
fs.cpSync(path.join(root, 'site'), out, { recursive: true })
fs.mkdirSync(path.join(out, 'img'), { recursive: true })
for (const name of ['screenshot-1-capture.png', 'screenshot-2-annotate.png', 'screenshot-4-export.png']) {
  const from = path.join(root, 'docs', 'store', name)
  if (fs.existsSync(from)) fs.copyFileSync(from, path.join(out, 'img', name))
}
fs.copyFileSync(path.join(root, 'src', 'assets', 'icons', 'mascot.svg'), path.join(out, 'img', 'mascot.svg'))

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function inline(text) {
  return escape(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+|[\w./#-]+)\)/g, (_, label, href) => `<a href="${href.endsWith('.md') ? '../' : href}">${label}</a>`)
}

/** Enough Markdown for PRIVACY.md: headings, paragraphs, lists, tables. */
export function markdownToHtml(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const html = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i += 1
      continue
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/)
    if (heading) {
      html.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`)
      i += 1
    } else if (line.startsWith('|')) {
      const rows = []
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++])
      const cells = (row) => row.replace(/^\||\|$/g, '').split('|').map((cell) => inline(cell.trim()))
      html.push(`<table><thead><tr>${cells(rows[0]).map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows
        .slice(2)
        .map((row) => `<tr>${cells(row).map((c) => `<td>${c}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`)
    } else if (/^[-*]\s/.test(line)) {
      const items = []
      while (i < lines.length && /^[-*]\s/.test(lines[i])) items.push(lines[i++].replace(/^[-*]\s+/, ''))
      html.push(`<ul>${items.map((item) => `<li>${inline(item)}</li>`).join('')}</ul>`)
    } else {
      const para = []
      while (i < lines.length && lines[i].trim() && !/^(#|\||[-*]\s)/.test(lines[i])) para.push(lines[i++])
      html.push(`<p>${inline(para.join(' '))}</p>`)
    }
  }
  return html.join('\n')
}

const privacy = markdownToHtml(fs.readFileSync(path.join(root, 'PRIVACY.md'), 'utf8'))
const template = fs.readFileSync(path.join(root, 'site', 'privacy', 'index.html'), 'utf8')
fs.writeFileSync(path.join(out, 'privacy', 'index.html'), template.replace('<!-- PRIVACY -->', privacy))
console.log('Built site-dist/ (open site-dist/index.html)')
