import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import {
  ShieldCheck, LogOut, LayoutDashboard, Users, KeyRound, AlertTriangle, Loader2, Mail, Lock,
  ArrowLeft, RefreshCw, Check, ClipboardList, History, Activity, Wallet, Car,
} from 'lucide-react'
import { api, getToken, setToken, AUTH_EVENT } from './api'
import { BrandLogo } from '../components/BrandLogo'

const AdminsTab = lazy(() => import('./AdminsTab'))
const AccountTab = lazy(() => import('./AccountTab'))
const DataTab = lazy(() => import('./DataTab'))
const HistoryTab = lazy(() => import('./HistoryTab'))
const UsageTab = lazy(() => import('./UsageTab'))
const RevenueTab = lazy(() => import('./RevenueTab'))
const FleetTab = lazy(() => import('./FleetTab'))

export const TABS = [
  { id: 'data', label: 'Reservations', icon: ClipboardList, Comp: DataTab },
  { id: 'revenue', label: 'Revenue', icon: Wallet, Comp: RevenueTab },
  { id: 'fleet', label: 'Fleet', icon: Car, Comp: FleetTab },
  { id: 'history', label: 'History', icon: History, Comp: HistoryTab },
  { id: 'usage', label: 'Usage', icon: Activity, Comp: UsageTab },
  { id: 'admins', label: 'Admins', icon: Users, Comp: AdminsTab },
  { id: 'account', label: 'My account', icon: KeyRound, Comp: AccountTab },
]

const params = new URLSearchParams(window.location.search)
const linkKind = ['invite', 'reset', 'verify'].find((k) => params.get(k))
const linkToken = linkKind ? params.get(linkKind) : null
const clearLink = () => window.history.replaceState(null, '', window.location.pathname)

export function Field({ label, hint, ...props }) {
  return (
    <label className="adm-field">
      <span>{label}</span>
      <input {...props} />
      {hint && <small>{hint}</small>}
    </label>
  )
}

export function Notice({ tone = 'info', children }) {
  const Icon = tone === 'bad' || tone === 'warn' ? AlertTriangle : tone === 'good' ? Check : Mail
  return <div className={`adm-notice is-${tone}`} role={tone === 'bad' ? 'alert' : 'status'}><Icon size={16} /><div>{children}</div></div>
}

function AuthCard({ title, sub, children, onBack }) {
  return (
    <div className="adm-auth">
      <div className="adm-auth__card glass-panel">
        <div className="adm-auth__brands">
          <BrandLogo brand="united" height={20} />
          <img src="/assets/logos/Movis_Logo_BG.png" alt="MOVIS" />
          <img src="/assets/logos/Drivo_Logo_BG.png" alt="DRIVO" />
        </div>
        <div className="adm-auth__badge"><ShieldCheck size={14} /> Admin</div>
        <h1>{title}</h1>
        {sub && <p className="adm-auth__sub">{sub}</p>}
        {children}
        {onBack && <button type="button" className="adm-linkbtn" onClick={onBack}><ArrowLeft size={14} /> Back to sign in</button>}
      </div>
      <a className="adm-auth__home" href="/"><LayoutDashboard size={14} /> Open the dashboard</a>
    </div>
  )
}

function useForm(submit) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const onSubmit = async (e) => {
    e.preventDefault()
    setBusy(true); setError(null)
    try { await submit(new FormData(e.currentTarget)) } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return { busy, error, onSubmit, setError }
}

function Submit({ busy, children }) {
  return <button className="adm-btn adm-btn--primary adm-btn--block" disabled={busy}>{busy ? <Loader2 size={16} className="adm-spin" /> : null}{children}</button>
}

function checkPasswords(fd, min) {
  const pw = fd.get('password')
  if (pw !== fd.get('confirm')) throw new Error('The two passwords are different.')
  if (pw.length < min) throw new Error(`Use at least ${min} characters.`)
  return pw
}

function Login({ onDone, onForgot }) {
  const f = useForm(async (fd) => {
    const r = await api('/login', { method: 'POST', body: { email: fd.get('email'), password: fd.get('password') }, auth: false })
    onDone(r.user)
  })
  return (
    <AuthCard title="Sign in" sub="Manage reservations, revenue, fleet, admins and usage of the dashboard.">
      <form onSubmit={f.onSubmit} className="adm-form">
        <Field label="E-mail" name="email" type="email" autoComplete="username" required autoFocus />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        {f.error && <Notice tone="bad">{f.error}</Notice>}
        <Submit busy={f.busy}><Lock size={15} /> Sign in</Submit>
      </form>
      <button type="button" className="adm-linkbtn" onClick={onForgot}>Forgot your password?</button>
    </AuthCard>
  )
}

