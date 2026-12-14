import process from 'node:process'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const { API_PROXY_TARGET } = loadEnv(mode, process.cwd(), 'API_PROXY_')
  const proxy = { '/api': { target: API_PROXY_TARGET || 'http://localhost:3000', ws: true } }

  return {
    plugins: [react()],
    server: { proxy },
    preview: { proxy },
  }
})
