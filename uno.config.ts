import { defineConfig, presetMini } from 'unocss'

export default defineConfig({
  presets: [presetMini()],
  theme: {
    colors: {
      bg: '#16181d',
      card: '#1f2228',
      raised: '#2a2e36',
      line: '#33373f',
      txt: '#e8eaed',
      muted: '#9aa0aa',
      accent: '#4f8cff',
      live: '#3ecf6e',
      busy: '#ef4f4f'
    }
  }
})
