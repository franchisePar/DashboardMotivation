import { useCallback, useEffect, useState } from 'react'
import { History, Undo2, Search, X, Loader2, RefreshCw, ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { api } from './api'
import { Notice } from './AdminApp'

const PAGE = 100
const LABELS = {
  edit: 'Edited', add: 'Added row', hide: 'Hid row', unhide: 'Showed row', 'undo edit': 'Undid an edit',
  'admin created': 'Admin created', 'admin invited': 'Invited admin', 'invitation accepted': 'Accepted invitation',
  'admin removed': 'Removed admin',
  'revenue set': 'Set real revenue', 'revenue add': 'Added extra revenue', 'revenue removed': 'Removed revenue correction', 'prices filled': 'Filled missing prices',
  'car added': 'Added car', 'car edited': 'Edited car', 'car removed': 'Removed car', 'car restored': 'Restored car', 'cars imported': 'Imported cars', 'target set': 'Set target', 'category added': 'Added category', 'category edited': 'Edited category', 'category removed': 'Removed category', 'password reset': 'Reset password', 'password reset link created': 'Created reset link',
}
const when = (iso) => {
  const d = new Date(iso)
  return isNaN(d) ? iso : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export default function HistoryTab() {
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(null)

  useEffect(() => { const t = setTimeout(() => { setQuery(q.trim()); setOffset(0) }, 300); return () => clearTimeout(t) }, [q])
  const load = useCallback(() => {
    api(`/data/history?${new URLSearchParams({ q: query, offset, limit: PAGE })}`).then(setData).catch((err) => setMsg({ tone: 'bad', text: err.message }))
  }, [query, offset])
  useEffect(() => { load() }, [load])

  const undo = async (e, force = false) => {
    setBusy(e.id); setMsg(null)
    try {
      await api(`/data/history/${e.id}/undo`, { method: 'POST', body: { force } })
      setMsg({ tone: 'good', text: 'Undone. The dashboard updates in a few seconds.' })
      load()
    } catch (err) {
      if (err.status === 409 && /changed since/.test(err.message) && window.confirm(err.message)) { setBusy(null); return undo(e, true) }
      setMsg({ tone: 'bad', text: err.message })
    } finally { setBusy(null) }
  }

  return (
    <section className="adm-card glass-panel">
      <div className="adm-card__head">
        <h2><History size={17} /> History {data && <span className="adm-count">{data.total.toLocaleString()}</span>}</h2>
        <button className="adm-btn adm-btn--ghost" onClick={load}><RefreshCw size={14} /> Reload</button>
      </div>
      <p className="adm-muted">Every change made from the admin side: who, when, and the value before and after. Also kept in the "History" tab of the Google Sheet.</p>
      <div className="adm-filters">
        <label className="adm-search">
          <Search size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search reservation, admin, field, value…" aria-label="Search history" />
          {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search"><X size={14} /></button>}
        </label>
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {!data ? <div className="adm-loading"><Loader2 className="adm-spin" /></div> : (
        <ol className="adm-history">
          {data.entries.map((e) => (
            <li key={e.id} className={e.undoneAt ? 'is-undone' : ''}>
              <div className="adm-history__main">
                <div className="adm-history__line">
                  <strong>{LABELS[e.action] || e.action}</strong>
                  {e.reservation && <span className="adm-mono">{e.reservation}</span>}
                  {e.row && <span className="adm-tag">row {e.row}</span>}
                  {e.field && <span className="adm-tag">{e.field}</span>}
                  {e.undoneAt && <span className="adm-tag">undone by {e.undoneBy}</span>}
                </div>
                {(e.oldValue || e.newValue) && (
                  <div className="adm-diff">
                    {!['add', 'revenue set', 'revenue add', 'prices filled', 'car added', 'cars imported', 'category added'].includes(e.action) && <del>{e.oldValue || '(empty)'}</del>}
                    {!['add', 'revenue set', 'revenue add', 'prices filled', 'car added', 'cars imported', 'category added'].includes(e.action) && <ArrowRight size={13} />}
                    <ins>{e.newValue || '(empty)'}</ins>
                  </div>
                )}
                {e.note && <div className="adm-muted">{e.note}</div>}
                <small className="adm-muted">{when(e.at)} · {e.by}</small>
              </div>
              {e.undoable && (
                <button className="adm-btn adm-btn--sm" onClick={() => undo(e)} disabled={busy === e.id}>
                  {busy === e.id ? <Loader2 size={13} className="adm-spin" /> : <Undo2 size={13} />} Undo
                </button>
              )}
            </li>
          ))}
          {!data.entries.length && <li className="adm-empty-row">Nothing yet.</li>}
        </ol>
      )}
      {data && data.total > PAGE && (
        <div className="adm-pager">
          <span className="adm-muted">{offset + 1}–{Math.min(offset + PAGE, data.total)} of {data.total}</span>
          <div className="adm-actions">
            <button className="adm-btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}><ChevronLeft size={15} /> Newer</button>
            <button className="adm-btn" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>Older <ChevronRight size={15} /></button>
          </div>
        </div>
      )}
    </section>
  )
}
