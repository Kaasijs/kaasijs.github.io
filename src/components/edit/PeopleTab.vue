<script setup>
import { reactive, ref } from 'vue'
import * as api from '../../api.js'
import ProfilePic from '../ProfilePic.vue'

// The people the site knows: everyone in the registry plus every name found in photos. Everyone can have a card. A Discord ID is only
// for signing in: that is how a person edits their own card and sees the private photos they are in. Names cannot be renamed or removed here.
const props = defineProps({ people: { type: Array, required: true }, problems: { type: Array, default: () => [] } })
const emit = defineEmits(['saved'])

const WHY = {
  bad_discord_id: 'that is not a Discord user ID (17 to 20 digits)',
  bad_name: 'a name is needed',
  too_long: 'that name is too long',
  read_only: 'the server is in read-only mode (WRITE_TO_BOX is off)',
  registry_damaged: 'the people file on the box is damaged and needs a look',
  busy: 'the server is busy: try again in a moment',
  offline: 'the photo server cannot be reached',
  sign_in: 'you are signed out: sign in again',
  person_file_damaged: 'the file of that person on the box needs fixing first (see above)',
  forbidden_origin: 'this page is not allowed to change people',
}
const drafts = reactive({}) // name -> the Discord ID as typed
const notes = reactive({}) // name -> how the last save went
const fresh = reactive({ name: '', discord: '' })
const freshNote = ref('')
const idOf = (person) => drafts[person.name] ?? person.discord ?? ''
const unchanged = (person) => person.registered && idOf(person).trim() === (person.discord ?? '') // nothing to save

async function save(person) {
  notes[person.name] = 'saving…'
  try {
    await api.admin.savePerson({ name: person.name, discord: idOf(person).trim() })
    delete drafts[person.name]
    notes[person.name] = 'saved'
    emit('saved')
  } catch (err) {
    notes[person.name] = WHY[err.code] ?? `could not save (${err.code})`
  }
}

async function add() {
  freshNote.value = 'adding…'
  try {
    await api.admin.savePerson({ name: fresh.name.trim().toLowerCase(), discord: fresh.discord.trim() }) // names are lowercase
    Object.assign(fresh, { name: '', discord: '' })
    freshNote.value = 'added'
    emit('saved')
  } catch (err) {
    freshNote.value = WHY[err.code] ?? `could not add (${err.code})`
  }
}
</script>

<template>
  <section class="people">
    <p class="help">
      Paste a person's Discord user ID to let them see the private photos they are in. In Discord, turn on Developer Mode (settings, advanced), then right-click them and choose Copy User ID.
    </p>

    <div v-if="problems.length" class="card problems" role="alert">
      <b>These people could not be read, so they are left out until the file is fixed:</b>
      <p v-for="problem in problems" :key="problem.folder"><code>/website/people/{{ problem.folder }}/person.json</code> {{ problem.message }}</p>
    </div>

    <form class="card add" @submit.prevent="add">
      <input v-model="fresh.name" type="text" placeholder="name" aria-label="Name" maxlength="100" required />
      <input v-model="fresh.discord" type="text" inputmode="numeric" placeholder="Discord user ID (optional)" aria-label="Discord user ID" />
      <button class="chip on" type="submit">add person</button>
      <span class="note" aria-live="polite">{{ freshNote }}</span>
    </form>

    <ul>
      <li v-for="person in props.people" :key="person.name" class="card person">
        <ProfilePic :name="person.name" />
        <span class="who">
          <RouterLink v-if="person.registered" class="name" :to="`/card/${encodeURIComponent(person.name)}`"><b>{{ person.name }}</b></RouterLink>
          <b v-else>{{ person.name }}</b>
          <small>{{ person.photos }} {{ person.photos === 1 ? 'photo' : 'photos' }}{{ person.registered ? '' : ', not in the registry yet' }}</small>
        </span>
        <input
          type="text"
          inputmode="numeric"
          placeholder="Discord user ID"
          :aria-label="`Discord user ID of ${person.name}`"
          :value="idOf(person)"
          @input="drafts[person.name] = $event.target.value"
          @keydown.enter.prevent="save(person)"
        />
        <button class="chip" type="button" :disabled="unchanged(person)" @click="save(person)">{{ person.registered ? 'save' : 'add to registry' }}</button>
        <RouterLink class="chip" :to="`/admin/people/${encodeURIComponent(person.name)}/card`">card</RouterLink>
        <span class="note" aria-live="polite">{{ notes[person.name] }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.help { max-width: 64ch; margin: 0 0 20px; color: var(--ink-soft); }
.card:hover { transform: none; } /* these boxes hold forms: no tilt */
.problems { display: grid; gap: 6px; margin-bottom: 20px; padding: 16px 20px; border: 2px solid var(--ink); }
.problems p { margin: 0; overflow-wrap: anywhere; }
.add { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 20px; padding: 16px 20px; }
.add input { flex: 1 1 200px; }
ul { display: grid; gap: 12px; margin: 0; padding: 0; list-style: none; }
.person { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; padding: 12px 20px; }
.who { display: grid; flex: 1 1 160px; }
.who small { color: var(--ink-soft); font-size: 1.15rem; }
.person input { flex: 1 1 240px; }
.chip { box-shadow: var(--shadow); background: var(--surface); color: var(--ink); }
.chip.on { background: var(--ink); color: var(--bg); }
.chip:disabled { opacity: 0.45; transform: none; cursor: not-allowed; }
.note { min-width: 8ch; color: var(--ink-soft); }
</style>
