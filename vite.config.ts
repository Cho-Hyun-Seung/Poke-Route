import { resolve } from 'node:path';
import { loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  const env = { ...process.env, ...loadEnv(mode, process.cwd(), 'VITE_') };
  const pack = env.VITE_PACK === 'placeholder' ? 'placeholder' : 'kanto';
  const apiTarget = env.VITE_API_PROXY;
  return {
    // 활성 팩만 정적 import되도록 별칭으로 고른다(M4)
    resolve: { alias: { '@pack': resolve(import.meta.dirname, 'packs', pack) } },
    define: { __PACK_ID__: JSON.stringify(pack) },
    server: {
      host: true,
      proxy: apiTarget ? { '/api': { target: apiTarget, changeOrigin: true } } : undefined,
    },
    build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
    plugins: [
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icons/*.png', 'fonts/*.woff2'],
        workbox: {
          globPatterns: ['**/*.{js,css,html,png,json,woff2}'],
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          navigateFallbackDenylist: [/^\/api\//, /^\/docs\//],
        },
        manifest: {
          name: 'Poke Route',
          short_name: 'Poke Route',
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#1b1b1f',
          theme_color: '#1b1b1f',
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          ],
        },
      }),
    ],
    test: { include: ['tests/**/*.test.ts'] },
  };
});
