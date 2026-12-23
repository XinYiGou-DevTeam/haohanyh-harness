import { createRoot } from 'react-dom/client'
import { App } from './app/App.js'
import { setupTheme } from './app/theme.js'
import { ensureKatex } from './services/markdown/katex.js'
import { claimPageOwnership } from './services/pageOwnership.js'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/inter/wght-italic.css'
import './app/theme.css'
import './app/global.css'

ensureKatex()
claimPageOwnership()
setupTheme()

createRoot(document.getElementById('root') as HTMLElement).render(<App />)
