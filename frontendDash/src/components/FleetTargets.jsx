import { useEffect, useState } from 'react'
import { Target, ChevronLeft, ChevronRight } from 'lucide-react'
import { apiFetch } from '../useSocket'
import { BrandLogo } from './BrandLogo'

const BRAND_NAME = { UNITED: 'United', MOVIS: 'Movis', DRIVO: 'Drivo' }
const monthLabel = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) }
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
const pctOf = (a, b) => (b ? Math.round((a / b) * 100) : null)
function pace(actual, target, elapsed) {
  if (!target) return null
  if (actual >= target) return 'done'
  if (elapsed <= 0) return null
  const expected = target * elapsed
  if (actual >= expected * 0.95) return 'on'
  if (actual >= expected * 0.75) return 'near'
  return 'behind'
}
const PACE_LABEL = { done: 'Reached', on: 'On track', near: 'A bit behind', behind: 'Behind' }

function Bar({ actual, target, elapsed, showPace }) {
  const p = pace(actual, target, elapsed)
  return (
    <div className="ft-bar" data-pace={p || 'none'}>
      <span className="ft-bar__track">
        <span style={{ width: `${Math.min(100, (actual / target) * 100)}%` }} />
        {showPace && elapsed > 0 && elapsed < 1 && <i style={{ left: `${elapsed * 100}%` }} title="Where the month is: the bar should reach this line to be on track" />}
      </span>
      <span className="ft-bar__pct">{pctOf(actual, target)}%</span>
      {p && <span className="ft-pace" data-pace={p}>{PACE_LABEL[p]}</span>}
    </div>
  )
}

/** Fleet page card: reservations booked vs the targets the admins set, per category. */
export function FleetTargets({ brand, refreshKey, tick }) {
  const [month, setMonth] = useState(null)
  const [data, setData] = useState(null)
  useEffect(() => {
    const c = new AbortController()
    apiFetch(`/api/targets${month ? `?month=${month}` : ''}`, { signal: c.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setData(d) })
      .catch(() => {})
    return () => c.abort()
  }, [month, refreshKey, tick])

  if (!data) return null
  const anyTarget = data.brands.some((b) => b.target > 0)
  const viewing = month || data.month
  if (!anyTarget && !month) return null // nothing set yet: no card
  const isCurrent = viewing === data.currentMonth
  const shown = data.brands.filter((b) => brand === 'ALL' || b.brand === brand)
  const one = brand !== 'ALL' ? shown[0] : null
  const rows = one ? one.rows.filter((r) => r.target) : []
  const untargeted = one ? one.rows.filter((r) => !r.target && r.actual) : []

  return (
    <section className="an-card glass-panel an-span-12 ft-card">
      <header className="an-card__head">
        <h2><Target size={15} />Reservation targets</h2>
        <div className="ft-month">
          <button onClick={() => setMonth(shiftMonth(viewing, -1))} aria-label="Previous month"><ChevronLeft size={15} /></button>
          <strong>{monthLabel(viewing)}</strong>
          <button onClick={() => setMonth(shiftMonth(viewing, 1))} aria-label="Next month"><ChevronRight size={15} /></button>
          {!isCurrent && <button className="ft-month__now" onClick={() => setMonth(null)}>This month</button>}
        </div>
      </header>

      <ul className="ft-brands">
        {shown.map((b) => (
          <li key={b.brand}>
            <BrandLogo brand={b.brand.toLowerCase()} height={18} />
            <span className="ft-brands__num">{b.target ? <><strong>{b.actualOnTargets.toLocaleString()}</strong> / {b.target.toLocaleString()} <small>booked</small></> : <><strong>{b.bookings.toLocaleString()}</strong> <small>booked</small></>}</span>
            {b.target ? <Bar actual={b.actualOnTargets} target={b.target} elapsed={data.elapsed} showPace={isCurrent} /> : <span className="ft-none">No target for {BRAND_NAME[b.brand]} in {monthLabel(viewing)}</span>}
          </li>
        ))}
      </ul>

      {one && rows.length > 0 && (
        <div className="fl-table-wrap">
          <table className="fl-table ft-table">
            <thead><tr><th>Category</th><th>Model</th><th className="num">Booked</th><th className="num">Target</th><th className="num">Left</th><th>Progress</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.code}>
                  <td className="fl-mono fl-strong">{r.code}</td>
                  <td className="fl-muted">{r.model || '–'}</td>
                  <td className="num fl-strong">{r.actual}</td>
                  <td className="num">{r.target}</td>
                  <td className="num fl-muted">{Math.max(0, r.target - r.actual) || '✓'}</td>
                  <td><Bar actual={r.actual} target={r.target} elapsed={data.elapsed} showPace={isCurrent} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <span className="an-foot">
        {brand === 'ALL'
          ? 'Confirmed reservations received this month in the categories that have a target. Pick a brand above to see each category.'
          : `Confirmed reservations received in ${monthLabel(viewing)}, per category (ACRISS code).${untargeted.length ? ` Also booked, without a target: ${untargeted.map((r) => `${r.code} (${r.actual})`).join(', ')}.` : ''}`}
        {isCurrent && ' The line on a bar shows how far into the month we are.'}
      </span>
    </section>
  )
}
