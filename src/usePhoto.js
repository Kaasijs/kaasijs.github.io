import { computed, toValue, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

// The open photo lives in the URL (#photo-<id>), so photo links can be shared and the Back button closes it.
// photos: an array, a ref or a getter, because the list arrives from the server after the page is already up.
export default function usePhoto(photos) {
  const route = useRoute()
  const router = useRouter()
  let pushed = false // did we add the history entry that is showing the photo?

  const open = computed(() => {
    const id = decodeURIComponent(route.hash).match(/^#photo-(.+)$/)?.[1]
    return toValue(photos).find((p) => p.id === id) ?? null
  })
  watch(open, (photo) => { if (!photo) pushed = false })

  return {
    open,
    show(photo) {
      const to = { query: route.query, hash: `#photo-${encodeURIComponent(photo.id)}` }
      if (open.value) return router.replace(to) // flipping to the next photo keeps Back = close
      pushed = true
      router.push(to)
    },
    close() {
      if (!open.value) return
      if (pushed) router.back() // we pushed that entry, so pop it
      else router.replace({ query: route.query, hash: '' }) // opened from a shared link
    },
  }
}
