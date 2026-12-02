import { computed, ref, toValue, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import * as api from './api.js'

// The open photo lives in the URL (#photo-<id>), so photo links can be shared and the Back button closes it.
// photos: an array, a ref or a getter, because the list arrives from the server after the page is already up.
// A photo that is in no list (an unlisted one) is asked for by its id, so its link still opens it.
export default function usePhoto(photos) {
  const route = useRoute()
  const router = useRouter()
  let pushed = false // did we add the history entry that is showing the photo?

  const id = computed(() => decodeURIComponent(route.hash).match(/^#photo-(.+)$/)?.[1])
  const fetched = ref(null) // the one photo asked for by its link
  const asked = new Set()
  const open = computed(() => toValue(photos).find((p) => p.id === id.value) ?? (fetched.value?.id === id.value ? fetched.value : null))

  watchEffect(() => {
    if (!id.value) pushed = false
    else if (!open.value && !asked.has(id.value)) {
      const wanted = id.value
      asked.add(wanted)
      api.photo(wanted).then((answer) => { fetched.value = answer.photo }, () => {}) // not there, or not for this visitor: nothing opens
    }
  })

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
