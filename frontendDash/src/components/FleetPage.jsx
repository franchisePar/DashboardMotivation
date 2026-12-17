import { useEffect, useMemo, useState } from 'react'
import { Car, CheckCircle2, KeyRound, Wrench, Ban, Gauge, CalendarClock, Search, X, Info, RefreshCw, Building2, Layers } from 'lucide-react'
import { apiFetch, FLEET_EVENT } from '../useSocket'
import { BrandLogo } from './BrandLogo'
import { FleetTargets } from './FleetTargets'
import './AnalyticsPage.css'
import './FleetPage.css'

const BRANDS = ['UNITED', 'MOVIS', 'DRIVO']
const BRAND_NAME = { ALL: 'All brands', UNITED: 'United', MOVIS: 'Movis', DRIVO: 'Drivo' }
const STATUSES = ['Available', 'Rented', 'Maintenance', 'Out of service']
const statusKey = (s) => String(s || '').toLowerCase().replace(/\s+/g, '-')
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null)

// counts for the cars shown (one brand or all)
function summarize(cars) {
  const s = { total: cars.length, Available: 0, Rented: 0, Maintenance: 0, 'Out of service': 0 }
  cars.forEach((c) => { s[c.status] = (s[c.status] || 0) + 1 })
  s.usable = s.total - s['Out of service']
  s.utilisation = pct(s.Rented, s.usable)
  return s
}
function groupBy(cars, key, emptyLabel) {
  const m = new Map()
  cars.forEach((c) => {
    const label = c[key] || emptyLabel
    const k = label.toUpperCase()
    const e = m.get(k) || { key: k, name: label, cars: [] }
    e.cars.push(c)
    m.set(k, e)
  })
  return [...m.values()].map((e) => ({ ...e, ...summarize(e.cars) })).sort((a, b) => b.total - a.total)
}

function StatusBar({ s }) {
  return (
    <div className="fl-stack" role="img" aria-label={STATUSES.map((x) => `${s[x]} ${x}`).join(', ')}>
      {STATUSES.map((x) => s[x] ? <span key={x} data-status={statusKey(x)} style={{ flexGrow: s[x] }} title={`${x}: ${s[x]}`} /> : null)}
    </div>
  )
}

