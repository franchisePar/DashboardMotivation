import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarCheck, CalendarClock, CalendarDays, Database, XCircle,
  Search, X, ChevronRight, RefreshCw, Info, MapPin, Clock, Hash,
} from 'lucide-react'
import { API_BASE } from '../useSocket'
import { countryFlagUrl } from '../format'
import { BrandLogo } from './BrandLogo'
import { CountryPicker, displayCountry } from './CountryPicker'
import './ReservationsPage.css'

import { getSettings } from '../settings'

const PERIODS = [
  { id: 'all', label: 'All time' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'month', label: 'This month' },
  { id: 'custom', label: 'Custom' },
]

const BRANDS = ['ALL', 'UNITED', 'MOVIS', 'DRIVO']

const STATUSES = [
  { id: 'ALL', label: 'All statuses' },
  { id: 'CONFIRMED', label: 'Confirmed' },
  { id: 'CANCELLED', label: 'Cancelled' },
]

function formatDateTime(value) {
  if (!value) return { date: '—', time: '' }
  const d = new Date(value)
  if (isNaN(d.getTime())) return { date: String(value), time: '' }
  return {
    date: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
  }
}

function statusKind(status) {
  const s = String(status || '').toUpperCase()
  if (s.includes('CANCEL')) return 'cancelled'
  if (s.includes('CONFIRM')) return 'confirmed'
  if (s.includes('PEND')) return 'pending'
  return 'other'
}

function Flag({ country, size = 'md' }) {
  if (!country) return <span className={`res-flag res-flag--${size} res-flag--empty`} />
  return (
    <span className={`res-flag res-flag--${size}`}>
      <img src={countryFlagUrl(country)} alt="" onError={(e) => { e.target.style.display = 'none' }} />
    </span>
  )
}

function StatusPill({ status }) {
  const kind = statusKind(status)
  return (
    <span className={`res-status res-status--${kind}`}>
      <span className="res-status__dot" />
      {status || 'Unknown'}
    </span>
  )
}

