import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { RELOAD_EVENT, reportPage, useSocket } from './useSocket'
import { Sidebar } from './components/Sidebar'
import { Header } from './components/Header'
import { StatCard } from './components/StatCard'
import { BrandStats } from './components/BrandStats'
import { CountryLeaderboard } from './components/CountryLeaderboard'
import { HourlyChart } from './components/HourlyChart'
import { RecentBookings } from './components/RecentBookings'
import { applyAppearance, getSettings, useSettings } from './settings'
import { setScreenMode, startFpsProbe, useDisplay } from './display'
import { safeReload, useRotation, useScreenRuntime } from './screen'
import { NotificationToast, useAudioUnlock } from './components/NotificationToast'
import { SkeletonLoader } from './components/SkeletonLoader'
import { brandLogo } from './format'
import { useAlerts } from './alerts'
import { CalendarCheck, Globe, MonitorOff, Trophy } from 'lucide-react'
import './App.css'
import { BrandLogo } from './components/BrandLogo'

// Heavy parts load on demand so the first screen appears quickly
const named = (load, name) => lazy(() => load().then((m) => ({ default: m[name] })))
const LiveMap = named(() => import('./components/LiveMap'), 'LiveMap')
const ReservationsPage = named(() => import('./components/ReservationsPage'), 'ReservationsPage')
const LocationsPage = named(() => import('./components/LocationsPage'), 'LocationsPage')
const AnalyticsPage = named(() => import('./components/AnalyticsPage'), 'AnalyticsPage')
const SettingsPage = named(() => import('./components/SettingsPage'), 'SettingsPage')
const FleetPage = named(() => import('./components/FleetPage'), 'FleetPage')
const CalendarPage = named(() => import('./components/CalendarPage'), 'CalendarPage')
const ReportsPage = named(() => import('./components/ReportsPage'), 'ReportsPage')
const AlertsPage = named(() => import('./components/AlertsPage'), 'AlertsPage')

// pages that can be opened with ?page=… (e.g. the link from Admin → Fleet)
const PAGES = ['Live Dashboard', 'Reservations', 'Calendar', 'Locations', 'Fleet', 'Reports', 'Analytics', 'Alerts', 'Settings']
const linkedPage = (() => { const p = new URLSearchParams(window.location.search).get('page'); return PAGES.find((x) => x.toLowerCase() === String(p || '').toLowerCase()) })()

const PageLoading = () => <div className="page-loading">Loading…</div>

// Sparkline accent for the "Top Brand Today" card follows the winning brand
const TOP_BRAND_ACCENT = {
  UNITED: 'var(--brand-united)',
  MOVIS: 'var(--brand-movis)',
  DRIVO: 'var(--brand-drivo-ink)',
}


