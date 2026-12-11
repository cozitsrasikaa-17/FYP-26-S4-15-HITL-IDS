import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const apiProxy = { '/api': { target: process.env.TRIAGEKITE_API_TARGET || 'http://127.0.0.1:8000', changeOrigin: false } }

export default defineConfig({
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
  plugins: [
    react(),
    tailwindcss(),
  ],
})
