import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.jsx'

// Pages that still use sample data (see App.jsx samplePaths) start fresh on every page load.
// Alerts, reviews, users and the audit log now come from the API and are not stored in the browser.
// Older builds kept passwords and reviews in localStorage; remove anything they left behind.
try {
  ;['hitl-ids-passwords-v1', 'alertReviews', 'alertStatusHistory', 'blindRoundB3'].forEach((key) => localStorage.removeItem(key))
  ;['hitl-ids-session-v1', 'hitl-ids-workspace-demo-v2'].forEach((key) => sessionStorage.removeItem(key))
} catch { /* storage unavailable */ }

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter><App /></BrowserRouter>
  </StrictMode>,
)
