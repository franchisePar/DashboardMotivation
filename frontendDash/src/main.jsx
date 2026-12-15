import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import 'maplibre-gl/dist/maplibre-gl.css'
// Liquid Glass design system — loaded last so its tokens override legacy ones
import './styles/glass.css'
import { applyAppearance } from './settings'

// theme + glass style from Settings, before the first paint
applyAppearance()




ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
