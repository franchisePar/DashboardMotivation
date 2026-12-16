import { useEffect, useState } from 'react'
import { RefreshCw, Search, Bell } from 'lucide-react'
import { BrandLogo } from './BrandLogo'

export function Header({ connected, lastUpdated, onRefresh, alertCount = 0, alertLevel, onAlerts }) {
  const [now, setNow] = useState(new Date())
  const [spinning, setSpinning] = useState(false)

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const timeStr = now.toLocaleTimeString('en-US', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  })

  const dateStr = now.toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  })

  const lastSync = lastUpdated
    ? lastUpdated.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    : null

  const handleRefresh = () => {
    setSpinning(true)
    onRefresh?.()
    setTimeout(() => setSpinning(false), 700)
  }

  return (
    <header className="topbar glass-panel">
      <div className="topbar__brands">
        <BrandLogo brand="united" height={24} />
        <span className="topbar__divider" aria-hidden="true" />
        <img src="/assets/logos/Movis_Logo_BG.png" alt="MOVIS" className="topbar__logo" />
        <span className="topbar__divider" aria-hidden="true" />
        <img src="/assets/logos/Drivo_Logo_BG.png" alt="DRIVO" className="topbar__logo" />
      </div>

      <label className="topbar__search">
        <Search size={16} className="topbar__search-icon" />
        <input
          type="text"
          placeholder="Search location, airport, booking, confirmation..."
          aria-label="Search"
        />
      </label>

      <div className="topbar__right">
        {connected ? (
          <div className="topbar__status topbar__status--live" title={lastSync ? `Last update ${lastSync}` : 'Connected'}>
            <span className="live-dot" />
            LIVE
          </div>
        ) : (
          <div className="topbar__status topbar__status--offline" title="Reconnecting…">
            <span className="topbar__status-dot" />
            OFFLINE
          </div>
        )}

        <button
          className="glass-icon-btn topbar__bell"
          title={alertCount ? `${alertCount} new alert${alertCount === 1 ? '' : 's'}` : 'Alerts'}
          aria-label={alertCount ? `Alerts: ${alertCount} new` : 'Alerts'}
          onClick={onAlerts}
        >
          <Bell size={18} />
          {alertCount > 0 && <span className="topbar__badge" data-level={alertLevel}>{alertCount > 9 ? '9+' : alertCount}</span>}
        </button>

        <div className="topbar__clock">
          <div className="topbar__time">{timeStr}</div>
          <div className="topbar__date">{dateStr}</div>
        </div>

        <button
          onClick={handleRefresh}
          title="Refresh now"
          aria-label="Refresh now"
          className={`glass-icon-btn topbar__refresh ${spinning ? 'is-spinning' : ''}`}
        >
          <RefreshCw size={16} />
        </button>
      </div>
    </header>
  )
}
