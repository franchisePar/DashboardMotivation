import { useEffect, useMemo, useState } from 'react'
import {
  ResponsiveContainer, LineChart, Line, AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts'
import {
  CalendarCheck, Wallet, Receipt, CalendarRange, XCircle, Hourglass, Download, ArrowUpRight,
  ArrowDownRight, Minus, TrendingUp, MapPin, Car, Ban, Clock, Lightbulb, RefreshCw, Info, Handshake,
} from 'lucide-react'
import { apiFetch } from '../useSocket'
import { countryFlagUrl } from '../format'
import { BrandLogo } from './BrandLogo'
import { displayCountry } from './CountryPicker'
import { getSettings } from '../settings'
import './AnalyticsPage.css'

const BRANDS = ['UNITED', 'MOVIS', 'DRIVO']
const BRAND_NAME = { UNITED: 'United', MOVIS: 'Movis', DRIVO: 'Drivo' }
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const ymd = (d) => d.toLocaleDateString('sv-SE')
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const PRESETS = [
  { id: '7d', label: '7 days', range: () => [addDays(new Date(), -6), new Date()] },
  { id: '30d', label: '30 days', range: () => [addDays(new Date(), -29), new Date()] },
  { id: '90d', label: '90 days', range: () => [addDays(new Date(), -89), new Date()] },
  { id: 'month', label: 'This month', range: () => { const n = new Date(); return [new Date(n.getFullYear(), n.getMonth(), 1), n] } },
  { id: 'lastmonth', label: 'Last month', range: () => { const n = new Date(); return [new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 0)] } },
  { id: 'ytd', label: 'This year', range: () => { const n = new Date(); return [new Date(n.getFullYear(), 0, 1), n] } },
  { id: 'all', label: 'All time', range: () => [null, new Date()] },
  { id: 'custom', label: 'Custom' },
]

function useTheme() {
  const read = () => document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
  const [theme, setTheme] = useState(read)
  useEffect(() => {
    const obs = new MutationObserver(() => setTheme(read()))
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])
  return theme
}

const palette = (theme) => ({
  UNITED: theme === 'dark' ? '#4f72ff' : '#2f4bd8',
  MOVIS: '#f4512a',
  DRIVO: theme === 'dark' ? '#b8f52a' : '#7fae0a',
  accent: theme === 'dark' ? '#5b8cff' : '#2563eb',
  green: '#10b981',
  red: '#ef4444',
  amber: '#f59e0b',
  grid: theme === 'dark' ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.07)',
  axis: theme === 'dark' ? '#7d8aa5' : '#64748b',
  series: theme === 'dark'
    ? ['#5b8cff', '#f4512a', '#b8f52a', '#a78bfa', '#22d3ee', '#f59e0b', '#f472b6', '#94a3b8']
    : ['#2563eb', '#f4512a', '#7fae0a', '#7c3aed', '#0891b2', '#d97706', '#db2777', '#64748b'],
})

const fmtInt = (n) => (n == null ? '—' : Math.round(n).toLocaleString())
const fmtMoney = (n, cur, compact = false) => {
  if (n == null) return '—'
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'EUR', maximumFractionDigits: compact && n >= 10000 ? 1 : 0, notation: compact && n >= 10000 ? 'compact' : 'standard' }).format(n)
  } catch { return `${Math.round(n).toLocaleString()} ${cur || ''}` }
}
const fmtBucket = (key, g) => {
  if (!key) return ''
  if (g === 'month') return new Date(`${key}-01T12:00:00`).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })
  const d = new Date(`${key}T12:00:00`)
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
const fmtRange = (a, b) => {
  const o = { day: 'numeric', month: 'short', year: 'numeric' }
  return `${new Date(`${a}T12:00:00`).toLocaleDateString(undefined, o)} – ${new Date(`${b}T12:00:00`).toLocaleDateString(undefined, o)}`
}

