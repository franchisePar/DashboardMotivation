import React, { useEffect, useMemo, useRef, useState } from 'react'
import Globe from 'react-globe.gl'
import * as THREE from 'three'
import { getSettings } from '../settings'


const COUNTRY_COORDS = {
  ALBANIA: { lat: 41.1533, lng: 20.1683 },
  'ANTIGUA AND BARBUDA': { lat: 17.0608, lng: -61.7964 },
  AZORES: { lat: 37.7412, lng: -25.6756 },
  BOSNIA: { lat: 43.9159, lng: 17.6791 },
  BULGARIA: { lat: 42.7339, lng: 25.4858 },
  CORFU: { lat: 39.6243, lng: 19.9217 },
  CROATIA: { lat: 45.1, lng: 15.2 },
  CYPRES: { lat: 35.1264, lng: 33.4299 },
  CYPRUS: { lat: 35.1264, lng: 33.4299 },
  DOMINICAN: { lat: 18.7357, lng: -70.1627 },
  'DOMINICAN REPUBLIC': { lat: 18.7357, lng: -70.1627 },
  FLORIDA: { lat: 27.6648, lng: -81.5158 },
  GERMANY: { lat: 51.1657, lng: 10.4515 },
  GREECE: { lat: 39.0742, lng: 21.8243 },
  ITALY: { lat: 41.8719, lng: 12.5674 },
  JAMAICA: { lat: 18.1096, lng: -77.2975 },
  MALTA: { lat: 35.9375, lng: 14.3754 },
  MAURITIUS: { lat: -20.3484, lng: 57.5522 },
  MIAMI: { lat: 25.7617, lng: -80.1918 },
  MONTENEGRO: { lat: 42.7087, lng: 19.3744 },
  MOROCCO: { lat: 31.7917, lng: -7.0926 },
  POLAND: { lat: 51.9194, lng: 19.1451 },
  PORTUGAL: { lat: 39.3999, lng: -8.2245 },
  SERBIA: { lat: 44.0165, lng: 21.0059 },
  'SINT MAARTEN': { lat: 18.0425, lng: -63.0548 },
  'TURCS AND CAICOS': { lat: 21.694, lng: -71.7979 },
  'TURKS AND CAICOS': { lat: 21.694, lng: -71.7979 },
  TURKEY: { lat: 38.9637, lng: 35.2433 },
  USA: { lat: 37.0902, lng: -95.7129 },
  'UNITED STATES': { lat: 37.0902, lng: -95.7129 },
  FRANCE: { lat: 46.2276, lng: 2.2137 },
  UK: { lat: 55.3781, lng: -3.436 },
  SPAIN: { lat: 40.4637, lng: -3.7492 },
  NETHERLANDS: { lat: 52.1326, lng: 5.2913 },
  BELGIUM: { lat: 50.5039, lng: 4.4699 },
  SWITZERLAND: { lat: 46.8182, lng: 8.2275 },
  AUSTRIA: { lat: 47.5162, lng: 14.5501 },
  TUNISIA: { lat: 33.8869, lng: 9.5375 },
  ALGERIA: { lat: 28.0339, lng: 1.6596 },
  EGYPT: { lat: 26.8206, lng: 30.8025 },
  UAE: { lat: 23.4241, lng: 53.8478 },
}

