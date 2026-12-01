import { cpSync, copyFileSync, createReadStream, existsSync, rmSync } from 'node:fs'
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

// Resized photos are generated into .cache/web (public/ stays untouched): served at /web/ in dev, copied into dist/web at build.
// The original JPGs in public/photos are never loaded by the site, so they are left out of the build.
const webPhotos = () => {
  let dist
  return {
    name: 'web-photos',
    configResolved: (config) => { dist = config.build.outDir },
    configureServer: (server) => {
      server.middlewares.use('/web', (req, res, next) => {
        const file = `.cache/web${decodeURIComponent(req.url.split('?')[0])}`
        if (!existsSync(file)) return next()
        res.setHeader('Content-Type', 'image/webp')
        createReadStream(file).pipe(res)
      })
    },
    writeBundle: () => { cpSync('.cache/web', `${dist}/web`, { recursive: true }); rmSync(`${dist}/photos`, { recursive: true, force: true }) },
  }
}

// kaasijs.github.io is a user site, so it is served from the domain root.
export default defineConfig({
  base: '/',
  plugins: [vue({ features: { optionsAPI: false } }), head(), pagesFallback(), webPhotos()],
  server: { port: 8080 },
  build: {
    // Static files live in public/ (served at /assets/... and /photos/...),
    // so keep Vite's hashed bundles in a separate folder.
    assetsDir: 'static',
    chunkSizeWarningLimit: 800, // three.js, loaded on its own after the page paints, is the one big chunk
  },
})
