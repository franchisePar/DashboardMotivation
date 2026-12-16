// Admin API client: the session token stays in this browser until "Sign out".
import { apiFetch } from '../useSocket'

const KEY = 'adminToken'
export const getToken = () => { try { return localStorage.getItem(KEY) } catch { return null } }
export const setToken = (t) => { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY) } catch { /* private mode */ } }

export const AUTH_EVENT = 'admin-auth'

export async function api(path, { method = 'GET', body, auth = true } = {}) {
  const headers = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  const token = getToken()
  if (auth && token) headers.authorization = `Bearer ${token}`
  let res
  try {
    res = await apiFetch(`/api/admin${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new Error('The server cannot be reached. It may be waking up: try again in a minute.')
  }
  let json = {}
  try { json = await res.json() } catch { /* empty */ }
  if (res.status === 401 && auth && token) {
    setToken(null)
    window.dispatchEvent(new CustomEvent(AUTH_EVENT))
  }
  if (!res.ok) throw Object.assign(new Error(json.error || `Server responded ${res.status}`), { status: res.status, data: json })
  if (json.token) setToken(json.token)
  return json
}
