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
      host: 'localhost',
      fs: {
        allow: [import.meta.dirname],
        // Vite replaces its default deny list when this option is set.
        deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', '**/.secrets/**'],
      },
      proxy: apiTarget ? {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          // 휴대폰용으로 서버를 열어도 개발 계정 API는 로컬 연결만 전달한다.
          bypass(req) {
            if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) return false;
          },
        },
      } : undefined,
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
