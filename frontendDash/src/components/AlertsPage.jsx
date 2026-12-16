import { useEffect, useMemo, useState } from 'react'
import {
  Bell, AlertOctagon, AlertTriangle, PartyPopper, Info, RefreshCw, CheckCheck, ChevronDown, ArrowRight,
  RadioTower, CalendarClock, Car, Database, TrendingUp,
} from 'lucide-react'
import { markSeen } from '../alerts'
import './AlertsPage.css'

const CATEGORIES = [
  { id: 'ALL', label: 'All', icon: Bell },
  { id: 'Sync', label: 'Sync', icon: RadioTower },
  { id: 'Bookings', label: 'Bookings', icon: TrendingUp },
  { id: 'Operations', label: 'Operations', icon: CalendarClock },
  { id: 'Fleet', label: 'Fleet', icon: Car },
  { id: 'Data', label: 'Data', icon: Database },
]
const LEVELS = {
  critical: { icon: AlertOctagon, label: 'Urgent' },
  warning: { icon: AlertTriangle, label: 'Warning' },
  good: { icon: PartyPopper, label: 'Good news' },
  info: { icon: Info, label: 'Info' },
}
const BRAND_NAME = { UNITED: 'United', MOVIS: 'Movis', DRIVO: 'Drivo' }

function AlertCard({ a, isNew, onNavigate }) {
  const [open, setOpen] = useState(a.level === 'critical')
  const L = LEVELS[a.level] || LEVELS.info
  const cat = CATEGORIES.find((c) => c.id === a.category)
  return (
    <li className={`al-card glass-panel ${isNew ? 'is-new' : ''}`} data-level={a.level}>
      <span className="al-card__icon"><L.icon size={20} /></span>
      <div className="al-card__body">
        <div className="al-card__meta">
          <span className="al-level">{L.label}</span>
          {cat && <span className="al-cat"><cat.icon size={12} /> {cat.label}</span>}
          {isNew && <span className="al-new">New</span>}
        </div>
        <h3>{a.title}</h3>
        {a.detail && <p>{a.detail}</p>}
        {(a.items?.length > 0 || a.page) && (
          <div className="al-card__actions">
            {a.items?.length > 0 && (
              <button className="al-link" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                <ChevronDown size={14} className={open ? 'is-open' : ''} /> {open ? 'Hide' : 'Show'} {a.items.length}{a.items.length >= 30 ? '+' : ''} {a.items.length === 1 ? 'item' : 'items'}
              </button>
            )}
            {a.page && <button className="al-link" onClick={() => onNavigate?.(a.page)}>Open {a.page} <ArrowRight size={14} /></button>}
          </div>
        )}
        {open && a.items?.length > 0 && (
          <ul className="al-items">
            {a.items.map((it, i) => (
              <li key={i}>
                {it.time && <span className="al-time">{it.time}</span>}
                {it.reservationNumber && <strong>{it.reservationNumber}</strong>}
                {it.brand && <span className="al-brand" data-brand={String(it.brand).toLowerCase()}>{BRAND_NAME[it.brand] || it.brand}</span>}
                <span className="al-text">{it.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  )
}

export function AlertsPage({ data, onNavigate }) {
  const { alerts, error, seen, reload } = data
  const [cat, setCat] = useState('ALL')
  // what was not seen when the page opened stays marked "New" while it is open
  const [seenAtOpen] = useState(() => new Set(seen))
  useEffect(() => {
    if (!alerts) return
    const fresh = alerts.filter((a) => !seen.has(a.id)).map((a) => a.id)
    if (fresh.length) markSeen(fresh)
  }, [alerts, seen])

  const list = useMemo(() => (alerts || []).filter((a) => cat === 'ALL' || a.category === cat), [alerts, cat])
  const count = (id) => (alerts || []).filter((a) => id === 'ALL' || a.category === id).length
  const urgent = (alerts || []).filter((a) => a.level === 'critical' || a.level === 'warning').length

  return (
    <main className="al-page">
      <section className="al-head glass-panel">
        <div>
          <h1>Alerts</h1>
          <p>{alerts ? (urgent ? `${urgent} need${urgent === 1 ? 's' : ''} attention · ${alerts.length} in total` : alerts.length ? `Nothing urgent · ${alerts.length} for information` : 'All clear') : 'Checking the bookings, the fleet and the sync…'}</p>
        </div>
        <div className="al-head__controls">
          <div className="al-cats" role="group" aria-label="Category">
            {CATEGORIES.map((c) => (
              <button key={c.id} className={cat === c.id ? 'is-active' : ''} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
                <c.icon size={13} /> {c.label}{alerts && count(c.id) ? <em>{count(c.id)}</em> : null}
              </button>
            ))}
          </div>
          <button className="al-refresh" onClick={reload} title="Check again"><RefreshCw size={15} /></button>
        </div>
      </section>
      {error && <div className="al-error glass-panel"><Info size={16} /> {error}</div>}
      <div className="al-scroll glass-scroll">
        {!alerts ? (
          <ul className="al-list">{[0, 1, 2].map((i) => <li key={i} className="al-card al-card--skeleton glass-panel" />)}</ul>
        ) : !list.length ? (
          <div className="al-empty glass-panel"><CheckCheck size={30} /><strong>All clear</strong><span>No alert{cat !== 'ALL' ? ` in ${cat}` : ''} right now. Alerts are checked every minute.</span></div>
        ) : (
          <ul className="al-list">{list.map((a) => <AlertCard key={a.id} a={a} isNew={!seenAtOpen.has(a.id)} onNavigate={onNavigate} />)}</ul>
        )}
        <p className="al-foot">Worked out automatically from the bookings in the sheet, the fleet and the connection to the sheet. The same alerts show on every device.</p>
      </div>
    </main>
  )
}
