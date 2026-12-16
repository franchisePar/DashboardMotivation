// Anonymous usage report for this browser (see backendDash/usage.js):
// a random device id kept in localStorage, the optional screen name, and
// device / browser / screen / time zone / page. No personal data.
/* global __BUILD_ID__ */
import { isScreenMode, isTvBrowser } from './display'

const ID_KEY = 'deviceId'
export const NAME_KEY = 'screenName'
export const USAGE_EVENT = 'dashboard-usage'

export function deviceId() {
  try {
    let id = localStorage.getItem(ID_KEY)
    if (!id) {
      const bytes = crypto.getRandomValues(new Uint8Array(12))
      id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
      localStorage.setItem(ID_KEY, id)
    }
    return id
  } catch {
    return null // private mode: not counted
  }
}

export const getScreenName = () => { try { return localStorage.getItem(NAME_KEY) || '' } catch { return '' } }
export function setScreenName(name) {
  try { name ? localStorage.setItem(NAME_KEY, name.slice(0, 60)) : localStorage.removeItem(NAME_KEY) } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent(USAGE_EVENT))
}

function browserOf(ua) {
  if (/SamsungBrowser/i.test(ua)) return 'Samsung Internet'
  if (/Edg\//.test(ua)) return 'Edge'
  if (/OPR\/|Opera/.test(ua)) return 'Opera'
  if (/Firefox\//.test(ua)) return 'Firefox'
  if (/Silk\//.test(ua)) return 'Amazon Silk'
  if (/Chrome\/|CriOS/.test(ua)) return 'Chrome'
  if (/Safari\//.test(ua)) return 'Safari'
  return 'Other'
}
function osOf(ua) {
  if (/Tizen/i.test(ua)) return 'Samsung Tizen'
  if (/Web0S|webOS/i.test(ua)) return 'LG webOS'
  if (/AFT[A-Z]|Fire TV/i.test(ua)) return 'Fire TV'
  if (/Android TV|GoogleTV|CrKey/i.test(ua)) return 'Android TV'
  if (/Android/i.test(ua)) return 'Android'
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iOS / iPadOS'
  if (/Windows/i.test(ua)) return 'Windows'
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS'
  if (/CrOS/i.test(ua)) return 'ChromeOS'
  if (/Linux/i.test(ua)) return 'Linux'
  return 'Other'
}
function typeOf(ua) {
  if (isTvBrowser()) return 'TV'
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'Tablet'
  if (/Mobi|iPhone|Android/i.test(ua)) return 'Phone'
  return 'Computer'
}

export function deviceInfo() {
  const ua = navigator.userAgent || ''
  let timeZone = ''
  try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch { /* ignore */ }
  return {
    name: getScreenName(),
    deviceType: typeOf(ua),
    browser: browserOf(ua),
    os: osOf(ua),
    screen: `${window.screen?.width || 0}×${window.screen?.height || 0}`,
    viewport: `${window.innerWidth}×${window.innerHeight}`,
    timeZone,
    language: navigator.language || '',
    screenMode: isScreenMode(),
    performance: document.documentElement.dataset.perf || '',
    build: typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev',
  }
}
