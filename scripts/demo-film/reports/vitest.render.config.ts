// Renders the film's report pages from invented figures. Not part of the app's
// test suite: run it by name from the repository root,
//
//   npx vitest run --config scripts/demo-film/reports/vitest.render.config.ts
//
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../..', import.meta.url))

export default defineConfig({
  root,
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('../../../src', import.meta.url)) } },
  test: {
    testTimeout: 120_000,
    environment: 'node',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    include: ['scripts/demo-film/reports/*.render.tsx'],
  },
})