function Delta({ value, invert = false, suffix = '%', label = 'vs prev. period' }) {
  if (value == null) return <span className="an-delta an-delta--none">new · no data before</span>
  const good = invert ? value < 0 : value > 0
  const flat = value === 0
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight
  return (
    <span className={`an-delta ${flat ? '' : good ? 'is-good' : 'is-bad'}`}>
      <Icon size={12} /> {value > 0 ? '+' : ''}{value}{suffix} <em>{label}</em>
    </span>
  )
}

function Card({ title, icon: Icon, action, className = '', children }) {
  return (
    <section className={`an-card glass-panel ${className}`}>
      <header className="an-card__head">
        <h2>{Icon && <Icon size={15} />}{title}</h2>
        {action}
      </header>
      {children}
    </section>
  )
}

function ChartTooltip({ active, payload, label, formatLabel, formatValue }) {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip__label">{formatLabel ? formatLabel(label, payload) : label}</div>
      {payload.map((p) => (
        <div key={p.dataKey || p.name} className="an-tip-row">
          <span className="an-tip-dot" style={{ background: p.color || p.payload?.fill }} />
          {p.name}
          <strong>{formatValue ? formatValue(p.value, p) : fmtInt(p.value)}</strong>
        </div>
      ))}
    </div>
  )
}

function Donut({ data, colors, center, sub }) {
  const total = data.reduce((s, d) => s + d.value, 0)
  return (
    <div className="an-donut">
      <div className="an-donut__chart">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={total ? data : [{ name: 'none', value: 1 }]} dataKey="value" nameKey="name" innerRadius="66%" outerRadius="96%" paddingAngle={total ? 2 : 0} stroke="none" startAngle={90} endAngle={-270} isAnimationActive={false}>
              {(total ? data : [{}]).map((d, i) => <Cell key={i} fill={total ? colors[i % colors.length] : 'var(--chip-bg-hover)'} />)}
            </Pie>
            {total > 0 && <Tooltip content={<ChartTooltip formatValue={(v) => `${fmtInt(v)} (${Math.round((v / total) * 1000) / 10}%)`} />} />}
          </PieChart>
        </ResponsiveContainer>
        <div className="an-donut__center"><strong>{center}</strong><span>{sub}</span></div>
      </div>
      <ul className="an-legend">
        {data.map((d, i) => (
          <li key={d.name}>
            <span className="an-legend__dot" style={{ background: colors[i % colors.length] }} />
            <span className="an-legend__name">{d.name}</span>
            <span className="an-legend__value">{fmtInt(d.value)} <em>({total ? Math.round((d.value / total) * 1000) / 10 : 0}%)</em></span>
          </li>
        ))}
        {data.length === 0 && <li className="an-muted">No data in this period</li>}
      </ul>
    </div>
  )
}

function Bars({ items, color, max, renderLabel, getValue = (i) => i.count, formatValue = fmtInt, empty }) {
  const top = max ?? Math.max(1, ...items.map(getValue))
  if (!items.length) return <p className="an-empty">{empty}</p>
  return (
    <ul className="an-bars">
      {items.map((it, i) => (
        <li key={it.key || i}>
          <span className="an-bars__label">{renderLabel(it, i)}</span>
          <span className="an-bars__track"><span style={{ width: `${Math.max(2, (getValue(it) / top) * 100)}%`, background: typeof color === 'function' ? color(it, i) : color }} /></span>
          <span className="an-bars__value">{formatValue(getValue(it), it)}</span>
        </li>
      ))}
    </ul>
  )
}

