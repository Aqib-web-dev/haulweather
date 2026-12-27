/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Fixed to this folder, so Vite can never read the .env in the project folder.
const frontendFolder = decodeURIComponent(new URL('.', import.meta.url).pathname)

export default defineConfig({
  root: frontendFolder,
  envDir: frontendFolder,
  plugins: [react()],
  server: {
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
