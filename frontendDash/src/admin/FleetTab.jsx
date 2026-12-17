import { useCallback, useEffect, useMemo, useState } from 'react'
import { Car, Target, Search, X, Plus, Upload, Loader2, RefreshCw, Save, Trash2, RotateCcw, Info, ExternalLink } from 'lucide-react'
import { api } from './api'
import { Notice } from './AdminApp'
import TargetsPanel from './TargetsPanel'

const BRANDS = ['UNITED', 'MOVIS', 'DRIVO']
const BRAND_NAME = { ALL: 'All brands', UNITED: 'United', MOVIS: 'Movis', DRIVO: 'Drivo' }
const STATUSES = ['Available', 'Rented', 'Maintenance', 'Out of service']
const statusKey = (s) => String(s || '').toLowerCase().replace(/\s+/g, '-')
const FIELDS = [
  { id: 'plate', label: 'Plate number', required: true, placeholder: 'e.g. 12345-A-6' },
  { id: 'model', label: 'Model', placeholder: 'e.g. Dacia Logan' },
  { id: 'group', label: 'Car group', placeholder: 'e.g. Economy', list: 'fleet-groups' },
  { id: 'station', label: 'Station', placeholder: 'e.g. Marrakech Airport', list: 'fleet-stations' },
  { id: 'mileage', label: 'Mileage (km)', inputMode: 'numeric' },
  { id: 'year', label: 'Year', inputMode: 'numeric', placeholder: 'e.g. 2024' },
]

function CarDrawer({ car, cars, onClose, onSaved }) {
  const isNew = !car
  const blank = { plate: '', brand: 'UNITED', model: '', group: '', station: '', status: 'Available', mileage: '', year: '', notes: '' }
  const start = isNew ? blank : Object.fromEntries(Object.keys(blank).map((k) => [k, car[k] == null ? '' : String(car[k])]))
  const [v, setV] = useState(start)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const changes = Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== start[k]))
  const count = Object.keys(changes).length
  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.value }))
  const groups = useMemo(() => [...new Set(cars.map((c) => c.group).filter(Boolean))].sort(), [cars])
  const stations = useMemo(() => [...new Set(cars.map((c) => c.station).filter(Boolean))].sort(), [cars])

  const save = async (e) => {
    e.preventDefault()
    setBusy('save'); setError(null)
    try {
      if (isNew) await api('/fleet', { method: 'POST', body: { car: v } })
      else await api(`/fleet/${car.id}`, { method: 'PATCH', body: { changes } })
      onSaved(isNew ? `${v.plate.toUpperCase()} added to the fleet.` : `${car.plate}: ${count} change${count === 1 ? '' : 's'} saved.`)
    } catch (err) { setError(err.message) } finally { setBusy(null) }
  }
  const removeOrRestore = async () => {
    const removed = !!car.removedAt
    if (!removed && !window.confirm(`Remove ${car.plate} from the fleet? It stays in the sheet and can be restored.`)) return
    setBusy('remove'); setError(null)
    try {
      if (removed) await api(`/fleet/${car.id}/restore`, { method: 'POST' })
      else await api(`/fleet/${car.id}`, { method: 'DELETE' })
      onSaved(removed ? `${car.plate} is back in the fleet.` : `${car.plate} removed from the fleet.`)
    } catch (err) { setError(err.message) } finally { setBusy(null) }
  }

  return (
    <div className="adm-drawer" role="dialog" aria-modal="true" aria-label={isNew ? 'Add a car' : `Edit ${car.plate}`}>
      <button className="adm-drawer__scrim" aria-label="Close" onClick={onClose} />
      <form className="adm-drawer__panel glass-panel" onSubmit={save}>
        <header className="adm-drawer__head">
          <div><h2>{isNew ? 'Add a car' : car.plate}</h2><span className="adm-muted">{isNew ? 'A new line in the Fleet tab of the sheet' : car.removedAt ? 'Removed from the fleet' : [car.model, car.group].filter(Boolean).join(' · ')}</span></div>
          <button type="button" className="adm-btn adm-btn--ghost" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </header>
        <div className="adm-drawer__body">
          <div className="adm-field"><span>Brand<em className="adm-req">required</em></span>
            <div className="adm-seg" role="radiogroup" aria-label="Brand">
              {BRANDS.map((b) => <button key={b} type="button" role="radio" aria-checked={v.brand === b} className={v.brand === b ? 'is-active' : ''} onClick={() => setV((o) => ({ ...o, brand: b }))}>{BRAND_NAME[b]}</button>)}
            </div>
          </div>
          <div className="adm-field"><span>Status</span>
            <div className="adm-status-pick" role="radiogroup" aria-label="Status">
              {STATUSES.map((s) => <button key={s} type="button" role="radio" aria-checked={v.status === s} data-status={statusKey(s)} className={v.status === s ? 'is-active' : ''} onClick={() => setV((o) => ({ ...o, status: s }))}><i />{s}</button>)}
            </div>
          </div>
          {FIELDS.map((f) => (
            <label key={f.id} className={`adm-field ${!isNew && v[f.id] !== start[f.id] ? 'is-changed' : ''}`}>
              <span>{f.label}{f.required && <em className="adm-req">required</em>}</span>
              <input value={v[f.id]} onChange={set(f.id)} required={f.required} placeholder={f.placeholder} inputMode={f.inputMode} list={f.list} autoComplete="off" autoFocus={f.id === 'plate' && isNew} />
              {!isNew && v[f.id] !== start[f.id] && <small>was: {start[f.id] || '(empty)'}</small>}
            </label>
          ))}
          <datalist id="fleet-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
          <datalist id="fleet-stations">{stations.map((g) => <option key={g} value={g} />)}</datalist>
          <label className="adm-field"><span>Notes</span><textarea value={v.notes} onChange={set('notes')} placeholder="Shown on the public Fleet page" /></label>
          {!isNew && (
            <div className="adm-hidebox">
              <strong>{car.removedAt ? <RotateCcw size={15} /> : <Trash2 size={15} />} {car.removedAt ? 'Removed from the fleet' : 'Remove from the fleet'}</strong>
              <span className="adm-muted">{car.removedAt ? 'Not counted anywhere. Restore it to count it again.' : 'For a car that was sold or returned. It stays in the sheet and can be restored.'}</span>
              <button type="button" className="adm-btn" onClick={removeOrRestore} disabled={!!busy}>
                {busy === 'remove' ? <Loader2 size={14} className="adm-spin" /> : car.removedAt ? <RotateCcw size={14} /> : <Trash2 size={14} />} {car.removedAt ? 'Restore' : 'Remove car'}
              </button>
            </div>
          )}
        </div>
        <footer className="adm-drawer__foot">
          {error && <Notice tone="bad">{error}</Notice>}
          <div className="adm-drawer__actions">
            <button type="button" className="adm-btn" onClick={onClose}>Cancel</button>
            {!car?.removedAt && (
              <button className="adm-btn adm-btn--primary" disabled={!!busy || (!isNew && !count)}>
                {busy === 'save' ? <Loader2 size={15} className="adm-spin" /> : isNew ? <Plus size={15} /> : <Save size={15} />}
                {isNew ? 'Add car' : count ? `Save ${count} change${count === 1 ? '' : 's'}` : 'No changes'}
              </button>
            )}
          </div>
        </footer>
      </form>
    </div>
  )
}