function buildInsights(d) {
  if (!d) return []
  const out = []
  const k = d.kpis
  if (k.reservations.change != null && k.reservations.prev > 0) {
    out.push({ icon: TrendingUp, tone: k.reservations.change >= 0 ? 'good' : 'bad', text: `Reservations ${k.reservations.change >= 0 ? 'increased' : 'decreased'} by ${Math.abs(k.reservations.change)}% compared with the previous ${d.range.days} days.` })
  }
  const loc = d.topLocations[0]
  const totalConfirmed = k.reservations.value || 0
  if (loc) out.push({ icon: MapPin, tone: 'info', text: `${loc.name}${loc.code ? ` (${loc.code})` : ''} is the top pick-up location with ${fmtInt(loc.count)} reservations.` })
  const growth = [...d.byBrand].filter((b) => b.change != null && b.count > 0).sort((a, b) => b.change - a.change)[0]
  if (growth && growth.change > 0) out.push({ icon: ArrowUpRight, tone: 'good', text: `${BRAND_NAME[growth.brand]} grew fastest: +${growth.change}% reservations.` })
  const car = d.carGroups[0]
  if (car && totalConfirmed) out.push({ icon: Car, tone: 'warn', text: `${car.name} is the most booked car group (${Math.round((car.count / totalConfirmed) * 100)}% of reservations).` })
  const broker = d.brokers[0]
  if (broker && totalConfirmed) out.push({ icon: Handshake, tone: 'info', text: `${broker.name} brought the most bookings (${Math.round((broker.count / totalConfirmed) * 100)}%).` })
  if (k.cancellationRate.total > 0) out.push({ icon: Ban, tone: k.cancellationRate.change <= 0 ? 'good' : 'bad', text: `Cancellation rate is ${k.cancellationRate.value}% (${k.cancellationRate.change <= 0 ? 'down' : 'up'} ${Math.abs(k.cancellationRate.change)} pts).` })
  let best = null
  d.heatmap.forEach((row, di) => row.forEach((v, h) => { if (v && (!best || v > best.v)) best = { v, di, h } }))
  if (best) out.push({ icon: Clock, tone: 'info', text: `Busiest booking slot: ${DAYS[best.di]} ${String(best.h).padStart(2, '0')}:00–${String(best.h).padStart(2, '0')}:59.` })
  return out.slice(0, 6)
}

