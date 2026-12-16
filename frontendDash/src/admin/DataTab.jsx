import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Search, Plus, X, Save, EyeOff, Eye, Loader2, AlertTriangle, RefreshCw, ChevronLeft, ChevronRight, Pencil, Info,
} from 'lucide-react'
import { api } from './api'
import { Notice } from './AdminApp'

const PAGE = 50
const BRANDS = ['ALL', 'UNITED', 'MOVIS', 'DRIVO']
const STATUSES = [{ id: 'ALL', label: 'All statuses' }, { id: 'CONFIRMED', label: 'Confirmed' }, { id: 'CANCELLED', label: 'Cancelled' }]
const SHOW = [{ id: 'visible', label: 'Shown on dashboard' }, { id: 'hidden', label: 'Hidden' }, { id: 'all', label: 'All rows' }]

// "YYYY-MM-DD HH:MM:SS" in the sheet's own time zone, like n8n writes it
function nowStamp(timeZone) {
  try {
    return new Date().toLocaleString('sv-SE', { timeZone, hour12: false }).replace('T', ' ')
  } catch {
    return new Date().toLocaleString('sv-SE', { hour12: false })
  }
}

function Editor({ headers, row, timeZone, onClose, onSaved }) {
  const isNew = !row
  const [values, setValues] = useState(() => {
    if (row) return Object.fromEntries(headers.map((h, i) => [h, row.values[i] || '']))
    const v = Object.fromEntries(headers.map((h) => [h, '']))
    v[headers[2]] = 'CONFIRMED'
    v[headers[4]] = nowStamp(timeZone)
    return v
  })
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [reason, setReason] = useState('')
  const first = useRef(null)
  useEffect(() => { first.current?.focus() }, [])
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const changes = useMemo(() => {
    if (isNew) return values
    return Object.fromEntries(headers.map((h, i) => [h, values[h]]).filter(([h, v], i) => v !== (row.values[i] || '')))
  }, [values, headers, row, isNew])
  const count = Object.keys(changes).length

  const save = async (e) => {
    e.preventDefault()
    setBusy('save'); setError(null)
    try {
      if (isNew) await api('/data/rows', { method: 'POST', body: { values } })
      else await api(`/data/rows/${row.row}`, { method: 'PATCH', body: { reservation: row.values[0], changes } })
      onSaved(isNew ? `Reservation ${values[headers[0]]} added.` : `${count} field${count === 1 ? '' : 's'} saved on row ${row.row}.`)
    } catch (err) { setError(err.message) } finally { setBusy(null) }
  }

  const toggleHidden = async () => {
    setBusy('hide'); setError(null)
    try {
      await api(`/data/rows/${row.row}/hide`, { method: 'POST', body: { reservation: row.values[0], hidden: !row.hidden, reason } })
      onSaved(row.hidden ? `Row ${row.row} is shown on the dashboard again.` : `Row ${row.row} is hidden from the dashboard.`)
    } catch (err) { setError(err.message) } finally { setBusy(null) }
  }

  const options = { 1: ['UNITED', 'MOVIS', 'DRIVO'], 2: ['CONFIRMED', 'CANCELED'] }
  return (
    <div className="adm-drawer" role="dialog" aria-modal="true" aria-label={isNew ? 'Add reservation' : `Edit row ${row.row}`}>
      <button className="adm-drawer__scrim" aria-label="Close" onClick={onClose} />
      <form className="adm-drawer__panel glass-panel" onSubmit={save}>
        <header className="adm-drawer__head">
          <div>
            <h2>{isNew ? 'Add a reservation' : `Reservation ${row.values[0] || ''}`}</h2>
            <span className="adm-muted">{isNew ? 'A new row at the bottom of the sheet' : `Sheet row ${row.row}${row.hidden ? ' · hidden' : ''}`}</span>
          </div>
          <button type="button" className="adm-btn adm-btn--ghost" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </header>
        <div className="adm-drawer__body">
          <Notice tone="warn">
            Changes are written to the Google Sheet and show on the dashboard within seconds.
            {!isNew && ' If a later e-mail for this reservation arrives, n8n may write over this row again.'}
          </Notice>
          {headers.map((h, i) => (
            <label key={`${h}-${i}`} className={`adm-field ${!isNew && values[h] !== (row.values[i] || '') ? 'is-changed' : ''}`}>
              <span>{h}{i < 3 && <em className="adm-req">required</em>}</span>
              <input
                ref={i === 0 ? first : undefined}
                list={options[i] ? `opts-${i}` : undefined}
                value={values[h]}
                onChange={(e) => setValues((v) => ({ ...v, [h]: e.target.value }))}
                required={i < 3}
                autoComplete="off"
              />
              {options[i] && <datalist id={`opts-${i}`}>{options[i].map((o) => <option key={o} value={o} />)}</datalist>}
              {!isNew && values[h] !== (row.values[i] || '') && <small>was: {row.values[i] || '(empty)'}</small>}
            </label>
          ))}
          {!isNew && (
            <div className="adm-hidebox">
              <strong>{row.hidden ? <Eye size={15} /> : <EyeOff size={15} />} {row.hidden ? 'Hidden from the dashboard' : 'Hide from the dashboard'}</strong>
              <span className="adm-muted">{row.hidden ? 'This row is left out of every number and list. Show it again to count it.' : 'For a test e-mail or a duplicate: the row stays in the sheet but is no longer counted anywhere. You can show it again at any time.'}</span>
              {!row.hidden && <input className="adm-input" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />}
              <button type="button" className="adm-btn" onClick={toggleHidden} disabled={!!busy}>
                {busy === 'hide' ? <Loader2 size={14} className="adm-spin" /> : row.hidden ? <Eye size={14} /> : <EyeOff size={14} />} {row.hidden ? 'Show on dashboard' : 'Hide row'}
              </button>
            </div>
          )}
        </div>
        <footer className="adm-drawer__foot">
          {error && <Notice tone="bad">{error}</Notice>}
          <div className="adm-drawer__actions">
            <button type="button" className="adm-btn" onClick={onClose}>Cancel</button>
            <button className="adm-btn adm-btn--primary" disabled={!!busy || (!isNew && count === 0)}>
              {busy === 'save' ? <Loader2 size={15} className="adm-spin" /> : isNew ? <Plus size={15} /> : <Save size={15} />}
              {isNew ? 'Add reservation' : count ? `Save ${count} change${count === 1 ? '' : 's'}` : 'No changes'}
            </button>
          </div>
        </footer>
      </form>
    </div>
  )
}