const ALL_PARTNER_COUNTRIES = [
  { name: 'ALBANIA', lat: 41.1533, lng: 20.1683, brand: 'MOVIS' },
  { name: 'ANTIGUA AND BARBUDA', lat: 17.0608, lng: -61.7964, brand: 'UNITED' },
  { name: 'AZORES', lat: 37.7412, lng: -25.6756, brand: 'UNITED' },
  { name: 'BOSNIA', lat: 43.9159, lng: 17.6791, brand: 'MOVIS' },
  { name: 'BULGARIA', lat: 42.7339, lng: 25.4858, brand: 'MOVIS' },
  { name: 'CORFU', lat: 39.6243, lng: 19.9217, brand: 'UNITED' },
  { name: 'CROATIA', lat: 45.1, lng: 15.2, brand: 'UNITED' },
  { name: 'CYPRUS', lat: 35.1264, lng: 33.4299, brand: 'UNITED' },
  { name: 'DOMINICAN REPUBLIC', lat: 18.7357, lng: -70.1627, brand: 'UNITED' },
  { name: 'FLORIDA', lat: 27.6648, lng: -81.5158, brand: 'UNITED' },
  { name: 'GERMANY', lat: 51.1657, lng: 10.4515, brand: 'UNITED' },
  { name: 'GREECE', lat: 39.0742, lng: 21.8243, brand: 'UNITED' },
  { name: 'ITALY', lat: 41.8719, lng: 12.5674, brand: 'UNITED' },
  { name: 'JAMAICA', lat: 18.1096, lng: -77.2975, brand: 'UNITED' },
  { name: 'MALTA', lat: 35.9375, lng: 14.3754, brand: 'DRIVO' },
  { name: 'MAURITIUS', lat: -20.3484, lng: 57.5522, brand: 'DRIVO' },
  { name: 'MIAMI', lat: 25.7617, lng: -80.1918, brand: 'UNITED' },
  { name: 'MONTENEGRO', lat: 42.7087, lng: 19.3744, brand: 'MOVIS' },
  { name: 'MOROCCO', lat: 31.7917, lng: -7.0926, brand: 'UNITED' },
  { name: 'POLAND', lat: 51.9194, lng: 19.1451, brand: 'UNITED' },
  { name: 'PORTUGAL', lat: 39.3999, lng: -8.2245, brand: 'UNITED' },
  { name: 'SERBIA', lat: 44.0165, lng: 21.0059, brand: 'MOVIS' },
  { name: 'SINT MAARTEN', lat: 18.0425, lng: -63.0548, brand: 'UNITED' },
  { name: 'TURKS AND CAICOS', lat: 21.694, lng: -71.7979, brand: 'UNITED' },
  { name: 'TURKEY', lat: 38.9637, lng: 35.2433, brand: 'UNITED' },
]

const BRAND_COLORS = {
  UNITED: 'rgba(0, 22, 223, 0.96)',
  MOVIS: '#F97316',
  DRIVO: '#bef724',
}

const HUB = { lat: 40.4168, lng: -3.7038 }

function normalizeCountry(name) {
  return name ? name.toString().toUpperCase().trim() : null
}