function exportCsv(d, brand) {
  const esc = (v) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const lines = []
  const row = (...cells) => lines.push(cells.map(esc).join(','))
  row('Analytics report', fmtRange(d.range.from, d.range.to), `Brand: ${brand === 'ALL' ? 'All' : BRAND_NAME[brand]}`)
  row()
  row('KPI', 'Value', 'Change vs previous period')
  row('Reservations (confirmed)', d.kpis.reservations.value, d.kpis.reservations.change)
  row(`Revenue (${d.currency})`, d.kpis.revenue.value, d.kpis.revenue.change)
  row(`Average booking value (${d.currency})`, d.kpis.avgBookingValue.value, d.kpis.avgBookingValue.change)
  row('Average rental days', d.kpis.avgRentalDays.value, d.kpis.avgRentalDays.change)
  row('Cancellation rate %', d.kpis.cancellationRate.value, d.kpis.cancellationRate.change)
  row('Average booking lead time (days)', d.kpis.avgLeadDays.value, d.kpis.avgLeadDays.change)
  row()
  row('Period', 'United', 'Movis', 'Drivo', 'Total', 'Cancelled', `Revenue (${d.currency})`)
  d.trend.forEach((t) => row(t.key, t.UNITED, t.MOVIS, t.DRIVO, t.total, t.cancelled, t.revenue))
  const table = (title, items, name) => {
    row(); row(title, 'Reservations', `Revenue (${d.currency})`, 'United', 'Movis', 'Drivo')
    items.forEach((i) => row(name(i), i.count, i.revenue, i.UNITED, i.MOVIS, i.DRIVO))
  }
  table('Pick-up location', d.topLocations, (i) => `${i.name}${i.code ? ` (${i.code})` : ''}`)
  table('Country', d.topCountries, (i) => i.country)
  table('Car group', d.carGroups, (i) => i.name)
  table('Broker', d.brokers, (i) => i.name)
  row(); row('Status', 'Count'); d.byStatus.forEach((s) => row(s.status, s.count))
  row(); row('Booking hour', ...DAYS); for (let h = 0; h < 24; h++) row(`${String(h).padStart(2, '0')}:00`, ...d.heatmap.map((r) => r[h]))
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `analytics_${d.range.from}_${d.range.to}${brand === 'ALL' ? '' : `_${brand.toLowerCase()}`}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function AnalyticsPage({ refreshKey }) {
  const theme = useTheme()
  const C = palette(theme)
  // starting period and brand come from Settings
  const initial = useMemo(() => {
    const s = getSettings()
    const p = PRESETS.find((x) => x.id === s.analyticsPeriod && x.range) || PRESETS[1]
    const [a, b] = p.range()
    return { preset: p.id, from: a ? ymd(a) : '', to: ymd(b), brand: s.defaultBrand || 'ALL' }
  }, [])
  const [preset, setPreset] = useState(initial.preset)
  const [from, setFrom] = useState(initial.from)
  const [to, setTo] = useState(initial.to)
  const [brand, setBrand] = useState(initial.brand)
  const [granularity, setGranularity] = useState('auto')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [tick, setTick] = useState(0)

  const choosePreset = (id) => {
    setPreset(id)
    const p = PRESETS.find((x) => x.id === id)
    if (p?.range) {
      const [a, b] = p.range()
      setFrom(a ? ymd(a) : '')
      setTo(ymd(b))
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    const params = new URLSearchParams({ to })
    if (preset === 'all') params.set('range', 'all')
    else if (from) params.set('from', from)
    if (brand !== 'ALL') params.set('brand', brand)
    if (granularity !== 'auto') params.set('granularity', granularity)
    apiFetch(`/api/analytics?${params}`, { signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error(`Server responded ${r.status}`); return r.json() })
      .then((json) => { setData(json); setLoading(false) })
      .catch((err) => { if (err.name !== 'AbortError') { setError(err.message); setLoading(false) } })
    return () => controller.abort()
  }, [from, to, preset, brand, granularity, refreshKey, tick])

  const d = data
  const cur = d?.currency || 'EUR'
  const g = d?.range.granularity || 'day'
  const insights = useMemo(() => buildInsights(d), [d])
  const brandsShown = brand === 'ALL' ? BRANDS : [brand]

  const kpis = d ? [
    { icon: CalendarCheck, tone: 'blue', label: 'Total reservations', value: fmtInt(d.kpis.reservations.value), delta: <Delta value={d.kpis.reservations.change} /> },
    { icon: Wallet, tone: 'green', label: 'Total revenue', value: fmtMoney(d.kpis.revenue.value, cur), delta: <Delta value={d.kpis.revenue.change} />, hint: d.kpis.revenue.corrected ? `incl. ${d.kpis.revenue.corrected > 0 ? '+' : ''}${fmtMoney(d.kpis.revenue.corrected, cur)} entered by the admins` : d.kpis.revenue.priced < d.kpis.reservations.value ? `${fmtInt(d.kpis.revenue.priced)} of ${fmtInt(d.kpis.reservations.value)} bookings have a price` : null },
    { icon: Receipt, tone: 'purple', label: 'Avg booking value', value: fmtMoney(d.kpis.avgBookingValue.value, cur), delta: <Delta value={d.kpis.avgBookingValue.change} /> },
    { icon: CalendarRange, tone: 'amber', label: 'Avg rental days', value: d.kpis.avgRentalDays.value ?? '—', unit: d.kpis.avgRentalDays.value != null ? 'days' : '', delta: <Delta value={d.kpis.avgRentalDays.change} /> },
    { icon: Hourglass, tone: 'cyan', label: 'Booked in advance', value: d.kpis.avgLeadDays.value ?? '—', unit: d.kpis.avgLeadDays.value != null ? 'days' : '', delta: <Delta value={d.kpis.avgLeadDays.change} /> },
    { icon: XCircle, tone: 'red', label: 'Cancellation rate', value: `${d.kpis.cancellationRate.value}%`, delta: <Delta value={d.kpis.cancellationRate.change} invert suffix=" pts" />, hint: `${fmtInt(d.kpis.cancellationRate.cancelled)} of ${fmtInt(d.kpis.cancellationRate.total)} bookings` },
  ] : []

  const statusColor = (s) => (/CANCEL/.test(s) ? C.red : s === 'CONFIRMED' ? C.accent : C.amber)
  const heatMax = d ? Math.max(1, ...d.heatmap.flat()) : 1
  const granSelect = (
    <select className="an-select" value={granularity} onChange={(e) => setGranularity(e.target.value)} aria-label="Group by">
      <option value="auto">Auto ({g === 'day' ? 'daily' : g === 'week' ? 'weekly' : 'monthly'})</option>
      <option value="day">Daily</option>
      <option value="week">Weekly</option>
      <option value="month">Monthly</option>
    </select>
  )

  return (
    <main className="an-page">
      {/* ── Header ── */}
      <section className="an-head glass-panel">
        <div className="an-head__title">
          <h1>Analytics overview</h1>
          <p>{d ? `${fmtRange(d.range.from, d.range.to)} · compared with ${fmtRange(d.range.prevFrom, d.range.prevTo)}` : 'Every reservation in the sheet, measured'}</p>
        </div>
        <div className="an-head__controls">
          <div className="an-presets" role="group" aria-label="Period">
            {PRESETS.map((p) => (
              <button key={p.id} className={preset === p.id ? 'is-active' : ''} aria-pressed={preset === p.id} onClick={() => choosePreset(p.id)}>{p.label}</button>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="an-range">
              <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
              <span>→</span>
              <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="To" />
            </div>
          )}
          <div className="an-brands" role="group" aria-label="Brand">
            {['ALL', ...BRANDS].map((b) => (
              <button key={b} data-brand={b.toLowerCase()} className={brand === b ? 'is-active' : ''} aria-pressed={brand === b} onClick={() => setBrand(b)}>
                {b !== 'ALL' && <i />}{b === 'ALL' ? 'All brands' : BRAND_NAME[b]}
              </button>
            ))}
          </div>
          <button className="an-export" onClick={() => d && exportCsv(d, brand)} disabled={!d}>
            <Download size={15} /> Export report
          </button>
        </div>
      </section>

      {error && (
        <div className="an-error glass-panel"><Info size={16} /> {error} <button onClick={() => setTick((t) => t + 1)}><RefreshCw size={13} /> Retry</button></div>
      )}

      <div className={`an-scroll glass-scroll ${loading ? 'is-loading' : ''}`}>
        {/* ── KPIs ── */}
        <section className="an-kpis">
          {(d ? kpis : Array.from({ length: 6 })).map((k, i) => k ? (
            <div key={k.label} className="an-kpi glass-panel" data-tone={k.tone}>
              <span className="an-kpi__icon"><k.icon size={20} /></span>
              <div className="an-kpi__body">
                <span className="an-kpi__label">{k.label}</span>
                <span className="an-kpi__value">{k.value}{k.unit && <small> {k.unit}</small>}</span>
                {k.delta}
                {k.hint && <span className="an-kpi__hint">{k.hint}</span>}
              </div>
            </div>
          ) : <div key={i} className="an-kpi an-kpi--skeleton glass-panel" />)}
        </section>

        {d && (
          <div className="an-grid">
            {/* Trend */}
            <Card title="Reservations trend" icon={TrendingUp} className="an-span-5" action={granSelect}>
              <div className="an-inline-legend">
                {brandsShown.map((b) => <span key={b}><i style={{ background: C[b] }} />{BRAND_NAME[b]}</span>)}
              </div>
              <div className="an-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={d.trend} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="key" tickFormatter={(k) => fmtBucket(k, g)} tick={{ fill: C.axis, fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={18} />
                    <YAxis allowDecimals={false} tick={{ fill: C.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTooltip formatLabel={(k) => fmtBucket(k, g) + (g === 'week' ? ' (week)' : '')} />} />
                    {brandsShown.map((b) => (
                      <Line key={b} type="monotone" dataKey={b} name={BRAND_NAME[b]} stroke={C[b]} strokeWidth={2.4} dot={d.trend.length <= 31 ? { r: 2.5, strokeWidth: 0, fill: C[b] } : false} activeDot={{ r: 5 }} isAnimationActive={false} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>

            {/* By brand */}
            <Card title="Reservations by brand" className="an-span-3">
              <Donut
                data={BRANDS.map((b) => ({ name: BRAND_NAME[b], value: d.byBrand.find((x) => x.brand === b)?.count || 0 }))}
                colors={BRANDS.map((b) => C[b])}
                center={fmtInt(d.kpis.reservations.value)}
                sub="Total"
              />
            </Card>

            {/* Revenue */}
            <Card title="Revenue overview" icon={Wallet} className="an-span-4" action={<span className="an-chip">{cur}</span>}>
              <div className="an-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={d.trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="an-rev" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={C.accent} stopOpacity={0.35} />
                        <stop offset="100%" stopColor={C.accent} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="key" tickFormatter={(k) => fmtBucket(k, g)} tick={{ fill: C.axis, fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={18} />
                    <YAxis tickFormatter={(v) => fmtMoney(v, cur, true)} tick={{ fill: C.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
                    <Tooltip content={<ChartTooltip formatLabel={(k) => fmtBucket(k, g)} formatValue={(v) => fmtMoney(v, cur)} />} />
                    <Area type="monotone" dataKey="revenue" name="Revenue" stroke={C.accent} strokeWidth={2.4} fill="url(#an-rev)" isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              {d.otherCurrencies.length > 0 && (
                <p className="an-foot">Also: {d.otherCurrencies.map((c) => `${fmtMoney(c.amount, c.currency)} (${c.count})`).join(' · ')} — shown separately, not converted.</p>
              )}
            </Card>

            {/* Top pick-up locations */}
            <Card title="Top pick-up locations" icon={MapPin} className="an-span-4">
              <Bars
                items={d.topLocations}
                color={C.accent}
                empty="No pick-up locations recorded in this period."
                renderLabel={(l) => <>{l.code && <em className="an-code">{l.code}</em>}<span>{l.name}</span></>}
              />
            </Card>

            {/* Top countries */}
            <Card title="Top countries" className="an-span-4">
              <Bars
                items={d.topCountries.slice(0, 8)}
                color={(_, i) => C.series[i % C.series.length]}
                empty="No countries in this period."
                renderLabel={(c) => <><img className="an-flag" src={countryFlagUrl(c.country)} alt="" loading="lazy" /><span>{displayCountry(c.country)}</span></>}
              />
              {d.topCountries.length > 8 && <p className="an-foot">+ {d.topCountries.length - 8} more · {fmtInt(d.topCountries.slice(8).reduce((s, c) => s + c.count, 0))} reservations</p>}
            </Card>

            {/* Status */}
            <Card title="Reservations by status" className="an-span-4">
              <Donut
                data={d.byStatus.map((s) => ({ name: s.status.charAt(0) + s.status.slice(1).toLowerCase().replace('_', ' '), value: s.count }))}
                colors={d.byStatus.map((s) => statusColor(s.status))}
                center={fmtInt(d.byStatus.reduce((s, x) => s + x.count, 0))}
                sub="Emails"
              />
            </Card>

            {/* Revenue by brand */}
            <Card title="Revenue by brand" className="an-span-5">
              <div className="an-brandrev">
                {d.byBrand.map((b) => (
                  <div key={b.brand} className={`an-brandrev__item ${brand !== 'ALL' && brand !== b.brand ? 'is-dim' : ''}`}>
                    <BrandLogo brand={b.brand.toLowerCase()} height={16} />
                    <strong>{fmtMoney(b.revenue, cur)}</strong>
                    <Delta value={b.revenueChange} label="" />
                    <span className="an-muted">{fmtInt(b.count)} reservations</span>
                    <div className="an-spark">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={b.spark.map((v, i) => ({ i, v }))} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
                          <defs>
                            <linearGradient id={`an-sp-${b.brand}`} x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={C[b.brand]} stopOpacity={0.35} />
                              <stop offset="100%" stopColor={C[b.brand]} stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <Area type="monotone" dataKey="v" stroke={C[b.brand]} strokeWidth={1.8} fill={`url(#an-sp-${b.brand})`} isAnimationActive={false} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            {/* Car groups */}
            <Card title="Top car groups" icon={Car} className="an-span-3">
              <Donut
                data={[...d.carGroups.slice(0, 5).map((c) => ({ name: c.name, value: c.count })), ...(d.carGroups.length > 5 ? [{ name: 'Others', value: d.carGroups.slice(5).reduce((s, c) => s + c.count, 0) }] : [])]}
                colors={C.series}
                center={fmtInt(d.carGroups.reduce((s, c) => s + c.count, 0))}
                sub="with group"
              />
            </Card>

            {/* Insights */}
            <Card title="Key insights" icon={Lightbulb} className="an-span-4">
              <ul className="an-insights">
                {insights.map((it, i) => (
                  <li key={i} data-tone={it.tone}><span><it.icon size={15} /></span>{it.text}</li>
                ))}
                {insights.length === 0 && <li className="an-muted">Not enough data in this period yet.</li>}
              </ul>
            </Card>

            {/* Heatmap */}
            <Card title="Peak booking hours" icon={Clock} className="an-span-6" action={<span className="an-muted">When confirmation emails arrive</span>}>
              <div className="an-heat" role="table" aria-label="Bookings by weekday and hour">
                <div className="an-heat__row an-heat__row--head" role="row">
                  <span />
                  {Array.from({ length: 24 }, (_, h) => <span key={h} role="columnheader">{h % 3 === 0 ? String(h).padStart(2, '0') : ''}</span>)}
                </div>
                {d.heatmap.map((row, di) => (
                  <div key={di} className="an-heat__row" role="row">
                    <span role="rowheader">{DAYS[di]}</span>
                    {row.map((v, h) => (
                      <span
                        key={h}
                        role="cell"
                        className="an-heat__cell"
                        title={`${DAYS[di]} ${String(h).padStart(2, '0')}:00 — ${v} booking${v === 1 ? '' : 's'}`}
                        style={{ '--v': v ? 0.12 + (v / heatMax) * 0.88 : 0 }}
                      />
                    ))}
                  </div>
                ))}
                <div className="an-heat__scale"><span>Less</span><i /><span>More</span></div>
              </div>
            </Card>

            {/* Rental length */}
            <Card title="Rental length" icon={CalendarRange} className="an-span-3">
              <div className="an-chart an-chart--short">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d.lengthBands} margin={{ top: 8, right: 4, left: -22, bottom: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: C.axis, fontSize: 10.5 }} axisLine={false} tickLine={false} interval={0} />
                    <YAxis allowDecimals={false} tick={{ fill: C.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ fill: C.grid }} content={<ChartTooltip />} />
                    <Bar dataKey="count" name="Reservations" radius={[6, 6, 0, 0]} isAnimationActive={false}>
                      {d.lengthBands.map((_, i) => <Cell key={i} fill={C.series[i]} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="an-foot">Average {d.kpis.avgRentalDays.value ?? '—'} days · {fmtInt(d.kpis.avgRentalDays.sample)} bookings with dates</p>
            </Card>

            {/* Brokers */}
            <Card title="Top brokers" icon={Handshake} className="an-span-3">
              <Bars
                items={d.brokers.slice(0, 6)}
                color={(_, i) => C.series[(i + 3) % C.series.length]}
                empty="No broker recorded in this period."
                renderLabel={(b) => <span>{b.name}</span>}
              />
            </Card>
          </div>
        )}
      </div>
    </main>
  )
}
