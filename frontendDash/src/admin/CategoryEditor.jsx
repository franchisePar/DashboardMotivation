import { useMemo, useState } from 'react'
import { Plus, Trash2, RotateCcw, Save, Loader2, X, ClipboardPaste, Info } from 'lucide-react'
import { api } from './api'
import { Notice } from './AdminApp'

const BRANDS = ['UNITED', 'MOVIS', 'DRIVO']
const BRAND_NAME = { UNITED: 'United', MOVIS: 'Movis', DRIVO: 'Drivo' }
const CODE = /^[A-Z0-9]{2,8}$/
const cleanCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
const brandOf = (v) => BRANDS.find((b) => String(v || '').toUpperCase().includes(b)) || null
let tmp = 0

/** Lines pasted from Excel: brand, model and code in any order (brand optional). */
function parsePaste(text, defaultBrand) {
  const out = []
  String(text || '').split(/\r?\n/).forEach((line) => {
    if (!line.trim()) return
    const cells = (line.includes('\t') ? line.split('\t') : line.split(/[;,]/)).map((c) => c.trim())
    let brand = null; const rest = []
    cells.forEach((c, i) => {
      if (!brand && brandOf(c) && c.length <= 12) brand = brandOf(c)
      else if (c) rest.push({ c, i })
    })
    // the code: a 4-character cell in capitals first, else the last short capitals cell
    const isCode = (c) => /^[A-Z0-9]{2,8}$/.test(c) && /[A-Z]/.test(c)
    const pick = rest.find((x) => isCode(x.c) && x.c.length === 4) || [...rest].reverse().find((x) => isCode(x.c))
    const code = pick ? pick.c : ''
    if (/^(brand|marque)$/i.test(cells[0] || '')) return // header line
    out.push({ brand: brand || defaultBrand, code, model: rest.filter((x) => x !== pick).map((x) => x.c).join(' ') })
  })
  return out
}

