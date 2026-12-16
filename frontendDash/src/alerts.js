// Alerts from the server (/api/alerts), refreshed every minute and when new
// data arrives. "Seen" alerts are remembered on this device.
import { useCallback, useEffect, useState } from 'react'
import { apiFetch } from './useSocket'

const SEEN_KEY = 'alertsSeen'
const SEEN_EVENT = 'alerts-seen'
const readSeen = () => { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')) } catch { return new Set() } }

export function markSeen(ids) {
  const seen = readSeen()
  ids.forEach((id) => seen.add(id))
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-500))) } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent(SEEN_EVENT))
}

export function useAlerts(refreshKey) {
  const [alerts, setAlerts] = useState(null)
  const [error, setError] = useState(null)
  const [seen, setSeen] = useState(readSeen)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    const controller = new AbortController()
    apiFetch('/api/alerts', { signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error(`Server responded ${r.status}`); return r.json() })
      .then((d) => { setAlerts(d.alerts); setError(null) })
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message) })
    return () => controller.abort()
  }, [refreshKey, tick])
  useEffect(() => {
    const iv = setInterval(reload, 60000)
    const onSeen = () => setSeen(readSeen())
    window.addEventListener(SEEN_EVENT, onSeen)
    window.addEventListener('storage', onSeen)
    return () => { clearInterval(iv); window.removeEventListener(SEEN_EVENT, onSeen); window.removeEventListener('storage', onSeen) }
  }, [reload])

  const unseen = (alerts || []).filter((a) => !seen.has(a.id))
  const important = unseen.filter((a) => a.level === 'critical' || a.level === 'warning')
  return { alerts, error, seen, unseen, important, reload }
}
