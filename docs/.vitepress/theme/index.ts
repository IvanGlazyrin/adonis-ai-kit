import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import './custom.css'

const theme: Theme = {
  extends: DefaultTheme,
  enhanceApp() {
    if (typeof window === 'undefined') return
    void import('./mermaid-zoom').then(({ installMermaidZoom }) => installMermaidZoom())
  },
}

export default theme
