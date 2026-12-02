import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  build: {
    // The map library is large and changes rarely: give it its own file so it caches separately.
    chunkSizeWarningLimit: 1100,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('maplibre-gl')) return 'maplibre';
          return undefined;
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['pwa-192.png', 'pwa-512.png', 'apple-touch-icon.png', 'pwa-icon.svg'],
      manifest: {
        name: 'Sea Scroll',
        short_name: 'Sea Scroll',
        description: 'Slow letters on the wind and the waves.',
        theme_color: '#3b3128',
        background_color: '#f7f0e1',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,png,svg,json}'],
        // Any page address (/sky, /write, ...) opens the app shell when offline.
        navigateFallback: '/index.html',
        // Map tiles and API calls always go to the network.
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
});
