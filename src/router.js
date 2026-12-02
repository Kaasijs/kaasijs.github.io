import { createRouter, createWebHistory } from 'vue-router'
import { nextTick } from 'vue'
import Home from './pages/Home.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: Home, meta: { title: 'Kaasijs' } },
    { path: '/gallery', name: 'photos', component: () => import('./pages/Gallery.vue'), meta: { title: 'Photos · Kaasijs' } },
    { path: '/edit', name: 'edit', component: () => import('./pages/Edit.vue'), meta: { title: 'Edit · Kaasijs' } }, // the admin editor, loaded only when opened
    { path: '/:rest(.*)*', redirect: '/' },
  ],
  scrollBehavior(to, from, saved) {
    if (saved) return saved
    if (to.hash && !to.hash.startsWith('#photo-')) return { el: to.hash, top: 24, behavior: 'smooth' } // anchors such as #socials
    if (to.hash || to.path === from.path) return false // opening a photo or changing filters keeps the scroll position
    return { top: 0 }
  },
})

// Page transition: the browser snapshots the old page, we let the route change, and it animates to the new one.
// Browsers without View Transitions just switch pages.
// The iris opens where you clicked (or from the bottom centre when you navigated with the keyboard or Back).
let done, point = { x: innerWidth / 2, y: innerHeight }
addEventListener('click', (e) => { point = e.detail ? { x: e.clientX, y: e.clientY } : { x: e.target.getBoundingClientRect().x, y: e.target.getBoundingClientRect().y } }, true)
router.beforeResolve((to, from) => {
  if (!document.startViewTransition || to.path === from.path || !from.name) return
  const reach = Math.hypot(Math.max(point.x, innerWidth - point.x), Math.max(point.y, innerHeight - point.y)) // distance to the farthest corner
  document.documentElement.style.cssText += `--x:${point.x}px;--y:${point.y}px;--reach:${reach}px`
  return new Promise((proceed) => {
    document.startViewTransition(() => { proceed(); return new Promise((r) => { done = r }) })
  })
})
router.afterEach((to) => {
  document.title = to.meta.title ?? document.title
  nextTick(() => done?.())
})

export default router
