import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Check, Globe2, Search, X } from 'lucide-react'
import { countryFlagUrl } from '../format'

// "DOMINICAN REPUBLIC" → "Dominican Republic"; codes such as "AYT/ASR" stay as-is
export function displayCountry(name) {
  const n = String(name || '').trim()
  if (!n || /[\/\d]/.test(n)) return n
  return n
    .toLowerCase()
    .split(' ')
    .map((w) => (['and', 'of', 'de', 'la'].includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
}

function RoundFlag({ country }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [country])
  if (!country || failed) {
    return <span className="cp-flag cp-flag--globe"><Globe2 size={13} /></span>
  }
  return (
    <span className="cp-flag">
      <img src={countryFlagUrl(country)} alt="" loading="lazy" onError={() => setFailed(true)} />
    </span>
  )
}

/**
 * Glass country picker with flags, search, share bars and keyboard support.
 * value: 'ALL' or the country name in upper case.
 * countries: [{ country, total }] busiest first (from /api/reservations).
 */
export function CountryPicker({ value, countries = [], onChange }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const rootRef = useRef(null)
  const searchRef = useRef(null)
  const listRef = useRef(null)
  const popRef = useRef(null)
  const [pos, setPos] = useState(null)

  const total = useMemo(() => countries.reduce((s, c) => s + (c.total || 0), 0), [countries])
  const max = useMemo(() => Math.max(1, ...countries.map((c) => c.total || 0)), [countries])

  const options = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = countries
      .filter((c) => !q || c.country.toLowerCase().includes(q) || displayCountry(c.country).toLowerCase().includes(q))
      .map((c) => ({ value: c.country.toUpperCase(), country: c.country, total: c.total || 0 }))
    return q ? list : [{ value: 'ALL', country: null, total }, ...list]
  }, [countries, query, total])

  const selected = value === 'ALL'
    ? null
    : countries.find((c) => c.country.toUpperCase() === value) || { country: value, total: null }

  // open → focus search, highlight current value
  useEffect(() => {
    if (!open) return
    setQuery('')
    const idx = value === 'ALL' ? 0 : countries.findIndex((c) => c.country.toUpperCase() === value) + 1
    setActive(Math.max(0, idx))
    requestAnimationFrame(() => searchRef.current?.focus())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // close on outside click
  useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      if (!rootRef.current?.contains(e.target) && !popRef.current?.contains(e.target)) setOpen(false)
    }
    const onEsc = (e) => { if (e.key === 'Escape') { setOpen(false); rootRef.current?.querySelector('.cp-trigger')?.focus() } }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onEsc)
    }
  }, [open])

  // The popover is portalled to <body> so no parent glass panel can clip it
  // or paint over it; it is positioned under the trigger.
  useLayoutEffect(() => {
    if (!open) { setPos(null); return }
    const place = () => {
      const r = rootRef.current?.querySelector('.cp-trigger')?.getBoundingClientRect()
      if (!r) return
      const vw = window.innerWidth
      const width = vw <= 600 ? Math.min(vw - 24, Math.max(r.width, 280)) : Math.max(340, r.width)
      const left = Math.min(Math.max(12, r.right - width), vw - width - 12)
      setPos({ top: r.bottom + 8, left, width, maxH: Math.max(220, window.innerHeight - r.bottom - 24) })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  // keep highlighted option visible
  useEffect(() => {
    if (!open) return
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  useEffect(() => { setActive(0) }, [query])

  const choose = (opt) => {
    if (!opt) return
    onChange(opt.value)
    setOpen(false)
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(options.length - 1, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); choose(options[active]) }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false) }
  }

  return (
    <div className={`cp ${open ? 'is-open' : ''}`} ref={rootRef}>
      <button
        type="button"
        className="cp-trigger"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) { e.preventDefault(); setOpen(true) } }}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <RoundFlag country={selected?.country} />
        <span className="cp-trigger__text">
          <span className="cp-trigger__label">Country</span>
          <span className="cp-trigger__value">{selected ? displayCountry(selected.country) : 'All countries'}</span>
        </span>
        <span className="cp-count">{(selected ? selected.total : total)?.toLocaleString?.() ?? '—'}</span>
        <ChevronDown size={16} className="cp-trigger__chev" />
      </button>

      {open && pos && createPortal(
        <div
          className="cp-pop"
          ref={popRef}
          role="dialog"
          aria-label="Choose a country"
          style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxH }}
        >
          <label className="cp-search">
            <Search size={15} />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={`Search ${countries.length} countries…`}
              aria-label="Search countries"
              aria-controls="cp-list"
              aria-activedescendant={`cp-opt-${active}`}
            />
            {query && (
              <button type="button" className="cp-search__clear" onClick={() => setQuery('')} aria-label="Clear search"><X size={13} /></button>
            )}
          </label>

          <ul className="cp-list glass-scroll" id="cp-list" role="listbox" ref={listRef}>
            {options.map((opt, i) => {
              const isSelected = opt.value === value
              const isAll = opt.value === 'ALL'
              return (
                <li
                  key={opt.value}
                  id={`cp-opt-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={isSelected}
                  className={`cp-opt ${i === active ? 'is-active' : ''} ${isSelected ? 'is-selected' : ''} ${isAll ? 'cp-opt--all' : ''}`}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(opt)}
                >
                  <RoundFlag country={opt.country} />
                  <span className="cp-opt__body">
                    <span className="cp-opt__name">{isAll ? 'All countries' : displayCountry(opt.country)}</span>
                    {!isAll && (
                      <span className="cp-opt__bar" aria-hidden="true">
                        <span style={{ width: `${Math.max(2, (opt.total / max) * 100)}%` }} />
                      </span>
                    )}
                  </span>
                  <span className="cp-opt__count">{opt.total.toLocaleString()}</span>
                  <span className="cp-opt__check">{isSelected && <Check size={14} />}</span>
                </li>
              )
            })}
            {options.length === 0 && <li className="cp-empty">No country matches “{query}”</li>}
          </ul>

          <div className="cp-foot">
            <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
            <span><kbd>Enter</kbd> select</span>
            <span><kbd>Esc</kbd> close</span>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