export function LiveMap({ bookings = [], theme, lite = false, active = true }) {
  const globeRef = useRef(null)
  const containerRef = useRef(null)
  const [globeSize, setGlobeSize] = useState({ width: 900, height: 480 })
  const [currentTheme, setCurrentTheme] = useState(theme || 'dark')
  const [selectedBrand, setSelectedBrand] = useState(() => getSettings().defaultBrand || 'ALL')
  const cameraInitializedRef = useRef(false)
  const [globeReady, setGlobeReady] = useState(false)
  // read once: the WebGL renderer is created when the globe mounts
  const [rendererConfig] = useState(() => (lite ? { antialias: false, powerPreference: 'low-power' } : {}))

  useEffect(() => {
    if (theme) {
      setCurrentTheme(theme)
      return
    }

    const root = document.documentElement

    const detect = () => {
      setCurrentTheme(
        root.classList.contains('dark') ||
        root.dataset.theme === 'dark'
          ? 'dark'
          : 'light'
      )
    }

    detect()

    const observer = new MutationObserver(detect)
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    })

    return () => observer.disconnect()
  }, [theme])

  // Keep the 3D Earth centered inside the dashboard card at every screen size.
  // The previous version used an implicit 600x600 canvas, which made the sphere
  // sit low/left inside a wide dashboard panel.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const updateSize = () => {
      const rect = container.getBoundingClientRect()
      setGlobeSize({
        // Phones: use the real width so the Earth stays horizontally centred.
        // Tablet/desktop keep the original 800px minimum.
        width: rect.width < 600
          ? Math.max(280, Math.floor(rect.width))
          : Math.max(800, Math.floor(rect.width)),
        height: Math.max(480, Math.floor(rect.height)),
      })
    }

    updateSize()

    const observer = new ResizeObserver(updateSize)
    observer.observe(container)

    return () => observer.disconnect()
  }, [])

  // Circular star field around the Earth.
  // The alpha texture makes each Three.js point a real round star instead
  // of the square sprite produced by the default PointsMaterial.
  useEffect(() => {
    const globe = globeRef.current
    if (!globe) return

    const scene = globe.scene()
    if (!scene || lite) return

    const starCount = 750
    const positions = new Float32Array(starCount * 3)

    for (let i = 0; i < starCount; i += 1) {
      const radius = 155 + Math.random() * 105
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)

      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta)
      positions[i * 3 + 1] = radius * Math.cos(phi)
      positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta)
    }

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(positions, 3)
    )

    // Small circular alpha mask for round stars.
    const starCanvas = document.createElement('canvas')
    starCanvas.width = 64
    starCanvas.height = 64

    const ctx = starCanvas.getContext('2d')
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 30)
    gradient.addColorStop(0, 'rgba(255,255,255,1)')
    gradient.addColorStop(0.35, 'rgba(255,255,255,0.95)')
    gradient.addColorStop(0.72, 'rgba(255,255,255,0.35)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')

    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.arc(32, 32, 30, 0, Math.PI * 2)
    ctx.fill()

    const starTexture = new THREE.CanvasTexture(starCanvas)
    starTexture.needsUpdate = true

    const material = new THREE.PointsMaterial({
      color: 0xFFFFFF,
      size: 1.55,
      sizeAttenuation: true,
      transparent: true,
      opacity: currentTheme === 'dark' ? 0.82 : 0.10,
      map: starTexture,
      alphaTest: 0.02,
      depthWrite: false,
      depthTest: true,
    })

    const stars = new THREE.Points(geometry, material)
    stars.name = 'live-map-stars'
    scene.add(stars)

    return () => {
      scene.remove(stars)
      geometry.dispose()
      material.dispose()
      starTexture.dispose()
    }
  }, [currentTheme, lite])

  // Lite: render at pixel ratio 1 and rotate slower; stop rendering
  // entirely while the dashboard is hidden behind another page.
  useEffect(() => {
    const globe = globeRef.current
    if (!globe) return
    try {
      globe.renderer().setPixelRatio(lite ? 1 : Math.min(2, window.devicePixelRatio || 1))
      const controls = globe.controls()
      controls.autoRotateSpeed = lite ? 0.22 : 0.38
      controls.enableDamping = !lite
    } catch { /* globe not ready yet */ }
  }, [lite, globeReady])

  useEffect(() => {
    const globe = globeRef.current
    if (!globe) return
    if (active) globe.resumeAnimation?.()
    else globe.pauseAnimation?.()
  }, [active, globeReady])

  // Configure the camera ONLY when the globe is created.
  // IMPORTANT: do not depend on globeSize here. The sidebar can resize the map,
  // and changing the size must never reset a user's current Earth position.
  const handleGlobeReady = () => {
    const globe = globeRef.current
    if (!globe || cameraInitializedRef.current) return

    const controls = globe.controls()
    controls.autoRotate = true
    controls.autoRotateSpeed = 0.38
    controls.enableZoom = true
    controls.enablePan = false
    controls.minDistance = 230
    controls.maxDistance = 720
    controls.enableDamping = true
    controls.dampingFactor = 0.08

    // Initial view: Morocco / Europe centered in the map card.
    // This runs once only — refresh/remount starts here again, but sidebar
    // hover/resizing will NOT move the Earth back to this position.
    globe.pointOfView(
      {
        lat: HUB.lat,
        lng: HUB.lng,
        altitude: 1.90,
      },
      0
    )

    cameraInitializedRef.current = true
    setGlobeReady(true)
  }

  const countries = useMemo(() => {
    return ALL_PARTNER_COUNTRIES.map(country => {
      let count = 0
      let brand = country.brand

      bookings.forEach(booking => {
        const bookingCountry = normalizeCountry(
          booking.country || booking.location
        )

        if (bookingCountry === normalizeCountry(country.name)) {
          count += 1
          const bookingBrand = (
            booking.brand || 'UNITED'
          ).toUpperCase()

          if (BRAND_COLORS[bookingBrand]) {
            brand = bookingBrand
          }
        }
      })

      return {
        ...country,
        count,
        brand,
        hasBookings: count > 0,
      }
    })
  }, [bookings])

  const visibleCountries = useMemo(() => {
    if (selectedBrand === 'ALL') return countries
    return countries.filter(c => c.brand === selectedBrand)
  }, [countries, selectedBrand])

  // The Morocco hub must show Morocco's reservation count,
  // NOT bookings.length (which is the total across every country).
  const moroccoReservationCount = useMemo(() => {
    return bookings.filter(booking => {
      const country = normalizeCountry(booking.country || booking.location)
      return country === 'SPAIN'
    }).length
  }, [bookings])

  const points = useMemo(() => {
    return [
      {
        lat: HUB.lat,
        lng: HUB.lng,
        name: 'MOROCCO HUB',
        count: moroccoReservationCount,
        brand: 'UNITED',
        isHub: true,
      },
      ...visibleCountries.map(c => ({
        lat: c.lat,
        lng: c.lng,
        name: c.name,
        count: c.count,
        brand: c.brand,
        isHub: false,
      })),
    ]
  }, [visibleCountries, moroccoReservationCount])

  const arcs = useMemo(() => {
    return visibleCountries.map(c => ({
      startLat: HUB.lat,
      startLng: HUB.lng,
      endLat: c.lat,
      endLng: c.lng,
      name: c.name,
      brand: c.brand,
      count: c.count,
    }))
  }, [visibleCountries])

  const rings = useMemo(() => {
    return visibleCountries
      .filter(c => c.hasBookings)
      .map(c => ({
        lat: c.lat,
        lng: c.lng,
        brand: c.brand,
      }))
  }, [visibleCountries])

  const isDark = currentTheme === 'dark'

  // Served from /public/globe (resized copies of the three-globe images):
  // 1k without relief on lite devices, 2k with relief otherwise.
  const res = lite ? '1k' : '2k'
  const globeImage = `/globe/earth-${isDark ? 'night' : 'day'}-${res}.jpg`
  const bumpImage = lite ? null : '/globe/earth-topology-2k.jpg'

  const atmosphereColor = isDark ? 'rgba(0, 22, 223, 0.96)' : 'rgba(141, 183, 232, 0.96)'

  return (
    <div
      ref={containerRef}
      className={`live-map-3d ${isDark ? 'live-map-3d-dark' : 'live-map-3d-light'}`}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: lite ? 560 : 800,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 'inherit',
        overflow: 'hidden',
        // Transparent: the glass card + ambient light show through the canvas
        background: 'transparent',
      }}
    >
      <Globe
        ref={globeRef}
        width={globeSize.width}
        height={globeSize.height}
        backgroundColor="rgba(0, 0, 0, 0)"
        onGlobeReady={handleGlobeReady}
        globeImageUrl={globeImage}
        bumpImageUrl={bumpImage}
        rendererConfig={rendererConfig}
        bumpScale={isDark ? 0.22 : 0.08}
        showAtmosphere={true}
        atmosphereColor={atmosphereColor}
        atmosphereAltitude={isDark ? 0.18 : 0.10}

        // Reservation arcs
        arcsData={arcs}
        arcStartLat={d => d.startLat}
        arcStartLng={d => d.startLng}
        arcEndLat={d => d.endLat}
        arcEndLng={d => d.endLng}
        arcColor={d => {
          const color = BRAND_COLORS[d.brand]
          return color || '#3B82F6'
        }}
        arcAltitudeAutoScale={0.35}
        arcStroke={d => d.count > 0 ? 0.65 : 0.25}
        arcDashLength={0.45}
        arcDashGap={0.55}
        arcDashAnimateTime={d => lite ? 0 : (d.count > 0 ? 2200 : 5000)}
        arcsTransitionDuration={700}

        // Country markers
        pointsData={points}
        pointLat={d => d.lat}
        pointLng={d => d.lng}
        pointAltitude={d => d.isHub ? 0.035 : 0.018}
        pointRadius={d => {
          if (d.isHub) return 0.55
          return d.count > 0
            ? Math.min(0.42, 0.14 + Math.sqrt(d.count) * 0.045)
            : 0.10
        }}
        pointColor={d => {
          if (d.isHub) return '#0f27a2'
          return BRAND_COLORS[d.brand] || '#64748B'
        }}
        pointResolution={lite ? 6 : 10}
        pointsMerge={false}

        // Pulsing reservation rings
        ringsData={lite ? [] : rings}
        ringLat={d => d.lat}
        ringLng={d => d.lng}
        ringColor={d => BRAND_COLORS[d.brand] || '#3B82F6'}
        ringMaxRadius={d => 1.8}
        ringPropagationSpeed={d => 0.7}
        ringRepeatPeriod={d => 1800}

        // Hover labels
        labelsData={points.filter(d => d.count > 0)}
        labelLat={d => d.lat}
        labelLng={d => d.lng}
        labelText={d =>
          `${d.name === 'SPAIN HUB' ? 'SPAIN' : d.name} · ${d.count} reservation${d.count === 1 ? '' : 's'}`
        }
        labelSize={d => d.isHub ? 1.15 : 0.75}
        labelDotRadius={d => d.isHub ? 0.35 : 0.20}
        labelColor={d =>
          d.isHub
            ? '#FFFFFF'
            : (BRAND_COLORS[d.brand] || '#CBD5E1')
        }
        labelResolution={lite ? 1 : 2}
        labelAltitude={0.045}

        // Tooltips
        pointLabel={d => `
          <div style="
            padding:10px 14px;
            border-radius:12px;
            background:${isDark ? 'rgba(16,26,44,.62)' : 'rgba(255,255,255,.72)'};
            -webkit-backdrop-filter:blur(16px) saturate(150%);
            backdrop-filter:blur(16px) saturate(150%);
            color:${isDark ? '#F1F5F9' : '#0F172A'};
            border:1px solid ${isDark ? 'rgba(255,255,255,.12)' : 'rgba(255,255,255,.85)'};
            font:12px Inter,system-ui,sans-serif;
            line-height:1.5;
            box-shadow:0 14px 34px rgba(0,0,0,.28), inset 0 1px 0 ${isDark ? 'rgba(255,255,255,.12)' : 'rgba(255,255,255,.9)'};
          ">
            <strong>${d.name}</strong><br/>
            ${d.count} reservation${d.count === 1 ? '' : 's'}
            ${!d.isHub ? `<br/><span style="opacity:.65">${d.brand}</span>` : ''}
          </div>
        `}

        onPointClick={d => {
          if (globeRef.current) {
            globeRef.current.pointOfView(
              { lat: d.lat, lng: d.lng, altitude: 1.65 },
              900
            )
          }
        }}
      />

      {/* Ambient light behind the Earth */}
      <div className="globe-ambient" aria-hidden="true" />

      {/* Header */}
      <div className="globe-overlay globe-overlay--title">
        <div className="glass-title">LIVE RESERVATIONS</div>
        <div className="globe-overlay__sub">
          <span className="live-dot" />
          3D GLOBAL VIEW
        </div>
      </div>

      {/* Brand filter */}
      <div className="globe-filter" role="group" aria-label="Filter by brand">
        {['ALL', 'UNITED', 'MOVIS', 'DRIVO'].map(brand => (
          <button
            key={brand}
            onClick={() => setSelectedBrand(brand)}
            className={`globe-filter__btn ${selectedBrand === brand ? 'is-active' : ''}`}
            data-brand={brand}
            aria-pressed={selectedBrand === brand}
          >
            {brand !== 'ALL' && <span className="globe-filter__dot" />}
            {brand}
          </button>
        ))}
      </div>

      {/* 3D badge */}
      <div className="globe-badge">
        <span className="live-dot" />
        3D EARTH
      </div>

      <style>{`
        .live-map-3d > div:first-child {
          position: absolute !important;
          inset: 0 !important;
        }

        .live-map-3d canvas {
          display: block;
          width: 100% !important;
          height: 100% !important;
        }

        /* Match the dashboard reference: the Earth sits slightly lower
           and large enough to be cropped naturally by the map card. */
        .live-map-3d-dark .scene-container {
          filter: saturate(.88) contrast(1.04);
        }

        .live-map-3d-light .scene-container {
          filter: saturate(.75) brightness(1.04);
        }

      `}</style>
    </div>
  )
}

export default LiveMap
