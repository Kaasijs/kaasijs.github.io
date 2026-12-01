import { copyFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// The saved theme is applied before first paint, and the favicon and fonts are declared.
const head = () => ({
  name: 'head',
  transformIndexHtml: () => ({
    tags: [
      { tag: 'script', children: "let t; try { t = localStorage.theme } catch {} document.documentElement.dataset.theme = t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')" },
      { tag: 'link', attrs: { rel: 'icon', href: '/assets/paw-heart.webp' } },
      ...['SplatoonRegular', 'SplatoonBold'].map((font) => ({ tag: 'link', attrs: { rel: 'preload', href: `/assets/${font}.otf`, as: 'font', type: 'font/otf', crossorigin: true } })),
    ],
  }),
})

// GitHub Pages has no rewrites: a link straight to /gallery finds no file and gets 404.html, so that is a copy of the app.
const pagesFallback = () => {
  let dist
  return {
    name: 'pages-fallback',
    configResolved: (config) => { dist = config.build.outDir },
    writeBundle: () => copyFileSync(`${dist}/index.html`, `${dist}/404.html`),
  }
}

// kaasijs.github.io is a user site, so it is served from the domain root.
export default defineConfig({
  base: '/',
  plugins: [vue({ features: { optionsAPI: false } }), head(), pagesFallback()],
  server: { port: 8080 },
  build: {
    // Static files live in public/ (served at /assets/... and /photos/...),
    // so keep Vite's hashed bundles in a separate folder.
    assetsDir: 'static',
    chunkSizeWarningLimit: 800, // three.js, loaded on its own after the page paints, is the one big chunk
  },
})
