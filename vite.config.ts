import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react()],
    // In development, /stilla/* goes to Odoo, like the reverse proxy does in production.
    server: env.ODOO_URL ? { proxy: { '/stilla': { target: env.ODOO_URL, changeOrigin: true } } } : undefined,
  }
})
