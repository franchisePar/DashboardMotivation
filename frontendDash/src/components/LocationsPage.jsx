import { useEffect, useMemo, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import {
  MapPin, Search, X, ChevronRight, Plane, CalendarCheck, CalendarClock, ArrowDownLeft,
  ArrowUpRight, Layers, Satellite, Plus, Minus, Maximize2, ExternalLink, ClipboardList,
  Globe2, RefreshCw, Info,
} from 'lucide-react'
import { API_BASE } from '../useSocket'
import { BrandLogo } from './BrandLogo'
import { displayCountry } from './CountryPicker'
import { getSettings } from '../settings'
import './LocationsPage.css'

const BRANDS = ['UNITED', 'MOVIS', 'DRIVO']
const PERIODS = [
  { id: 'all', label: 'All time' },
  { id: 'month', label: 'This month' },
  { id: 'today', label: 'Today' },
]

// Free Esri basemaps that need no API key (CARTO now requires one).
// Light/dark gray canvas for the map view, World Imagery for satellite,
// each with Esri's matching place-name overlay. Attribution shows on the map.
const esri = (service, maxzoom = 16) => ({
  type: 'raster',
  tiles: [`https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`],
  tileSize: 256,
  maxzoom,
})
const ESRI_CREDIT = 'Tiles © <a href="https://www.esri.com">Esri</a>'
const MAP_STYLE = {
  version: 8,
  sources: {
    light: { ...esri('Canvas/World_Light_Gray_Base'), attribution: `${ESRI_CREDIT} — Esri, HERE, Garmin, © OpenStreetMap contributors` },
    lightLabels: esri('Canvas/World_Light_Gray_Reference'),
    dark: { ...esri('Canvas/World_Dark_Gray_Base'), attribution: `${ESRI_CREDIT} — Esri, HERE, Garmin, © OpenStreetMap contributors` },
    darkLabels: esri('Canvas/World_Dark_Gray_Reference'),
    satellite: { ...esri('World_Imagery', 18), attribution: `${ESRI_CREDIT} — Maxar, Earthstar Geographics` },
    satLabels: esri('Reference/World_Boundaries_and_Places', 18),
  },
  layers: [
    { id: 'light', type: 'raster', source: 'light' },
    { id: 'lightLabels', type: 'raster', source: 'lightLabels' },
    { id: 'dark', type: 'raster', source: 'dark', layout: { visibility: 'none' } },
    { id: 'darkLabels', type: 'raster', source: 'darkLabels', layout: { visibility: 'none' } },
    { id: 'satellite', type: 'raster', source: 'satellite', layout: { visibility: 'none' } },
    { id: 'satLabels', type: 'raster', source: 'satLabels', layout: { visibility: 'none' } },
  ],
}

const flagUrl = (code) => (code ? `https://flagcdn.com/w40/${code}.png` : null)
const dominantBrand = (byBrand = {}) =>
  BRANDS.reduce((best, b) => ((byBrand[b] || 0) > (byBrand[best] || 0) ? b : best), 'UNITED').toLowerCase()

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

function Flag({ code, size = 'md' }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [code])
  if (!code || failed) return <span className={`loc-flag loc-flag--${size} loc-flag--none`}><Globe2 size={size === 'lg' ? 18 : 13} /></span>
  return (
    <span className={`loc-flag loc-flag--${size}`}>
      <img src={flagUrl(code)} alt="" loading="lazy" onError={() => setFailed(true)} />
    </span>
  )
}

function BrandSplit({ byBrand, total }) {
  if (!total) return <span className="loc-split loc-split--empty" />
  return (
    <span className="loc-split" aria-hidden="true">
      {BRANDS.map((b) => byBrand[b] > 0 && (
        <span key={b} data-brand={b.toLowerCase()} style={{ flexGrow: byBrand[b] }} />
      ))}
    </span>
  )
}

