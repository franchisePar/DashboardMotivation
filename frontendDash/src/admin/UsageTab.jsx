import { useCallback, useEffect, useState } from 'react'
import {
  Activity, Tv, Monitor, Smartphone, Tablet, RefreshCw, Loader2, Pencil, MapPin, Clock, Users, Eye, RotateCw, AlertTriangle,
} from 'lucide-react'
import { api } from './api'
import { Notice } from './AdminApp'

const TYPE_ICON = { TV: Tv, Phone: Smartphone, Tablet, Computer: Monitor }

export function fmtDuration(sec) {
  const m = Math.round((sec || 0) / 60)
  if (m < 1) return sec > 0 ? '< 1 min' : '0 min'
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  if (h < 48) return `${h} h ${m % 60 ? `${m % 60} min` : ''}`.trim()
  return `${Math.floor(h / 24)} d ${h % 24} h`
}
const place = (tz) => {
  if (!tz) return '—'
  const parts = tz.split('/')
  return parts.length > 1 ? `${parts[parts.length - 1].replace(/_/g, ' ')} (${parts[0]})` : tz
}
const ago = (iso) => {
  if (!iso) return '—'
  const s = Math.round((Date.now() - new Date(iso)) / 1000)
  if (s < 90) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
const nameOf = (d) => d.label || d.info?.name || `Device ${d.deviceId.slice(0, 6)}`
const topPage = (pages) => Object.entries(pages || {}).sort((a, b) => b[1] - a[1])[0]?.[0] || '—'

function Device({ d }) {
  const Icon = TYPE_ICON[d.info?.deviceType] || Monitor
  return (
    <div className="adm-dev">
      <span className="adm-dev__icon"><Icon size={16} /></span>
      <div>
        <strong>{nameOf(d)}</strong>
        <small>{[d.info?.deviceType, d.info?.os, d.info?.browser].filter(Boolean).join(' · ') || 'Unknown device'}{d.info?.screenMode ? ' · screen mode' : ''}</small>
      </div>
    </div>
  )
}

function Bars({ items, value, label, format = (v) => v, max }) {
  const top = max ?? Math.max(1, ...items.map(value))
  return (
    <ul className="adm-bars">
      {items.map((it, i) => (
        <li key={i}>
          <span className="adm-bars__label">{label(it)}</span>
          <span className="adm-bars__track"><i style={{ width: `${(value(it) / top) * 100}%` }} /></span>
          <span className="adm-bars__value">{format(value(it))}</span>
        </li>
      ))}
    </ul>
  )
}

export default function UsageTab() {
  const [days, setDays] = useState(30)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(null)

  const load = useCallback(() => {
    api(`/usage?days=${days}`).then((d) => { setData(d); setError(null) }).catch((err) => setError(err.message))
  }, [days])
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t) }, [load])

  const reload = async (target, what) => {
    if (target === 'all' && !window.confirm('Reload every open dashboard, including people browsing it now?')) return
    setBusy(target); setMsg(null)
    try {
      const r = await api('/usage/reload', { method: 'POST', body: { target } })
      setMsg({ tone: 'good', text: `Reload sent to ${r.count} ${what}${r.count === 1 ? '' : 's'}.` })
    } catch (err) { setMsg({ tone: 'bad', text: err.message }) } finally { setBusy(null) }
  }

  const rename = async (d) => {
    const label = window.prompt('Name for this device (e.g. "Office TV", "Partner Malta"). Leave empty to remove.', nameOf(d))
    if (label === null) return
    try { await api(`/usage/devices/${d.deviceId}/label`, { method: 'POST', body: { label } }); load() } catch (err) { setMsg({ tone: 'bad', text: err.message }) }
  }

  if (!data) return error ? <Notice tone="bad">{error}</Notice> : <div className="adm-loading"><Loader2 className="adm-spin" /></div>
  const s = data.summary
  const kpis = [
    { icon: Eye, label: 'Open now', value: s.onlineNow, sub: `${s.screensOnline} in screen mode` },
    { icon: Users, label: 'Devices today', value: s.devicesToday, sub: `${fmtDuration(s.secondsToday)} on screen` },
    { icon: Monitor, label: `Devices, ${days} days`, value: s.devicesInRange, sub: `${s.opensInRange.toLocaleString()} opens` },
  ]

  return (
    <div className="adm-usage">
      <section className="adm-card glass-panel adm-span">
        <div className="adm-card__head">
          <h2><Activity size={17} /> Usage of the dashboard</h2>
          <div className="adm-actions">
            <select className="adm-input adm-select" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
              {[7, 30, 90, 365].map((n) => <option key={n} value={n}>Last {n} days</option>)}
            </select>
            <button className="adm-btn" onClick={() => reload('screens', 'screen')} disabled={!!busy}>
              {busy === 'screens' ? <Loader2 size={14} className="adm-spin" /> : <RotateCw size={14} />} Reload all screens
            </button>
            <button className="adm-btn adm-btn--ghost" onClick={() => reload('all', 'dashboard')} disabled={!!busy}>Reload every dashboard</button>
          </div>
        </div>
        <p className="adm-muted">Anonymous: each browser gets a random id. No names, e-mails or IP addresses are stored. Location comes from the device's time zone. Saved to the "Usage" tab every {data.saving.everyMinutes} min.</p>
        {!data.saving.ok && <Notice tone="warn">Usage could not be saved to the sheet the last time; it is kept in memory and retried.</Notice>}
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        <div className="adm-kpis">
          {kpis.map((k) => (
            <div key={k.label} className="adm-kpi">
              <span><k.icon size={15} /> {k.label}</span>
              <strong>{k.value.toLocaleString()}</strong>
              <small>{k.sub}</small>
            </div>
          ))}
        </div>
      </section>

      <section className="adm-card glass-panel adm-span">
        <h2><span className="adm-live" /> Open right now <span className="adm-count">{data.live.length}</span></h2>
        {!data.live.length ? <p className="adm-muted">Nobody has the dashboard open at the moment.</p> : (
          <div className="adm-table-wrap adm-table-wrap--auto">
            <table className="adm-table adm-table--static">
              <thead><tr><th>Device</th><th>Page on screen</th><th>Screen</th><th>Location</th><th>Open since</th><th /></tr></thead>
              <tbody>
                {data.live.map((l) => (
                  <tr key={l.socket}>
                    <td><Device d={l} /></td>
                    <td>{l.page}</td>
                    <td className="adm-mono">{l.info.screen}</td>
                    <td><MapPin size={12} /> {place(l.info.timeZone)}</td>
                    <td><Clock size={12} /> {fmtDuration((Date.now() - new Date(l.connectedAt)) / 1000)}</td>
                    <td className="adm-table__act">
                      <div className="adm-actions">
                        <button className="adm-btn adm-btn--sm" onClick={() => rename(l)} title="Name this device"><Pencil size={13} /></button>
                        <button className="adm-btn adm-btn--sm" onClick={() => reload(l.deviceId, 'tab')} title="Reload this device"><RotateCw size={13} /> Reload</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="adm-card glass-panel">
        <h2>Devices per day</h2>
        <Bars
          items={data.daily.slice(-14)}
          value={(d) => d.devices}
          label={(d) => new Date(`${d.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
        />
        {data.daily.length > 14 && <p className="adm-muted">Last 14 days shown.</p>}
      </section>

      <section className="adm-card glass-panel">
        <h2>Time per page</h2>
        {data.pages.length ? (
          <Bars items={data.pages} value={(p) => p.seconds} label={(p) => p.page} format={fmtDuration} />
        ) : <p className="adm-muted">No data yet.</p>}
      </section>

      <section className="adm-card glass-panel adm-span">
        <h2>All devices <span className="adm-count">{data.devices.length}</span></h2>
        {!data.devices.length ? <p className="adm-muted">No visits recorded in this period yet.</p> : (
          <div className="adm-table-wrap adm-table-wrap--auto">
            <table className="adm-table adm-table--static">
              <thead><tr><th>Device</th><th>Last seen</th><th>Days used</th><th>Opens</th><th>Time on screen</th><th>Most viewed</th><th>Screen</th><th>Location</th><th>Language</th><th /></tr></thead>
              <tbody>
                {data.devices.map((d) => (
                  <tr key={d.deviceId}>
                    <td><Device d={d} /></td>
                    <td>{d.online ? <span className="adm-tag is-good">open now</span> : ago(d.lastSeen)}</td>
                    <td>{d.days}</td>
                    <td>{d.opens}</td>
                    <td>{fmtDuration(d.seconds)}</td>
                    <td>{topPage(d.pages)}</td>
                    <td className="adm-mono">{d.info?.screen || '—'}</td>
                    <td>{place(d.info?.timeZone)}</td>
                    <td>{d.info?.language || '—'}</td>
                    <td className="adm-table__act"><button className="adm-btn adm-btn--sm" onClick={() => rename(d)} title="Name this device"><Pencil size={13} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {error && <div className="adm-span"><Notice tone="bad"><AlertTriangle size={14} /> {error}</Notice></div>}
    </div>
  )
}
