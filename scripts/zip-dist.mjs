import { zipSync } from 'fflate'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const dist = path.join(root, 'dist')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const files = {}

function walk(dir, prefix) {
  for (const name of fs.readdirSync(dir)) {
    if (name.endsWith('.map')) continue
    const full = path.join(dir, name)
    const rel = prefix ? `${prefix}/${name}` : name
    if (fs.statSync(full).isDirectory()) walk(full, rel)
    else files[rel] = new Uint8Array(fs.readFileSync(full))
  }
}

if (!fs.existsSync(path.join(dist, 'manifest.json'))) {
  console.error('dist/manifest.json is missing. The extension build did not finish.')
  process.exit(1)
}

walk(dist, '')
fs.mkdirSync(path.join(root, 'release'), { recursive: true })
const out = path.join(root, 'release', `peekaboo-${pkg.version}.zip`)
fs.writeFileSync(out, zipSync(files, { level: 9 }))
const size = fs.statSync(out).size
console.log(`Wrote ${out} (${Math.round(size / 1024)} KB)`)
