// Display & performance profile for every kind of screen.
//
// - "Screen mode" (an office or partner TV): darkest theme, no sidebar,
//   large numbers, hidden cursor, optional page rotation, self-healing
//   reloads. Turned on with ?tv=1 (or ?screen=1) in the address, or in
//   Settings; ?tv=0 turns it off. Remembered on the device.
// - Performance: "full" or "lite". "auto" (default) picks lite for TV
//   browsers and weak devices, and switches to lite at runtime when the
//   page measures a low frame rate. Lite = no blur, no decorative
//   animation, no confetti, a lighter globe.
import { useEffect, useState } from 'react'

const SCREEN_KEY = 'screenMode'      // '1' when this device is a screen
const AUTO_LITE_KEY = 'autoLite'     // '1' once a low frame rate was measured here
export const DISPLAY_EVENT = 'dashboard-display'

const TV_UA = /SMART-?TV|SmartTV|Tizen|Web0S|webOS|NetCast|HbbTV|BRAVIA|AFT[A-Z]|CrKey|GoogleTV|Android TV|AndroidTV|Roku|Philips|VIDAA|Hisense|TPVision|Viera|AQUOS|DTV|Opera TV|NETTV/i

function readParam() {
  try {
    const p = new URLSearchParams(window.location.search)
    const v = p.get('tv') ?? p.get('screen')
    if (v === null) return null
    return v === '0' || v === 'false' || v === 'off' ? '0' : '1'
  } catch { return null }
}

// apply ?tv=1 / ?tv=0 once, then remember it on this device
;(() => {
  const v = readParam()
  if (v === null) return
  try {
    if (v === '1') localStorage.setItem(SCREEN_KEY, '1')
    else localStorage.removeItem(SCREEN_KEY)
  } catch { /* private mode */ }
})()

export const isTvBrowser = () => TV_UA.test(navigator.userAgent || '')

export function isScreenMode() {
  try { return localStorage.getItem(SCREEN_KEY) === '1' } catch { return readParam() === '1' }
}

export function setScreenMode(on) {
  try {
    if (on) localStorage.setItem(SCREEN_KEY, '1')
    else localStorage.removeItem(SCREEN_KEY)
  } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent(DISPLAY_EVENT))
}

export function isWeakDevice() {
  const mem = navigator.deviceMemory // Chrome only; undefined elsewhere
  const cores = navigator.hardwareConcurrency
  return isTvBrowser() || (mem && mem <= 2) || (cores && cores <= 2)
}

// preference: 'auto' | 'full' | 'lite'
export function resolvePerf(pref = 'auto') {
  if (pref === 'full' || pref === 'lite') return pref
  try { if (localStorage.getItem(AUTO_LITE_KEY) === '1') return 'lite' } catch { /* ignore */ }
  if (isScreenMode() && isTvBrowser()) return 'lite'
  if (isWeakDevice()) return 'lite'
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 'lite'
  return 'full'
}

export function currentDisplay(perfPref) {
  return { screen: isScreenMode(), perf: resolvePerf(perfPref), tv: isTvBrowser() }
}

export function applyDisplay(perfPref) {
  const d = currentDisplay(perfPref)
  const root = document.documentElement
  root.toggleAttribute('data-screen', d.screen)
  root.setAttribute('data-perf', d.perf)
  return d
}

export function clearAutoLite() {
  try { localStorage.removeItem(AUTO_LITE_KEY) } catch { /* ignore */ }
}

/**
 * Measure the frame rate for a few seconds after the dashboard has
 * rendered. If it is too low on "auto", remember lite mode for this
 * device and switch now (no reload needed).
 */
export function startFpsProbe(perfPref, { seconds = 6, minFps = 28, delayMs = 4000 } = {}) {
  if (perfPref !== 'auto' || resolvePerf(perfPref) === 'lite') return () => {}
  let raf = 0
  let stopped = false
  const timer = setTimeout(() => {
    let frames = 0
    const start = performance.now()
    const tick = (t) => {
      if (stopped) return
      frames++
      if (t - start < seconds * 1000) { raf = requestAnimationFrame(tick); return }
      if (document.visibilityState !== 'visible') return // throttled tab, ignore
      const fps = (frames * 1000) / (t - start)
      if (fps < minFps) {
        try { localStorage.setItem(AUTO_LITE_KEY, '1') } catch { /* ignore */ }
        console.info(`[display] ${fps.toFixed(1)} fps measured, switching to lite mode`)
        window.dispatchEvent(new CustomEvent(DISPLAY_EVENT))
      }
    }
    raf = requestAnimationFrame(tick)
  }, delayMs)
  return () => { stopped = true; clearTimeout(timer); cancelAnimationFrame(raf) }
}

export function useDisplay(perfPref) {
  const [d, setD] = useState(() => currentDisplay(perfPref))
  useEffect(() => {
    const sync = () => setD(applyDisplay(perfPref))
    sync()
    window.addEventListener(DISPLAY_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(DISPLAY_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [perfPref])
  return d
}