function ImportDrawer({ onClose, onSaved }) {
  const [text, setText] = useState('')
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => {
    if (!text.trim()) { setPreview(null); return }
    const t = setTimeout(() => {
      api('/fleet/import', { method: 'POST', body: { text, dryRun: true } }).then((p) => { setPreview(p); setError(null) }).catch((err) => setError(err.message))
    }, 400)
    return () => clearTimeout(t)
  }, [text])
  const run = async () => {
    setBusy(true); setError(null)
    try {
      const r = await api('/fleet/import', { method: 'POST', body: { text } })
      onSaved(`${r.added} car${r.added === 1 ? '' : 's'} added.${r.problems.length ? ` ${r.problems.length} line${r.problems.length === 1 ? '' : 's'} skipped.` : ''}`)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  const COLS = { plate: 'Plate', brand: 'Brand', model: 'Model', group: 'Group', station: 'Station', status: 'Status', mileage: 'Mileage', year: 'Year', notes: 'Notes' }
  return (
    <div className="adm-drawer" role="dialog" aria-modal="true" aria-label="Import cars">
      <button className="adm-drawer__scrim" aria-label="Close" onClick={onClose} />
      <div className="adm-drawer__panel glass-panel adm-drawer__panel--wide">
        <header className="adm-drawer__head">
          <div><h2>Import cars</h2><span className="adm-muted">Copy the rows from Excel or Google Sheets and paste them here</span></div>
          <button type="button" className="adm-btn adm-btn--ghost" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </header>
        <div className="adm-drawer__body">
          <Notice tone="info">
            Include the header row if you can (Plate, Brand, Model, Group, Station, Status, Mileage, Year — French names like Immatriculation, Marque, Agence, Statut work too).
            Without headers, put the columns in that order. Brand must be United, Movis or Drivo. Plates already in the fleet are skipped.
          </Notice>
          <label className="adm-field"><span>Cars</span>
            <textarea className="adm-paste" value={text} onChange={(e) => setText(e.target.value)} placeholder={'Plate\tBrand\tModel\tGroup\tStation\tStatus\n12345-A-6\tUNITED\tDacia Logan\tEconomy\tMarrakech Airport\tAvailable'} autoFocus spellCheck={false} />
          </label>
          {preview && (
            <>
              <p className="adm-muted">Columns found: {preview.columns.map((c) => COLS[c] || c).join(', ')}{preview.header ? ' (from the header row)' : ' (no header row: standard order)'}</p>
              <Notice tone={preview.count ? 'good' : 'warn'}>{preview.count} car{preview.count === 1 ? '' : 's'} ready to add.{preview.problems.length ? ` ${preview.problems.length} line${preview.problems.length === 1 ? '' : 's'} with a problem:` : ''}</Notice>
              {preview.problems.length > 0 && (
                <ul className="adm-problems">{preview.problems.slice(0, 30).map((p) => <li key={p.line}>Line {p.line}: {p.error}</li>)}</ul>
              )}
              {preview.count > 0 && (
                <div className="adm-table-wrap adm-table-wrap--auto">
                  <table className="adm-table adm-table--static">
                    <thead><tr><th>Plate</th><th>Brand</th><th>Model</th><th>Group</th><th>Station</th><th>Status</th><th className="num">Km</th></tr></thead>
                    <tbody>{preview.cars.slice(0, 50).map((c) => <tr key={c.plate}><td className="adm-mono">{c.plate}</td><td>{BRAND_NAME[c.brand]}</td><td>{c.model}</td><td>{c.group}</td><td>{c.station}</td><td><span className="adm-carstatus" data-status={statusKey(c.status)}>{c.status}</span></td><td className="num">{c.mileage}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
        <footer className="adm-drawer__foot">
          {error && <Notice tone="bad">{error}</Notice>}
          <div className="adm-drawer__actions">
            <button type="button" className="adm-btn" onClick={onClose}>Cancel</button>
            <button className="adm-btn adm-btn--primary" onClick={run} disabled={busy || !preview?.count}>{busy ? <Loader2 size={15} className="adm-spin" /> : <Upload size={15} />} {preview?.count ? `Add ${preview.count} cars` : 'Add cars'}</button>
          </div>
        </footer>
      </div>
    </div>
  )
}

function CarsPanel() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [q, setQ] = useState('')
  const [brand, setBrand] = useState('ALL')
  const [status, setStatus] = useState('ALL')
  const [showRemoved, setShowRemoved] = useState(false)
  const [editing, setEditing] = useState(null) // car | 'new' | 'import'
  const [flash, setFlash] = useState(null)
  const [quick, setQuick] = useState(null)

  const load = useCallback((fresh) => {
    setLoading(true)
    api(`/fleet${fresh ? '?fresh=1' : ''}`).then((d) => { setData(d); setError(null) }).catch((err) => setError(err.message)).finally(() => setLoading(false))
  }, [])
  useEffect(() => { load() }, [load])
  const saved = (msg) => { setEditing(null); setFlash(msg); load(true); setTimeout(() => setFlash(null), 5000) }

  const quickStatus = async (car, s) => {
    setQuick(car.id)
    try { await api(`/fleet/${car.id}`, { method: 'PATCH', body: { changes: { status: s } } }); load(true) } catch (err) { setError(err.message) } finally { setQuick(null) }
  }

  const all = data?.cars || []
  const active = all.filter((c) => !c.removedAt)
  const cars = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return all
      .filter((c) => (showRemoved ? c.removedAt : !c.removedAt))
      .filter((c) => brand === 'ALL' || c.brand === brand)
      .filter((c) => status === 'ALL' || c.status === status)
      .filter((c) => !needle || [c.plate, c.model, c.group, c.station, c.notes].some((x) => String(x || '').toLowerCase().includes(needle)))
      .sort((a, b) => a.brand.localeCompare(b.brand) || String(a.group).localeCompare(String(b.group)) || a.plate.localeCompare(b.plate))
  }, [all, q, brand, status, showRemoved])
  const count = (s) => active.filter((c) => (brand === 'ALL' || c.brand === brand) && c.status === s).length
  const inBrand = active.filter((c) => brand === 'ALL' || c.brand === brand).length

  return (
    <section className="adm-card glass-panel">
      <div className="adm-card__head">
        <h2><Car size={17} /> Fleet {data && <span className="adm-count">{active.length.toLocaleString()}</span>}</h2>
        <div className="adm-actions">
          <a className="adm-btn adm-btn--ghost" href="/?page=Fleet" target="_blank" rel="noreferrer"><ExternalLink size={14} /> Public page</a>
          <button className="adm-btn adm-btn--ghost" onClick={() => load(true)} disabled={loading}><RefreshCw size={14} className={loading ? 'adm-spin' : ''} /> Reload</button>
          <button className="adm-btn" onClick={() => setEditing('import')} disabled={!data}><Upload size={15} /> Import</button>
          <button className="adm-btn adm-btn--primary" onClick={() => setEditing('new')} disabled={!data}><Plus size={15} /> Add car</button>
        </div>
      </div>
      <p className="adm-muted"><Info size={13} /> Kept in the "Fleet" tab of the Google Sheet. Everyone with the dashboard link sees the fleet on the Fleet page. Change a status right in the list.</p>

      <div className="adm-fleet-kpis">
        <button className={status === 'ALL' ? 'is-active' : ''} onClick={() => setStatus('ALL')}><span>All cars</span><strong>{inBrand.toLocaleString()}</strong></button>
        {STATUSES.map((s) => (
          <button key={s} data-status={statusKey(s)} className={status === s ? 'is-active' : ''} onClick={() => setStatus(status === s ? 'ALL' : s)}><span><i />{s}</span><strong>{count(s).toLocaleString()}</strong></button>
        ))}
      </div>

      <div className="adm-filters">
        <label className="adm-search">
          <Search size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search plate, model, group, station…" aria-label="Search cars" />
          {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search"><X size={14} /></button>}
        </label>
        <div className="adm-seg" role="radiogroup" aria-label="Brand">
          {['ALL', ...BRANDS].map((b) => <button key={b} role="radio" aria-checked={brand === b} className={brand === b ? 'is-active' : ''} onClick={() => setBrand(b)}>{BRAND_NAME[b]}</button>)}
        </div>
        <label className="adm-check"><input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} /> Removed cars</label>
      </div>

      {flash && <Notice tone="good">{flash}</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}
      {!data ? <div className="adm-loading"><Loader2 className="adm-spin" /></div> : !all.length ? (
        <div className="adm-empty-state">
          <Car size={28} />
          <strong>No cars yet</strong>
          <span className="adm-muted">Add cars one by one, or paste your whole list from Excel.</span>
          <div className="adm-actions"><button className="adm-btn" onClick={() => setEditing('import')}><Upload size={15} /> Import from Excel</button><button className="adm-btn adm-btn--primary" onClick={() => setEditing('new')}><Plus size={15} /> Add car</button></div>
        </div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead><tr><th>Plate</th><th>Brand</th><th>Model</th><th>Group</th><th>Station</th><th>Status</th><th className="num">Km</th><th className="num">Year</th></tr></thead>
            <tbody>
              {cars.map((c) => (
                <tr key={c.id} className={c.removedAt ? 'is-hidden' : ''} onClick={() => setEditing(c)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) setEditing(c) }}>
                  <td className="adm-mono adm-strong">{c.plate}</td>
                  <td><span className="adm-brand-dot" data-brand={c.brand.toLowerCase()} />{BRAND_NAME[c.brand] || c.brand}</td>
                  <td>{c.model || <span className="adm-empty">—</span>}</td>
                  <td>{c.group || <span className="adm-empty">—</span>}</td>
                  <td>{c.station || <span className="adm-empty">—</span>}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    {c.removedAt ? <span className="adm-tag">removed</span> : (
                      <span className="adm-carstatus-select" data-status={statusKey(c.status)}>
                        {quick === c.id ? <Loader2 size={12} className="adm-spin" /> : <i />}
                        <select value={c.status} onChange={(e) => quickStatus(c, e.target.value)} aria-label={`Status of ${c.plate}`} disabled={quick === c.id}>
                          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                      </span>
                    )}
                  </td>
                  <td className="num">{c.mileage != null ? c.mileage.toLocaleString() : <span className="adm-empty">—</span>}</td>
                  <td className="num">{c.year || <span className="adm-empty">—</span>}</td>
                </tr>
              ))}
              {!cars.length && <tr><td colSpan={8} className="adm-empty-row">No cars match.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {editing === 'import' && <ImportDrawer onClose={() => setEditing(null)} onSaved={saved} />}
      {editing && editing !== 'import' && <CarDrawer car={editing === 'new' ? null : editing} cars={active} onClose={() => setEditing(null)} onSaved={saved} />}
    </section>
  )
}

// Fleet = the car list + the reservation targets per category
export default function FleetTab() {
  const [view, setView] = useState(() => (window.location.hash.includes('targets') ? 'targets' : 'cars'))
  const pick = (v) => { setView(v); history.replaceState(null, '', v === 'targets' ? '#fleet/targets' : '#fleet') }
  return (
    <>
      <div className="adm-seg adm-subnav" role="tablist" aria-label="Fleet sections">
        <button role="tab" aria-selected={view === 'cars'} className={view === 'cars' ? 'is-active' : ''} onClick={() => pick('cars')}><Car size={14} /> Cars</button>
        <button role="tab" aria-selected={view === 'targets'} className={view === 'targets' ? 'is-active' : ''} onClick={() => pick('targets')}><Target size={14} /> Targets</button>
      </div>
      {view === 'cars' ? <CarsPanel /> : <TargetsPanel />}
    </>
  )
}
