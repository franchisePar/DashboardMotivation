import { useEffect, useMemo, useState } from 'react'
import {
  Settings2, Home, Tag, CalendarRange, ListOrdered, Palette, Sun, Moon, Monitor, Layers,
  Bell, BellRing, Volume2, PartyPopper, Ban, Timer, RefreshCw, Download, RotateCcw, Check,
  Server, Database, Wifi, WifiOff, Clock, Activity, Users, ShieldAlert, ArrowRight, MapPin,
  ClipboardList, BarChart3, Zap, Play, AlertTriangle, Columns3, Tv, Gauge, Repeat, Link2, Copy,
} from 'lucide-react'
import { apiFetch } from '../useSocket'
import { DEFAULTS, getSettings, saveSettings, resetSettings, useSettings } from '../settings'
import { clearAutoLite, setScreenMode, useDisplay } from '../display'
import { getScreenName, setScreenName } from '../usage'
import { playTestSound } from './NotificationToast'
import { BrandLogo } from './BrandLogo'
import pkg from '../../package.json'
import './SettingsPage.css'

const PAGES = ['Live Dashboard', 'Reservations', 'Calendar', 'Locations', 'Fleet', 'Reports', 'Analytics', 'Alerts']
const BRANDS = [
  { id: 'ALL', label: 'All brands' },
  { id: 'UNITED', label: 'United' },
  { id: 'MOVIS', label: 'Movis' },
  { id: 'DRIVO', label: 'Drivo' },
]
const PERIODS = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'month', label: 'This month' },
  { id: 'lastmonth', label: 'Last month' },
  { id: 'ytd', label: 'This year' },
  { id: 'all', label: 'All time' },
]

function Row({ icon: Icon, title, desc, children, disabled }) {
  return (
    <div className={`set-row ${disabled ? 'is-disabled' : ''}`}>
      <span className="set-row__icon"><Icon size={18} /></span>
      <div className="set-row__text">
        <strong>{title}</strong>
        {desc && <span>{desc}</span>}
      </div>
      <div className="set-row__control">{children}</div>
    </div>
  )
}

