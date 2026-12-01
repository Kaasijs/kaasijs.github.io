import { createApp } from 'vue'
import App from './App.vue'
import router from './router.js'
import './styles/base.css'

// v-reveal: fade/slide an element in the first time it scrolls into view.
const io = new IntersectionObserver((entries) => entries.forEach((e) => {
  if (e.isIntersecting) { e.target.classList.add('shown'); io.unobserve(e.target) }
}), { threshold: 0.15 })

createApp(App)
  .use(router)
  .directive('reveal', { mounted: (el) => { el.classList.add('reveal'); io.observe(el) } })
  .mount('#app')