/** Admin → Fleet → Targets → Edit list: brand, code and model of every category. */
export default function CategoryEditor({ data, brand, onCancel, onSaved }) {
  const start = useMemo(() => data.brands.flatMap((b) => b.rows.map((r) => ({ key: r.id, id: r.id, origBrand: b.brand, brand: b.brand, code: r.code, model: r.model || '', orig: { brand: b.brand, code: r.code, model: r.model || '' } }))), [data])
  const [rows, setRows] = useState(start)
  const [paste, setPaste] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const set = (key, patch) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const addRow = (init = {}) => {
    const key = `new-${++tmp}`
    setRows((list) => [...list, { key, isNew: true, origBrand: brand, brand, code: '', model: '', ...init }])
    return key
  }
  const removeRow = (r) => (r.isNew ? setRows((list) => list.filter((x) => x.key !== r.key)) : set(r.key, { removed: !r.removed }))

  const dupKeys = useMemo(() => {
    const seen = {}
    rows.forEach((r) => { if (!r.removed && r.code) { const k = `${r.brand}|${r.code}`; seen[k] = (seen[k] || 0) + 1 } })
    return new Set(Object.keys(seen).filter((k) => seen[k] > 1))
  }, [rows])
  const isChanged = (r) => !r.isNew && (r.brand !== r.orig.brand || r.code !== r.orig.code || r.model !== r.orig.model)
  const bad = (r) => !r.removed && (!CODE.test(r.code) || dupKeys.has(`${r.brand}|${r.code}`))
  const added = rows.filter((r) => r.isNew)
  const removed = rows.filter((r) => r.removed)
  const changed = rows.filter((r) => !r.removed && isChanged(r))
  const count = added.length + removed.length + changed.length
  const problems = rows.filter(bad).length
  const problemBrands = BRANDS.filter((b) => rows.some((r) => r.origBrand === b && bad(r))).map((b) => BRAND_NAME[b])
  const shown = rows.filter((r) => r.origBrand === brand)
  const countIn = (b) => rows.filter((r) => r.origBrand === b && (r.isNew || r.removed || isChanged(r))).length

  const applyPaste = () => {
    const list = parsePaste(paste, brand)
    if (!list.length) { setError('Nothing to add: paste lines with a model and a code.'); return }
    setRows((cur) => [...cur, ...list.map((x) => ({ key: `new-${++tmp}`, isNew: true, origBrand: x.brand, brand: x.brand, code: cleanCode(x.code), model: x.model }))])
    setPaste(null); setError(null)
  }

  const save = async () => {
    setBusy(true); setError(null)
    try {
      const body = {
        added: added.map((r) => ({ brand: r.brand, code: r.code, model: r.model })),
        removed: removed.map((r) => r.id),
        changed: changed.map((r) => ({ id: r.id, brand: r.brand, code: r.code, model: r.model })),
      }
      const res = await api('/targets/categories', { method: 'POST', body })
      const parts = [res.added && `${res.added} added`, changed.length && `${changed.length} changed`, res.removed && `${res.removed} removed`].filter(Boolean)
      onSaved(parts.length ? `Category list saved: ${parts.join(', ')}.` : 'Nothing changed.')
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <div className="adm-cated">
      <div className="adm-cated__head">
        <p className="adm-muted adm-nowrapflex"><Info size={13} /><span>Change the brand, code or model of a line, add lines or remove them, then <b>Save list</b>. A target follows its line when you change its brand or code. Each brand can have a code only once: put several models in one line (e.g. "Dacia Logan / Renault Symbol").</span></p>
        <div className="adm-actions">
          <button className="adm-btn" onClick={onCancel} disabled={busy}><X size={14} /> Cancel</button>
          <button className="adm-btn adm-btn--primary" onClick={save} disabled={busy || !count || problems > 0} title={problems ? 'Fix the lines in red first' : undefined}>
            {busy ? <Loader2 size={15} className="adm-spin" /> : <Save size={15} />} {count ? `Save list (${count} change${count === 1 ? '' : 's'})` : 'No changes'}
          </button>
        </div>
      </div>
      <div className="adm-cated__counts">{BRANDS.map((b) => countIn(b) ? <span key={b}>{BRAND_NAME[b]}: {countIn(b)} change{countIn(b) === 1 ? '' : 's'}</span> : null)}</div>
      {error && <Notice tone="bad">{error}</Notice>}
      {problems > 0 && <Notice tone="warn">{problems} line{problems === 1 ? '' : 's'} to fix in {problemBrands.join(', ')} (in red): a code needs 2 to 8 letters or digits, and appears once per brand.</Notice>}

      <div className="adm-table-wrap">
        <table className="adm-table adm-cated__table">
          <thead><tr><th>Brand</th><th>Code</th><th>Model</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {shown.map((r) => {
              const isBad = bad(r)
              const state = r.removed ? 'is-removed' : r.isNew ? 'is-new' : isChanged(r) ? 'is-changed' : ''
              return (
                <tr key={r.key} className={`${state} ${isBad ? 'is-bad' : ''}`}>
                  <td>
                    <select value={r.brand} onChange={(e) => set(r.key, { brand: e.target.value })} disabled={r.removed} aria-label="Brand">
                      {BRANDS.map((b) => <option key={b} value={b}>{BRAND_NAME[b]}</option>)}
                    </select>
                    {!r.isNew && r.brand !== r.orig.brand && <small>moves to {BRAND_NAME[r.brand]}</small>}
                  </td>
                  <td>
                    <input className="adm-mono" value={r.code} onChange={(e) => set(r.key, { code: cleanCode(e.target.value) })} disabled={r.removed} placeholder="e.g. CDMR" aria-label="Code" autoFocus={r.isNew && !r.code && r.key === rows[rows.length - 1].key} />
                    {!r.isNew && r.code !== r.orig.code && <small>was {r.orig.code}</small>}
                  </td>
                  <td><input value={r.model} onChange={(e) => set(r.key, { model: e.target.value.slice(0, 120) })} disabled={r.removed} placeholder="Model (optional)" aria-label="Model" /></td>
                  <td className="adm-cated__act">
                    <button className="adm-btn adm-btn--ghost" onClick={() => removeRow(r)} aria-label={r.removed ? 'Keep this line' : 'Remove this line'} title={r.removed ? 'Keep this line' : 'Remove this line'}>
                      {r.removed ? <RotateCcw size={14} /> : <Trash2 size={14} />}
                    </button>
                  </td>
                </tr>
              )
            })}
            {!shown.length && <tr><td colSpan={4} className="adm-empty-row">No categories for {BRAND_NAME[brand]}.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="adm-cated__foot">
        <button className="adm-btn" onClick={() => addRow()}><Plus size={14} /> Add a row to {BRAND_NAME[brand]}</button>
        <button className="adm-btn adm-btn--ghost" onClick={() => setPaste(paste == null ? '' : null)}><ClipboardPaste size={14} /> Paste from Excel</button>
      </div>
      {paste != null && (
        <div className="adm-cated__paste">
          <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={6} autoFocus placeholder={'One line per category: Brand, Model, Code (copied from Excel)\nUnited\tKia Picanto\tMCMR\nMovis\tToyota Aygo\tMDMV'} aria-label="Lines to add" />
          <div className="adm-actions">
            <span className="adm-muted">Lines without a brand go to {BRAND_NAME[brand]}.</span>
            <button className="adm-btn" onClick={() => setPaste(null)}>Close</button>
            <button className="adm-btn adm-btn--primary" onClick={applyPaste} disabled={!paste.trim()}><Plus size={14} /> Add {parsePaste(paste, brand).length || ''} lines</button>
          </div>
        </div>
      )}
    </div>
  )
}
