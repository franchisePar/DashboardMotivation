import { useMemo } from 'react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, CartesianGrid } from 'recharts'
import { BarChart3 } from 'lucide-react'

const pad2 = (v) => String(v).padStart(2, '0')

const CustomTooltip = ({ active, payload, label }) => {
  if (active && payload && payload.length) {
    const value = payload[0].value
    return (
      <div className="chart-tooltip">
        <div className="chart-tooltip__label">
          {pad2(label)}:00 – {pad2(label)}:59
        </div>
        <div className="chart-tooltip__value">
          <span className="chart-tooltip__swatch" />
          {value} booking{value === 1 ? '' : 's'}
        </div>
      </div>
    )
  }
  return null
}

export function HourlyChart({ data }) {
  const maxVal = Math.max(...data.map(d => d.bookings), 1)
  const currentHour = new Date().getHours()

  const { total, peak } = useMemo(() => {
    let sum = 0
    let best = null
    data.forEach((d) => {
      sum += d.bookings || 0
      if (d.bookings > 0 && (!best || d.bookings > best.bookings)) best = d
    })
    return { total: sum, peak: best }
  }, [data])

  return (
    <div className="hourly-card glass-panel glass-panel--interactive">
      <div className="hourly-card__header">
        <div className="glass-title">
          <span className="glass-title__icon"><BarChart3 size={15} /></span>
          Reservations This Hour
        </div>
        <div className="hourly-card__stats">
          <span className="hourly-card__stat">
            <span className="hourly-card__stat-label">Today</span>
            <strong>{total.toLocaleString()}</strong>
          </span>
          {peak && (
            <span className="hourly-card__stat">
              <span className="hourly-card__stat-label">Peak</span>
              <strong>{pad2(peak.hour)}h · {peak.bookings}</strong>
            </span>
          )}
        </div>
      </div>
      <div className="hourly-card__chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 6, left: -22, bottom: 0 }} barCategoryGap="22%">
            <defs>
              <linearGradient id="hourlyBarGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--bar-top)" stopOpacity={1} />
                <stop offset="100%" stopColor="var(--bar-bottom)" stopOpacity={0.55} />
              </linearGradient>
              <linearGradient id="hourlyBarGradientActive" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--bar-active-top)" stopOpacity={1} />
                <stop offset="100%" stopColor="var(--bar-top)" stopOpacity={0.7} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 5" />
            <XAxis
              dataKey="hour"
              tick={{ fill: 'var(--muted)', fontSize: 10.5, fontFamily: 'var(--font-ui)' }}
              tickFormatter={(v) => `${pad2(v)}h`}
              axisLine={{ stroke: 'var(--chart-axis)' }}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={4}
            />
            <YAxis
              tick={{ fill: 'var(--muted)', fontSize: 10.5, fontFamily: 'var(--font-ui)' }}
              axisLine={false}
              tickLine={false}
              allowDecimals={false}
            />
            <Tooltip
              content={<CustomTooltip />}
              cursor={{ fill: 'var(--chart-cursor)', radius: 6 }}
              wrapperStyle={{ outline: 'none' }}
            />
            <Bar dataKey="bookings" radius={[5, 5, 2, 2]} animationDuration={900} animationEasing="ease-out" className="hourly-card__bars">
              {data.map((entry, index) => (
                <Cell
                  key={`cell-${index}`}
                  fill={
                    entry.bookings > 0
                      ? (entry.hour === currentHour ? 'url(#hourlyBarGradientActive)' : 'url(#hourlyBarGradient)')
                      : 'var(--bar-empty)'
                  }
                  fillOpacity={entry.bookings > 0 ? 0.7 + (entry.bookings / maxVal) * 0.3 : 1}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
