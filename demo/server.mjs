import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.PORT || 8731)
const host = process.env.HOST || '127.0.0.1'

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${host}:${port}`)
  if (req.method === 'POST' && url.pathname === '/api/checkout') {
    res.writeHead(500, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify({ error: 'payment_failed', message: 'The card was declined by the bank.' }))
    return
  }
  if (req.method === 'GET' && url.pathname === '/api/inventory') {
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify({ error: 'not_found' }))
    return
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/checkout')) {
    const html = fs.readFileSync(path.join(root, 'checkout.html'))
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    res.end(html)
    return
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  res.end('Not found')
})

server.listen(port, host, () => {
  console.log(`Example Shop checkout at http://${host}:${port}/checkout`)
})
