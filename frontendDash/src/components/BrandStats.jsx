import { useMemo, useState, useEffect } from 'react'
import { TrendingUp, TrendingDown } from 'lucide-react'

const BRAND_CONFIG = {
  UNITED: { 
    color: '#0f27a2',
    colorDark: '#ffffff',
    ringColor: '#0f27a2',
    ringColorDark: '#3d63ff',
    logo: '/assets/logos/United_Logo_BG.png',
    logoDark: '/assets/logos/united-white-Logo.png',
  },
  MOVIS:  { 
    color: '#f94231',
    colorDark: '#f94231',
    ringColor: '#f94231',
    ringColorDark: '#f94231',
    logo: '/assets/logos/Movis_Logo_BG.png',
    logoDark: '/assets/logos/Movis_Logo_BG.png',
  },
  DRIVO:  { 
    color: '#6a8f00', // deeper lime keeps the figure readable on light glass
    colorDark: '#c8fa1b',
    ringColor: '#a3c520',
    ringColorDark: '#c8fa1b',
    logo: '/assets/logos/Drivo_Logo_BG.png',
    logoDark: '/assets/logos/Drivo_Logo_BG.png',
  },
}

function Ring({ percentage, color, size = 52 }) {
  const stroke = 4
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const dash = c - (percentage / 100) * c

  return (
    <svg width={size} height={size} style={{ transform: 'rotate(-90deg)', flexShrink: 0 }}>
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="var(--ring-track, var(--border))" strokeWidth={stroke} />
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={stroke}
        strokeLinecap="round" strokeDasharray={c} strokeDashoffset={dash}
        style={{ transition: 'stroke-dashoffset 0.8s ease', filter: `drop-shadow(0 0 4px ${color})` }} />
    </svg>
  )
}

export function BrandStats({ stats }) {
  const [isDark, setIsDark] = useState(false)

  // Listen for theme changes
  useEffect(() => {
    const checkTheme = () => {
      setIsDark(document.documentElement.getAttribute('data-theme') === 'dark')
    }
    checkTheme()
    
    const observer = new MutationObserver(checkTheme)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    
    return () => observer.disconnect()
  }, [])

  const brandData = useMemo(() => {
    const entries = Object.entries(stats)
    const totalToday = entries.reduce((sum, [, d]) => sum + (d?.todayBookings ?? 0), 0) || 1

    return entries.map(([brand, data]) => {
      const config = BRAND_CONFIG[brand] || BRAND_CONFIG.UNITED
      
      const color = isDark ? config.colorDark : config.color
      const ringColor = isDark ? config.ringColorDark : config.ringColor
      const logo = isDark ? config.logoDark : config.logo
      
      const today = data?.todayBookings ?? 0
      const yesterday = data?.yesterdayBookings ?? 0
      const total = data?.totalBookings ?? 0
      const pct = totalToday > 0 ? Math.round((today / totalToday) * 100) : 0
      const change = yesterday > 0 ? ((today - yesterday) / yesterday) * 100 : 0
      const isUp = change >= 0

      return {
        brand,
        logo,
        color,
        ringColor,
        todayBookings: today,
        totalBookings: total,
        percentage: pct,
        changePct: Math.abs(change).toFixed(1),
        isUp,
      }
    })
  }, [stats, isDark])

  return (
    <div className="brand-stats-bar">
      {brandData.map((b) => (
        <div key={b.brand} className="brand-stats-bar__item" style={{ '--brand': b.ringColor }}>
          <div className="brand-stats-bar__ring">
            <Ring percentage={b.percentage} color={b.ringColor} size={48} />
            <span className="brand-stats-bar__pct" style={{ color: b.color }}>
              {b.percentage}%
            </span>
          </div>

          <div className="brand-stats-bar__main">
            <img
              src={b.logo}
              alt={b.brand}
              className="brand-stats-bar__logo"
              style={{
                filter: isDark && b.brand === 'UNITED' ? 'brightness(0) invert(1)' : 'none',
              }}
              onError={(e) => {
                e.target.style.display = 'none'
              }}
            />
            <div className="brand-stats-bar__numbers">
              <span className="brand-stats-bar__value" style={{ color: b.color }}>
                {b.todayBookings.toLocaleString()}
              </span>
              <span className="brand-stats-bar__sub">
                {b.totalBookings > 0 ? `${b.totalBookings.toLocaleString()} total` : 'Bookings'}
              </span>
            </div>
          </div>

          <div className={`brand-stats-bar__trend ${b.isUp ? 'is-up' : 'is-down'}`}>
            {b.isUp ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
            <span>{b.changePct}%</span>
          </div>
        </div>
      ))}
    </div>
  )
}
