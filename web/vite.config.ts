import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { brand } from './src/brand';

const api = process.env.API_URL ?? 'http://localhost:8787';
// Pregled bez poslužitelja (npm run build:demo): relativne putanje, bez service workera.
const demo = process.env.VITE_DEMO === '1';

export default defineConfig({
  base: demo ? './' : '/',
  build: { outDir: demo ? 'dist-demo' : 'dist' },
  plugins: [
    react(),
    !demo && VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: `${brand.name} ${brand.byline}`,
        short_name: brand.name,
        description: brand.tagline,
        lang: 'hr',
        theme_color: brand.colors.head,
        background_color: brand.colors.white,
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-maskable.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,woff2}'],
        globIgnores: ['reader/**'], // čitač teksta (5 MB) učitava se tek kad zatreba
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api/, /^\/tiles/],
        runtimeCaching: [
          // podloga i katastarske pločice ostaju u predmemoriji za slab signal na terenu
          { urlPattern: /^https:\/\/tile\.openstreetmap\.org\//, handler: 'CacheFirst', options: { cacheName: 'osm', expiration: { maxEntries: 2000, maxAgeSeconds: 7 * 24 * 3600 } } },
          { urlPattern: /\/tiles\//, handler: 'StaleWhileRevalidate', options: { cacheName: 'cestice', expiration: { maxEntries: 3000, maxAgeSeconds: 24 * 3600 } } },
        ],
      },
    }),
  ],
  server: { port: 5173, host: true, proxy: { '/api': api, '/tiles': api } },
});
