import { useCallback, useEffect, useState } from 'react'
import { UserPlus, KeyRound, Trash2, Copy, Loader2, Mail, ShieldCheck, Clock, RefreshCw } from 'lucide-react'
import { api } from './api'
import { Field, Notice } from './AdminApp'

const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'never')

function LinkBox({ link, what }) {
  const [copied, setCopied] = useState(false)
  return (
    <Notice tone="info">
      E-mail is not set up on the server, so send this {what} link yourself (WhatsApp, Teams…). It works once.
      <div className="adm-copyline">
        <code>{link}</code>
        <button type="button" className="adm-btn" onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true))}>
          <Copy size={14} /> {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </Notice>
  )
}

export default function AdminsTab({ user }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(null)

  const load = useCallback(() => {
    api('/users').then((d) => { setData(d); setError(null) }).catch((err) => setError(err.message))
  }, [])
  useEffect(() => { load() }, [load])

  const invite = async (e) => {
    e.preventDefault()
    const form = e.currentTarget
    const fd = new FormData(form)
    setBusy('invite'); setResult(null)
    try {
      const r = await api('/users/invite', { method: 'POST', body: { email: fd.get('email'), name: fd.get('name') } })
      setResult(r.mailed
        ? { tone: 'good', text: `Invitation e-mailed to ${fd.get('email')}.` }
        : { link: r.link, what: 'invitation', text: r.mailError })
      form.reset(); load()
    } catch (err) { setResult({ tone: 'bad', text: err.message }) } finally { setBusy(null) }
  }

  const resetLink = async (u) => {
    setBusy(u.id); setResult(null)
    try {
      const r = await api(`/users/${u.id}/reset-link`, { method: 'POST', body: {} })
      setResult(r.mailed ? { tone: 'good', text: `Password reset link e-mailed to ${u.email}.` } : { link: r.link, what: 'password reset' })
    } catch (err) { setResult({ tone: 'bad', text: err.message }) } finally { setBusy(null) }
  }

  const remove = async (u) => {
    if (!window.confirm(`Remove ${u.email}? They are signed out everywhere and can no longer sign in.`)) return
    setBusy(u.id); setResult(null)
    try { await api(`/users/${u.id}`, { method: 'DELETE' }); setResult({ tone: 'good', text: `${u.email} removed.` }); load() } catch (err) { setResult({ tone: 'bad', text: err.message }) } finally { setBusy(null) }
  }

  return (
    <div className="adm-grid adm-grid--side">
      <section className="adm-card glass-panel">
        <div className="adm-card__head">
          <h2><ShieldCheck size={17} /> Admins</h2>
          <button className="adm-btn adm-btn--ghost" onClick={load}><RefreshCw size={14} /> Refresh</button>
        </div>
        <p className="adm-muted">Admins can edit reservations, see usage and manage these accounts. Everyone else uses the public dashboard without signing in.</p>
        {error && <Notice tone="bad">{error}</Notice>}
        {result && (result.link ? <LinkBox link={result.link} what={result.what} /> : <Notice tone={result.tone}>{result.text}</Notice>)}
        {!data ? <div className="adm-loading"><Loader2 className="adm-spin" /></div> : (
          <ul className="adm-people">
            {data.users.map((u) => (
              <li key={u.id}>
                <span className="adm-avatar" aria-hidden="true">{(u.name || u.email).slice(0, 1).toUpperCase()}</span>
                <div className="adm-people__text">
                  <strong>{u.name || u.email} {u.id === user.id && <em className="adm-tag">you</em>}</strong>
                  <span>{u.email}</span>
                  <small>
                    {u.status === 'active' ? <><Clock size={12} /> Last sign-in {when(u.lastLoginAt)}</> : u.status === 'invited' ? <><Mail size={12} /> Invited by {u.invitedBy || 'an admin'}, not accepted yet</> : 'Waiting for e-mail confirmation'}
                    {u.status === 'active' && !u.emailVerified && data.mail && <> · e-mail not confirmed</>}
                  </small>
                </div>
                <span className={`adm-status is-${u.status}`}>{u.status}</span>
                <div className="adm-people__actions">
                  {u.status === 'active' && u.id !== user.id && (
                    <button className="adm-btn" disabled={busy === u.id} onClick={() => resetLink(u)} title="Create a password reset link"><KeyRound size={14} /> Reset password</button>
                  )}
                  {u.id !== user.id && (
                    <button className="adm-btn adm-btn--danger" disabled={busy === u.id} onClick={() => remove(u)} title="Remove this admin"><Trash2 size={14} /> Remove</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="adm-card glass-panel">
        <h2><UserPlus size={17} /> Invite an admin</h2>
        <p className="adm-muted">{data?.mail ? 'They receive an e-mail to choose their password (link valid 7 days).' : 'You get a link to send them; they choose their own password (valid 7 days).'}</p>
        <form className="adm-form" onSubmit={invite}>
          <Field label="Name" name="name" autoComplete="off" />
          <Field label="E-mail" name="email" type="email" required autoComplete="off" />
          <button className="adm-btn adm-btn--primary adm-btn--block" disabled={busy === 'invite'}>
            {busy === 'invite' ? <Loader2 size={15} className="adm-spin" /> : <UserPlus size={15} />} Send invitation
          </button>
        </form>
      </section>
    </div>
  )
}
