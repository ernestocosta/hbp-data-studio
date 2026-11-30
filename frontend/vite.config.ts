import path from 'node:path'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    proxy: {
      // 127.0.0.1 explícito: em alguns ambientes Windows "localhost" resolve para
      // ::1 (IPv6) e o backend não escuta lá, causando 502 no proxy do Vite.
      '/api': 'http://127.0.0.1:8000',
    },
  },
})
