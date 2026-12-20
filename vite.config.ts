import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * The asset showcase (showcase.html) is a private render harness. The PWA plugin injects
 * the manifest + service-worker registration into every HTML entry it processes, so strip
 * those tags from showcase.html after the PWA plugin has run. This keeps the showcase out
 * of the installed app and lets a service worker from the main game stay out of its way.
 */
function showcaseWithoutPwa(): Plugin {
  return {
    name: 'starloom:showcase-without-pwa',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const filename = ctx.filename?.replace(/\\/g, '/') ?? '';
        if (!filename.endsWith('/showcase.html')) return html;
        return html
          .replace(/<link rel="manifest"[^>]*>\s*/g, '')
          .replace(/<script id="vite-plugin-pwa:[^"]*"[^>]*>[\s\S]*?<\/script>\s*/g, '');
      },
    },
  };
}

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist/web', target: 'es2020', chunkSizeWarningLimit: 2000,
    rollupOptions: { input: { main: 'index.html', showcase: 'showcase.html' } },
  },
  server: { host: true, port: 5173 },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'],
      manifest: {
        name: '星茧 Starloom',
        short_name: '星茧',
        description: '在 3D 星球上建工厂、射太阳帆、织出你的戴森球。',
        lang: 'zh-CN',
        theme_color: '#070b16',
        background_color: '#070b16',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}', 'music-credits.txt', 'assets/patrol-*.ogg'],
        // The showcase is a private harness: never precache it or serve the game shell for it.
        globIgnores: ['showcase.html', 'assets/showcase-*.js', 'assets/showcase-*.css'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: 'index.html',
        // Workbox matches the denylist against pathname + search, so allow query/hash variants too.
        navigateFallbackDenylist: [/\/showcase\.html(?=$|\?)/],
        runtimeCaching: [{
          urlPattern: /\/assets\/[^/]+\.ogg$/,
          handler: 'CacheFirst',
          options: { cacheName: 'starloom-music', expiration: { maxEntries: 4 } },
        }],
      },
    }),
    showcaseWithoutPwa(),
  ],
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
