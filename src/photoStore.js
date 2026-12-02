// The photos the site shows, and who is looking at them. They come live from the photo API (api.js), so what a visitor gets depends on who
// they are: signed out they see the public photos, signed in they also see the private ones they are in or were given access to.
// One shared store, so the home page, the gallery and the navbar do not each keep their own copy.
import { ref } from 'vue'
import * as api from './api.js'

export const photos = ref([]) // newest first
export const people = ref([]) // [{ name, count }], counted from those photos only
export const viewer = ref(undefined) // undefined until we know, null when signed out, otherwise { name, admin }
export const complete = ref(false) // are these all the photos the viewer may see? The home strip's few are not the whole library
export const status = ref('idle') // idle, loading, ready (an answer came) or offline (the server did not answer and we have no full list)
export const problem = ref('') // the server's error code after a failed load

let inflight = null // the request in progress, so two pages asking at once share it

// limit: only the newest few (the home page strip); without it, all of them (the gallery).
// A full list already on screen stays while a newer answer is on its way, and stays if it never comes.
export function load({ limit } = {}) {
  const key = String(limit ?? 'all')
  if (inflight?.key === key) return inflight.promise
  if (!complete.value) status.value = 'loading'
  const promise = api.photos(limit ? { limit } : {})
    .then((answer) => {
      photos.value = answer.photos
      people.value = answer.people
      viewer.value = answer.viewer
      complete.value = answer.photos.length >= answer.total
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
