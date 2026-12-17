import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
export default defineConfig({ plugins: [react(), tailwindcss()], clearScreen: false, server: { strictPort: true, watch: process.env.IPAK_POLLING === '1' ? { usePolling: true, interval: 350 } : undefined }, envPrefix: ['VITE_', 'TAURI_ENV_'], build: { target: 'es2022' } })
