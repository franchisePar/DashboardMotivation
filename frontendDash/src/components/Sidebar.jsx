import { useState, useEffect } from 'react'
import {
  Zap, Calendar, MapPin, Car, FileText, ClipboardList,
  BarChart3, Bell, Users, Settings, Sun, Moon,
} from 'lucide-react'
import { getSettings, saveSettings, resolveTheme, applyAppearance, SETTINGS_EVENT } from '../settings'

// `activeLabel` / `onNavigate` are optional: when App passes them the sidebar
// drives page switching; otherwise it keeps its own highlight state as before.
export function Sidebar({ activeLabel: controlledLabel, onNavigate } = {}) {
  const [localLabel, setLocalLabel] = useState('Live Dashboard')
  const activeLabel = controlledLabel ?? localLabel
  const setActiveLabel = (label) => {
    setLocalLabel(label)
    onNavigate?.(label)
  }
  // Theme comes from Settings (light / dark / follow the system)
  const [theme, setTheme] = useState(() => resolveTheme(getSettings().theme))

  useEffect(() => {
    const sync = () => {
      const s = getSettings()
      applyAppearance(s)
      setTheme(resolveTheme(s.theme))
    }
    sync()
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    window.addEventListener(SETTINGS_EVENT, sync)
    window.addEventListener('storage', sync)
    mq?.addEventListener?.('change', sync)
    return () => {
      window.removeEventListener(SETTINGS_EVENT, sync)
      window.removeEventListener('storage', sync)
      mq?.removeEventListener?.('change', sync)
    }
  }, [])

  const toggleTheme = () => saveSettings({ ...getSettings(), theme: theme === 'light' ? 'dark' : 'light' })

  const navItems = [
    { icon: Zap, label: 'Live Dashboard', brand: 'united' },
    { icon: ClipboardList, label: 'Reservations', brand: 'united' },
    { icon: Calendar, label: 'Calendar', brand: 'united' },
    { icon: MapPin, label: 'Locations', brand: 'movis' },
    { icon: Car, label: 'Fleet', brand: 'movis' },
    { icon: FileText, label: 'Reports', brand: 'drivo' },
    { icon: BarChart3, label: 'Analytics', brand: 'drivo' },
    { icon: Bell, label: 'Alerts', brand: 'united' },
    { icon: Users, label: 'Users', brand: 'movis' },
    { icon: Settings, label: 'Settings', brand: 'drivo' },
  ]

  const getBrandColor = (brand, isActive) => {
    if (!isActive) return 'var(--text-secondary)'
    if (brand === 'movis') return 'var(--brand-movis)'
    if (brand === 'drivo') return 'var(--brand-drivo-ink)'
    return 'var(--brand-united)'
  }

  return (
    <aside className="sidebar glass-panel">
      {/* Navigation */}
      <nav className="sidebar__nav" aria-label="Main navigation">
        {navItems.map((item) => {
          const isActive = activeLabel === item.label
          const Icon = item.icon
          const brandColor = getBrandColor(item.brand, isActive)

          return (
            <button
              key={item.label}
              className={`sidebar__item ${isActive ? 'sidebar__item--active' : ''}`}
              data-brand={item.brand}
              onClick={() => setActiveLabel(item.label)}
              title={item.label}
              aria-current={isActive ? 'page' : undefined}
            >
              <span
                className="sidebar__item-icon"
                style={{ color: brandColor }}
              >
                <Icon size={20} strokeWidth={isActive ? 2.2 : 1.8} />
              </span>
              <span className="sidebar__item-label">{item.label}</span>

              {/* Active indicator pill */}
              {isActive && <span className="sidebar__item-indicator" style={{ background: brandColor }} />}
            </button>
          )
        })}
      </nav>

      {/* Theme Toggle - Always visible at bottom */}
      <div className="sidebar__footer">
        <button className="sidebar__theme-btn" onClick={toggleTheme} title="Toggle theme">
          <span className="sidebar__theme-icon" key={theme}>
            {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
          </span>
          <span className="sidebar__theme-label">
            {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
          </span>
        </button>
      </div>
    </aside>
  )
}