function formatWhen(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d)) return '—'
  return d.toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function LocationsPage({ refreshKey, onViewReservations }) {
  const theme = useTheme()
  const [brand, setBrand] = useState(() => getSettings().defaultBrand || 'ALL')
  const [period, setPeriod] = useState('all')
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selectedKey, setSelectedKey] = useState(null)
  const [mapMode, setMapMode] = useState('map')
  const [recent, setRecent] = useState(null)
  const [reloadTick, setReloadTick] = useState(0)

  // ── Data ────────────────────────────────────────────
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    const params = new URLSearchParams({ period })
    if (brand !== 'ALL') params.set('brand', brand)
    fetch(`${API_BASE}/api/locations?${params}`, { signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error(`Server responded ${r.status}`); return r.json() })
      .then((json) => { setData(json); setLoading(false) })
      .catch((err) => {
        if (err.name === 'AbortError') return
        setError(err.message || 'Could not load locations')
        setLoading(false)
      })
    return () => controller.abort()
  }, [brand, period, refreshKey, reloadTick])

  const allItems = data?.items || []
  const items = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return allItems
    return allItems.filter((l) =>
      [l.code, l.name, l.airportName, l.city, l.sheetCountry].some((v) => String(v || '').toLowerCase().includes(q)))
  }, [allItems, search])
  const selected = allItems.find((l) => l.key === selectedKey) || null
  const maxReservations = Math.max(1, ...allItems.map((l) => l.reservations))

  // Recent reservations for the selected location
  useEffect(() => {
    if (!selected) { setRecent(null); return }
    const controller = new AbortController()
    setRecent(null)
    const params = new URLSearchParams({ location: selected.key, limit: 5 })
    if (brand !== 'ALL') params.set('brand', brand)
    fetch(`${API_BASE}/api/reservations?${params}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((json) => setRecent(json.items || []))
      .catch((err) => { if (err.name !== 'AbortError') setRecent([]) })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.key, brand, refreshKey])

  // ── Map ─────────────────────────────────────────────
  const mapEl = useRef(null)
  const mapRef = useRef(null)
  const markersRef = useRef(new Map())
  const fittedRef = useRef(false)
  const [mapReady, setMapReady] = useState(false)

  useEffect(() => {
    const map = new maplibregl.Map({
      container: mapEl.current,
      style: MAP_STYLE,
      center: [10, 35],
      zoom: 2.4,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    })
    map.touchZoomRotate.disableRotation()
    map.on('load', () => setMapReady(true))
    // airport codes under the bubbles only once zoomed in enough to read them
    const syncZoomClass = () => mapEl.current?.classList.toggle('is-zoomed-out', map.getZoom() < 4.5)
    map.on('zoom', syncZoomClass)
    syncZoomClass()
    mapRef.current = map
    // the page fades in: resize once the container has its final size
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(mapEl.current)
    return () => { ro.disconnect(); map.remove(); mapRef.current = null }
  }, [])

  // basemap: map (follows the theme) or satellite
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const show = (id, on) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
    const light = mapMode === 'map' && theme === 'light'
    const dark = mapMode === 'map' && theme === 'dark'
    const sat = mapMode === 'satellite'
    show('light', light); show('lightLabels', light)
    show('dark', dark); show('darkLabels', dark)
    show('satellite', sat); show('satLabels', sat)
  }, [mapMode, theme, mapReady])

  // markers
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const markers = markersRef.current
    const visible = new Set()
    items.forEach((l) => {
      if (l.lat == null || l.lng == null) return
      visible.add(l.key)
      let m = markers.get(l.key)
      if (!m) {
        const el = document.createElement('button')
        el.type = 'button'
        el.className = 'loc-marker'
        el.addEventListener('click', (e) => { e.stopPropagation(); setSelectedKey(el.dataset.key) })
        m = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([l.lng, l.lat]).addTo(map)
        markers.set(l.key, m)
      }
      const el = m.getElement()
      const size = Math.round(30 + Math.sqrt(l.reservations / maxReservations) * 22)
      el.dataset.key = l.key
      el.dataset.brand = dominantBrand(l.byBrand)
      el.style.setProperty('--size', `${size}px`)
      el.classList.toggle('is-selected', l.key === selectedKey)
      el.classList.toggle('is-idle', l.reservations === 0)
      el.setAttribute('aria-label', `${l.name}: ${l.reservations} reservations`)
      el.title = `${l.name}${l.code ? ` (${l.code})` : ''}`
      el.innerHTML = `<span class="loc-marker__count">${l.reservations > 999 ? `${(l.reservations / 1000).toFixed(1)}k` : l.reservations}</span>${l.code && !l.approximate ? `<span class="loc-marker__code">${l.code}</span>` : ''}`
      el.style.zIndex = l.key === selectedKey ? '5' : ''
    })
    for (const [key, m] of markers) {
      if (!visible.has(key)) { m.remove(); markers.delete(key) }
    }
  }, [items, selectedKey, maxReservations])

  const fitAll = (animate = true) => {
    const map = mapRef.current
    const pts = items.filter((l) => l.lat != null)
    if (!map || pts.length === 0) return
    map.resize()
    const bounds = new maplibregl.LngLatBounds()
    pts.forEach((l) => bounds.extend([l.lng, l.lat]))
    map.fitBounds(bounds, { padding: { top: 80, bottom: selected ? 240 : 60, left: 60, right: 60 }, maxZoom: 7, duration: animate ? 900 : 0 })
  }

  // first data load → frame every location
  useEffect(() => {
    if (!mapReady || fittedRef.current || !items.some((l) => l.lat != null)) return
    fittedRef.current = true
    // wait a frame so the page's entry animation has settled the map size
    requestAnimationFrame(() => fitAll(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, items])

  // selecting a location flies to it
  useEffect(() => {
    const map = mapRef.current
    if (!map || !selected || selected.lat == null) return
    const isPhone = window.innerWidth <= 900
    // stacked layout: bring the map + detail card into view
    if (isPhone) mapEl.current?.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    map.flyTo({
      center: [selected.lng, selected.lat],
      zoom: Math.max(map.getZoom(), selected.approximate ? 9 : 10),
      padding: { top: 40, bottom: isPhone ? 40 : 230, left: 40, right: 40 },
      duration: 1100,
      essential: true,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.key])

  // Esc closes the detail card
  useEffect(() => {
    if (!selected) return
    const onKey = (e) => { if (e.key === 'Escape') setSelectedKey(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected])

  const s = data?.summary
  const brandCount = (b) => s?.byBrand?.[b]?.locations ?? 0
  const value = (v) => (loading && !data ? '—' : (v ?? 0).toLocaleString())
  const gmaps = selected?.lat != null
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selected.airportName && !selected.approximate ? `${selected.airportName}` : `${selected.lat},${selected.lng}`)}`
    : null

  return (
    <main className="loc-page">
      {/* ── Header ── */}
      <section className="loc-head glass-panel">
        <div className="loc-head__title">
          <h1>Locations</h1>
          <p>Reservations per pick-up airport, on the map</p>
        </div>
        <div className="loc-seg" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p.id} className={`loc-seg__btn ${period === p.id ? 'is-active' : ''}`} aria-pressed={period === p.id} onClick={() => setPeriod(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
      </section>

      {/* ── KPI tiles ── */}
      <section className="loc-kpis">
        <div className="loc-kpi glass-panel">
          <span className="loc-kpi__icon"><MapPin size={18} /></span>
          <span className="loc-kpi__label">Active locations</span>
          <span className="loc-kpi__value">{value(s?.locations)}</span>
          <span className="loc-kpi__sub">Across {value(s?.countries)} countries</span>
        </div>
        <div className="loc-kpi glass-panel" data-tone="green">
          <span className="loc-kpi__icon"><ArrowUpRight size={18} /></span>
          <span className="loc-kpi__label">Pick-ups today</span>
          <span className="loc-kpi__value">{value(s?.pickupsToday)}</span>
          <span className="loc-kpi__sub"><ArrowDownLeft size={12} /> {value(s?.returnsToday)} returns today</span>
        </div>
        {BRANDS.map((b) => (
          <button
            key={b}
            className={`loc-kpi loc-kpi--brand glass-panel glass-panel--interactive ${brand === b ? 'is-active' : ''}`}
            data-brand={b.toLowerCase()}
            aria-pressed={brand === b}
            onClick={() => setBrand(brand === b ? 'ALL' : b)}
            title={brand === b ? 'Show all brands' : `Only ${b}`}
          >
            <span className="loc-kpi__logo"><BrandLogo brand={b.toLowerCase()} height={18} /></span>
            <span className="loc-kpi__label">{b.charAt(0) + b.slice(1).toLowerCase()} locations</span>
            <span className="loc-kpi__value">{value(brandCount(b))}</span>
            <span className="loc-kpi__sub"><strong>{value(s?.byBrand?.[b]?.reservations)}</strong> reservations</span>
          </button>
        ))}
      </section>

      {/* ── List + map ── */}
      <section className="loc-body">
        <div className="loc-list glass-panel">
          <div className="loc-list__tools">
            <label className="loc-search">
              <Search size={15} />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search airport, code or city…" aria-label="Search locations" />
              {search && <button onClick={() => setSearch('')} aria-label="Clear search"><X size={13} /></button>}
            </label>
            <div className="loc-chips" role="group" aria-label="Brand">
              {['ALL', ...BRANDS].map((b) => (
                <button
                  key={b}
                  className={`loc-chip ${brand === b ? 'is-active' : ''}`}
                  data-brand={b.toLowerCase()}
                  aria-pressed={brand === b}
                  onClick={() => setBrand(b)}
                >
                  {b !== 'ALL' && <span className="loc-chip__dot" />}
                  {b === 'ALL' ? 'All' : b.charAt(0) + b.slice(1).toLowerCase()}
                  <span className="loc-chip__count">{b === 'ALL' ? (s?.locations ?? '·') : brandCount(b)}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="loc-row loc-row--head">
            <span>Location</span>
            <span>Reservations</span>
            <span title="Pick-ups scheduled for today">Today</span>
            <span />
          </div>

          <div className="loc-rows glass-scroll">
            {error && (
              <div className="loc-empty">
                <Info size={18} /> {error}
                <button className="loc-link" onClick={() => setReloadTick((t) => t + 1)}><RefreshCw size={13} /> Retry</button>
              </div>
            )}
            {!error && loading && !data && Array.from({ length: 6 }).map((_, i) => <div key={i} className="loc-row loc-row--skeleton" />)}
            {!error && data && items.length === 0 && (
              <div className="loc-empty">
                <Plane size={18} />
                {search ? `No location matches “${search}”` : 'No pick-up locations yet. They appear as soon as n8n writes the Pick-up Location column.'}
              </div>
            )}
            {items.map((l) => (
              <button
                key={l.key}
                className={`loc-row ${l.key === selectedKey ? 'is-selected' : ''}`}
                data-brand={dominantBrand(l.byBrand)}
                onClick={() => setSelectedKey(l.key === selectedKey ? null : l.key)}
              >
                <span className="loc-row__place">
                  <Flag code={l.countryCode} />
                  <span className="loc-row__text">
                    <span className="loc-row__name">
                      <span>{l.name}</span>
                      {l.code && !l.approximate && <em className="loc-code">{l.code}</em>}
                    </span>
                    <span className="loc-row__sub">
                      {[l.city, l.sheetCountry ? displayCountry(l.sheetCountry) : null].filter(Boolean).join(' · ') || '—'}
                      {l.lat == null && <span className="loc-row__nomap"> · not on map</span>}
                    </span>
                  </span>
                </span>
                <span className="loc-row__res">
                  <strong>{l.reservations.toLocaleString()}</strong>
                  <BrandSplit byBrand={l.byBrand} total={l.reservations} />
                </span>
                <span className={`loc-row__today ${l.pickupsToday ? 'has-value' : ''}`}>{l.pickupsToday}</span>
                <ChevronRight size={16} className="loc-row__chev" />
              </button>
            ))}
          </div>

          {data && (
            <div className="loc-list__foot">
              <span>{items.length} location{items.length === 1 ? '' : 's'}{s?.unmapped ? ` · ${s.unmapped} not on map` : ''}</span>
              {s?.unassigned > 0 && (
                <span title="Older rows written before n8n captured the pick-up location">
                  {s.unassigned.toLocaleString()} reservations without pick-up location
                </span>
              )}
            </div>
          )}
        </div>

        <div className="loc-map glass-panel">
          <div ref={mapEl} className="loc-map__canvas" />

          <div className="loc-map__mode" role="group" aria-label="Map type">
            <button className={mapMode === 'map' ? 'is-active' : ''} onClick={() => setMapMode('map')} aria-pressed={mapMode === 'map'}><Layers size={14} /> Map</button>
            <button className={mapMode === 'satellite' ? 'is-active' : ''} onClick={() => setMapMode('satellite')} aria-pressed={mapMode === 'satellite'}><Satellite size={14} /> Satellite</button>
          </div>

          <div className="loc-map__legend">
            {BRANDS.map((b) => <span key={b} data-brand={b.toLowerCase()}><i />{b.charAt(0) + b.slice(1).toLowerCase()}</span>)}
          </div>

          <div className="loc-map__zoom">
            <button onClick={() => mapRef.current?.zoomIn()} aria-label="Zoom in"><Plus size={16} /></button>
            <button onClick={() => mapRef.current?.zoomOut()} aria-label="Zoom out"><Minus size={16} /></button>
            <button onClick={() => { setSelectedKey(null); fitAll() }} aria-label="Show all locations" title="Show all locations"><Maximize2 size={15} /></button>
          </div>

          {selected && (
            <div className="loc-detail" data-brand={dominantBrand(selected.byBrand)}>
              <button className="loc-detail__close" onClick={() => setSelectedKey(null)} aria-label="Close"><X size={16} /></button>

              <div className="loc-detail__head">
                <Flag code={selected.countryCode} size="lg" />
                <div>
                  <h2>
                    {selected.name}
                    {selected.code && !selected.approximate && <em className="loc-code">{selected.code}</em>}
                    {selected.pickupsToday > 0 && <span className="loc-live"><span className="live-dot" /> {selected.pickupsToday} pick-up{selected.pickupsToday === 1 ? '' : 's'} today</span>}
                  </h2>
                  <p>
                    <MapPin size={12} />
                    {[selected.airportName, selected.city, selected.sheetCountry ? displayCountry(selected.sheetCountry) : null].filter(Boolean).join(' · ') || 'Location not found on the map'}
                    {selected.approximate && <span className="loc-approx"> · position approximate (city airport)</span>}
                  </p>
                </div>
              </div>

              <div className="loc-detail__grid">
                <div className="loc-detail__stats">
                  <div><span>Reservations</span><strong>{selected.reservations.toLocaleString()}</strong><small>{PERIODS.find((p) => p.id === period)?.label}</small></div>
                  <div><span>This month</span><strong>{selected.thisMonth.toLocaleString()}</strong><small>booked</small></div>
                  <div><span>Pick-ups today</span><strong>{selected.pickupsToday}</strong><small>{selected.upcoming7d} in next 7 days</small></div>
                  <div><span>Returns today</span><strong>{selected.returnsToday}</strong><small>{selected.cancelled} cancelled</small></div>
                  <div className="loc-detail__brands">
                    {BRANDS.map((b) => (
                      <span key={b} data-brand={b.toLowerCase()}>
                        <i />{b.charAt(0) + b.slice(1).toLowerCase()} <strong>{selected.byBrand[b]}</strong>
                      </span>
                    ))}
                    <BrandSplit byBrand={selected.byBrand} total={selected.reservations} />
                  </div>
                </div>

                <div className="loc-detail__recent">
                  <h3>Latest reservations</h3>
                  {recent === null && <div className="loc-recent loc-recent--skeleton" />}
                  {recent?.length === 0 && <p className="loc-muted">No reservations for this filter.</p>}
                  {recent?.map((r) => (
                    <div key={r.id} className="loc-recent" data-brand={(r.brand || 'united').toLowerCase()}>
                      <span className="loc-recent__dot" />
                      <span className="loc-recent__ref">{r.reservationNumber || '—'}</span>
                      <span className="loc-recent__when">
                        {r.details?.['Pick-up Date'] ? <><CalendarClock size={11} /> {r.details['Pick-up Date']}</> : formatWhen(r.receivedAtDate)}
                      </span>
                      {/CANCEL/i.test(r.status) && <span className="loc-recent__cancel">Cancelled</span>}
                    </div>
                  ))}
                </div>

                <div className="loc-detail__actions">
                  <button className="loc-action loc-action--primary" onClick={() => onViewReservations?.(selected)}>
                    <ClipboardList size={15} /> View reservations
                  </button>
                  {gmaps && (
                    <a className="loc-action" href={gmaps} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={15} /> Open in Google Maps
                    </a>
                  )}
                  {selected.lastReservationAt && (
                    <span className="loc-muted"><CalendarCheck size={12} /> Last booking {formatWhen(selected.lastReservationAt)}</span>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  )
}
