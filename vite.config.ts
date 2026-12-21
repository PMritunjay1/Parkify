import { copyFileSync, mkdirSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// Keep OCR assets on the same origin in both dev and production.
mkdirSync('public/ocr', { recursive: true })
for (const [source, target] of [
  ['tesseract.js/dist/worker.min.js', 'worker.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'core.js'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
])
  copyFileSync('node_modules/' + source, 'public/ocr/' + target)
const pages = [
  'index',
  'entry_gate',
  'exit_gate',
  'admin_dashboard',
  'records_search',
  'reports_page',
  'express',
  'contact',
  'login',
]
export default defineConfig({
  plugins: [react()],
  build: { assetsInlineLimit: 0, rollupOptions: { input: pages.map((page) => page + '.html') } },
})
