import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

// Every build gets an id. It is compiled into the app and also written to
// /version.json, which open dashboards poll: when the id there changes a
// new version was deployed, so wall screens reload themselves.
const BUILD_ID = (process.env.RENDER_GIT_COMMIT || process.env.VERCEL_GIT_COMMIT_SHA || process.env.COMMIT_REF || '').slice(0, 12) || Date.now().toString(36)

function versionFile() {
  return {
    name: 'version-file',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ build: BUILD_ID, builtAt: new Date().toISOString() }),
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), versionFile()],
  // two pages: the public dashboard (/) and the admin side (/admin/)
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        admin: resolve(__dirname, 'admin/index.html'),
      },
    },
  },
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        ws: true,
        // Fix: Don't let Vite's proxy intercept the WS handshake incorrectly
        rewrite: (path) => path,
        configure: (proxy, _options) => {
          proxy.on('error', (err, _req, _res) => {
            // Swallow harmless WS abort errors during HMR reloads
            if (['ECONNABORTED', 'ECONNRESET', 'EPIPE'].includes(err.code)) return
            console.warn('Proxy error:', err.message)
          })
        },
      },
    },
  },
  optimizeDeps: {
    include: [
      'maplibre-gl',
      '@deck.gl/mapbox',
      '@deck.gl/layers',
      '@deck.gl/core',
    ],
    esbuildOptions: { target: 'es2020' },
  },
})