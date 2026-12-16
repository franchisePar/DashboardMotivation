import { useEffect, useMemo, useState } from 'react'
import { Printer, Download, Info, RefreshCw, FileText, Lightbulb } from 'lucide-react'
import { apiFetch } from '../useSocket'
import { BrandLogo } from './BrandLogo'
import { displayCountry } from './CountryPicker'
import './AnalyticsPage.css'
import './ReportsPage.css'

const BRANDS = ['UNITED', 'MOVIS', 'DRIVO']
const BRAND_NAME = { ALL: 'All brands', UNITED: 'United', MOVIS: 'Movis', DRIVO: 'Drivo' }
const ymd = (d) => d.toLocaleDateString('sv-SE')
const PRESETS = [
  { id: 'month', label: 'This month', range: (n) => [new Date(n.getFullYear(), n.getMonth(), 1), n] },
  { id: 'lastmonth', label: 'Last month', range: (n) => [new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 0)] },
  { id: 'quarter', label: 'This quarter', range: (n) => [new Date(n.getFullYear(), Math.floor(n.getMonth() / 3) * 3, 1), n] },
  { id: 'lastquarter', label: 'Last quarter', range: (n) => { const q = Math.floor(n.getMonth() / 3) * 3; return [new Date(n.getFullYear(), q - 3, 1), new Date(n.getFullYear(), q, 0)] } },
  { id: 'year', label: 'This year', range: (n) => [new Date(n.getFullYear(), 0, 1), n] },
  { id: 'lastyear', label: 'Last year', range: (n) => [new Date(n.getFullYear() - 1, 0, 1), new Date(n.getFullYear() - 1, 11, 31)] },
  { id: 'custom', label: 'Custom' },
]
const lastYear = (key) => { const d = new Date(`${key}T12:00:00`); d.setFullYear(d.getFullYear() - 1); return ymd(d) }
const int = (n) => (n == null ? '—' : Math.round(n).toLocaleString())
const money = (n, cur) => {
  if (n == null) return '—'
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'EUR', maximumFractionDigits: 0 }).format(n) } catch { return `${int(n)} ${cur}` }
}
const change = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null)
const fmtRange = (a, b) => {
  const o = { day: 'numeric', month: 'long', year: 'numeric' }
  return `${new Date(`${a}T12:00:00`).toLocaleDateString(undefined, o)} – ${new Date(`${b}T12:00:00`).toLocaleDateString(undefined, o)}`
}
const bucket = (key, g) => (g === 'month'
  ? new Date(`${key}-01T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  : `${g === 'week' ? 'Week of ' : ''}${new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: g === 'day' ? 'short' : undefined, day: 'numeric', month: 'short' })}`)

function Delta({ v, invert, pts }) {
  if (v == null) return <span className="rp-delta">—</span>
  const good = invert ? v < 0 : v > 0
  return <span className={`rp-delta ${v === 0 ? '' : good ? 'is-good' : 'is-bad'}`}>{v > 0 ? '+' : ''}{v}{pts ? ' pts' : '%'}</span>
}

function getJson(url, signal) {
  return apiFetch(url, { signal }).then((r) => { if (!r.ok) throw new Error(`Server responded ${r.status}`); return r.json() })
}

function highlights(cur, ly, brand) {
  if (!cur) return []
  const out = []
  const k = cur.kpis
  const lyN = ly?.kpis.reservations.value
  out.push(`${int(k.reservations.value)} confirmed bookings${k.reservations.change != null ? `, ${k.reservations.change >= 0 ? 'up' : 'down'} ${Math.abs(k.reservations.change)}% on the previous period` : ''}${lyN ? ` and ${change(k.reservations.value, lyN) >= 0 ? 'up' : 'down'} ${Math.abs(change(k.reservations.value, lyN))}% on the same period last year` : ''}.`)
  if (brand === 'ALL') {
    const top = [...cur.byBrand].sort((a, b) => b.count - a.count)[0]
    const grow = [...cur.byBrand].filter((b) => b.change != null).sort((a, b) => b.change - a.change)[0]
    if (top?.count) out.push(`${BRAND_NAME[top.brand]} brought the most bookings (${int(top.count)}, ${Math.round((top.count / Math.max(1, k.reservations.value)) * 100)}%).`)
    if (grow && grow.brand !== top?.brand && grow.change > 0) out.push(`${BRAND_NAME[grow.brand]} grew the fastest (+${grow.change}%).`)
  }
  if (cur.topLocations[0]) out.push(`Busiest pick-up place: ${cur.topLocations[0].name}${cur.topLocations[0].code ? ` (${cur.topLocations[0].code})` : ''} with ${int(cur.topLocations[0].count)} bookings.`)
  if (cur.topCountries[0]) out.push(`Top destination: ${displayCountry(cur.topCountries[0].country)} (${int(cur.topCountries[0].count)}).`)
  if (cur.brokers[0]) out.push(`Main broker: ${cur.brokers[0].name} (${Math.round((cur.brokers[0].count / Math.max(1, k.reservations.value)) * 100)}% of bookings).`)
  if (k.cancellationRate.value) out.push(`${k.cancellationRate.value}% of bookings were cancelled (${int(k.cancellationRate.cancelled)}).`)
  return out
}

function csvOf(cur, ly, brand) {
  const rows = []
  const row = (...c) => rows.push(c.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
  const k = cur.kpis
  row('Performance report', BRAND_NAME[brand], `${cur.range.from} to ${cur.range.to}`)
  row()
  row('Metric', 'This period', 'Previous period', 'Change %', 'Same period last year', 'Change %')
  row('Confirmed bookings', k.reservations.value, k.reservations.prev, k.reservations.change, ly?.kpis.reservations.value, ly && change(k.reservations.value, ly.kpis.reservations.value))
  row(`Revenue (${cur.currency})`, k.revenue.value, k.revenue.prev, k.revenue.change, ly?.kpis.revenue.value, ly && change(k.revenue.value, ly.kpis.revenue.value))
  row(`Avg booking value (${cur.currency})`, k.avgBookingValue.value, '', k.avgBookingValue.change, ly?.kpis.avgBookingValue.value, ly && change(k.avgBookingValue.value, ly.kpis.avgBookingValue.value))
  row('Cancellation rate %', k.cancellationRate.value, '', k.cancellationRate.change, ly?.kpis.cancellationRate.value, '')
  row('Avg rental days', k.avgRentalDays.value, '', k.avgRentalDays.change, ly?.kpis.avgRentalDays.value, '')
  row()
  row('Brand', 'Bookings', 'Change %', `Revenue (${cur.currency})`, 'Change %')
  cur.byBrand.forEach((b) => row(BRAND_NAME[b.brand], b.count, b.change, b.revenue, b.revenueChange))
  row()
  row('Period', 'United', 'Movis', 'Drivo', 'Total', 'Cancelled', `Revenue (${cur.currency})`)
  cur.trend.forEach((t) => row(t.key, t.UNITED, t.MOVIS, t.DRIVO, t.total, t.cancelled, t.revenue))
  const list = (title, items, name) => { row(); row(title, 'Bookings', `Revenue (${cur.currency})`); items.forEach((i) => row(name(i), i.count, i.revenue)) }
  list('Pick-up place', cur.topLocations, (i) => i.name)
  list('Country', cur.topCountries, (i) => displayCountry(i.country))
  list('Broker', cur.brokers, (i) => i.name)
  list('Car group', cur.carGroups, (i) => i.name)
  return `﻿${rows.join('\r\n')}`
}

function Table({ title, items, name, cur, total }) {
  if (!items?.length) return null
  return (
    <section className="rp-section rp-half">
      <h3>{title}</h3>
      <table className="rp-table">
        <thead><tr><th>{title.replace('Top ', '')}</th><th className="num">Bookings</th><th className="num">Share</th><th className="num">Revenue</th></tr></thead>
        <tbody>
          {items.slice(0, 10).map((i) => (
            <tr key={i.key}><td>{name(i)}</td><td className="num">{int(i.count)}</td><td className="num">{total ? `${Math.round((i.count / total) * 100)}%` : '—'}</td><td className="num">{i.revenue ? money(i.revenue, cur) : '—'}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export function ReportsPage({ refreshKey }) {
  const [preset, setPreset] = useState('lastmonth')
  const [custom, setCustom] = useState(() => { const [a, b] = PRESETS[1].range(new Date()); return [ymd(a), ymd(b)] })
  const [brand, setBrand] = useState('ALL')
  const [state, setState] = useState({ cur: null, ly: null, fleet: null, loading: true, error: null })
  const [tick, setTick] = useState(0)

  const [from, to] = useMemo(() => {
    if (preset === 'custom') return custom
    const [a, b] = PRESETS.find((p) => p.id === preset).range(new Date())
    return [ymd(a), ymd(b)]
  }, [preset, custom])

  useEffect(() => {
    const controller = new AbortController()
    setState((s) => ({ ...s, loading: true, error: null }))
    const p = (f, t) => new URLSearchParams({ from: f, to: t, ...(brand !== 'ALL' ? { brand } : {}) })
    Promise.all([
      getJson(`/api/analytics?${p(from, to)}`, controller.signal),
      getJson(`/api/analytics?${p(lastYear(from), lastYear(to))}`, controller.signal).catch(() => null),
      getJson('/api/fleet', controller.signal).catch(() => null),
    ]).then(([cur, ly, fleet]) => setState({ cur, ly, fleet, loading: false, error: null }))
      .catch((err) => { if (err.name !== 'AbortError') setState((s) => ({ ...s, loading: false, error: err.message })) })
    return () => controller.abort()
  }, [from, to, brand, refreshKey, tick])

  const { cur, ly, fleet } = state
  const c = cur?.currency || 'EUR'
  const notes = useMemo(() => highlights(cur, ly && ly.kpis.reservations.value ? ly : null, brand), [cur, ly, brand])
  const lyOk = ly && ly.kpis.reservations.value > 0
  const download = () => {
    const blob = new Blob([csvOf(cur, lyOk ? ly : null, brand)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `report_${brand.toLowerCase()}_${from}_${to}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const k = cur?.kpis
  const metrics = k ? [
    { label: 'Confirmed bookings', v: int(k.reservations.value), prev: int(k.reservations.prev), d: k.reservations.change, ly: lyOk ? int(ly.kpis.reservations.value) : '—', dly: lyOk ? change(k.reservations.value, ly.kpis.reservations.value) : null },
    { label: 'Revenue', v: money(k.revenue.value, c), prev: money(k.revenue.prev, c), d: k.revenue.change, ly: lyOk ? money(ly.kpis.revenue.value, c) : '—', dly: lyOk ? change(k.revenue.value, ly.kpis.revenue.value) : null },
    { label: 'Average booking value', v: money(k.avgBookingValue.value, c), prev: '', d: k.avgBookingValue.change, ly: lyOk ? money(ly.kpis.avgBookingValue.value, c) : '—', dly: lyOk ? change(k.avgBookingValue.value, ly.kpis.avgBookingValue.value) : null },
    { label: 'Average rental length', v: k.avgRentalDays.value != null ? `${k.avgRentalDays.value} days` : '—', prev: '', d: k.avgRentalDays.change, ly: lyOk && ly.kpis.avgRentalDays.value != null ? `${ly.kpis.avgRentalDays.value} days` : '—', dly: lyOk ? change(k.avgRentalDays.value, ly.kpis.avgRentalDays.value) : null },
    { label: 'Booked in advance', v: k.avgLeadDays.value != null ? `${k.avgLeadDays.value} days` : '—', prev: '', d: k.avgLeadDays.change, ly: lyOk && ly.kpis.avgLeadDays.value != null ? `${ly.kpis.avgLeadDays.value} days` : '—', dly: lyOk ? change(k.avgLeadDays.value, ly.kpis.avgLeadDays.value) : null },
    { label: 'Cancellation rate', v: `${k.cancellationRate.value}%`, prev: '', d: k.cancellationRate.change, pts: true, invert: true, ly: lyOk ? `${ly.kpis.cancellationRate.value}%` : '—', dly: lyOk ? Math.round((k.cancellationRate.value - ly.kpis.cancellationRate.value) * 10) / 10 : null },
  ] : []
  const g = cur?.range.granularity
  const fs = fleet?.summary
  const fleetCount = brand === 'ALL' ? fs?.total : fs?.byBrand.find((b) => b.key === brand)?.total

  return (
    <main className="an-page rp-page">
      <section className="an-head glass-panel rp-toolbar">
        <div className="an-head__title">
          <h1>Reports</h1>
          <p>A report for any period, ready to print, save as PDF or open in Excel</p>
        </div>
        <div className="an-head__controls">
          <div className="an-presets" role="group" aria-label="Period">
            {PRESETS.map((p) => <button key={p.id} className={preset === p.id ? 'is-active' : ''} aria-pressed={preset === p.id} onClick={() => setPreset(p.id)}>{p.label}</button>)}
          </div>
          {preset === 'custom' && (
            <div className="an-range">
              <input type="date" value={custom[0]} max={custom[1]} onChange={(e) => setCustom([e.target.value, custom[1]])} aria-label="From" />
              <span>→</span>
              <input type="date" value={custom[1]} min={custom[0]} onChange={(e) => setCustom([custom[0], e.target.value])} aria-label="To" />
            </div>
          )}
          <div className="an-brands" role="group" aria-label="Brand">
            {['ALL', ...BRANDS].map((b) => <button key={b} data-brand={b.toLowerCase()} className={brand === b ? 'is-active' : ''} aria-pressed={brand === b} onClick={() => setBrand(b)}>{b !== 'ALL' && <i />}{BRAND_NAME[b]}</button>)}
          </div>
          <button className="an-export" onClick={() => window.print()} disabled={!cur}><Printer size={15} /> Print / PDF</button>
          <button className="an-export rp-ghost" onClick={download} disabled={!cur}><Download size={15} /> Excel</button>
        </div>
      </section>

      {state.error && <div className="an-error glass-panel"><Info size={16} /> {state.error} <button onClick={() => setTick((t) => t + 1)}><RefreshCw size={13} /> Retry</button></div>}

      <div className={`an-scroll glass-scroll ${state.loading ? 'is-loading' : ''}`}>
        <article className="rp-doc glass-panel">
          <header className="rp-doc__head">
            <div className="rp-logos">
              {(brand === 'ALL' ? BRANDS : [brand]).map((b) => <BrandLogo key={b} brand={b.toLowerCase()} height={22} />)}
            </div>
            <div>
              <h2><FileText size={18} /> Performance report · {BRAND_NAME[brand]}</h2>
              <p>{fmtRange(from, to)}{cur ? ` · compared with ${fmtRange(cur.range.prevFrom, cur.range.prevTo)}${lyOk ? ' and the same period last year' : ''}` : ''}</p>
              <small>Made {new Date().toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })} · times in {Intl.DateTimeFormat().resolvedOptions().timeZone}</small>
            </div>
          </header>

          {!cur ? <div className="rp-loading">Preparing the report…</div> : (
            <>
              <section className="rp-section">
                <h3>Summary</h3>
                <table className="rp-table rp-kpis">
                  <thead><tr><th /><th className="num">This period</th><th className="num">Previous period</th><th className="num">Change</th><th className="num">Same period last year</th><th className="num">Change</th></tr></thead>
                  <tbody>
                    {metrics.map((m) => (
                      <tr key={m.label}><td className="rp-strong">{m.label}</td><td className="num rp-strong">{m.v}</td><td className="num">{m.prev}</td><td className="num"><Delta v={m.d} invert={m.invert} pts={m.pts} /></td><td className="num">{m.ly}</td><td className="num"><Delta v={m.dly} invert={m.invert} pts={m.pts} /></td></tr>
                    ))}
                  </tbody>
                </table>
                {notes.length > 0 && (
                  <div className="rp-notes"><Lightbulb size={15} /><ul>{notes.map((n) => <li key={n}>{n}</li>)}</ul></div>
                )}
              </section>

              {brand === 'ALL' && (
                <section className="rp-section">
                  <h3>By brand</h3>
                  <table className="rp-table">
                    <thead><tr><th>Brand</th><th className="num">Bookings</th><th className="num">Share</th><th className="num">Change</th><th className="num">Revenue</th><th className="num">Change</th><th className="num">Last year</th></tr></thead>
                    <tbody>
                      {cur.byBrand.map((b) => {
                        const lyb = lyOk ? ly.byBrand.find((x) => x.brand === b.brand) : null
                        return (
                          <tr key={b.brand}><td className="rp-strong"><span className="rp-dot" data-brand={b.brand.toLowerCase()} />{BRAND_NAME[b.brand]}</td><td className="num">{int(b.count)}</td><td className="num">{k.reservations.value ? `${Math.round((b.count / k.reservations.value) * 100)}%` : '—'}</td><td className="num"><Delta v={b.change} /></td><td className="num">{money(b.revenue, c)}</td><td className="num"><Delta v={b.revenueChange} /></td><td className="num">{lyb ? int(lyb.count) : '—'}</td></tr>
                        )
                      })}
                    </tbody>
                    <tfoot><tr><td>Total</td><td className="num">{int(k.reservations.value)}</td><td className="num">100%</td><td className="num"><Delta v={k.reservations.change} /></td><td className="num">{money(k.revenue.value, c)}</td><td className="num"><Delta v={k.revenue.change} /></td><td className="num">{lyOk ? int(ly.kpis.reservations.value) : '—'}</td></tr></tfoot>
                  </table>
                </section>
              )}

              <section className="rp-section">
                <h3>{g === 'month' ? 'Month by month' : g === 'week' ? 'Week by week' : 'Day by day'}</h3>
                <table className="rp-table">
                  <thead><tr><th>{g === 'month' ? 'Month' : g === 'week' ? 'Week' : 'Day'}</th>{(brand === 'ALL' ? BRANDS : [brand]).map((b) => <th key={b} className="num">{BRAND_NAME[b]}</th>)}{brand === 'ALL' && <th className="num">Total</th>}<th className="num">Cancelled</th><th className="num">Revenue</th></tr></thead>
                  <tbody>
                    {cur.trend.map((t) => (
                      <tr key={t.key}><td>{bucket(t.key, g)}</td>{(brand === 'ALL' ? BRANDS : [brand]).map((b) => <td key={b} className="num">{int(t[b])}</td>)}{brand === 'ALL' && <td className="num rp-strong">{int(t.total)}</td>}<td className="num">{int(t.cancelled)}</td><td className="num">{money(t.revenue, c)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <div className="rp-two">
                <Table title="Top pick-up places" items={cur.topLocations} name={(i) => `${i.name}${i.code ? ` (${i.code})` : ''}`} cur={c} total={k.reservations.value} />
                <Table title="Top countries" items={cur.topCountries} name={(i) => displayCountry(i.country)} cur={c} total={k.reservations.value} />
                <Table title="Top brokers" items={cur.brokers} name={(i) => i.name} cur={c} total={k.reservations.value} />
                <Table title="Top car groups" items={cur.carGroups} name={(i) => i.name} cur={c} total={k.reservations.value} />
              </div>

              {fs && fleetCount > 0 && (
                <section className="rp-section">
                  <h3>Fleet today</h3>
                  <table className="rp-table">
                    <thead><tr><th>Brand</th><th className="num">Cars</th><th className="num">Available</th><th className="num">Rented</th><th className="num">Maintenance</th><th className="num">Out of service</th><th className="num">Utilisation</th></tr></thead>
                    <tbody>
                      {fs.byBrand.filter((b) => (brand === 'ALL' || b.key === brand) && b.total).map((b) => (
                        <tr key={b.key}><td className="rp-strong"><span className="rp-dot" data-brand={b.key.toLowerCase()} />{BRAND_NAME[b.key]}</td><td className="num">{b.total}</td><td className="num">{b.Available}</td><td className="num">{b.Rented}</td><td className="num">{b.Maintenance}</td><td className="num">{b['Out of service']}</td><td className="num">{b.utilisation == null ? '—' : `${b.utilisation}%`}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}

              <footer className="rp-foot">
                Figures from the reservations sheet: confirmed bookings by the date they were received.
                {k.revenue.corrected ? ` Revenue includes ${money(k.revenue.corrected, c)} entered by the admins for months without prices.` : ''}
                {k.revenue.priced < k.reservations.value ? ` ${int(k.reservations.value - k.revenue.priced)} bookings have no price.` : ''}
                {cur.otherCurrencies?.length ? ` Bookings in other currencies are not in the revenue: ${cur.otherCurrencies.map((o) => `${int(o.amount)} ${o.currency}`).join(', ')}.` : ''}
              </footer>
            </>
          )}
        </article>
      </div>
    </main>
  )
}
