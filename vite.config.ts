import UnoCSS from 'unocss/vite'
import { defineConfig } from 'vite'
import solid from 'vite-plugin-solid'

// Tauri ждёт фиксированный порт dev-сервера (tauri.conf.json → devUrl).
export default defineConfig({
  plugins: [UnoCSS(), solid()],
  clearScreen: false,
  server: {
    port: 1430,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] }
  }
})
