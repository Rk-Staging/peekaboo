import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import tailwindcss from '@tailwindcss/vite'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.config'

export default defineConfig({
  plugins: [preact(), tailwindcss(), crx({ manifest })],
  server: {
    port: 4713,
    strictPort: true,
    cors: {
      origin: [/chrome-extension:\/\//],
    },
    hmr: {
      port: 4713,
    },
  },
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 800,
  },
})
