import { useCallback, useEffect, useMemo, useState } from 'react'
import { Wallet, RefreshCw, Loader2, X, Save, Trash2, Info, PencilLine, Wand2, AlertTriangle, Plus } from 'lucide-react'
import { api } from './api'
import { Notice } from './AdminApp'

const BRANDS = ['UNITED', 'MOVIS', 'DRIVO']
const BRAND_NAME = { ALL: 'All brands', UNITED: 'United', MOVIS: 'Movis', DRIVO: 'Drivo' }

const money = (n, cur) => {
  if (n == null || isNaN(n)) return '—'
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'EUR', maximumFractionDigits: 0 }).format(n) } catch { return `${Math.round(n).toLocaleString()} ${cur || ''}` }
}
const monthName = (m) => {
  if (!m) return ''
  const d = new Date(`${m}-01T12:00:00`)
  return isNaN(d) ? m : d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}
const thisMonth = () => new Date().toLocaleDateString('sv-SE').slice(0, 7)
const when = (iso) => { const d = new Date(iso); return isNaN(d) ? iso : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) }

function BrandSeg({ value, onChange, all = true, label = 'Brand' }) {
  return (
    <div className="adm-seg" role="radiogroup" aria-label={label}>
      {(all ? ['ALL', ...BRANDS] : BRANDS).map((b) => (
        <button key={b} type="button" role="radio" aria-checked={value === b} className={value === b ? 'is-active' : ''} onClick={() => onChange(b)}>{BRAND_NAME[b]}</button>
      ))}
    </div>
  )
}

