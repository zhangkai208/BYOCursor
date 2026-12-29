import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import tailwind from '@tailwindcss/vite'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [vue(), tailwind()],
    server: { host: '127.0.0.1' },
  },
})