function Toggle({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`set-toggle ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  )
}

function Select({ value, onChange, options, label }) {
  return (
    <select className="set-select" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {options.map((o) => <option key={o.id ?? o} value={o.id ?? o}>{o.label ?? o}</option>)}
    </select>
  )
}

function Segmented({ value, onChange, options, label }) {
  return (
    <div className="set-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          data-brand={o.brand}
          className={value === o.id ? 'is-active' : ''}
          onClick={() => onChange(o.id)}
        >
          {o.icon && <o.icon size={14} />}
          {o.dot && <i />}
          {o.label}
        </button>
      ))}
    </div>
  )
}

const fmtAgo = (iso) => {
  if (!iso) return '—'
  const s = Math.round((Date.now() - new Date(iso)) / 1000)
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(iso).toLocaleString()
}
const fmtUptime = (sec) => {
  if (sec == null) return '—'
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60)
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : `${m}m`
}

async function exportAllReservations(onProgress) {
  const rows = []
  let offset = 0
  let total = null
  let columns = []
  do {
    const r = await apiFetch(`/api/reservations?limit=500&offset=${offset}`)
    if (!r.ok) throw new Error(`Server responded ${r.status}`)
    const json = await r.json()
    total = json.totalItems
    columns = json.detailColumns || columns
    rows.push(...(json.items || []))
    offset += 500
    onProgress?.(rows.length, total)
  } while (rows.length < total && offset < 1e6)

  const esc = (v) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const head = ['Reservation number', 'Brand', 'Status', 'Country', 'Received at', ...columns]
  const lines = [head.map(esc).join(',')]
  rows.forEach((r) => {
    const when = r.receivedAtDate ? new Date(r.receivedAtDate).toLocaleString('sv-SE') : ''
    lines.push([r.reservationNumber, r.brand, r.status, r.country, when, ...columns.map((c) => r.details?.[c])].map(esc).join(','))
  })
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `reservations_${new Date().toLocaleDateString('sv-SE')}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  return rows.length
}

export function SettingsPage({ connected, lastUpdated, onRefresh, onNavigate }) {
  const saved = useSettings()
  const [draft, setDraft] = useState(saved)
  const [toast, setToast] = useState(null)
  const [health, setHealth] = useState(null)
  const [healthError, setHealthError] = useState(null)
  const [latency, setLatency] = useState(null)
  const [network, setNetwork] = useState(null)
  const [exporting, setExporting] = useState(null)
  const [healthTick, setHealthTick] = useState(0)

  // keep the draft in step when settings change elsewhere (sidebar theme toggle)
  useEffect(() => { setDraft((d) => ({ ...d, theme: saved.theme })) }, [saved.theme])

  const dirty = useMemo(() => Object.keys(DEFAULTS).some((k) => JSON.stringify(draft[k]) !== JSON.stringify(saved[k])), [draft, saved])
  const display = useDisplay(saved.performance)
  const screenLink = `${window.location.origin}/?tv=1`
  const toggleRotatePage = (page) => setDraft((d) => {
    const cur = d.rotatePages || []
    return { ...d, rotatePages: cur.includes(page) ? cur.filter((p) => p !== page) : [...cur, page] }
  })
  const set = (k) => (v) => setDraft((d) => ({ ...d, [k]: v }))

  const flash = (msg, tone = 'good') => {
    setToast({ msg, tone })
    clearTimeout(flash.t)
    flash.t = setTimeout(() => setToast(null), 2600)
  }

  const save = () => { saveSettings(draft); flash('Settings saved') }
  const discard = () => setDraft(getSettings())
  const reset = () => { const s = resetSettings(); setDraft(s); flash('Settings reset to defaults') }

  // Server health (refreshes every 30 s while the page is open)
  useEffect(() => {
    let alive = true
    const load = () => {
      const t0 = performance.now()
      apiFetch(`/api/health`, { cache: 'no-store' })
        .then((r) => { if (!r.ok) throw new Error(`Server responded ${r.status}`); return r.json() })
        .then((json) => { if (alive) { setHealth(json); setHealthError(null); setLatency(Math.round(performance.now() - t0)) } })
        .catch((err) => { if (alive) setHealthError(err.message || 'Server unreachable') })
    }
    load()
    const t = setInterval(load, 30000)
    return () => { alive = false; clearInterval(t) }
  }, [healthTick, lastUpdated])

  useEffect(() => {
    apiFetch(`/api/locations`).then((r) => r.json()).then(setNetwork).catch(() => {})
  }, [lastUpdated])

  const doExport = async () => {
    setExporting({ done: 0, total: null })
    try {
      const n = await exportAllReservations((done, total) => setExporting({ done, total }))
      flash(`${n.toLocaleString()} reservations exported`)
    } catch (err) {
      flash(`Export failed: ${err.message}`, 'bad')
    } finally {
      setExporting(null)
    }
  }

  const testSound = () => {
    playTestSound(draft.volume).catch(() => flash('The browser blocked the sound. Click anywhere on the page, then try again.', 'bad'))
  }

  const serverOk = health && !healthError && health.status === 'ok'
  const serverState = healthError ? 'Unreachable' : !health ? 'Checking…' : health.status === 'ok' ? 'Online' : 'Sheet error'

  return (
    <main className="set-page">
      <section className="set-head glass-panel">
        <div>
          <h1>Settings</h1>
          <p>Preferences are saved in this browser and apply to every page of the dashboard.</p>
        </div>
        <span className="set-head__note"><Monitor size={14} /> Saved on this device</span>
      </section>

      <div className="set-layout">
        <div className="set-main glass-scroll">
          {/* ── General ── */}
          <section className="set-card glass-panel">
            <h2><Settings2 size={16} /> General</h2>
            <Row icon={Home} title="Start page" desc="The page that opens when you load the dashboard.">
              <Select label="Start page" value={draft.startPage} onChange={set('startPage')} options={PAGES} />
            </Row>
            <Row icon={Tag} title="Default brand view" desc="Brand pre-selected on the globe, Reservations, Locations and Analytics.">
              <Segmented
                label="Default brand"
                value={draft.defaultBrand}
                onChange={set('defaultBrand')}
                options={BRANDS.map((b) => ({ ...b, brand: b.id.toLowerCase(), dot: b.id !== 'ALL' }))}
              />
            </Row>
            <Row icon={CalendarRange} title="Analytics period" desc="Date range Analytics opens with.">
              <Select label="Analytics period" value={draft.analyticsPeriod} onChange={set('analyticsPeriod')} options={PERIODS} />
            </Row>
            <Row icon={ListOrdered} title="Reservations per page" desc="Rows loaded at a time in the Reservations list.">
              <Select label="Reservations per page" value={draft.pageSize} onChange={(v) => set('pageSize')(Number(v))} options={[25, 50, 100, 200].map((n) => ({ id: n, label: `${n} per page` }))} />
            </Row>
          </section>

          {/* ── Appearance ── */}
          <section className="set-card glass-panel">
            <h2><Palette size={16} /> Appearance</h2>
            <Row icon={Sun} title="Theme" desc="Match system follows your computer's light/dark setting.">
              <Segmented
                label="Theme"
                value={draft.theme}
                onChange={set('theme')}
                options={[{ id: 'light', label: 'Light', icon: Sun }, { id: 'dark', label: 'Dark', icon: Moon }, { id: 'system', label: 'Match system', icon: Monitor }]}
              />
            </Row>
            <Row icon={Layers} title="Panel style" desc="Solid panels drop the blur: sharper text and lighter on older computers.">
              <Segmented
                label="Panel style"
                value={draft.glass}
                onChange={set('glass')}
                options={[{ id: 'glass', label: 'Liquid glass' }, { id: 'solid', label: 'Solid' }]}
              />
            </Row>
          </section>

          {/* ── Screens ── */}
          <section className="set-card glass-panel">
            <h2><Tv size={16} /> Screen &amp; performance</h2>
            <Row icon={Tv} title="Screen mode on this device" desc="For an office or partner TV: darkest theme, no side menu, bigger numbers, hidden cursor, and it repairs itself (reconnects, reloads at night and after a new version). Applies at once.">
              <button
                type="button"
                className={`set-btn ${display.screen ? '' : 'set-btn--primary'}`}
                onClick={() => { setScreenMode(!display.screen); flash(display.screen ? 'Screen mode off' : 'Screen mode on') }}
              >
                <Tv size={14} /> {display.screen ? 'Turn off' : 'Turn on'}
              </button>
            </Row>
            <Row icon={Tag} title="Name of this screen" desc="Optional, e.g. &quot;Office TV&quot; or &quot;Partner Malta&quot;. Helps admins recognise this device in usage statistics. Saved at once.">
              <input
                className="set-input"
                defaultValue={getScreenName()}
                placeholder="Not named"
                maxLength={60}
                aria-label="Name of this screen"
                onBlur={(e) => { if (e.target.value.trim() !== getScreenName()) { setScreenName(e.target.value.trim()); flash('Screen name saved') } }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
              />
            </Row>
            <Row icon={Link2} title="Link for a TV" desc="Open this address on any TV or computer to start it directly in screen mode. Add ?tv=0 instead to turn it off.">
              <div className="set-linkbox">
                <code>{screenLink}</code>
                <button
                  type="button"
                  className="set-btn set-btn--icon"
                  title="Copy link"
                  aria-label="Copy link"
                  onClick={() => navigator.clipboard?.writeText(screenLink).then(() => flash('Link copied'), () => flash('Copy failed: select the text instead', 'bad'))}
                ><Copy size={14} /></button>
              </div>
            </Row>
            <Row
              icon={Gauge}
              title="Performance"
              desc={`Lite turns off blur, animation and confetti and draws a lighter globe, for TVs and older computers. Automatic chooses for each device. Now: ${display.perf === 'lite' ? 'lite' : 'full'}.`}
            >
              <div className="set-perf">
                <Segmented
                  label="Performance"
                  value={draft.performance}
                  onChange={set('performance')}
                  options={[{ id: 'auto', label: 'Automatic' }, { id: 'full', label: 'Full' }, { id: 'lite', label: 'Lite' }]}
                />
                {saved.performance === 'auto' && display.perf === 'lite' && (
                  <button type="button" className="set-link" onClick={() => { clearAutoLite(); window.location.reload() }}>Measure again</button>
                )}
              </div>
            </Row>
            <Row icon={Repeat} title="Rotate pages on screens" desc="Screens stay on the live dashboard and visit the pages below for a short time, then come back." >
              <Toggle label="Rotate pages" checked={draft.rotate} onChange={set('rotate')} />
            </Row>
            <Row icon={ClipboardList} title="Pages to show" desc="Pages the screen visits between live dashboard periods." disabled={!draft.rotate}>
              <div className="set-seg" role="group" aria-label="Pages to rotate">
                {['Analytics', 'Locations', 'Calendar', 'Fleet', 'Alerts', 'Reservations'].map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={draft.rotatePages?.includes(p)}
                    className={draft.rotatePages?.includes(p) ? 'is-active' : ''}
                    onClick={() => toggleRotatePage(p)}
                    disabled={!draft.rotate}
                  >{p}</button>
                ))}
              </div>
            </Row>
            <Row icon={Timer} title="Timing" desc="Time on the live dashboard, then on each page." disabled={!draft.rotate}>
              <div className="set-timing">
                <Select label="Live dashboard time" value={draft.rotateLiveSeconds} onChange={(v) => set('rotateLiveSeconds')(Number(v))} options={[60, 120, 180, 300, 600].map((n) => ({ id: n, label: `Live ${n / 60} min` }))} />
                <Select label="Page time" value={draft.rotatePageSeconds} onChange={(v) => set('rotatePageSeconds')(Number(v))} options={[15, 30, 45, 60].map((n) => ({ id: n, label: `Pages ${n}s` }))} />
              </div>
            </Row>
          </section>

          {/* ── Alerts ── */}
          <section className="set-card glass-panel">
            <h2><Bell size={16} /> Live booking alerts</h2>
            <Row icon={BellRing} title="Pop-up for new bookings" desc="Show a card when a new reservation email arrives.">
              <Toggle label="Pop-ups" checked={draft.popups} onChange={set('popups')} />
            </Row>
            <Row icon={Ban} title="Include cancellations" desc="Also show a pop-up when a booking is cancelled." disabled={!draft.popups}>
              <Toggle label="Cancellation pop-ups" checked={draft.showCancellations} onChange={set('showCancellations')} disabled={!draft.popups} />
            </Row>
            <Row icon={Volume2} title="Sound" desc="Play the confirmation / cancellation chime." disabled={!draft.popups}>
              <div className="set-sound">
                <input
                  type="range" min="0" max="100" step="5"
                  value={draft.volume}
                  onChange={(e) => set('volume')(Number(e.target.value))}
                  disabled={!draft.popups || !draft.sound}
                  aria-label="Volume"
                  style={{ '--p': `${draft.volume}%` }}
                />
                <span className="set-sound__value">{draft.volume}%</span>
                <button type="button" className="set-btn set-btn--icon" onClick={testSound} disabled={!draft.popups || !draft.sound} title="Test sound" aria-label="Test sound"><Play size={14} /></button>
                <Toggle label="Sound" checked={draft.sound} onChange={set('sound')} disabled={!draft.popups} />
              </div>
            </Row>
            <Row icon={PartyPopper} title="Confetti" desc="Celebration animation on new bookings." disabled={!draft.popups}>
              <Toggle label="Confetti" checked={draft.confetti} onChange={set('confetti')} disabled={!draft.popups} />
            </Row>
            <Row icon={Timer} title="Pop-up duration" desc="How long each card stays on screen." disabled={!draft.popups}>
              <Segmented
                label="Pop-up duration"
                value={draft.popupSeconds}
                onChange={set('popupSeconds')}
                options={[5, 9, 15, 30].map((n) => ({ id: n, label: `${n}s` }))}
              />
            </Row>
          </section>

          {/* ── Data ── */}
          <section className="set-card glass-panel">
            <h2><Database size={16} /> Data &amp; maintenance</h2>
            <Row icon={RefreshCw} title="Live refresh of pages" desc={`Reservations, Locations and Analytics reload when the sheet changes (checked every ${health?.pollIntervalSeconds ?? 30}s). The live dashboard always updates.`}>
              <Toggle label="Live refresh" checked={draft.liveRefresh} onChange={set('liveRefresh')} />
            </Row>
            <Row icon={Zap} title="Refresh data now" desc={`Read the Google Sheet again right away. Last update ${lastUpdated ? fmtAgo(lastUpdated) : '—'}.`}>
              <button type="button" className="set-btn" onClick={() => { onRefresh?.(); flash('Refresh requested') }}><RefreshCw size={14} /> Refresh</button>
            </Row>
            <Row icon={Download} title="Export all reservations" desc="Download every row of the sheet as a CSV file (opens in Excel).">
              <button type="button" className="set-btn" onClick={doExport} disabled={!!exporting}>
                <Download size={14} />
                {exporting ? `Exporting… ${exporting.done.toLocaleString()}${exporting.total ? ` / ${exporting.total.toLocaleString()}` : ''}` : 'Export CSV'}
              </button>
            </Row>
            <Row icon={RotateCcw} title="Reset settings" desc="Put every preference on this page back to its default.">
              <button type="button" className="set-btn set-btn--danger" onClick={reset}><RotateCcw size={14} /> Reset</button>
            </Row>
          </section>
        </div>

        {/* ── Side column ── */}
        <aside className="set-side glass-scroll">
          <section className="set-card glass-panel">
            <h2><Activity size={16} /> System status</h2>
            <ul className="set-status">
              <li><span><Server size={14} /> Server</span><strong className={serverOk ? 'is-good' : health || healthError ? 'is-bad' : ''}><i />{serverState}</strong></li>
              <li><span>{connected ? <Wifi size={14} /> : <WifiOff size={14} />} Live connection</span><strong className={connected ? 'is-good' : 'is-bad'}><i />{connected ? 'Connected' : 'Offline'}</strong></li>
              <li><span><Clock size={14} /> Last sheet read</span><strong>{fmtAgo(health?.lastSuccessAt)}</strong></li>
              <li><span><Database size={14} /> Rows in sheet</span><strong>{health ? health.rows.toLocaleString() : '—'}</strong></li>
              <li><span><Check size={14} /> Confirmed</span><strong>{health ? health.confirmed.toLocaleString() : '—'}</strong></li>
              <li><span><Users size={14} /> Open dashboards</span><strong>{health?.clients ?? '—'}</strong></li>
              <li><span><Activity size={14} /> Response time</span><strong>{latency != null ? `${latency} ms` : '—'}</strong></li>
              <li><span><Timer size={14} /> Server uptime</span><strong>{fmtUptime(health?.uptimeSeconds)}</strong></li>
              <li><span><Settings2 size={14} /> Version</span><strong><em className="set-ver">web {pkg.version}</em>{health?.version && <em className="set-ver">api {health.version}</em>}</strong></li>
            </ul>
            {health?.lastError && (
              <p className="set-alert"><AlertTriangle size={14} /> Last sheet error {fmtAgo(health.lastError.at)}: {health.lastError.message}</p>
            )}
            {healthError && <p className="set-alert"><AlertTriangle size={14} /> {healthError}</p>}
            {health?.detailColumns?.length > 0 && (
              <div className="set-cols">
                <span><Columns3 size={13} /> Detail columns read from the sheet</span>
                <div>{health.detailColumns.map((c) => <em key={c}>{c}</em>)}</div>
              </div>
            )}
            <button type="button" className="set-link" onClick={() => setHealthTick((t) => t + 1)}><RefreshCw size={13} /> Check again</button>
          </section>

          <section className="set-card glass-panel">
            <h2><MapPin size={16} /> Network</h2>
            <div className="set-network">
              {['UNITED', 'MOVIS', 'DRIVO'].map((b) => (
                <div key={b} data-brand={b.toLowerCase()}>
                  <BrandLogo brand={b.toLowerCase()} height={15} />
                  <strong>{network ? network.summary.byBrand[b].locations : '—'}</strong>
                  <span>locations</span>
                  <small>{network ? network.summary.byBrand[b].reservations.toLocaleString() : '—'} bookings</small>
                </div>
              ))}
            </div>
          </section>

          <section className="set-card glass-panel">
            <h2><Zap size={16} /> Quick actions</h2>
            <ul className="set-actions">
              <li><button onClick={() => onNavigate?.('Reservations')}><ClipboardList size={15} /> Open reservations <ArrowRight size={14} /></button></li>
              <li><button onClick={() => onNavigate?.('Locations')}><MapPin size={15} /> Open locations map <ArrowRight size={14} /></button></li>
              <li><button onClick={() => onNavigate?.('Analytics')}><BarChart3 size={15} /> Open analytics report <ArrowRight size={14} /></button></li>
              <li><button onClick={doExport} disabled={!!exporting}><Download size={15} /> Download reservations CSV <ArrowRight size={14} /></button></li>
            </ul>
          </section>

          <section className="set-card set-card--note glass-panel">
            <h2><ShieldAlert size={16} /> Access &amp; privacy</h2>
            <p>The dashboard is public: anyone with its link can open it, without signing in. That is why the n8n workflow does not copy customer names, e-mails or phone numbers into the sheet. Keep it that way.</p>
            <p>Editing data, admins and usage statistics are on the admin side, which needs a password.</p>
            <a className="set-link" href="/admin/"><ShieldAlert size={13} /> Open the admin side</a>
          </section>
        </aside>
      </div>

      {(dirty || toast) && (
        <div className={`set-bar ${dirty ? 'is-dirty' : ''}`} role="status">
          {dirty ? (
            <>
              <span>You have unsaved changes</span>
              <button type="button" className="set-btn" onClick={discard}>Discard</button>
              <button type="button" className="set-btn set-btn--primary" onClick={save}><Check size={15} /> Save changes</button>
            </>
          ) : (
            <span className={`set-bar__msg is-${toast.tone}`}>{toast.tone === 'good' ? <Check size={15} /> : <AlertTriangle size={15} />} {toast.msg}</span>
          )}
        </div>
      )}
    </main>
  )
}