// `location` ({ key, name, code }) narrows the list to one pick-up
// location — set when "View reservations" is used on the Locations page.
export function ReservationsPage({ refreshKey, location = null, onClearLocation }) {
  const [country, setCountry] = useState('ALL')
  const [brand, setBrand] = useState(() => getSettings().defaultBrand || 'ALL')
  const PAGE_SIZE = getSettings().pageSize || 50
  const [status, setStatus] = useState('ALL')
  const [period, setPeriod] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const [result, setResult] = useState(null)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(null)
  const [selected, setSelected] = useState(null)
  const [reloadTick, setReloadTick] = useState(0)

  // Debounce free-text search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const buildQuery = (offset) => {
    const params = new URLSearchParams({ limit: PAGE_SIZE, offset })
    if (country !== 'ALL') params.set('country', country)
    if (brand !== 'ALL') params.set('brand', brand)
    if (status !== 'ALL') params.set('status', status)
    params.set('period', period)
    if (period === 'custom') {
      if (from) params.set('from', from)
      if (to) params.set('to', to)
    }
    if (debouncedSearch) params.set('q', debouncedSearch)
    if (location?.key) params.set('location', location.key)
    return params.toString()
  }

  // Fetch first page whenever filters change, or the live data refreshes
  const abortRef = useRef(null)
  useEffect(() => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError(null)

    fetch(`${API_BASE}/api/reservations?${buildQuery(0)}`, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`Server responded ${r.status}`)
        return r.json()
      })
      .then((json) => {
        setResult(json)
        setItems(json.items || [])
        setLoading(false)
      })
      .catch((err) => {
        if (err.name === 'AbortError') return
        setError(err.message || 'Could not load reservations')
        setLoading(false)
      })

    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country, brand, status, period, from, to, debouncedSearch, refreshKey, reloadTick, location?.key])

  const loadMore = () => {
    setLoadingMore(true)
    fetch(`${API_BASE}/api/reservations?${buildQuery(items.length)}`)
      .then((r) => r.json())
      .then((json) => {
        setItems((prev) => [...prev, ...(json.items || [])])
        setLoadingMore(false)
      })
      .catch(() => setLoadingMore(false))
  }

  // Close the detail drawer with Escape
  useEffect(() => {
    if (!selected) return
    const onKey = (e) => { if (e.key === 'Escape') setSelected(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected])

  const summary = result?.summary || { today: 0, yesterday: 0, thisMonth: 0, total: 0, cancelled: 0 }
  const countries = result?.countries || []
  const detailColumns = result?.detailColumns || []
  const totalItems = result?.totalItems ?? 0

  const kpis = [
    { id: 'today', label: 'Today', value: summary.today, icon: CalendarCheck, accent: 'var(--stat-blue)', apply: { period: 'today', status: 'ALL' } },
    { id: 'yesterday', label: 'Yesterday', value: summary.yesterday, icon: CalendarClock, accent: 'var(--stat-purple)', apply: { period: 'yesterday', status: 'ALL' } },
    { id: 'month', label: 'This month', value: summary.thisMonth, icon: CalendarDays, accent: 'var(--stat-green)', apply: { period: 'month', status: 'ALL' } },
    { id: 'total', label: 'Total confirmed', value: summary.total, icon: Database, accent: 'var(--stat-amber)', apply: { period: 'all', status: 'CONFIRMED' } },
    { id: 'cancelled', label: 'Cancelled', value: summary.cancelled, icon: XCircle, accent: '#f87171', apply: { period: 'all', status: 'CANCELLED' } },
  ]

  const isKpiActive = (k) => period === k.apply.period && status === k.apply.status

  const countryLabel = country === 'ALL' ? 'All countries' : displayCountry(country)
  const selectedCountryInfo = useMemo(
    () => countries.find((c) => c.country.toUpperCase() === country.toUpperCase()),
    [countries, country]
  )

  const resetFilters = () => {
    setCountry('ALL'); setBrand(getSettings().defaultBrand || 'ALL'); setStatus('ALL'); setPeriod('all')
    setFrom(''); setTo(''); setSearch('')
    onClearLocation?.()
  }

  const hasFilters = country !== 'ALL' || brand !== (getSettings().defaultBrand || 'ALL') || status !== 'ALL' || period !== 'all' || search || location

  return (
    <main className="res-page">
      {/* ── Header: title + country picker + brand filter ── */}
      <section className="res-head glass-panel">
        <div className="res-head__title">
          <h1>Reservations</h1>
          <p>
            {countryLabel}
            {selectedCountryInfo ? ` · ${selectedCountryInfo.total.toLocaleString()} confirmed all time` : ''}
          </p>
        </div>

        <div className="res-head__controls">
          <CountryPicker value={country} countries={countries} onChange={setCountry} />

          <div className="res-seg" role="group" aria-label="Brand">
            {BRANDS.map((b) => (
              <button
                key={b}
                className={`res-seg__btn ${brand === b ? 'is-active' : ''}`}
                data-brand={b}
                aria-pressed={brand === b}
                onClick={() => setBrand(b)}
              >
                {b !== 'ALL' && <span className="res-seg__dot" />}
                {b === 'ALL' ? 'All brands' : b}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ── KPI tiles (click to filter the table) ── */}
      <section className="res-kpis">
        {kpis.map((k) => {
          const Icon = k.icon
          return (
            <button
              key={k.id}
              className={`res-kpi glass-panel glass-panel--interactive ${isKpiActive(k) ? 'is-active' : ''}`}
              style={{ '--accent': k.accent }}
              onClick={() => { setPeriod(k.apply.period); setStatus(k.apply.status) }}
              title={`Show ${k.label.toLowerCase()} reservations`}
            >
              <span className="res-kpi__icon"><Icon size={18} /></span>
              <span className="res-kpi__label">{k.label}</span>
              <span className="res-kpi__value">{loading && !result ? '—' : k.value.toLocaleString()}</span>
            </button>
          )
        })}
      </section>

      {/* ── Filters + table ── */}
      <section className="res-table glass-panel">
        <div className="res-filters">
          <div className="res-chips" role="group" aria-label="Period">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                className={`res-chip ${period === p.id ? 'is-active' : ''}`}
                onClick={() => setPeriod(p.id)}
                aria-pressed={period === p.id}
              >
                {p.label}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <div className="res-range">
              <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
              <span>→</span>
              <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
            </div>
          )}

          <select className="res-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>

          <label className="res-search">
            <Search size={15} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reservation #, country, customer…"
              aria-label="Search reservations"
            />
            {search && (
              <button className="res-search__clear" onClick={() => setSearch('')} aria-label="Clear search"><X size={14} /></button>
            )}
          </label>

          {location && (
            <span className="res-loc-chip">
              <MapPin size={13} />
              {location.name}{location.code ? ` · ${location.code}` : ''}
              <button onClick={onClearLocation} aria-label="Remove location filter"><X size={12} /></button>
            </span>
          )}

          <div className="res-filters__meta">
            <span>{loading ? 'Loading…' : `${totalItems.toLocaleString()} result${totalItems === 1 ? '' : 's'}`}</span>
            {hasFilters && <button className="res-link" onClick={resetFilters}>Reset</button>}
          </div>
        </div>

        <div className="res-rows glass-scroll">
          <div className="res-row res-row--head" role="row">
            <span>Received</span>
            <span>Reservation</span>
            <span>Country</span>
            <span>Brand</span>
            <span>Status</span>
            <span />
          </div>

          {error && (
            <div className="res-empty res-empty--error">
              <Info size={18} />
              <div>
                <strong>Could not load reservations.</strong>
                <span>{error}. The backend may still be deploying the new reservations endpoint.</span>
              </div>
              <button className="res-chip" onClick={() => setReloadTick((t) => t + 1)}><RefreshCw size={13} /> Retry</button>
            </div>
          )}

          {!error && loading && items.length === 0 && Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="res-row res-row--skeleton"><span className="skeleton" /></div>
          ))}

          {!error && !loading && items.length === 0 && (
            <div className="res-empty">
              <Search size={18} />
              <div>
                <strong>No reservations match these filters.</strong>
                <span>Try another period, brand or country.</span>
              </div>
            </div>
          )}

          {items.map((r) => {
            const { date, time } = formatDateTime(r.receivedAtDate)
            const isSelected = selected?.id === r.id
            return (
              <button
                key={r.id}
                className={`res-row ${isSelected ? 'is-selected' : ''}`}
                data-brand={r.brand}
                onClick={() => setSelected(r)}
              >
                <span className="res-row__when">
                  <strong>{date}</strong>
                  <small>{time}</small>
                </span>
                <span className="res-row__ref">{r.reservationNumber || '—'}</span>
                <span className="res-row__country">
                  <Flag country={r.country} size="sm" />
                  {r.country || '—'}
                </span>
                <span className="res-row__brand">
                  {r.brand ? <BrandLogo brand={r.brand.toLowerCase()} height={14} /> : '—'}
                </span>
                <span><StatusPill status={r.status} /></span>
                <span className="res-row__chev"><ChevronRight size={16} /></span>
              </button>
            )
          })}

          {!error && items.length < totalItems && (
            <div className="res-more">
              <button className="res-chip" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? 'Loading…' : `Load more (${(totalItems - items.length).toLocaleString()} left)`}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* ── Detail drawer ── */}
      {selected && (
        <>
          <div className="res-drawer-backdrop" onClick={() => setSelected(null)} />
          <aside className="res-drawer glass-panel" role="dialog" aria-label={`Reservation ${selected.reservationNumber}`}>
            <div className="res-drawer__head">
              <div>
                <span className="res-drawer__eyebrow">Reservation</span>
                <h2>{selected.reservationNumber || '—'}</h2>
              </div>
              <button className="glass-icon-btn" onClick={() => setSelected(null)} aria-label="Close"><X size={16} /></button>
            </div>

            <div className="res-drawer__hero" data-brand={selected.brand}>
              {selected.brand && <BrandLogo brand={selected.brand.toLowerCase()} height={22} />}
              <StatusPill status={selected.status} />
            </div>

            <dl className="res-facts">
              <div><dt><MapPin size={13} /> Country</dt><dd><Flag country={selected.country} size="sm" /> {selected.country || '—'}</dd></div>
              <div><dt><Clock size={13} /> Received</dt><dd>{(() => { const f = formatDateTime(selected.receivedAtDate); return `${f.date} ${f.time}` })()}</dd></div>
              <div><dt><Hash size={13} /> Brand</dt><dd>{selected.brand || '—'}</dd></div>
            </dl>

            <h3 className="res-drawer__section">Booking details</h3>
            {Object.keys(selected.details || {}).length > 0 ? (
              <dl className="res-details">
                {Object.entries(selected.details).map(([k, v]) => (
                  <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
                ))}
              </dl>
            ) : (
              <div className="res-drawer__hint">
                <Info size={16} />
                <p>
                  No extra details for this reservation yet.
                  {detailColumns.length === 0
                    ? ' Details such as customer, pick-up and return appear here automatically once n8n writes them as extra columns (F, G, …) in the reservations sheet.'
                    : ' Other reservations have details — n8n did not fill them for this one.'}
                </p>
              </div>
            )}
          </aside>
        </>
      )}
    </main>
  )
}
