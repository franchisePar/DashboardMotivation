import { useCallback, useEffect, useMemo, useState } from 'react'
import { Target, ChevronLeft, ChevronRight, Loader2, RefreshCw, Save, Plus, Info, Wand2, ExternalLink, Undo2 } from 'lucide-react'
import { api } from './api'
import { Notice } from './AdminApp'

const BRANDS = ['UNITED', 'MOVIS', 'DRIVO']
const BRAND_NAME = { UNITED: 'United', MOVIS: 'Movis', DRIVO: 'Drivo' }
const monthLabel = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) }
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
const pctOf = (a, b) => (b ? Math.round((a / b) * 100) : null)

// on track = at least the share of the target that matches the share of the month gone by
function pace(actual, target, elapsed) {
  if (!target) return null
  if (actual >= target) return 'done'
  if (elapsed <= 0) return null
  const expected = target * elapsed
  if (actual >= expected * 0.95) return 'on'
  if (actual >= expected * 0.75) return 'near'
  return 'behind'
}
export const PACE_LABEL = { done: 'Reached', on: 'On track', near: 'A bit behind', behind: 'Behind' }

export default function TargetsPanel() {
  const [month, setMonth] = useState(null)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [brand, setBrand] = useState('UNITED')
  const [edits, setEdits] = useState({}) // "BRAND|CODE" -> { target, model?, add? }
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState(null)
  const [adding, setAdding] = useState({ code: '', model: '', target: '' })

  const load = useCallback((m, fresh) => {
    setLoading(true)
    const qs = new URLSearchParams()
    if (m) qs.set('month', m)
    if (fresh) qs.set('fresh', '1')
    api(`/targets?${qs}`).then((d) => { setData(d); setMonth(d.month); setError(null) }).catch((err) => setError(err.message)).finally(() => setLoading(false))
  }, [])
  useEffect(() => { load(null) }, [load])

  const dirty = Object.keys(edits).length
  const goTo = (m) => {
    if (dirty && !window.confirm(`You have ${dirty} unsaved target${dirty === 1 ? '' : 's'}. Leave them?`)) return
    setEdits({}); load(m)
  }
  const go = (n) => goTo(shiftMonth(month, n))

  const b = data?.brands.find((x) => x.brand === brand)
  const valueOf = (r) => {
    const e = edits[`${brand}|${r.code}`]
    return e ? e.target : r.target == null ? '' : String(r.target)
  }
  const setValue = (r, v) => {
    const key = `${brand}|${r.code}`
    const clean = v.replace(/[^\d]/g, '').slice(0, 6)
    const orig = r.target == null ? '' : String(r.target)
    setEdits((o) => {
      const n = { ...o }
      if (clean === orig) delete n[key]; else n[key] = { brand, code: r.code, target: clean }
      return n
    })
  }
  const rows = b?.rows || []
  const totals = useMemo(() => {
    let target = 0; let actual = 0; let last = 0
    rows.forEach((r) => { const v = Number(valueOf(r)) || 0; target += v; if (v) actual += r.actual; last += r.lastMonth })
    return { target, actual, last }
  }, [rows, edits, brand]) // eslint-disable-line react-hooks/exhaustive-deps
  const brandDirty = (x) => Object.keys(edits).filter((k) => k.startsWith(`${x}|`)).length

  const fillFromLastMonth = () => {
    const n = {}
    rows.forEach((r) => { if (r.target == null && !edits[`${brand}|${r.code}`] && r.lastMonth) n[`${brand}|${r.code}`] = { brand, code: r.code, target: String(r.lastMonth) } })
    if (!Object.keys(n).length) { setFlash(`No empty target with bookings in ${monthLabel(data.prevMonth)}.`); setTimeout(() => setFlash(null), 4000); return }
    setEdits((o) => ({ ...o, ...n }))
  }

  const save = async () => {
    setBusy(true); setError(null)
    try {
      const r = await api('/targets', { method: 'PUT', body: { month, items: Object.values(edits) } })
      setEdits({})
      setFlash(r.saved ? `${r.saved} target${r.saved === 1 ? '' : 's'} saved, from ${monthLabel(month)} on.` : 'Nothing changed.')
      setTimeout(() => setFlash(null), 5000)
      load(month, true)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  const addCategory = async (e) => {
    e.preventDefault()
    const code = adding.code.trim().toUpperCase()
    if (rows.some((r) => r.code === code)) { setError(`${code} is already in the ${BRAND_NAME[brand]} list.`); return }
    setBusy(true); setError(null)
    try {
      await api('/targets', { method: 'PUT', body: { month, items: [{ brand, code, model: adding.model, target: adding.target || '0', add: true }] } })
      setAdding({ code: '', model: '', target: '' })
      setFlash(`${code} added to ${BRAND_NAME[brand]}.`); setTimeout(() => setFlash(null), 4000)
      load(month, true)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  const isCurrent = data && month === data.currentMonth
  const isPast = data && month < data.currentMonth

  return (
    <section className="adm-card glass-panel adm-targets">
      <div className="adm-card__head">
        <h2><Target size={17} /> Reservation targets</h2>
        <div className="adm-actions">
          <a className="adm-btn adm-btn--ghost" href="/?page=Fleet" target="_blank" rel="noreferrer"><ExternalLink size={14} /> Public page</a>
          <button className="adm-btn adm-btn--ghost" onClick={() => load(month, true)} disabled={loading}><RefreshCw size={14} className={loading ? 'adm-spin' : ''} /> Reload</button>
          {dirty > 0 && <button className="adm-btn" onClick={() => setEdits({})} disabled={busy}><Undo2 size={14} /> Discard</button>}
          <button className="adm-btn adm-btn--primary" onClick={save} disabled={!dirty || busy}>
            {busy ? <Loader2 size={15} className="adm-spin" /> : <Save size={15} />} {dirty ? `Save ${dirty} target${dirty === 1 ? '' : 's'}` : 'Saved'}
          </button>
        </div>
      </div>
      <p className="adm-muted adm-nowrapflex"><Info size={13} /><span>Number of confirmed reservations wanted per car category in a month. A target applies to the month you set it for <b>and every month after</b>, until you change it. Bookings count in the month they were received, matched by the ACRISS code in their car group. Undo any change from History.</span></p>

      <div className="adm-filters adm-targets__bar">
        <div className="adm-monthnav">
          <button className="adm-btn adm-btn--ghost" onClick={() => go(-1)} disabled={!month || loading} aria-label="Previous month"><ChevronLeft size={16} /></button>
          <strong>{month ? monthLabel(month) : '…'}</strong>
          <button className="adm-btn adm-btn--ghost" onClick={() => go(1)} disabled={!month || loading} aria-label="Next month"><ChevronRight size={16} /></button>
          {data && !isCurrent && <button className="adm-btn adm-btn--ghost" onClick={() => goTo(data.currentMonth)}>This month</button>}
        </div>
        <div className="adm-seg" role="radiogroup" aria-label="Brand">
          {BRANDS.map((x) => <button key={x} role="radio" aria-checked={brand === x} className={brand === x ? 'is-active' : ''} onClick={() => setBrand(x)}>{BRAND_NAME[x]}{brandDirty(x) ? <em className="adm-dirty">{brandDirty(x)}</em> : null}</button>)}
        </div>
        <button className="adm-btn" onClick={fillFromLastMonth} disabled={!data} title="Put last month's bookings in every empty target of this brand"><Wand2 size={14} /> Fill empty from last month</button>
      </div>

      {flash && <Notice tone="good">{flash}</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}

      {!data ? <div className="adm-loading"><Loader2 className="adm-spin" /></div> : (
        <>
          <div className="adm-fleet-kpis adm-targets__kpis">
            <div><span>Target {BRAND_NAME[brand]}</span><strong>{totals.target.toLocaleString()}</strong></div>
            <div><span>Booked on these {isCurrent ? 'so far' : ''}</span><strong>{totals.actual.toLocaleString()}{totals.target ? <small> · {pctOf(totals.actual, totals.target)}%</small> : null}</strong></div>
            <div><span>All {BRAND_NAME[brand]} bookings</span><strong>{b.bookings.toLocaleString()}</strong></div>
            <div><span>{monthLabel(data.prevMonth)}</span><strong>{b.lastMonthBookings.toLocaleString()}</strong></div>
          </div>

          <div className="adm-table-wrap">
            <table className="adm-table adm-targets__table">
              <thead><tr><th>Category</th><th>Model</th><th className="num">{monthLabel(data.prevMonth).split(' ')[0]}</th><th className="num">{isCurrent ? 'So far' : 'Booked'}</th><th className="num">Target</th><th>Progress</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const v = valueOf(r)
                  const t = Number(v) || 0
                  const changed = !!edits[`${brand}|${r.code}`]
                  const p = pace(r.actual, t, data.elapsed)
                  const inherited = r.targetFrom && r.targetFrom !== month && !changed
                  return (
                    <tr key={r.code} className={changed ? 'is-changed' : ''}>
                      <td className="adm-mono adm-strong">{r.code}</td>
                      <td>{r.model || <span className="adm-empty">—</span>}</td>
                      <td className="num adm-dim">{r.lastMonth || '–'}</td>
                      <td className="num adm-strong">{r.actual || '–'}</td>
                      <td className="num">
                        <input className="adm-target-input" value={v} onChange={(e) => setValue(r, e.target.value)} inputMode="numeric" placeholder="–" aria-label={`Target for ${r.code}`} />
                        {inherited && <small className="adm-target-from" title={`Set by ${r.setBy || 'an admin'}`}>since {monthLabel(r.targetFrom)}</small>}
                      </td>
                      <td>
                        {t ? (
                          <div className="adm-progress" data-pace={p || 'none'}>
                            <span className="adm-progress__track"><span style={{ width: `${Math.min(100, (r.actual / t) * 100)}%` }} />{isCurrent && <i style={{ left: `${data.elapsed * 100}%` }} title="Where the month is" />}</span>
                            <span className="adm-progress__label">{pctOf(r.actual, t)}%{p && (isCurrent || isPast) ? ` · ${PACE_LABEL[p]}` : ''}</span>
                          </div>
                        ) : <span className="adm-empty">no target</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <form className="adm-targets__add" onSubmit={addCategory}>
            <strong><Plus size={14} /> Add a category to {BRAND_NAME[brand]}</strong>
            <input value={adding.code} onChange={(e) => setAdding((o) => ({ ...o, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) }))} placeholder="Code, e.g. CDMR" aria-label="Category code" required minLength={2} />
            <input value={adding.model} onChange={(e) => setAdding((o) => ({ ...o, model: e.target.value }))} placeholder="Model (optional)" aria-label="Model" />
            <input value={adding.target} onChange={(e) => setAdding((o) => ({ ...o, target: e.target.value.replace(/[^\d]/g, '').slice(0, 6) }))} placeholder="Target" inputMode="numeric" aria-label="Target" />
            <button className="adm-btn" disabled={busy || adding.code.length < 2}><Plus size={14} /> Add</button>
          </form>

          {(b.other.length > 0 || b.noGroup > 0) && (
            <p className="adm-muted adm-nowrapflex adm-targets__other">
              <Info size={13} /><span>{BRAND_NAME[brand]} bookings this month that match no category above:{' '}
              {b.other.slice(0, 12).map((o) => `${o.name} (${o.count})`).join(', ')}{b.other.length > 12 ? `, + ${b.other.length - 12} more` : ''}
              {b.noGroup ? `${b.other.length ? '; ' : ''}${b.noGroup} without a car group` : ''}. Add a category with that code to count them.</span>
            </p>
          )}
        </>
      )}
    </section>
  )
}
