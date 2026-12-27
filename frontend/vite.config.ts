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
  // The browser tests use this server. Without this line it copies the proxy above, so a mistake in
  // a test could send real requests to TomTom through a running Django.
  preview: { proxy: {} },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
