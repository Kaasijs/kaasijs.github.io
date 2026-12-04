// The photos the site shows, and who is looking at them. They come live from the photo API (api.js), so what a visitor gets depends on who
// they are: signed out they see the public photos, signed in they also see the private ones they are in or were given access to.
// One shared store, so the home page, the gallery and the navbar do not each keep their own copy.
import { ref } from 'vue'
import * as api from './api.js'

export const photos = ref([]) // newest first
export const cards = ref([]) // the names that have a card page, in lowercase
export const viewer = ref(undefined) // undefined until we know, null when signed out, otherwise { name, admin }
export const complete = ref(false) // are these all the photos the viewer may see? The home strip's few are not the whole library
export const status = ref('idle') // idle, loading, ready (an answer came) or offline (the server did not answer and we have no full list)
export const problem = ref('') // the server's error code after a failed load

let inflight = null // the request in progress, so two pages asking at once share it

// limit: only the newest few (the home page strip); without it, all of them (the gallery).
// favorite: the favorites first; when there are none the newest come instead (what the home page strip wants).
// A full list already on screen stays while a newer answer is on its way, and stays if it never comes.
export function load({ limit, favorite = false } = {}) {
  const key = `${limit ?? 'all'}${favorite ? '-favorite' : ''}`
  if (inflight?.key === key) return inflight.promise
  if (!complete.value) status.value = 'loading'
  const ask = (only) => api.photos({ ...(limit ? { limit } : {}), ...(only ? { favorite: 1 } : {}) })
  const promise = ask(favorite)
    .then(async (answer) => {
      const only = favorite && answer.photos.length > 0
      if (favorite && !only) answer = await ask(false)
      photos.value = answer.photos
      viewer.value = answer.viewer
      cards.value = (answer.cards ?? []).map((name) => name.toLowerCase())
      complete.value = !only && answer.photos.length >= answer.total // favorites alone are never the whole library
      problem.value = ''
      status.value = 'ready'
    })
    .catch((err) => {
      problem.value = err.code
      if (!complete.value) status.value = 'offline'
    })
    .finally(() => { if (inflight?.promise === promise) inflight = null })
  inflight = { key, promise }
  return promise
}

export const setViewer = (who) => { viewer.value = who }
export const signInUrl = api.signInUrl

// Signing out starts the page over as a signed-out visitor, so nothing private stays in memory.
export async function signOut() {
  await api.signOut().catch(() => {})
  location.reload()
}
