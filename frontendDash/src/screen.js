// Keeps a dashboard healthy when it runs unattended for weeks on a TV:
// - hides the cursor when the mouse is still (screens)
// - notices a new deployed version (polls /version.json): screens reload
//   on their own, other visitors get a "new version" banner
// - screens reload after a long disconnection and once every night
// - asks for fresh data when the feed goes quiet
// Reloads only happen when the site is reachable, so a TV never ends up
// stuck on the browser's "no internet" page.
/* global __BUILD_ID__ */
import { useEffect, useRef, useState } from 'react'

export const BUILD_ID = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev'

const VERSION_POLL_MS = 5 * 60 * 1000
const DISCONNECT_RELOAD_MS = 4 * 60 * 1000
const STALE_DATA_MS = 6 * 60 * 1000
const NIGHTLY_HOUR = 4 // local time on the screen
const LAST_RELOAD_KEY = 'screenLastReload'

async function fetchVersion() {
  const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`version ${r.status}`)
  const ct = r.headers.get('content-type') || ''
  if (!ct.includes('json')) throw new Error('no version file') // dev server / SPA fallback
  return r.json()
}

/** Reload, but only if the site answers (otherwise try again later). */
export async function safeReload(reason) {
  try {
    const r = await fetch(`/?reachable=${Date.now()}`, { cache: 'no-store', method: 'HEAD' })
    if (!r.ok) return false
  } catch {
    return false
  }
  try { localStorage.setItem(LAST_RELOAD_KEY, String(Date.now())) } catch { /* ignore */ }
  console.info(`[screen] reloading: ${reason}`)
  window.location.reload()
  return true
}

function useIdleCursor(enabled) {
  useEffect(() => {
    const root = document.documentElement
    if (!enabled) { root.removeAttribute('data-idle'); return }
    let timer = 0
    const idle = () => root.setAttribute('data-idle', '')
    const wake = () => {
      root.removeAttribute('data-idle')
      clearTimeout(timer)
      timer = setTimeout(idle, 3000)
    }
    idle()
    window.addEventListener('mousemove', wake, { passive: true })
    window.addEventListener('pointerdown', wake, { passive: true })
    window.addEventListener('keydown', wake)
    return () => {
      clearTimeout(timer)
      root.removeAttribute('data-idle')
      window.removeEventListener('mousemove', wake)
      window.removeEventListener('pointerdown', wake)
      window.removeEventListener('keydown', wake)
    }
  }, [enabled])
}

export function useScreenRuntime({ screen, connected, lastUpdated, requestRefresh }) {
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const screenRef = useRef(screen)
  screenRef.current = screen

  useIdleCursor(screen)

  // new version deployed?
  useEffect(() => {
    if (BUILD_ID === 'dev') return undefined
    let stopped = false
    const check = async () => {
      try {
        const v = await fetchVersion()
        if (stopped || !v?.build || v.build === BUILD_ID) return
        if (screenRef.current) safeReload('new version')
        else setUpdateAvailable(true)
      } catch { /* offline or no version file: try next time */ }
    }
    const first = setTimeout(check, 30 * 1000)
    const timer = setInterval(check, VERSION_POLL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      clearTimeout(first)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  // screens: reload after a long disconnection
  useEffect(() => {
    if (!screen || connected) return undefined
    const timer = setInterval(() => safeReload('disconnected for too long'), DISCONNECT_RELOAD_MS)
    return () => clearInterval(timer)
  }, [screen, connected])

  // screens: one reload per night (frees memory the browser leaks over days)
  useEffect(() => {
    if (!screen) return undefined
    const timer = setInterval(() => {
      const now = new Date()
      if (now.getHours() !== NIGHTLY_HOUR) return
      let last = 0
      try { last = Number(localStorage.getItem(LAST_RELOAD_KEY)) || 0 } catch { /* ignore */ }
      if (Date.now() - last < 20 * 3600 * 1000) return
      safeReload('nightly refresh')
    }, 5 * 60 * 1000)
    return () => clearInterval(timer)
  }, [screen])

  // feed quiet for a long time while "connected": ask for data again
  const lastRef = useRef(lastUpdated)
  lastRef.current = lastUpdated
  useEffect(() => {
    if (!connected) return undefined
    const timer = setInterval(() => {
      const t = lastRef.current?.getTime?.() || 0
      if (Date.now() - t > STALE_DATA_MS) requestRefresh?.()
    }, 60 * 1000)
    return () => clearInterval(timer)
  }, [connected, requestRefresh])

  return { updateAvailable, dismissUpdate: () => setUpdateAvailable(false) }
}

/**
 * Screens can cycle pages: mostly the live dashboard, with short visits
 * to the other pages. Returns the progress (0–1) of the current slot.
 */
export function useRotation({ enabled, pages, liveSeconds, pageSeconds, activePage, setActivePage }) {
  const [slotStart, setSlotStart] = useState(() => Date.now())
  const idxRef = useRef(0)
  const list = (pages || []).filter((p) => p && p !== 'Live Dashboard')

  useEffect(() => { setSlotStart(Date.now()) }, [activePage])

  useEffect(() => {
    if (!enabled || list.length === 0) return undefined
    const onLive = activePage === 'Live Dashboard'
    const ms = Math.max(5, Number(onLive ? liveSeconds : pageSeconds) || 30) * 1000
    const timer = setTimeout(() => {
      if (onLive) {
        const next = list[idxRef.current % list.length]
        idxRef.current += 1
        setActivePage(next)
      } else {
        setActivePage('Live Dashboard')
      }
    }, ms)
    return () => clearTimeout(timer)
    // list is derived from pages; join keeps the dependency stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, activePage, liveSeconds, pageSeconds, list.join('|'), setActivePage])

  return { slotStart, slotMs: Math.max(5, Number(activePage === 'Live Dashboard' ? liveSeconds : pageSeconds) || 30) * 1000 }
}
