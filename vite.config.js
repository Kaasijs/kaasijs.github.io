import { copyFileSync, readdirSync, rmSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

// The saved theme is applied before first paint, the favicon and fonts are declared, and the browser starts connecting to the photo server early.
const head = (api) => ({
  name: 'head',
  transformIndexHtml: () => ({
    tags: [
      { tag: 'script', children: "let t; try { t = localStorage.theme } catch {} document.documentElement.dataset.theme = t || 'dark'" },
      // the old address forwards to the real home of the site, keeping the page you asked for (also through the 404.html copy)
      { tag: 'script', children: "if (location.hostname === 'kaasijs.github.io') location.replace('https://kaasijs.com' + location.pathname + location.search + location.hash)" },
      { tag: 'link', attrs: { rel: 'canonical', href: 'https://kaasijs.com/' } },
      { tag: 'link', attrs: { rel: 'icon', href: '/assets/paw-heart.webp' } },
      ...(api ? [{ tag: 'link', attrs: { rel: 'preconnect', href: api } }] : []), // no crossorigin: photos and API calls both carry the login cookie
      ...['SplatoonRegular', 'SplatoonBold'].map((font) => ({ tag: 'link', attrs: { rel: 'preload', href: `/assets/${font}.otf`, as: 'font', type: 'font/otf', crossorigin: true } })),
    ],
  }),
})

// The profile pictures in public/profiles, as a list the gallery imports (virtual:profiles), so it only asks for pictures that exist.
// Restart `npm run dev` after adding one.
const profiles = () => {
  const id = 'virtual:profiles'
  return {
    name: 'profiles',
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load: (file) => {
      if (file !== `\0${id}`) return null
      let names = []
      try { names = readdirSync('public/profiles') } catch { /* no folder, no pictures */ }
      return `export default ${JSON.stringify(names)}`
    },
  }
}

// GitHub Pages has no rewrites: a link straight to /gallery finds no file and gets 404.html, so that is a copy of the app.
const pagesFallback = () => {
  let dist
  return {
    name: 'pages-fallback',
    configResolved: (config) => { dist = config.build.outDir },
    writeBundle: () => copyFileSync(`${dist}/index.html`, `${dist}/404.html`),
  }
}

// Photos never ship with the site: they come from the photo server, which checks who is asking. Copies of the originals may still sit in
// public/photos, and Vite copies all of public/ into dist, so they are taken out again here (scripts/check-dist.mjs checks the result).
const noPhotos = () => {
  let dist
  return {
    name: 'no-photos',
    configResolved: (config) => { dist = config.build.outDir },
    writeBundle: () => rmSync(`${dist}/photos`, { recursive: true, force: true }),
  }
}

// kaasijs.github.io is a user site, so it is served from the domain root.
export default defineConfig(({ command, mode }) => {
  // Where the photo server lives (see .env.development and .env.production). The site is nothing without it, so a production build
  // refuses to go out without a secure address rather than ship a site that asks the wrong place.
  const api = loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL
  if (command === 'build' && mode === 'production' && !/^https:\/\/[^/\s]+\/?$/.test(api ?? '')) {
    throw new Error('VITE_API_URL must be the https address of the photo server, like https://api.example.com. Set it in .env.production before building.')
  }

  return {
    base: '/',
    plugins: [vue({ features: { optionsAPI: false } }), head(api), profiles(), pagesFallback(), noPhotos()],
    server: { port: 8080, strictPort: true }, // the photo server only answers this address (SITE_ORIGINS), so do not drift to another port
    build: {
      // Static files live in public/ (served at /assets/... and /profiles/...),
      // so keep Vite's hashed bundles in a separate folder.
      assetsDir: 'static',
      chunkSizeWarningLimit: 800, // three.js, loaded on its own after the page paints, is the one big chunk
    },
  }
})
