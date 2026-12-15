import { useId } from 'react'
import { TrendingUp, TrendingDown } from 'lucide-react'

export function StatCard({ label, value, icon, color, trend, trendValue, sub, sparklineColor }) {
  const points = [10, 25, 20, 35, 30, 45, 40, 55, 50, 60]
  const max = Math.max(...points)
  const min = Math.min(...points)
  const range = max - min || 1
  const width = 120
  const height = 40
  const pad = 3 // keep the stroke from clipping at the edges
  const coords = points.map((p, i) => [
    (i / (points.length - 1)) * width,
    pad + (height - pad * 2) - ((p - min) / range) * (height - pad * 2),
  ])
  const path = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ')
  const area = `${path} L${width},${height} L0,${height} Z`
  const [lastX, lastY] = coords[coords.length - 1]

  const gradId = `spark-${useId().replace(/:/g, '')}`
  const accent = sparklineColor || color

  return (
    <div className="stat-card glass-panel glass-panel--interactive glass-sheen" style={{ '--accent': color }}>
      <span className="stat-card__glow" aria-hidden="true" />

      <div className="stat-card__header">
        <span className="stat-card__label">{label}</span>
        <span className="stat-card__icon">{icon}</span>
      </div>

      <div className="stat-card__body">
        <div className="stat-card__value">
          {typeof value === 'number' ? value.toLocaleString() : value}
        </div>
        {sub && <div className="stat-card__sub">{sub}</div>}
      </div>

      <div className="stat-card__footer">
        {trend && trendValue ? (
          <span className={`stat-card__trend stat-card__trend--${trend}`}>
            {trend === 'down' ? <TrendingDown size={12} /> : <TrendingUp size={12} />}
            {trendValue}
          </span>
        ) : <span />}
        <svg className="stat-card__sparkline" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accent} stopOpacity="0.35" />
              <stop offset="100%" stopColor={accent} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={area} fill={`url(#${gradId})`} stroke="none" />
          <path
            className="stat-card__spark-line"
            d={path}
            fill="none"
            stroke={accent}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <circle cx={lastX} cy={lastY} r="2.6" fill={accent} className="stat-card__spark-dot" />
        </svg>
      </div>
    </div>
  )
}
