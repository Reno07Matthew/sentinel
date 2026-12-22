import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

try {
  if (localStorage.getItem('sentinel-theme') === 'dark') document.documentElement.dataset.theme = 'dark'
} catch {
  // Use the light theme when storage is unavailable.
}

createRoot(document.getElementById('root')).render(<App />)
