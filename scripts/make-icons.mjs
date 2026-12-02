import { Resvg } from '@resvg/resvg-js'
import fs from 'node:fs'
import path from 'node:path'

const dir = path.join(process.cwd(), 'src', 'assets', 'icons')
fs.mkdirSync(dir, { recursive: true })

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="g" x1="18" y1="8" x2="116" y2="124" gradientUnits="userSpaceOnUse">
      <stop stop-color="#6D4DFF"/>
      <stop offset="0.48" stop-color="#C44BFF"/>
      <stop offset="0.74" stop-color="#FF5B8A"/>
      <stop offset="1" stop-color="#FF8A3D"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="28" fill="url(#g)"/>
  <ellipse cx="38" cy="104" rx="10" ry="5" fill="#ffffff" opacity="0.28"/>
  <ellipse cx="90" cy="104" rx="10" ry="5" fill="#ffffff" opacity="0.28"/>
  <path d="M48 46c-2-16-12-22-18-26" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>
  <path d="M80 46c2-16 12-22 18-26" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>
  <circle cx="28" cy="18" r="6" fill="#fff"/>
  <circle cx="100" cy="18" r="6" fill="#fff"/>
  <ellipse cx="64" cy="72" rx="36" ry="32" fill="#F7F2FF"/>
  <ellipse cx="50" cy="70" rx="10" ry="12" fill="#fff"/>
  <ellipse cx="78" cy="70" rx="10" ry="12" fill="#fff"/>
  <circle cx="53" cy="74" r="5" fill="#2A2140"/>
  <circle cx="81" cy="74" r="5" fill="#2A2140"/>
  <circle cx="55" cy="72" r="1.8" fill="#fff"/>
  <circle cx="83" cy="72" r="1.8" fill="#fff"/>
  <path d="M54 90q10 10 20 0" stroke="#2A2140" stroke-width="3.5" fill="none" stroke-linecap="round"/>
  <ellipse cx="40" cy="86" rx="5" ry="3" fill="#FF8AB5"/>
  <ellipse cx="88" cy="86" rx="5" ry="3" fill="#FF8AB5"/>
</svg>`

fs.writeFileSync(path.join(dir, 'mascot.svg'), svg)

for (const size of [16, 32, 48, 128]) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng()
  fs.writeFileSync(path.join(dir, `icon${size}.png`), png)
}

console.log('Wrote Peekaboo icons')
