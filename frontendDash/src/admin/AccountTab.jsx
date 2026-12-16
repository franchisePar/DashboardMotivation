import { useState } from 'react'
import { KeyRound, LogOut, Mail, UserRound, Loader2 } from 'lucide-react'
import { api } from './api'
import { Field, Notice } from './AdminApp'

export default function AccountTab({ user }) {
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(null)

  const changePassword = async (e) => {
    e.preventDefault()
    const form = e.currentTarget
    const fd = new FormData(form)
    if (fd.get('password') !== fd.get('confirm')) { setMsg({ tone: 'bad', text: 'The two new passwords are different.' }); return }
    setBusy('pw'); setMsg(null)
    try {
      await api('/password', { method: 'POST', body: { current: fd.get('current'), password: fd.get('password') } })
      form.reset()
      setMsg({ tone: 'good', text: 'Password changed. Your other devices were signed out.' })
    } catch (err) { setMsg({ tone: 'bad', text: err.message }) } finally { setBusy(null) }
  }

  const signOutOthers = async () => {
    setBusy('all'); setMsg(null)
    try { await api('/logout-all', { method: 'POST', body: {} }); setMsg({ tone: 'good', text: 'Signed out on every other device. This one stays signed in.' }) }
    catch (err) { setMsg({ tone: 'bad', text: err.message }) } finally { setBusy(null) }
  }

  return (
    <div className="adm-grid adm-grid--two">
      <section className="adm-card glass-panel">
        <h2><UserRound size={17} /> Profile</h2>
        <dl className="adm-dl">
          <dt>Name</dt><dd>{user.name}</dd>
          <dt>E-mail</dt><dd>{user.email} {user.emailVerified ? <em className="adm-tag is-good">confirmed</em> : <em className="adm-tag">not confirmed</em>}</dd>
          <dt>Admin since</dt><dd>{user.createdAt ? new Date(user.createdAt).toLocaleDateString(undefined, { dateStyle: 'long' }) : '—'}</dd>
        </dl>
        <p className="adm-muted"><Mail size={13} /> You stay signed in on this browser until you click Sign out.</p>
        <button className="adm-btn" onClick={signOutOthers} disabled={busy === 'all'}>
          {busy === 'all' ? <Loader2 size={14} className="adm-spin" /> : <LogOut size={14} />} Sign out on all other devices
        </button>
      </section>

      <section className="adm-card glass-panel">
        <h2><KeyRound size={17} /> Change password</h2>
        <form className="adm-form" onSubmit={changePassword}>
          <input type="email" name="username" value={user.email} autoComplete="username" readOnly hidden />
          <Field label="Current password" name="current" type="password" autoComplete="current-password" required />
          <Field label="New password" name="password" type="password" autoComplete="new-password" required minLength={10} hint="At least 10 characters." />
          <Field label="Repeat new password" name="confirm" type="password" autoComplete="new-password" required />
          <button className="adm-btn adm-btn--primary adm-btn--block" disabled={busy === 'pw'}>
            {busy === 'pw' ? <Loader2 size={15} className="adm-spin" /> : <KeyRound size={15} />} Change password
          </button>
        </form>
      </section>
      {msg && <div className="adm-span"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
    </div>
  )
}
