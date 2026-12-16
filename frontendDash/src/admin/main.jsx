import React from 'react'
import ReactDOM from 'react-dom/client'
import '../index.css'
import '../styles/glass.css'
import './admin.css'
import { applyAppearance } from '../settings'
import { AdminApp } from './AdminApp'

applyAppearance()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AdminApp />
  </React.StrictMode>,
)
