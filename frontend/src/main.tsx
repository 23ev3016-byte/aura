import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './shell.css'
import AuthGate from './components/AuthGate.tsx'
import { initInstall } from './lib/install'

initInstall() // 📲 install button + offline page (service worker sirf build mein)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthGate />
  </StrictMode>,
)