// ── Correct one month ────────────────────────────────────
function CorrectDrawer({ init, rows, currency, onClose, onSaved }) {
  const [month, setMonth] = useState(init.month || thisMonth())
  const [brand, setBrand] = useState(init.brand && init.brand !== 'ALL' ? init.brand : 'UNITED')
  const [mode, setMode] = useState('set')
  const [amount, setAmount] = useState('')
  const [cur, setCur] = useState(currency)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const row = rows.find((r) => r.month === month && r.brand === brand) || { bookings: 0, missing: 0, fromPrices: 0, shown: 0, extra: 0, realSet: null }
  const n = parseFloat(String(amount).replace(',', '.'))
  const after = isNaN(n) ? null : mode === 'set' ? n : row.realSet != null ? row.realSet : row.fromPrices + row.extra + n

  const save = async (e) => {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      await api('/revenue/adjustments', { method: 'POST', body: { month, brand, mode, amount: n, currency: cur, note } })
      onSaved(`${BRAND_NAME[brand]}, ${monthName(month)}: ${mode === 'set' ? 'real revenue set to' : 'added'} ${money(n, cur)}.`)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <div className="adm-drawer" role="dialog" aria-modal="true" aria-label="Correct the revenue">
      <button className="adm-drawer__scrim" aria-label="Close" onClick={onClose} />
      <form className="adm-drawer__panel glass-panel" onSubmit={save}>
        <header className="adm-drawer__head">
          <div><h2>Correct the revenue</h2><span className="adm-muted">For one brand and one month</span></div>
          <button type="button" className="adm-btn adm-btn--ghost" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </header>
        <div className="adm-drawer__body">
          <label className="adm-field"><span>Month</span><input type="month" value={month} max={thisMonth()} onChange={(e) => setMonth(e.target.value)} required /></label>
          <div className="adm-field"><span>Brand</span><BrandSeg value={brand} onChange={setBrand} all={false} /></div>

          <dl className="adm-rev-now">
            <div><dt>Bookings</dt><dd>{row.bookings.toLocaleString()}</dd></div>
            <div><dt>Without a price</dt><dd className={row.missing ? 'is-warn' : ''}>{row.missing.toLocaleString()}</dd></div>
            <div><dt>From the prices</dt><dd>{money(row.fromPrices, currency)}</dd></div>
            <div><dt>Shown now</dt><dd>{money(row.shown, currency)}</dd></div>
          </dl>

          <div className="adm-field">
            <span>What do you want to do?</span>
            <div className="adm-choice">
              <label className={mode === 'set' ? 'is-active' : ''}>
                <input type="radio" name="mode" checked={mode === 'set'} onChange={() => setMode('set')} />
                <strong>Enter the real revenue</strong>
                <small>The total really earned that month, e.g. from your accounting. It replaces the total of the booking prices.</small>
              </label>
              <label className={mode === 'add' ? 'is-active' : ''}>
                <input type="radio" name="mode" checked={mode === 'add'} onChange={() => setMode('add')} />
                <strong>Add extra revenue</strong>
                <small>Revenue that is not in the bookings (walk-in clients, extensions, fuel, damages). Added on top. A minus amount takes some off.</small>
              </label>
            </div>
          </div>
          <div className="adm-grid adm-grid--two">
            <label className="adm-field"><span>{mode === 'set' ? 'Real revenue' : 'Amount to add'}</span>
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 125000" required autoFocus />
            </label>
            <label className="adm-field"><span>Currency</span>
              <input value={cur} onChange={(e) => setCur(e.target.value.toUpperCase().slice(0, 3))} required minLength={3} maxLength={3} />
            </label>
          </div>
          {mode === 'add' && row.realSet != null && <Notice tone="warn">This month already has a real revenue ({money(row.realSet, currency)}), so an extra amount does not change it. Enter a new real revenue instead.</Notice>}
          {cur !== currency && <Notice tone="warn">The dashboard counts revenue in {currency}. A correction in {cur} is kept but not added to the figures.</Notice>}
          <label className="adm-field"><span>Note (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. figure from the accountant" /></label>
          {after != null && cur === currency && (
            <Notice tone="info">The dashboard will show <b>{money(after, currency)}</b> for {BRAND_NAME[brand]} in {monthName(month)}{row.shown ? ` (now ${money(row.shown, currency)})` : ''}.</Notice>
          )}
        </div>
        <footer className="adm-drawer__foot">
          {error && <Notice tone="bad">{error}</Notice>}
          <div className="adm-drawer__actions">
            <button type="button" className="adm-btn" onClick={onClose}>Cancel</button>
            <button className="adm-btn adm-btn--primary" disabled={busy || isNaN(n)}>{busy ? <Loader2 size={15} className="adm-spin" /> : <Save size={15} />} Save</button>
          </div>
        </footer>
      </form>
    </div>
  )
}

// ── Fill missing prices ──────────────────────────────────
function FillCard({ data, onDone }) {
  const [brand, setBrand] = useState('ALL')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [group, setGroup] = useState('')
  const [mode, setMode] = useState('day')
  const [amount, setAmount] = useState('')
  const [cur, setCur] = useState(data.currency)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const n = parseFloat(String(amount).replace(',', '.'))
  const body = useMemo(() => ({ brand, from: from || undefined, to: to || undefined, group: group || undefined, mode, amount: n, currency: cur }), [brand, from, to, group, mode, n, cur])

  useEffect(() => {
    if (!(n > 0) || cur.length !== 3) { setPreview(null); return }
    const t = setTimeout(() => {
      api('/revenue/fill', { method: 'POST', body: { ...body, dryRun: true } }).then(setPreview).catch((err) => setPreview({ error: err.message }))
    }, 350)
    return () => clearTimeout(t)
  }, [body, n, cur])

  const missingTotal = data.rows.filter((r) => brand === 'ALL' || r.brand === brand).filter((r) => (!from || r.month >= from) && (!to || r.month <= to)).reduce((s, r) => s + r.missing, 0)

  const run = async () => {
    if (!preview?.count) return
    if (!window.confirm(`Write a price into ${preview.count.toLocaleString()} bookings in the Google Sheet (${money(preview.total, cur)} in total)?\n\nYou can undo this from History.`)) return
    setBusy(true); setMsg(null)
    try {
      const r = await api('/revenue/fill', { method: 'POST', body })
      setMsg({ tone: 'good', text: `${r.filled.toLocaleString()} bookings now have a price (${money(r.total, cur)}).${r.skipped ? ` ${r.skipped} skipped because the sheet changed.` : ''} Undo from History if needed.` })
      setAmount(''); setPreview(null)
      onDone()
    } catch (err) { setMsg({ tone: 'bad', text: err.message }) } finally { setBusy(false) }
  }

  return (
    <section className="adm-card glass-panel">
      <h2><Wand2 size={16} /> Fill missing prices</h2>
      <p className="adm-muted">Gives a price to confirmed bookings that have none, in the "Total Price" column of the sheet. Bookings that have a price are never changed.</p>
      <div className="adm-form">
        <div className="adm-field"><span>Brand</span><BrandSeg value={brand} onChange={setBrand} /></div>
        <div className="adm-grid adm-grid--two">
          <label className="adm-field"><span>From month</span><input type="month" value={from} max={to || thisMonth()} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="adm-field"><span>To month</span><input type="month" value={to} min={from} max={thisMonth()} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        <label className="adm-field"><span>Car group</span>
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">All car groups</option>
            {data.carGroups.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        <div className="adm-field"><span>Price</span>
          <div className="adm-seg" role="radiogroup" aria-label="Price per">
            <button type="button" role="radio" aria-checked={mode === 'day'} className={mode === 'day' ? 'is-active' : ''} onClick={() => setMode('day')}>Per rental day</button>
            <button type="button" role="radio" aria-checked={mode === 'booking'} className={mode === 'booking' ? 'is-active' : ''} onClick={() => setMode('booking')}>Per booking</button>
          </div>
        </div>
        <div className="adm-grid adm-grid--two">
          <label className="adm-field"><span>{mode === 'day' ? 'Price per day' : 'Price per booking'}</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={mode === 'day' ? 'e.g. 35' : 'e.g. 250'} /></label>
          <label className="adm-field"><span>Currency</span><input value={cur} onChange={(e) => setCur(e.target.value.toUpperCase().slice(0, 3))} maxLength={3} /></label>
        </div>
        <p className="adm-muted"><Info size={13} /> {missingTotal.toLocaleString()} confirmed booking{missingTotal === 1 ? '' : 's'} without a price in this selection.</p>
        {preview?.error && <Notice tone="bad">{preview.error}</Notice>}
        {preview && !preview.error && (
          <Notice tone={preview.count ? 'info' : 'warn'}>
            {preview.count ? <><b>{preview.count.toLocaleString()}</b> bookings get a price, <b>{money(preview.total, cur)}</b> in total.</> : 'No booking matches.'}
            {preview.noDays ? ` ${preview.noDays.toLocaleString()} are left out: their number of rental days is unknown (use "Per booking" for those).` : ''}
          </Notice>
        )}
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        <button type="button" className="adm-btn adm-btn--primary adm-btn--block" disabled={busy || !preview?.count} onClick={run}>
          {busy ? <Loader2 size={15} className="adm-spin" /> : <Wand2 size={15} />} {preview?.count ? `Fill ${preview.count.toLocaleString()} prices` : 'Fill prices'}
        </button>
      </div>
    </section>
  )
}

export default function RevenueTab() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [brand, setBrand] = useState('ALL')
  const [year, setYear] = useState('all')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [editing, setEditing] = useState(null)
  const [flash, setFlash] = useState(null)
  const [showRemoved, setShowRemoved] = useState(false)

  const load = useCallback((fresh) => {
    setLoading(true)
    api(`/revenue${fresh ? '?fresh=1' : ''}`).then((d) => { setData(d); setError(null) }).catch((err) => setError(err.message)).finally(() => setLoading(false))
  }, [])
  useEffect(() => { load() }, [load])

  // reload now, and once more in case the server was busy reading the sheet
  const done = (text) => { setEditing(null); setFlash(text); load(true); setTimeout(() => load(true), 4000); setTimeout(() => setFlash(null), 6000) }
  const remove = async (a) => {
    if (!window.confirm(`Remove this correction (${BRAND_NAME[a.brand]}, ${monthName(a.month)})?`)) return
    try { await api(`/revenue/adjustments/${a.id}`, { method: 'DELETE' }); done('Correction removed.') } catch (err) { setError(err.message) }
  }

  const years = useMemo(() => [...new Set((data?.rows || []).map((r) => r.month.slice(0, 4)))].sort().reverse(), [data])
  const rows = useMemo(() => (data?.rows || [])
    .filter((r) => brand === 'ALL' || r.brand === brand)
    .filter((r) => year === 'all' || r.month.startsWith(year))
    .filter((r) => !onlyMissing || r.missing > 0), [data, brand, year, onlyMissing])
  const totals = rows.reduce((t, r) => ({ bookings: t.bookings + r.bookings, missing: t.missing + r.missing, fromPrices: t.fromPrices + r.fromPrices, correction: t.correction + r.correction, shown: t.shown + r.shown }), { bookings: 0, missing: 0, fromPrices: 0, correction: 0, shown: 0 })
  const cur = data?.currency || 'EUR'
  const adjustments = (data?.adjustments || []).filter((a) => showRemoved || !a.removedAt)

  return (
    <div className="adm-grid adm-grid--side">
      <section className="adm-card glass-panel">
        <div className="adm-card__head">
          <h2><Wallet size={17} /> Revenue by month</h2>
          <div className="adm-actions">
            <button className="adm-btn adm-btn--ghost" onClick={() => load(true)} disabled={loading}><RefreshCw size={14} className={loading ? 'adm-spin' : ''} /> Reload</button>
            <button className="adm-btn adm-btn--primary" onClick={() => setEditing({ brand })} disabled={!data}><Plus size={15} /> Correct revenue</button>
          </div>
        </div>
        <p className="adm-muted">The dashboard adds up the "Total Price" of confirmed bookings. When old bookings have no price, enter the real revenue of the month, or fill their prices. Every change is in History and can be undone.</p>
        <div className="adm-filters">
          <BrandSeg value={brand} onChange={setBrand} />
          <select className="adm-input adm-select" value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year">
            <option value="all">All years</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <label className="adm-check"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> Only months with missing prices</label>
        </div>
        {flash && <Notice tone="good">{flash}</Notice>}
        {error && <Notice tone="bad">{error}</Notice>}
        {data && totals.missing > 0 && !onlyMissing && (
          <Notice tone="warn">{totals.missing.toLocaleString()} confirmed bookings here have no price, so their months show less revenue than was earned.</Notice>
        )}
        {!data ? <div className="adm-loading"><Loader2 className="adm-spin" /></div> : (
          <div className="adm-table-wrap">
            <table className="adm-table adm-table--static adm-rev-table">
              <thead>
                <tr><th>Month</th><th>Brand</th><th className="num">Bookings</th><th className="num">No price</th><th className="num">From prices</th><th className="num">Correction</th><th className="num">Shown</th><th aria-label="Actions" /></tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.month}-${r.brand}`} className={i > 0 && rows[i - 1].month === r.month ? 'is-same' : ''}>
                    <td className="adm-strong">{i > 0 && rows[i - 1].month === r.month ? '' : monthName(r.month)}</td>
                    <td><span className="adm-brand-dot" data-brand={r.brand.toLowerCase()} />{BRAND_NAME[r.brand]}</td>
                    <td className="num">{r.bookings.toLocaleString()}</td>
                    <td className={`num ${r.missing ? 'is-warn' : 'adm-empty'}`}>{r.missing ? r.missing.toLocaleString() : '0'}</td>
                    <td className="num">{money(r.fromPrices, cur)}</td>
                    <td className={`num ${r.correction > 0 ? 'is-up' : r.correction < 0 ? 'is-down' : 'adm-empty'}`} title={r.realSet != null ? `Real revenue entered: ${money(r.realSet, cur)}` : r.extra ? `Extra revenue: ${money(r.extra, cur)}` : ''}>
                      {r.correction ? `${r.correction > 0 ? '+' : ''}${money(r.correction, cur)}` : '—'}
                      {r.realSet != null && <span className="adm-tag">real</span>}
                    </td>
                    <td className="num adm-strong">{money(r.shown, cur)}</td>
                    <td className="adm-table__act"><button className="adm-btn adm-btn--sm" onClick={() => setEditing({ month: r.month, brand: r.brand })}><PencilLine size={13} /> Correct</button></td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={8} className="adm-empty-row">No months match.</td></tr>}
              </tbody>
              {rows.length > 1 && (
                <tfoot>
                  <tr><td className="adm-strong">Total</td><td /><td className="num">{totals.bookings.toLocaleString()}</td><td className="num">{totals.missing.toLocaleString()}</td><td className="num">{money(totals.fromPrices, cur)}</td><td className="num">{totals.correction ? `${totals.correction > 0 ? '+' : ''}${money(totals.correction, cur)}` : '—'}</td><td className="num adm-strong">{money(totals.shown, cur)}</td><td /></tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </section>

      <div className="adm-grid">
        {data && <FillCard data={data} onDone={() => { load(true); setTimeout(() => load(true), 4000) }} />}
        <section className="adm-card glass-panel">
          <div className="adm-card__head">
            <h2>Corrections {data && <span className="adm-count">{data.adjustments.filter((a) => !a.removedAt).length}</span>}</h2>
            <label className="adm-check"><input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} /> Removed too</label>
          </div>
          {!adjustments.length ? <p className="adm-muted">No correction yet. Click <b>Correct</b> on a month.</p> : (
            <ul className="adm-adjust">
              {adjustments.map((a) => (
                <li key={a.id} className={a.removedAt ? 'is-removed' : ''}>
                  <div>
                    <strong>{BRAND_NAME[a.brand] || a.brand} · {monthName(a.month)}</strong>
                    <span>{a.mode === 'set' ? 'Real revenue ' : Number(a.amount) >= 0 ? 'Extra +' : 'Extra '}{money(Number(a.amount), a.currency)}{a.currency !== cur && <em> · not counted ({a.currency})</em>}</span>
                    {a.note && <small>{a.note}</small>}
                    <small>{when(a.createdAt)} · {a.createdBy}{a.removedAt ? ` · removed by ${a.removedBy}` : ''}</small>
                  </div>
                  {!a.removedAt && <button className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => remove(a)} title="Remove"><Trash2 size={14} /></button>}
                </li>
              ))}
            </ul>
          )}
          {data && data.adjustments.some((a) => !a.removedAt && a.mode === 'set') && (
            <p className="adm-muted"><AlertTriangle size={12} /> A month with a real revenue ignores its booking prices and extras: the latest real revenue counts.</p>
          )}
        </section>
      </div>

      {editing && data && <CorrectDrawer init={editing} rows={data.rows} currency={cur} onClose={() => setEditing(null)} onSaved={done} />}
    </div>
  )
}
