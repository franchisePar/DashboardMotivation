// Dashboard preferences, saved in this browser (localStorage).
// Every page reads them through getSettings()/useSettings(); saving
// broadcasts a "dashboard-settings" event so open pages update at once.
import { useEffect, useState } from 'react'
import { isScreenMode } from './display'

const KEY = 'dashboardSettings'
export const SETTINGS_EVENT = 'dashboard-settings'

export const DEFAULTS = {
  // General
  startPage: 'Live Dashboard',
  defaultBrand: 'ALL',
  analyticsPeriod: '30d',
  pageSize: 50,
  // Appearance
  theme: 'system', // 'light' | 'dark' | 'system'
  glass: 'glass', // 'glass' | 'solid'
  // Live booking alerts
  popups: true,
  showCancellations: true,
  sound: true,
  volume: 25, // 0–100
  confetti: true,
  popupSeconds: 9,
  // Data
  liveRefresh: true,
  // Screen & performance
  performance: 'auto', // 'auto' | 'full' | 'lite'
  rotate: false, // screens: cycle through pages, mostly on the live dashboard
  rotatePages: ['Analytics', 'Locations'],
  rotateLiveSeconds: 180,
  rotatePageSeconds: 30,
}

function legacyTheme() {
  try { return localStorage.getItem('theme') } catch { return null }
}

export function getSettings() {
  let saved = {}
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {} } catch { saved = {} }
  const s = { ...DEFAULTS, ...saved }
  // before Settings existed the sidebar stored only light/dark
  if (!saved.theme && (legacyTheme() === 'light' || legacyTheme() === 'dark')) s.theme = legacyTheme()
  return s
}

export function resolveTheme(theme) {
  if (theme === 'light' || theme === 'dark') return theme
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyAppearance(s = getSettings()) {
  // wall screens always use the darkest theme
  const theme = isScreenMode() ? 'dark' : resolveTheme(s.theme)
  document.documentElement.setAttribute('data-theme', theme)
  document.documentElement.setAttribute('data-glass', s.glass)
  try { localStorage.setItem('theme', theme) } catch { /* private mode */ }
}

export function saveSettings(next) {
  const s = { ...DEFAULTS, ...next }
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private mode */ }
  applyAppearance(s)
  window.dispatchEvent(new CustomEvent(SETTINGS_EVENT, { detail: s }))
  return s
}

export function resetSettings() {
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
  return saveSettings({ ...DEFAULTS })
}

export function useSettings() {
  const [s, setS] = useState(getSettings)
  useEffect(() => {
    const onChange = () => setS(getSettings())
    window.addEventListener(SETTINGS_EVENT, onChange)
    window.addEventListener('storage', onChange) // other tabs
    return () => {
      window.removeEventListener(SETTINGS_EVENT, onChange)
      window.removeEventListener('storage', onChange)
    }
  }, [])
  return s
}