export function FleetPage({ refreshKey }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [tick, setTick] = useState(0)
  const [brand, setBrand] = useState('ALL')
  const [status, setStatus] = useState('ALL')
  const [q, setQ] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    apiFetch('/api/fleet', { signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error(`Server responded ${r.status}`); return r.json() })
      .then((d) => { setData(d); setError(null) })
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message) })
    return () => controller.abort()
  }, [refreshKey, tick])
  // an admin changed the fleet: fetch it again
  useEffect(() => {
    const on = () => setTick((t) => t + 1)
    window.addEventListener(FLEET_EVENT, on)
    const iv = setInterval(on, 120000)
    return () => { window.removeEventListener(FLEET_EVENT, on); clearInterval(iv) }
  }, [])

  const all = data?.cars || []
  const inBrand = useMemo(() => all.filter((c) => brand === 'ALL' || c.brand === brand), [all, brand])
  const s = useMemo(() => summarize(inBrand), [inBrand])
  const groups = useMemo(() => groupBy(inBrand, 'group', 'No group'), [inBrand])
  const stations = useMemo(() => groupBy(inBrand, 'station', 'No station'), [inBrand])
  const brandRows = useMemo(() => BRANDS.map((b) => ({ brand: b, ...summarize(all.filter((c) => c.brand === b)) })), [all])
  const onRentBookings = brand === 'ALL' ? data?.summary.bookingsOnRent : data?.summary.byBrand.find((b) => b.key === brand)?.bookingsOnRent
  const groupBookings = useMemo(() => Object.fromEntries((data?.summary.byGroup || []).map((g) => [g.key, g.bookingsOnRent])), [data])
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return inBrand
      .filter((c) => status === 'ALL' || c.status === status)
      .filter((c) => !needle || [c.plate, c.model, c.group, c.station, c.notes].some((x) => String(x || '').toLowerCase().includes(needle)))
      .sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || String(a.group).localeCompare(String(b.group)) || a.plate.localeCompare(b.plate))
  }, [inBrand, status, q])
  const maxStation = Math.max(1, ...stations.map((x) => x.total))

  const kpis = [
    { icon: Car, tone: 'blue', label: 'Cars in the fleet', value: s.total, status: 'ALL' },
    { icon: CheckCircle2, tone: 'green', label: 'Available', value: s.Available, status: 'Available', hint: s.total ? `${pct(s.Available, s.total)}% of the fleet` : null },
    { icon: KeyRound, tone: 'purple', label: 'Rented', value: s.Rented, status: 'Rented', hint: s.total ? `${pct(s.Rented, s.total)}% of the fleet` : null },
    { icon: Wrench, tone: 'amber', label: 'Maintenance', value: s.Maintenance, status: 'Maintenance' },
    { icon: Ban, tone: 'red', label: 'Out of service', value: s['Out of service'], status: 'Out of service' },
    { icon: Gauge, tone: 'cyan', label: 'Utilisation', value: s.utilisation == null ? '—' : `${s.utilisation}%`, hint: 'Rented ÷ cars in service' },
  ]

  return (
    <main className="an-page fl-page">
      <section className="an-head glass-panel">
        <div className="an-head__title">
          <h1>Fleet</h1>
          <p>{data ? `${s.total.toLocaleString()} cars${brand !== 'ALL' ? ` at ${BRAND_NAME[brand]}` : ''}${data.updatedAt ? ` · last change ${new Date(data.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}` : 'Every car of the three brands'}</p>
        </div>
        <div className="an-head__controls">
          <div className="an-brands" role="group" aria-label="Brand">
            {['ALL', ...BRANDS].map((b) => (
              <button key={b} data-brand={b.toLowerCase()} className={brand === b ? 'is-active' : ''} aria-pressed={brand === b} onClick={() => setBrand(b)}>
                {b !== 'ALL' && <i />}{BRAND_NAME[b]}
              </button>
            ))}
          </div>
        </div>
      </section>

      {error && <div className="an-error glass-panel"><Info size={16} /> {error} <button onClick={() => setTick((t) => t + 1)}><RefreshCw size={13} /> Retry</button></div>}

      <div className="an-scroll glass-scroll">
        {data && !all.length ? (
          <>
          <section className="an-grid"><FleetTargets brand={brand} refreshKey={refreshKey} tick={tick} /></section>
          <section className="an-card glass-panel fl-empty">
            <Car size={32} />
            <strong>No cars in the fleet yet</strong>
            <span>Admins add the cars in Admin → Fleet, one by one or pasted from Excel.</span>
          </section>
          </>
        ) : (
          <>
            <section className="an-kpis">
              {(data ? kpis : Array.from({ length: 6 }, (_, i) => ({ skeleton: true, i }))).map((k) => k.skeleton ? (
                <div key={k.i} className="an-kpi an-kpi--skeleton glass-panel" />
              ) : (
                <button key={k.label} type="button" className={`an-kpi glass-panel fl-kpi ${k.status && status === k.status ? 'is-active' : ''}`} data-tone={k.tone} onClick={() => k.status && setStatus(k.status === status ? 'ALL' : k.status)} disabled={!k.status}>
                  <span className="an-kpi__icon"><k.icon size={20} /></span>
                  <div className="an-kpi__body">
                    <span className="an-kpi__label">{k.label}</span>
                    <span className="an-kpi__value">{typeof k.value === 'number' ? k.value.toLocaleString() : k.value}</span>
                    {k.hint && <span className="an-kpi__hint">{k.hint}</span>}
                  </div>
                </button>
              ))}
            </section>

            {data && (
              <section className="an-grid">
                <FleetTargets brand={brand} refreshKey={refreshKey} tick={tick} />
                <section className="an-card glass-panel an-span-4">
                  <header className="an-card__head"><h2><Car size={15} />By brand</h2></header>
                  <ul className="fl-brands">
                    {brandRows.map((b) => (
                      <li key={b.brand} className={brand !== 'ALL' && brand !== b.brand ? 'is-dim' : ''}>
                        <div className="fl-brands__top">
                          <BrandLogo brand={b.brand.toLowerCase()} height={18} />
                          <strong>{b.total.toLocaleString()} <small>cars</small></strong>
                        </div>
                        <StatusBar s={b} />
                        <div className="fl-brands__meta">
                          <span>{b.Available} available · {b.Rented} rented{b.Maintenance ? ` · ${b.Maintenance} in maintenance` : ''}</span>
                          <span>{b.utilisation == null ? '' : `${b.utilisation}% used`}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className="fl-legend">{STATUSES.map((x) => <span key={x} data-status={statusKey(x)}><i />{x}</span>)}</div>
                </section>

                <section className="an-card glass-panel an-span-5">
                  <header className="an-card__head"><h2><Layers size={15} />By car group</h2>{onRentBookings != null && <span className="an-chip" title="Confirmed bookings with the pick-up passed and the drop-off still ahead"><CalendarClock size={12} /> {onRentBookings.toLocaleString()} bookings on rent now</span>}</header>
                  <div className="fl-table-wrap">
                    <table className="fl-table">
                      <thead><tr><th>Group</th><th className="num">Cars</th><th className="num">Available</th><th className="num">Rented</th><th className="num">Maint.</th><th className="num" title="Bookings of this car group on rent right now (from the reservations)">On rent*</th></tr></thead>
                      <tbody>
                        {groups.map((g) => (
                          <tr key={g.key}>
                            <td className="fl-strong">{g.name}</td>
                            <td className="num fl-strong">{g.total}</td>
                            <td className="num" data-status="available">{g.Available || '–'}</td>
                            <td className="num" data-status="rented">{g.Rented || '–'}</td>
                            <td className="num" data-status="maintenance">{g.Maintenance || '–'}</td>
                            <td className="num fl-muted">{brand === 'ALL' ? (groupBookings[g.key] || '–') : '·'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <span className="an-foot">* bookings in the sheet for that car group with the car out right now{brand !== 'ALL' ? ' (shown for all brands)' : ''}.</span>
                </section>

                <section className="an-card glass-panel an-span-3">
                  <header className="an-card__head"><h2><Building2 size={15} />By station</h2></header>
                  <ul className="an-bars">
                    {stations.slice(0, 12).map((st) => (
                      <li key={st.key}>
                        <span className="an-bars__label"><span title={st.name}>{st.name}</span></span>
                        <span className="an-bars__track"><span style={{ width: `${(st.total / maxStation) * 100}%`, background: 'var(--accent-blue)' }} /></span>
                        <span className="an-bars__value">{st.total}</span>
                      </li>
                    ))}
                  </ul>
                  {stations.length > 12 && <span className="an-foot">+ {stations.length - 12} more stations</span>}
                </section>

                <section className="an-card glass-panel an-span-12 fl-list">
                  <header className="an-card__head">
                    <h2><Car size={15} />Cars {status !== 'ALL' && <span className="fl-filter" data-status={statusKey(status)}><i />{status}<button onClick={() => setStatus('ALL')} aria-label="Show every status"><X size={12} /></button></span>}</h2>
                    <label className="fl-search">
                      <Search size={14} />
                      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Plate, model, group, station…" aria-label="Search cars" />
                      {q && <button onClick={() => setQ('')} aria-label="Clear search"><X size={13} /></button>}
                    </label>
                  </header>
                  <div className="fl-table-wrap fl-table-wrap--tall">
                    <table className="fl-table">
                      <thead><tr><th>Plate</th><th>Brand</th><th>Model</th><th>Group</th><th>Station</th><th>Status</th><th className="num">Km</th><th className="num">Year</th><th>Notes</th></tr></thead>
                      <tbody>
                        {list.slice(0, 500).map((c) => (
                          <tr key={c.id}>
                            <td className="fl-mono fl-strong">{c.plate}</td>
                            <td><span className="fl-dot" data-brand={c.brand.toLowerCase()} />{BRAND_NAME[c.brand] || c.brand}</td>
                            <td>{c.model || '–'}</td>
                            <td>{c.group || '–'}</td>
                            <td>{c.station || '–'}</td>
                            <td><span className="fl-status" data-status={statusKey(c.status)}><i />{c.status}</span></td>
                            <td className="num">{c.mileage != null ? c.mileage.toLocaleString() : '–'}</td>
                            <td className="num">{c.year || '–'}</td>
                            <td className="fl-muted fl-notes" title={c.notes}>{c.notes || ''}</td>
                          </tr>
                        ))}
                        {!list.length && <tr><td colSpan={9} className="fl-muted fl-none">No cars match.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  {list.length > 500 && <span className="an-foot">Showing 500 of {list.length.toLocaleString()} cars: search to narrow down.</span>}
                </section>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  )
}