function Forgot({ onBack }) {
  const [done, setDone] = useState(null)
  const f = useForm(async (fd) => {
    const r = await api('/forgot', { method: 'POST', body: { email: fd.get('email') }, auth: false })
    setDone(r)
  })
  return (
    <AuthCard title="Reset your password" sub="We e-mail you a link to choose a new password." onBack={onBack}>
      {done ? (
        <Notice tone={done.mail ? 'good' : 'info'}>{done.message}</Notice>
      ) : (
        <form onSubmit={f.onSubmit} className="adm-form">
          <Field label="E-mail" name="email" type="email" autoComplete="username" required autoFocus />
          {f.error && <Notice tone="bad">{f.error}</Notice>}
          <Submit busy={f.busy}><Mail size={15} /> Send reset link</Submit>
        </form>
      )}
    </AuthCard>
  )
}

function Setup({ status, onDone }) {
  const [pending, setPending] = useState(null)
  const min = status.passwordMin || 10
  const viaEmail = status.mail && status.adminEmails
  const f = useForm(async (fd) => {
    const password = checkPasswords(fd, min)
    const r = await api('/setup', {
      method: 'POST', auth: false,
      body: { email: fd.get('email'), name: fd.get('name'), password, code: fd.get('code') || undefined },
    })
    if (r.pending) setPending(r.message)
    else onDone(r.user, r.verificationSent)
  })
  if (!status.setupCode && !viaEmail) {
    return (
      <AuthCard title="Create the first admin" sub="One more step on the server first.">
        <Notice tone="bad">
          Setup is locked so that nobody else with the dashboard link can claim the admin side.
          On the server that runs the backend (Render), open <b>Environment</b> and add <code>ADMIN_SETUP_CODE</code> with a secret code of your choice
          (or <code>BREVO_API_KEY</code>, <code>MAIL_FROM</code> and <code>ADMIN_EMAILS</code> to confirm by e-mail). Then reload this page.
        </Notice>
      </AuthCard>
    )
  }
  if (pending) return <AuthCard title="Check your e-mail"><Notice tone="good">{pending}</Notice></AuthCard>
  return (
    <AuthCard title="Create the first admin" sub="This account can then invite the other admins.">
      <form onSubmit={f.onSubmit} className="adm-form">
        <Field label="Your name" name="name" autoComplete="name" required autoFocus />
        <Field label="E-mail" name="email" type="email" autoComplete="username" required />
        <Field label="Password" name="password" type="password" autoComplete="new-password" required minLength={min} hint={`At least ${min} characters.`} />
        <Field label="Repeat password" name="confirm" type="password" autoComplete="new-password" required />
        {status.setupCode && (
          <Field
            label="Setup code"
            name="code"
            type="password"
            autoComplete="off"
            required={!viaEmail}
            hint={viaEmail ? 'The ADMIN_SETUP_CODE from the server settings, or leave empty to confirm an ADMIN_EMAILS address by e-mail.' : 'The ADMIN_SETUP_CODE you set in the server settings on Render.'}
          />
        )}
        {f.error && <Notice tone="bad">{f.error}</Notice>}
        <Submit busy={f.busy}><ShieldCheck size={15} /> Create admin account</Submit>
      </form>
    </AuthCard>
  )
}

function TokenScreen({ kind, token, onDone, onBack }) {
  const [info, setInfo] = useState(null)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState(null)
  useEffect(() => {
    if (kind === 'verify') {
      api('/verify', { method: 'POST', body: { token }, auth: false })
        .then((r) => { clearLink(); setMessage(r.message); setTimeout(() => onDone(r.user), 900) })
        .catch((err) => setError(err.message))
      return
    }
    api(`/token-info?type=${kind}&token=${encodeURIComponent(token)}`, { auth: false }).then(setInfo).catch((err) => setError(err.message))
  }, [kind, token, onDone])
  const f = useForm(async (fd) => {
    const password = checkPasswords(fd, 10)
    const r = await api(kind === 'invite' ? '/accept' : '/reset', { method: 'POST', auth: false, body: { token, password, name: fd.get('name') || undefined } })
    clearLink()
    onDone(r.user)
  })
  const title = kind === 'invite' ? 'Accept your invitation' : kind === 'reset' ? 'Choose a new password' : 'Confirming your e-mail'
  if (error) return <AuthCard title={title} onBack={() => { clearLink(); onBack() }}><Notice tone="bad">{error}</Notice></AuthCard>
  if (kind === 'verify') return <AuthCard title={title}>{message ? <Notice tone="good">{message}</Notice> : <div className="adm-loading"><Loader2 className="adm-spin" /></div>}</AuthCard>
  if (!info) return <AuthCard title={title}><div className="adm-loading"><Loader2 className="adm-spin" /></div></AuthCard>
  return (
    <AuthCard title={title} sub={info.email}>
      <form onSubmit={f.onSubmit} className="adm-form">
        <input type="email" name="username" value={info.email} autoComplete="username" readOnly hidden />
        {kind === 'invite' && <Field label="Your name" name="name" defaultValue={info.name} autoComplete="name" required />}
        <Field label="New password" name="password" type="password" autoComplete="new-password" required minLength={10} hint="At least 10 characters." autoFocus={kind !== 'invite'} />
        <Field label="Repeat password" name="confirm" type="password" autoComplete="new-password" required />
        {f.error && <Notice tone="bad">{f.error}</Notice>}
        <Submit busy={f.busy}><Check size={15} /> {kind === 'invite' ? 'Activate my account' : 'Save new password'}</Submit>
      </form>
    </AuthCard>
  )
}

