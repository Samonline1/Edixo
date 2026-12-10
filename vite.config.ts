import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api/monid': {
        target: 'https://api.monid.ai',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/monid/, ''),
      },
    },
  },
})
