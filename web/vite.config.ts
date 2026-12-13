import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { brand } from './src/brand';

const api = process.env.API_URL ?? 'http://localhost:8787';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: brand.name,
        short_name: brand.name,
        description: brand.tagline,
        lang: 'hr',
        theme_color: brand.colors.ink,
        background_color: brand.colors.ink,
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-maskable.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
      },
      workbox: {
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