function SheetProblem({ status, onRetry }) {
  return (
    <AuthCard title="The sheet needs one more permission" sub="The dashboard keeps admin accounts and the change history in tabs of the Google Sheet.">
      <Notice tone="bad">{status.sheet.message}</Notice>
      {status.sheet.serviceAccount && (
        <div className="adm-copyline"><code>{status.sheet.serviceAccount}</code>
          <button type="button" className="adm-btn" onClick={() => navigator.clipboard?.writeText(status.sheet.serviceAccount)}>Copy</button>
        </div>
      )}
      <ol className="adm-steps">
        <li>Open the Google Sheet the dashboard reads.</li>
        <li>Click <b>Share</b>, paste the address above, choose <b>Editor</b>, untick "Notify", and share.</li>
        <li>Come back here and click <b>Check again</b>.</li>
      </ol>
      <button type="button" className="adm-btn adm-btn--primary adm-btn--block" onClick={onRetry}><RefreshCw size={15} /> Check again</button>
    </AuthCard>
  )
}

function Shell({ user, onSignOut, setUser }) {
  const [tab, setTab] = useState(() => {
    const h = window.location.hash.slice(1).split('/')[0]
    return TABS.some((t) => t.id === h) ? h : TABS[0].id
  })
  useEffect(() => { if (window.location.hash.slice(1).split('/')[0] !== tab) window.history.replaceState(null, '', `#${tab}`) }, [tab])
  const Active = TABS.find((t) => t.id === tab)?.Comp
  return (
    <div className="adm-shell">
      <header className="adm-top glass-panel">
        <div className="adm-top__brand">
          <BrandLogo brand="united" height={20} />
          <span className="adm-top__badge"><ShieldCheck size={13} /> Admin</span>
        </div>
        <nav className="adm-tabs" aria-label="Admin sections">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'is-active' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
              <t.icon size={15} /> <span>{t.label}</span>
            </button>
          ))}
        </nav>
        <div className="adm-top__right">
          <a className="adm-btn adm-btn--ghost" href="/"><LayoutDashboard size={15} /> <span>Dashboard</span></a>
          <span className="adm-top__user" title={user.email}>{user.name || user.email}</span>
          <button className="adm-btn adm-btn--ghost" onClick={onSignOut} title="Sign out"><LogOut size={15} /> <span>Sign out</span></button>
        </div>
      </header>
      <main className="adm-main">
        <Suspense fallback={<div className="adm-loading"><Loader2 className="adm-spin" /></div>}>
          {Active && <Active user={user} setUser={setUser} />}
        </Suspense>
      </main>
    </div>
  )
}

export function AdminApp() {
  const [state, setState] = useState({ screen: 'loading' })
  const [user, setUser] = useState(null)

  const boot = useCallback(async () => {
    setState({ screen: 'loading' })
    if (linkKind) { setState({ screen: 'token' }); return }
    try {
      if (getToken()) {
        try {
          const me = await api('/me')
          setUser(me.user); setState({ screen: 'shell' }); return
        } catch (err) {
          if (err.status !== 401) throw err
        }
      }
      const status = await api('/status', { auth: false })
      if (!status.sheet.writable) setState({ screen: 'sheet', status })
      else if (status.setupNeeded) setState({ screen: 'setup', status })
      else setState({ screen: 'login', status })
    } catch (err) {
      setState({ screen: 'error', error: err.message })
    }
  }, [])

  useEffect(() => { boot() }, [boot])
  useEffect(() => {
    const onAuth = () => { setUser(null); boot() }
    window.addEventListener(AUTH_EVENT, onAuth)
    return () => window.removeEventListener(AUTH_EVENT, onAuth)
  }, [boot])

  const signedIn = useCallback((u) => { setUser(u); setState({ screen: 'shell' }) }, [])
  const signOut = () => { setToken(null); setUser(null); boot() }

  switch (state.screen) {
    case 'loading': return <div className="adm-auth"><div className="adm-loading"><Loader2 className="adm-spin" /></div></div>
    case 'error': return <AuthCard title="Admin is unavailable"><Notice tone="bad">{state.error}</Notice><button className="adm-btn adm-btn--primary adm-btn--block" onClick={boot}><RefreshCw size={15} /> Try again</button></AuthCard>
    case 'sheet': return <SheetProblem status={state.status} onRetry={boot} />
    case 'setup': return <Setup status={state.status} onDone={signedIn} />
    case 'token': return <TokenScreen kind={linkKind} token={linkToken} onDone={signedIn} onBack={() => { window.location.search = '' }} />
    case 'forgot': return <Forgot onBack={() => setState({ screen: 'login' })} />
    case 'login': return <Login onDone={signedIn} onForgot={() => setState({ screen: 'forgot' })} />
    case 'shell': return user ? <Shell user={user} setUser={setUser} onSignOut={signOut} /> : null
    default: return null
  }
}
