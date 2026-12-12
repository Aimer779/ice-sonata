import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  server: { watch: { ignored: ['**/qa/**', '**/release/**'] } },
  build: {
    assetsInlineLimit: 65536,
    // Rapier compat embeds its whole WASM engine in the single offline entry.
    chunkSizeWarningLimit: 4100,
  },
})