export default function DataTab() {
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [brand, setBrand] = useState('ALL')
  const [status, setStatus] = useState('ALL')
  const [show, setShow] = useState('visible')
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState(null) // row object | 'new'
  const [flash, setFlash] = useState(null)

  useEffect(() => { const t = setTimeout(() => { setQuery(q.trim()); setOffset(0) }, 300); return () => clearTimeout(t) }, [q])

  const load = useCallback((fresh) => {
    setLoading(true)
    const p = new URLSearchParams({ q: query, brand, status, show, offset, limit: PAGE })
    if (fresh) p.set('fresh', '1')
    api(`/data/rows?${p}`).then((d) => { setData(d); setError(null) }).catch((err) => setError(err.message)).finally(() => setLoading(false))
  }, [query, brand, status, show, offset])
  useEffect(() => { load() }, [load])

  const headers = data?.headers || []
  // columns shown in the table: the core fields + the most useful details
  const cols = useMemo(() => {
    const want = [/pick.?up.*loc/i, /pick.?up.*date/i, /total|price/i]
    const extra = want.map((re) => headers.findIndex((h, i) => i >= 5 && re.test(h))).filter((i) => i >= 0)
    return [0, 1, 2, 3, 4, ...extra].filter((i) => i < headers.length)
  }, [headers])

  const saved = (msg) => { setEditing(null); setFlash(msg); load(true); setTimeout(() => setFlash(null), 5000) }

  return (
    <section className="adm-card glass-panel">
      <div className="adm-card__head">
        <h2>Reservations in the sheet {data && <span className="adm-count">{data.total.toLocaleString()}</span>}</h2>
        <div className="adm-actions">
          <button className="adm-btn adm-btn--ghost" onClick={() => load(true)} disabled={loading}><RefreshCw size={14} className={loading ? 'adm-spin' : ''} /> Reload</button>
          <button className="adm-btn adm-btn--primary" onClick={() => setEditing('new')} disabled={!data}><Plus size={15} /> Add reservation</button>
        </div>
      </div>
      <p className="adm-muted"><Info size={13} /> Click a row to correct it. Edits change the Google Sheet itself and every change is kept in History, where it can be undone.</p>

      <div className="adm-filters">
        <label className="adm-search">
          <Search size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search reservation number, country, airport, price, row…" aria-label="Search" />
          {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search"><X size={14} /></button>}
        </label>
        <div className="adm-seg" role="radiogroup" aria-label="Brand">
          {BRANDS.map((b) => <button key={b} role="radio" aria-checked={brand === b} className={brand === b ? 'is-active' : ''} onClick={() => { setBrand(b); setOffset(0) }}>{b === 'ALL' ? 'All brands' : b[0] + b.slice(1).toLowerCase()}</button>)}
        </div>
        <select className="adm-input adm-select" value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0) }} aria-label="Status">
          {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <select className="adm-input adm-select" value={show} onChange={(e) => { setShow(e.target.value); setOffset(0) }} aria-label="Rows">
          {SHOW.map((s) => <option key={s.id} value={s.id}>{s.label}{s.id === 'hidden' && data ? ` (${data.hiddenCount})` : ''}</option>)}
        </select>
      </div>

      {flash && <Notice tone="good">{flash}</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}

      {!data ? <div className="adm-loading"><Loader2 className="adm-spin" /></div> : (
        <>
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr><th>Row</th>{cols.map((i) => <th key={i}>{headers[i]}</th>)}<th aria-label="Actions" /></tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.row} className={r.hidden ? 'is-hidden' : ''} onClick={() => setEditing(r)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setEditing(r) }}>
                    <td className="adm-mono">{r.row}</td>
                    {cols.map((i) => (
                      <td key={i} className={i === 0 ? 'adm-mono adm-strong' : ''} data-status={i === 2 ? (/CANCEL/i.test(r.values[i]) ? 'cancel' : 'ok') : undefined}>
                        {r.values[i] || <span className="adm-empty">—</span>}
                      </td>
                    ))}
                    <td className="adm-table__act">{r.hidden ? <span className="adm-tag"><EyeOff size={11} /> hidden</span> : <Pencil size={14} />}</td>
                  </tr>
                ))}
                {!data.rows.length && <tr><td colSpan={cols.length + 2} className="adm-empty-row">No rows match.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="adm-pager">
            <span className="adm-muted">{data.total ? `${(offset + 1).toLocaleString()}–${Math.min(offset + PAGE, data.total).toLocaleString()} of ${data.total.toLocaleString()} · newest rows first` : ''}</span>
            <div className="adm-actions">
              <button className="adm-btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}><ChevronLeft size={15} /> Newer</button>
              <button className="adm-btn" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>Older <ChevronRight size={15} /></button>
            </div>
          </div>
        </>
      )}
      {data && !headers.length && <Notice tone="bad"><AlertTriangle size={14} /> The sheet has no header row.</Notice>}
      {editing && (
        <Editor headers={headers} timeZone={data?.sheetTimeZone} row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={saved} />
      )}
    </section>
  )
}
