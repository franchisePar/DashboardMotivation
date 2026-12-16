import { useEffect, useState, useRef, useCallback } from 'react'
import { io } from 'socket.io-client'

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

    socket.on('connect', () => {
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
      socket.disconnect()
    }
  }, [clearNewBooking])

  return { connected, data, loading, lastUpdated, newBookings, clearNewBooking, requestRefresh }
}