function App() {
  useAudioUnlock()
  const { connected, data, loading, lastUpdated, newBookings, clearNewBooking, requestRefresh } = useSocket()
  const settings = useSettings()
  const display = useDisplay(settings.performance)
  const lite = display.perf === 'lite'
  // screens start on (and come back to) the live dashboard
  const [activePage, setActivePage] = useState(() => (display.screen ? 'Live Dashboard' : linkedPage || getSettings().startPage || 'Live Dashboard'))

  // the darkest theme follows screen mode on and off
  useEffect(() => {
    applyAppearance()
    if (display.screen) setActivePage('Live Dashboard') // no side menu on screens
  }, [display.screen])
  // measure the frame rate once the dashboard is up; too slow -> lite
  useEffect(() => startFpsProbe(settings.performance), [settings.performance])

  const { updateAvailable, dismissUpdate } = useScreenRuntime({
    screen: display.screen, connected, lastUpdated, requestRefresh,
  })
  // usage: which page is on screen
  useEffect(() => { reportPage(activePage) }, [activePage])
  // Admin → Usage → "Reload": the server asks this dashboard to reload
  useEffect(() => {
    const onReload = () => safeReload('requested by an admin')
    window.addEventListener(RELOAD_EVENT, onReload)
    return () => window.removeEventListener(RELOAD_EVENT, onReload)
  }, [])

  const goTo = useCallback((page) => setActivePage(page), [])
  useRotation({
    enabled: display.screen && settings.rotate,
    pages: settings.rotatePages,
    liveSeconds: settings.rotateLiveSeconds,
    pageSeconds: settings.rotatePageSeconds,
    activePage,
    setActivePage: goTo,
  })
  const showReservations = activePage === 'Reservations'
  const showLocations = activePage === 'Locations'
  const showAnalytics = activePage === 'Analytics'
  const showSettings = activePage === 'Settings'
  const showFleet = activePage === 'Fleet'
  const showCalendar = activePage === 'Calendar'
  const showReports = activePage === 'Reports'
  const showAlerts = activePage === 'Alerts'
  const otherPage = showReservations || showLocations || showAnalytics || showSettings || showFleet || showCalendar || showReports || showAlerts
  // pages re-fetch when new sheet data arrives, unless turned off in Settings
  const refreshKey = settings.liveRefresh ? lastUpdated?.getTime() : 0
  // alerts: the bell shows the new urgent ones; checked every minute and on new data
  const alertsData = useAlerts(lastUpdated?.getTime())
  // pick-up location handed from the Locations page to the Reservations page
  const [reservationLocation, setReservationLocation] = useState(null)
  const navigate = (label) => {
    if (label === 'Reservations') setReservationLocation(null)
    setActivePage(label)
  }

  const stats = data?.todayStats || {}
  const backendBrandStats = data?.brandStats || {}
  const allReservations = data?.latestReservations || []

  const brandStats = useMemo(() => {
    const counts = {
      UNITED: { totalBookings: 0, todayBookings: 0, yesterdayBookings: 0 },
      MOVIS:  { totalBookings: 0, todayBookings: 0, yesterdayBookings: 0 },
      DRIVO:  { totalBookings: 0, todayBookings: 0, yesterdayBookings: 0 },
    }
    Object.entries(backendBrandStats).forEach(([brand, s]) => {
      if (!s || typeof s !== 'object') return
      const key = String(brand).toUpperCase().trim()
      if (!counts[key]) return
      counts[key] = {
        totalBookings: Number(s.totalBookings ?? 0) || 0,
        todayBookings: Number(s.todayBookings ?? 0) || 0,
        yesterdayBookings: Number(s.yesterdayBookings ?? 0) || 0,
      }
    })
    return counts
  }, [backendBrandStats])

  const todayCount = stats.totalBookings || 0

  // "vs yesterday" from real data (backend sends todayStats.yesterdayBookings)
  const yesterdayCount = stats.yesterdayBookings
  let todayTrend = 'up'
  let todayTrendValue = '+0% vs yesterday'
  if (typeof yesterdayCount === 'number') {
    if (yesterdayCount > 0) {
      const pct = Math.round(((todayCount - yesterdayCount) / yesterdayCount) * 100)
      todayTrend = pct < 0 ? 'down' : 'up'
      todayTrendValue = `${pct >= 0 ? '+' : ''}${pct}% vs yesterday`
    } else {
      todayTrendValue = `${yesterdayCount} yesterday`
    }
  }
  const totalThisMonth = data?.meta?.totalThisMonth ?? data?.meta?.totalReservations ?? 0

  // "This month" compared with the same days of last month (1st → same date)
  let monthTrend = 'up'
  let monthTrendValue = null
  const lastMonthToDate = data?.meta?.lastMonthToDate
  if (typeof lastMonthToDate === 'number' && data?.meta?.today) {
    const [y, m, d] = data.meta.today.split('-').map(Number)
    const prev = new Date(y, m - 2, 1)
    const lastDay = new Date(y, m - 1, 0).getDate()
    const label = `${prev.toLocaleDateString('en-US', { month: 'short' })} 1–${Math.min(d, lastDay)}`
    if (lastMonthToDate > 0) {
      const pct = Math.round(((totalThisMonth - lastMonthToDate) / lastMonthToDate) * 100)
      monthTrend = pct < 0 ? 'down' : 'up'
      monthTrendValue = `${pct >= 0 ? '+' : ''}${pct}% vs ${label}`
    } else {
      monthTrendValue = `0 in ${label}`
    }
  }
  const countryStats = data?.todayCountryStats || data?.countryStats || []
  const hourlyData = data?.hourlyData || []
  const activeCountries = countryStats.length

  const cleanBookings = useMemo(() => {
    return allReservations.map((r) => {
      const cleanText = (text) => {
        if (!text || typeof text !== 'string') return text
        return text
          .replace(/1h\s*-\s*3la/gi, '')
          .replace(/-\s*3la/gi, '')
          .replace(/1h\s*3la/gi, '')
          .replace(/\s+/g, ' ')
          .trim()
      }
      return { ...r, country: cleanText(r.country), location: cleanText(r.location) }
    })
  }, [allReservations])

  const topBrandEntry = Object.entries(brandStats).sort(
    (a, b) => (b[1].todayBookings || 0) - (a[1].todayBookings || 0)
  )[0]
  const topBrand = topBrandEntry ? topBrandEntry[0] : 'UNITED'
  const topBrandCount = topBrandEntry ? topBrandEntry[1].todayBookings : 0

  if (loading && !data) {
    return (
      <div className="app-container">
        <Sidebar />
        <div className="main-area">
          <SkeletonLoader />
        </div>
      </div>
    )
  }

  return (
    <div className="app-container">
      <Sidebar activeLabel={activePage} onNavigate={navigate} />
      <div className="main-area">
        <Header
          connected={connected}
          lastUpdated={lastUpdated}
          onRefresh={requestRefresh}
          alertCount={showAlerts ? 0 : alertsData.important.length}
          alertLevel={alertsData.important.some((a) => a.level === 'critical') ? 'critical' : 'warning'}
          onAlerts={() => navigate('Alerts')}
        />
        <Suspense fallback={<PageLoading />}>
        {showReservations && (
          <ReservationsPage
            refreshKey={refreshKey}
            location={reservationLocation}
            onClearLocation={() => setReservationLocation(null)}
          />
        )}
        {showAnalytics && <AnalyticsPage refreshKey={refreshKey} />}
        {showFleet && <FleetPage refreshKey={refreshKey} />}
        {showCalendar && <CalendarPage refreshKey={refreshKey} />}
        {showReports && <ReportsPage refreshKey={refreshKey} />}
        {showAlerts && <AlertsPage data={alertsData} onNavigate={navigate} />}
        {showSettings && (
          <SettingsPage
            connected={connected}
            lastUpdated={lastUpdated}
            onRefresh={requestRefresh}
            onNavigate={navigate}
          />
        )}
        {showLocations && (
          <LocationsPage
            refreshKey={refreshKey}
            onViewReservations={(loc) => {
              setReservationLocation({ key: loc.key, name: loc.name, code: loc.code })
              setActivePage('Reservations')
            }}
          />
        )}
        </Suspense>
        {/* Dashboard stays mounted (hidden) so the globe keeps its state */}
        <main className="app-main" hidden={otherPage}>
          <section className="kpi-row">
            <StatCard
              label="Reservations Today"
              value={todayCount}
              icon={<CalendarCheck size={20} />}
              color="var(--stat-blue)"
              trend={todayTrend}
              trendValue={todayTrendValue}
              sparklineColor="var(--stat-blue)"
            />
            <StatCard
              label="Reservations This Month"
              value={totalThisMonth}
              icon={<CalendarCheck size={20} />}
              color="var(--stat-green)"
              trend={monthTrend}
              trendValue={monthTrendValue}
              sparklineColor="var(--stat-green)"
            />
            <StatCard
              label="Top Brand Today"
              value={
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <BrandLogo brand={topBrand.toLowerCase()} height={34} />
                </div>
              }
              icon={<Trophy size={20} />}
              color="var(--stat-amber)"
              sub={`${topBrandCount} bookings`}
              sparklineColor={TOP_BRAND_ACCENT[topBrand] || 'var(--stat-amber)'}
            />
            <StatCard
              label="Countries Live"
              value={activeCountries}
              icon={<Globe size={20} />}
              color="var(--stat-purple)"
              sub="Across the world"
              sparklineColor="var(--stat-purple)"
            />
          </section>

          <section className="map-section">
            <div className="map-card glass-panel">
              <span className="map-card__ambient" aria-hidden="true" />
              <div className="map-card__inner">
                <Suspense fallback={null}>
                  <LiveMap
                    bookings={allReservations}
                    lite={lite}
                    active={!(showReservations || showLocations || showAnalytics || showSettings)}
                  />
                </Suspense>
              </div>
              <BrandStats stats={brandStats} />
            </div>
            <RecentBookings bookings={cleanBookings.slice(0, 30)} />
          </section>

          <section className="bottom-section">
            <CountryLeaderboard countries={countryStats} />
            <HourlyChart data={hourlyData} />
          </section>
        </main>
      </div>

      {display.screen && (
        <button className="screen-exit" onClick={() => setScreenMode(false)} title="Leave screen mode on this device">
          <MonitorOff size={15} /> Exit screen mode
        </button>
      )}

      {updateAvailable && (
        <div className="update-banner" role="status">
          A new version of the dashboard is available.
          <button onClick={() => window.location.reload()}>Reload</button>
          <button className="update-banner__later" onClick={dismissUpdate}>Later</button>
        </div>
      )}

      <div className="toast-container">
        {newBookings
          .filter((notif) => settings.popups && (settings.showCancellations || !/CANCEL/i.test(`${notif.booking?.status} ${notif.booking?.brand}`)))
          .map((notif) => (
          <NotificationToast key={notif.id} booking={notif.booking} onDismiss={() => clearNewBooking(notif.id)} />
        ))}
      </div>
    </div>
  )
}

export default App