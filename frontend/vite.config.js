import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The dashboard talks to the API on the same origin (/api), like it will behind Caddy.
// In development Vite forwards /api to the FastAPI server started from backend/.
const apiTarget = process.env.TK_API_URL ?? 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  server: {
    port: 5180,
    proxy: { '/api': { target: apiTarget, changeOrigin: false } },
  },
  preview: {
    port: 5180,
    proxy: { '/api': { target: apiTarget, changeOrigin: false } },
  },
})
