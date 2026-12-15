import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // prompt: la nuova versione si attiva quando il cliente tocca "Aggiorna" (src/components/UpdateBanner.tsx)
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png', 'push-sw.js'],
      manifest: {
        name: 'OldSchool Gym Pineto',
        short_name: 'OldSchool',
        description: 'La app della palestra OldSchool Gym di Pineto: prenota, allenati, migliora.',
        lang: 'it',
        start_url: '/app',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#08090B',
        theme_color: '#08090B',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        importScripts: ['/push-sw.js'],
        globPatterns: ['**/*.{js,css,html,webp,png,svg,woff2}'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname.endsWith('supabase.co') && url.pathname.startsWith('/storage/v1/object/public'),
            handler: 'CacheFirst',
            options: { cacheName: 'public-media', expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 } },
          },
        ],
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          // solo supabase a parte: forzare grafici e scanner in chunk fissi
          // li faceva precaricare su ogni pagina (anche la home pubblica)
          if (id.includes('@supabase')) return 'supabase'
        },
      },
    },
  },
})
