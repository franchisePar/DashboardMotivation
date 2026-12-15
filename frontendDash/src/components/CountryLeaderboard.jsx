import { Globe2 } from 'lucide-react'
import { countryFlagUrl, formatNumber } from '../format'

export function CountryLeaderboard({ countries, todayCountries }) {
  const displayCountries = todayCountries?.length > 0
    ? todayCountries
    : countries || []

  const visibleCountries = displayCountries.slice(0, 15)
  const remaining = displayCountries.length - visibleCountries.length

  return (
    <div className="countries-card glass-panel glass-panel--interactive">
      <div className="countries-card__header">
        <div className="glass-title">
          <span className="glass-title__icon"><Globe2 size={15} /></span>
          Top Countries Live
        </div>
        <span className="countries-card__meta">{displayCountries.length} active</span>
      </div>

      <div className="countries-card__pills glass-scroll">
        {visibleCountries.map((country, idx) => {
          const flagUrl = countryFlagUrl(country.country)
          return (
            <div
              key={country.country}
              className={`country-pill glass-chip ${idx === 0 ? 'country-pill--leader' : ''}`}
            >
              <span className="country-pill__flag-wrap">
                <img
                  src={flagUrl}
                  className="country-pill__flag"
                  alt={country.country}
                  onError={(e) => { e.target.style.display = 'none' }}
                />
              </span>
              <span className="country-pill__name">{country.country}</span>
              <span className="country-pill__count">{formatNumber(country.bookings)}</span>
              <span className="country-pill__trend" aria-hidden="true">▲</span>
            </div>
          )
        })}
        {remaining > 0 && (
          <div className="country-pill country-pill--more glass-chip">
            +{remaining}
          </div>
        )}
        {displayCountries.length === 0 && (
          <div className="countries-card__empty">No country activity yet today</div>
        )}
      </div>
    </div>
  )
}
