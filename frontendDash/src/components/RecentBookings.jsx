import { useEffect, useRef, useState } from 'react'
import { brandColor, statusColor, countryFlagUrl, formatTime, brandLogo } from '../format'
import './RecentBookings.css'
import { BrandLogo } from './BrandLogo'

const MAX_BOOKINGS = 30

export function RecentBookings({ bookings: incomingBookings }) {
  const listRef = useRef(null)
  const [allBookings, setAllBookings] = useState([])
  const [selectedKey, setSelectedKey] = useState(null)

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = 0
    }
  }, [allBookings.length])

  useEffect(() => {
    if (!incomingBookings) return
    const newBookings = Array.isArray(incomingBookings) ? incomingBookings : [incomingBookings]

    if (newBookings.length > 0) {
      setAllBookings(prev => {
        if (newBookings.length >= 10) {
          return newBookings.slice(0, MAX_BOOKINGS)
        }
        const merged = [...newBookings, ...prev]
        const seen = new Set()
        const unique = merged.filter(b => {
          const key = `${b.reservationNumber || b.id}-${b.receivedAt || b.receivedAtDate}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        return unique.slice(0, MAX_BOOKINGS)
      })
    }
  }, [incomingBookings])

  const getBrandClass = (brand) => {
    const b = (brand || '').toUpperCase()
    if (b === 'UNITED') return 'feed-card__brand--united'
    if (b === 'MOVIS') return 'feed-card__brand--movis'
    if (b === 'DRIVO') return 'feed-card__brand--drivo'
    return ''
  }

  const getStatusClass = (status) => {
    const s = (status || '').toLowerCase()
    if (s.includes('confirm')) return 'feed-card__status--confirmed'
    if (s.includes('cancel')) return 'feed-card__status--cancelled'
    if (s.includes('pending')) return 'feed-card__status--pending'
    return 'feed-card__status--confirmed'
  }

  return (
    <div className="live-feed glass-panel">
      <div className="live-feed__header">
        <div className="live-feed__heading">
          <span className="live-feed__title">Live Feed</span>
          <span className="live-feed__count">{allBookings.length} latest</span>
        </div>
        <span className="live-feed__badge"><span className="live-dot" />LIVE</span>
      </div>
      <div ref={listRef} className="live-feed__list glass-scroll">
        {allBookings.map((b, i) => {
          const isNew = i === 0
          const flagUrl = countryFlagUrl(b.country)
          const logoUrl = brandLogo(b.brand)
          const timeStr = b.receivedAtDate
            ? formatTime(b.receivedAtDate.toISOString?.() || b.receivedAtDate)
            : b.receivedAt
              ? formatTime(b.receivedAt)
              : '—'

          const rowKey = b.id || `${b.reservationNumber}-${i}`
          const isSelected = selectedKey === rowKey

          return (
            <div
              key={rowKey}
              className={`feed-card glass-chip ${isNew ? 'feed-card--new' : ''} ${isSelected ? 'feed-card--selected' : ''}`}
              onClick={() => setSelectedKey(isSelected ? null : rowKey)}
              aria-selected={isSelected}
              data-brand={(b.brand || 'UNITED').toUpperCase()}
            >
              <span className="feed-card__time">{timeStr}</span>
              <span className="feed-card__flag-wrap">
                <img
                  src={flagUrl}
                  className="feed-card__flag"
                  alt={b.country || ''}
                  onError={(e) => { e.target.style.display = 'none' }}
                />
              </span>
              <div className="feed-card__main">
                <div className="feed-card__loc">
                  {b.country || '—'}  {/*b.locationCode || b.city || 'UNK'*/}
                </div>
                <div className="feed-card__res">{b.reservationNumber || '—'}</div>
              </div>
              <span className="feed-card__logo">
                <BrandLogo brand={(b.brand || 'united').toLowerCase()} height={14} />
              </span>
              <span
                className={`feed-card__brand ${getBrandClass(b.brand)}`}
                style={{ display: 'none' }}
              >
                {(b.brand || 'UNITED').toUpperCase() === 'UNITED' ? 'United' :
                 (b.brand || '').toUpperCase() === 'MOVIS' ? 'MOVIS.' :
                 (b.brand || '').toUpperCase() === 'DRIVO' ? 'DRIVO' : b.brand}
              </span>
              <span className={`feed-card__status ${getStatusClass(b.status)}`} title={b.status || 'Unknown'} />
            </div>
          )
        })}
        {allBookings.length === 0 && (
          <div className="feed-card feed-card--empty">
            No bookings yet today
          </div>
        )}
      </div>
    </div>
  )
}
