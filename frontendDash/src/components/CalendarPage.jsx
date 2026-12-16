import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, CalendarDays, ArrowUpRight, ArrowDownLeft, Car, Inbox, Info, RefreshCw, MapPin, XCircle, Clock } from 'lucide-react'
import { apiFetch } from '../useSocket'
import './AnalyticsPage.css'
import './CalendarPage.css'

const BRANDS = ['UNITED', 'MOVIS', 'DRIVO']
const BRAND_NAME = { ALL: 'All brands', UNITED: 'United', MOVIS: 'Movis', DRIVO: 'Drivo' }
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MODES = [
  { id: 'pickups', label: 'Pick-ups', icon: ArrowUpRight },
  { id: 'returns', label: 'Returns', icon: ArrowDownLeft },
  { id: 'onRent', label: 'Cars out', icon: Car },
  { id: 'booked', label: 'Bookings received', icon: Inbox },
]
const monthLabel = (m) => new Date(`${m}-01T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
const dayLabel = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7) }

function useJson(url, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  useEffect(() => {
    if (!url) return undefined
    const controller = new AbortController()
    setState((s) => ({ ...s, loading: true }))
    apiFetch(url, { signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error(`Server responded ${r.status}`); return r.json() })
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((err) => { if (err.name !== 'AbortError') setState((s) => ({ ...s, error: err.message, loading: false })) })
    return () => controller.abort()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, ...deps])
  return state
}

function Booking({ b, kind }) {
  return (
    <li className="cal-bk" data-brand={b.brand.toLowerCase()}>
      <span className="cal-bk__time">{b.time || '—'}</span>
      <div className="cal-bk__main">
        <div className="cal-bk__top"><strong>{b.reservationNumber}</strong><span className="cal-bk__brand">{BRAND_NAME[b.brand] || b.brand}</span>{b.carGroup && <span className="cal-bk__tag">{b.carGroup}</span>}</div>
        <div className="cal-bk__sub">
          <MapPin size={11} /> {b.locationName || b.pickupLocation || 'Unknown place'}{b.locationCode ? ` (${b.locationCode})` : ''}
          {b.days ? ` · ${b.days} day${b.days === 1 ? '' : 's'}` : ''}
          {kind === 'pickups' && b.dropoffDate ? ` · back ${b.dropoffDate.slice(5, 16).replace('-', '/')}` : ''}
          {kind === 'returns' && b.pickupDate ? ` · out since ${b.pickupDate.slice(5, 10).replace('-', '/')}` : ''}
          {b.broker ? ` · ${b.broker}` : ''}
        </div>
      </div>
    </li>
  )
}

export function CalendarPage({ refreshKey }) {
  const [month, setMonth] = useState(null)
  const [brand, setBrand] = useState('ALL')
  const [mode, setMode] = useState('pickups')
  const [day, setDay] = useState(null)
  const [tab, setTab] = useState('pickups')
  const [tick, setTick] = useState(0)

  const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v && v !== 'ALL')).toString()
  const cal = useJson(`/api/calendar?${qs({ month, brand })}`, [refreshKey, tick])
  const d = cal.data
  const shownMonth = month || d?.month
  const selected = day || d?.today
  const dayData = useJson(selected ? `/api/calendar/day?${qs({ date: selected, brand })}` : null, [refreshKey, tick])

  const max = useMemo(() => (d ? Math.max(1, ...d.days.map((x) => x[mode])) : 1), [d, mode])
  const go = (n) => { setMonth(shiftMonth(shownMonth, n)); setDay(null) }
  const today = () => { setMonth(null); setDay(null) }
  const dd = dayData.data
  const lists = dd ? { pickups: dd.pickups, returns: dd.returns, cancelled: dd.cancelled } : null

  return (
    <main className="an-page cal-page">
      <section className="an-head glass-panel">
        <div className="an-head__title">
          <h1>Calendar</h1>
          <p>{d ? `${d.totals.pickups.toLocaleString()} pick-ups and ${d.totals.returns.toLocaleString()} returns in ${monthLabel(d.month)}${d.busiest?.pickups ? ` · busiest: ${dayLabel(d.busiest.date)} (${d.busiest.pickups})` : ''}` : 'Pick-ups and returns, day by day'}</p>
        </div>
        <div className="an-head__controls">
          <div className="cal-nav">
            <button onClick={() => go(-1)} aria-label="Previous month" disabled={!shownMonth}><ChevronLeft size={16} /></button>
            <strong>{shownMonth ? monthLabel(shownMonth) : '…'}</strong>
            <button onClick={() => go(1)} aria-label="Next month" disabled={!shownMonth}><ChevronRight size={16} /></button>
            <button className="cal-nav__today" onClick={today}>Today</button>
          </div>
          <div className="an-brands" role="group" aria-label="Brand">
            {['ALL', ...BRANDS].map((b) => (
              <button key={b} data-brand={b.toLowerCase()} className={brand === b ? 'is-active' : ''} aria-pressed={brand === b} onClick={() => setBrand(b)}>{b !== 'ALL' && <i />}{BRAND_NAME[b]}</button>
            ))}
          </div>
        </div>
      </section>

      {cal.error && <div className="an-error glass-panel"><Info size={16} /> {cal.error} <button onClick={() => setTick((t) => t + 1)}><RefreshCw size={13} /> Retry</button></div>}

      <div className="cal-body">
        <section className={`cal-month glass-panel ${cal.loading ? 'is-loading' : ''}`}>
          <div className="cal-modes" role="radiogroup" aria-label="Show">
            {MODES.map((m) => (
              <button key={m.id} role="radio" aria-checked={mode === m.id} className={mode === m.id ? 'is-active' : ''} data-mode={m.id} onClick={() => setMode(m.id)}><m.icon size={13} /> {m.label}</button>
            ))}
          </div>
          <div className="cal-grid" data-mode={mode}>
            {DOW.map((w) => <div key={w} className="cal-dow">{w}</div>)}
            {(d?.days || Array.from({ length: 35 }, (_, i) => ({ date: `x${i}`, skeleton: true }))).map((x) => x.skeleton ? <div key={x.date} className="cal-cell is-skeleton" /> : (
              <button
                key={x.date}
                className={`cal-cell ${x.inMonth ? '' : 'is-out'} ${x.date === d.today ? 'is-today' : ''} ${x.date === selected ? 'is-selected' : ''} ${x.date < d.today ? 'is-past' : ''}`}
                style={{ '--heat': x[mode] / max }}
                onClick={() => { setDay(x.date); setTab(mode === 'returns' ? 'returns' : 'pickups') }}
                aria-label={`${dayLabel(x.date)}: ${x.pickups} pick-ups, ${x.returns} returns`}
              >
                <span className="cal-cell__date">{Number(x.date.slice(8))}</span>
                <span className="cal-cell__value">{x[mode] || ''}</span>
                {(x.pickups > 0 || x.returns > 0) && (
                  <span className="cal-cell__ops"><span className="up">↑{x.pickups}</span><span className="down">↓{x.returns}</span></span>
                )}
                {mode === 'pickups' && x.pickups > 0 && brand === 'ALL' && (
                  <span className="cal-cell__brands">{BRANDS.map((b) => x.brands[b] ? <i key={b} data-brand={b.toLowerCase()} style={{ flexGrow: x.brands[b] }} /> : null)}</span>
                )}
              </button>
            ))}
          </div>
          <div className="cal-legend">
            <span><b className="up">↑</b> pick-ups</span><span><b className="down">↓</b> returns</span>
            <span>Darker = more {MODES.find((m) => m.id === mode).label.toLowerCase()}</span>
            {d?.undated ? <span title="Confirmed bookings whose pick-up date could not be read">{d.undated.toLocaleString()} bookings without a pick-up date are not shown</span> : null}
          </div>
        </section>

        <aside className="cal-day glass-panel">
          <header>
            <h2><CalendarDays size={16} /> {selected ? dayLabel(selected) : '…'}</h2>
            {selected === d?.today && <span className="an-chip">Today</span>}
          </header>
          <div className="cal-tabs" role="tablist">
            {[['pickups', 'Pick-ups', ArrowUpRight], ['returns', 'Returns', ArrowDownLeft], ['cancelled', 'Cancelled', XCircle]].map(([id, label, Icon]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} data-tab={id} onClick={() => setTab(id)}>
                <Icon size={13} /> {label} <em>{lists ? lists[id].length : '·'}</em>
              </button>
            ))}
          </div>
          <div className={`cal-day__list glass-scroll ${dayData.loading ? 'is-loading' : ''}`}>
            {!lists ? <div className="cal-day__empty">Loading…</div> : !lists[tab].length ? (
              <div className="cal-day__empty"><Clock size={22} />No {tab === 'pickups' ? 'pick-up' : tab === 'returns' ? 'return' : 'cancelled pick-up'} on this day.</div>
            ) : (
              <ul>{lists[tab].map((b) => <Booking key={b.id} b={b} kind={tab} />)}</ul>
            )}
          </div>
        </aside>
      </div>
    </main>
  )
}
