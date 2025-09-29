import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import PublicView from './PublicView'

// Si l'URL contient /public → on affiche la page publique
const isPublic = window.location.pathname.replace(/\/+$/, '') === '/public'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isPublic ? <PublicView /> : <App />}
  </StrictMode>,
)

