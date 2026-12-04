import { createRouter, createWebHistory } from 'vue-router'
import { nextTick } from 'vue'
import Home from './pages/Home.vue'

// names in a card's address are lowercase: any other spelling is replaced by the right one
const lowerName = (to) => (to.params.name !== to.params.name.toLowerCase() ? { name: to.name, params: { name: to.params.name.toLowerCase() }, query: to.query, hash: to.hash, replace: true } : undefined)

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: Home, meta: { title: 'Kaasijs' } },
    { path: '/gallery', name: 'photos', component: () => import('./pages/Gallery.vue'), meta: { title: 'Photos · Kaasijs' } },
    { path: '/card/:name', name: 'card', component: () => import('./pages/Card.vue'), meta: { title: 'Card · Kaasijs' }, beforeEnter: lowerName },
    // the admin pages are loaded only when opened
    { path: '/admin/gallery', name: 'admin-gallery', component: () => import('./pages/admin/Gallery.vue'), meta: { title: 'Gallery · Admin' } },
    { path: '/admin/people', name: 'admin-people', component: () => import('./pages/admin/People.vue'), meta: { title: 'People · Admin' } },
    { path: '/admin/card', name: 'admin-card', component: () => import('./pages/admin/Card.vue'), meta: { title: 'Card · Admin' } },
    { path: '/admin/people/:name/card', name: 'admin-person-card', component: () => import('./pages/admin/Card.vue'), meta: { title: 'Card · Admin' }, beforeEnter: lowerName },
    { path: '/edit', redirect: '/admin/gallery' }, // where the editor used to be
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
  // the navbar changes width and links between the site and the admin area: it would be stretched between the two, so for that
  // trip it is part of the page (it sinks away and the iris opens the new one) instead of staying put
  const crossing = from.path.startsWith('/admin') !== to.path.startsWith('/admin')
  if (crossing) document.documentElement.dataset.crossing = ''
  return new Promise((proceed) => {
    const transition = document.startViewTransition(() => { proceed(); return new Promise((r) => { done = r }) })
    transition.finished.finally(() => delete document.documentElement.dataset.crossing)
  })
})
router.afterEach((to) => {
  document.title = to.meta.title ?? document.title
  nextTick(() => done?.())
})

export default router
