import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), tailwindcss()],
  // The print renderer (`npm run build:pdf`) is one self-contained file for the
  // server to load: React and everything else bundled in, and every asset the
  // CSS refers to (the font) inlined, because Chromium prints it offline.
  ssr: { noExternal: true },
  build: isSsrBuild ? { assetsInlineLimit: () => true, copyPublicDir: false } : {},
  server: {
    // Reachable from phones on the LAN during development.
    host: true,
    proxy: {
      '/api': 'http://localhost:3000',
      '/healthz': 'http://localhost:3000',
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
}))
