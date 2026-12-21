import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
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
