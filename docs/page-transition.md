# How the page transition works

When you click a link between the home page and the gallery, the new page opens like an iris from the spot you clicked while the old one sinks back, and the navbar stays in place. The browser's **View Transitions** feature does the animating: a few lines of JavaScript in the router start it, and CSS styles it.

## The pieces

### 1. Start it (`src/router.js`)

The site is a single-page app using vue-router, so a page change is a route change. A navigation guard wraps it in a view transition:

```js
router.beforeResolve((to, from) => {
  if (!document.startViewTransition || to.path === from.path || !from.name) return
  return new Promise((proceed) => {
    document.startViewTransition(() => { proceed(); return new Promise((r) => { done = r }) })
  })
})
router.afterEach(() => nextTick(() => done?.()))
```

The browser snapshots the old page, the guard lets the route change, and once Vue has updated the DOM (`afterEach` plus `nextTick`) the browser snapshots the new page and animates between them. Changes that stay on one page (`#socials`, the photo popup, gallery filters) do not trigger it.

### 2. The animation (`src/styles/base.css`)

```css
::view-transition-old(root), ::view-transition-new(root) { mix-blend-mode: normal; }
::view-transition-old(root) { animation: 0.7s ease-in both sink; }
::view-transition-new(root) { animation: 0.7s cubic-bezier(0.65, 0, 0.35, 1) both iris; }
@keyframes sink { to { transform: scale(0.92); filter: brightness(0.5) blur(4px); } }
@keyframes iris { from { clip-path: circle(0 at var(--x) var(--y)); } to { clip-path: circle(var(--reach) at var(--x) var(--y)); } }
```

- `::view-transition-old(root)` is the page you leave. It sinks back: slightly smaller, darker and blurred.
- `::view-transition-new(root)` is the page you arrive on. It opens like an iris, a circle growing from the click until it covers the screen. `router.js` remembers the last click and sets `--x`, `--y` and `--reach` (the distance to the farthest corner) on the page just before the transition starts. With no click, such as keyboard or Back navigation, it opens from the bottom centre.
- `mix-blend-mode: normal` switches off the browser's default cross-fade blending.

### 3. The navbar stays put (`src/App.vue`)

There is one navbar for the whole app, outside the routed page, with `view-transition-name: nav`. A named element gets its own transition layer, so it is left out of the page snapshots: it does not sink or get revealed, it stays where it is and only changes colour (white over the home photos, dark elsewhere).

## Good to know

- **Browser support:** Chromium browsers and recent Safari run the effect. Others just switch pages; nothing breaks.
- **Reduced motion:** the effect is always on, as requested.
- **The avatar** loads after the page paints, so it is not in the "new page" snapshot; it appears a moment after the transition ends.
- **Back/forward** between the two pages also animates, since it is a route change too.

## How it was checked

Wrapping `document.startViewTransition` showed it start, become ready and finish on a route change; `document.documentElement.getAnimations({ subtree: true })` then lists `sink` on `::view-transition-old(root)` and `iris` on `::view-transition-new(root)`. `sink` and `iris` appear on the root layer and the navbar gets its own `nav` group.
