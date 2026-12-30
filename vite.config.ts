import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

/** What a deployed copy cannot work without. The values live in .env or in Vercel, never in the code. */
const REQUIRED = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_VAPID_PUBLIC_KEY']

/** Stops a build with a missing setting. Without this the app would build, go live, and quietly stop syncing. */
const requireSettings = (): Plugin => ({
  name: 'require-settings',
  apply: 'build',
  config(_, { mode }) {
    const env = loadEnv(mode, process.cwd(), 'VITE_')
    if (env.VITE_DISABLE_SYNC) return
    const missing = REQUIRED.filter((name) => !env[name]?.trim() || env[name].includes('YOUR-'))
    if (missing.length > 0) {
      throw new Error(`Missing settings: ${missing.join(', ')}. Add them to .env (see .env.example) or to Vercel > Settings > Environment Variables.`)
    }
  },
})

export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  plugins: [
    requireSettings(),
    react(),
    tailwindcss(),
    VitePWA({
      // A new version takes over at once and the page reloads, so a phone never mixes an old page with new files
      // (which gave a blank screen right after a release).
      registerType: 'autoUpdate',
      includeAssets: ['icons/favicon-64.png', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Endpoint Clients Construction',
        short_name: 'EndPoint',
        description: 'Track every payment on your house build.',
        lang: 'en',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#F5F5F5',
        background_color: '#F5F5F5',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Add payment', short_name: 'Add', url: '/add', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Add miscellaneous cost', short_name: 'Misc', url: '/add?misc=1', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,woff}'],
        // Office previews are optional and loaded only when a document is opened. The Excel worker is several MB,
        // so keeping it out of the PWA precache preserves a small, fast install while it remains available online.
        globIgnores: [
          '**/OfficePreview-*.*',
          '**/xlsx-worker-*.js',
          '**/docx-import-worker-*.js',
          '**/native-parser-worker-*.js',
          '**/workbook-runtime-*.js',
          '**/loader-*.js',
          '**/payload-*.js',
          '**/cousine-data-*.js',
          '**/arimo-data-*.js',
          '**/tinos-data-*.js',
          '**/carlito-data-*.js',
          '**/intos*-data-*.js',
        ],
        navigateFallback: '/index.html',
        // Invite preview URLs are Vercel functions. Let them reach the network so link crawlers receive Open Graph HTML;
        // the app also has an /api/invite fallback route for phones still running an older service worker.
        navigateFallbackDenylist: [/^\/api\//],
        importScripts: ['/push-sw.js'],
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
      },
      devOptions: { enabled: false },
    }),
  ],
})
