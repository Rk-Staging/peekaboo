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
    // The offscreen page is not named in the manifest, so it is added as an extra entry.
    rollupOptions: { input: { offscreen: 'src/offscreen/index.html' } },
    sourcemap: false,
    chunkSizeWarningLimit: 800,
  },
})
