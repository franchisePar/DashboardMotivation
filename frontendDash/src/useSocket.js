import { useEffect, useState, useRef, useCallback } from 'react'
import { io } from 'socket.io-client'
import { deviceId, deviceInfo, USAGE_EVENT } from './usage'
import { DISPLAY_EVENT } from './display'

const SOCKET_URL = import.meta.env.VITE_BACKEND_URL || 'https://dashboardmotivation.onrender.com'
// Same backend serves the REST endpoints (e.g. /api/reservations)
export const API_BASE = SOCKET_URL

// The viewer's time zone: "today", "this month" and booking hours are
// computed by the server in the zone of the device that opened the page.
export const VIEWER_TZ = (() => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch { return '' }
})()

/** fetch() for the dashboard API, with the viewer's time zone attached. */
export function apiFetch(path, options) {
  const url = new URL(path, API_BASE.endsWith('/') ? API_BASE : `${API_BASE}/`)
  if (VIEWER_TZ && !url.searchParams.has('tz')) url.searchParams.set('tz', VIEWER_TZ)
  return fetch(url.toString(), options)
}
//const SOCKET_URL = 'http://localhost:5173'
// the page on screen, reported with usage (set by App)
let currentPage = 'Live Dashboard'
let liveSocket = null
export function reportPage(page) {
  currentPage = page
  liveSocket?.emit('usage', { page })
}
export const RELOAD_EVENT = 'dashboard-remote-reload'
export const FLEET_EVENT = 'fleet-changed' // an admin changed the fleet

export function useSocket() {
  const [connected, setConnected]     = useState(false)
  const [data, setData]               = useState(null)
  const [loading, setLoading]         = useState(true)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [newBookings, setNewBookings] = useState([])
  const socketRef = useRef(null)

  const clearNewBooking = useCallback((id) => {
    setNewBookings(prev => prev.filter(b => b.id !== id))
  }, [])

  const requestRefresh = useCallback(() => {
    if (socketRef.current) socketRef.current.emit('request_refresh')
  }, [])

  useEffect(() => {
    const socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      query: { tz: VIEWER_TZ },
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    })
    socketRef.current = socket

    liveSocket = socket
    const hello = () => {
      const id = deviceId()
      if (id) socket.emit('hello', { deviceId: id, page: currentPage, ...deviceInfo() })
    }
    const infoChanged = () => socket.emit('usage', { page: currentPage, info: deviceInfo() })
    window.addEventListener(USAGE_EVENT, infoChanged)
    window.addEventListener(DISPLAY_EVENT, infoChanged)
    // an admin asked open screens to reload (Admin → Usage)
    socket.on('fleet_changed', () => window.dispatchEvent(new CustomEvent(FLEET_EVENT)))
    socket.on('reload_screens', (msg) => window.dispatchEvent(new CustomEvent(RELOAD_EVENT, { detail: msg })))

    socket.on('connect', () => {
      hello()
      setConnected(true)
      console.log('Socket connected:', socket.id)
    })

    socket.on('disconnect', () => {
      setConnected(false)
    })

    socket.on('loading', () => {
      setLoading(true)
    })

    socket.on('dashboard_update', (payload) => {
      setData(payload)
      setLoading(false)
      setLastUpdated(new Date())
    })

    socket.on('new_booking', ({ booking, timestamp }) => {
      // Simple validation
      if (!booking || !booking.status) {
        console.log('Invalid booking notification:', booking)
        return
      }

      const status = (booking.status || '').toString().toUpperCase().trim()
      const isConfirmed = status === 'CONFIRMED'
      const isCanceled = status === 'CANCELED' || status === 'CANCELLED'

      // Only show notifications for Confirmed or Canceled
      if (!isConfirmed && !isCanceled) {
        console.log('Skipping notification for status:', status)
        return
      }

      const notif = {
        id: `notif-${Date.now()}-${Math.random()}`,
        booking: {
          ...booking,
          status: isCanceled ? 'CANCELED' : 'CONFIRMED', // normalize
        },
        timestamp,
      }

      setNewBookings(prev => [notif, ...prev].slice(0, 5))

      // Auto-dismiss after 8 seconds
      setTimeout(() => {
        clearNewBooking(notif.id)
      }, 8000)
    })

    socket.on('error', (err) => {
      console.error('Socket error:', err)
    })

    return () => {
      window.removeEventListener(USAGE_EVENT, infoChanged)
      window.removeEventListener(DISPLAY_EVENT, infoChanged)
      if (liveSocket === socket) liveSocket = null
      socket.disconnect()
    }
  }, [clearNewBooking])

  return { connected, data, loading, lastUpdated, newBookings, clearNewBooking, requestRefresh }
}
