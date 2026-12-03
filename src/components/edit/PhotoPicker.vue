<script setup>
// The photos to choose from: filters, then a grid. A click picks one photo; in multi-select (Shift held, or the button, which is what a
// phone uses) clicks tick photos one by one and Shift-click ticks a whole run. Cards that cannot be edited (the file is missing or
// unreadable) say so and cannot be picked. The page keeps loading as you ask for more.
const filters = defineModel('filters', { type: Object, required: true })
defineProps({
  items: { type: Array, required: true },
  selected: { type: Set, required: true },
  total: { type: Number, default: 0 },
  hasMore: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  multi: { type: Boolean, default: false },
  pending: { type: Number, default: 0 }, // duplicates view: photos not compared by look yet
  member: Boolean, // a person, not an admin: no duplicates view
})
const emit = defineEmits(['toggle', 'toggle-multi', 'select-shown', 'clear', 'more'])
</script>

<template>
  <div class="filters" role="search">
    <input v-model="filters.q" type="search" placeholder="search title, people, place, keyword…" aria-label="Search photos" />
    <select v-model="filters.visibility" aria-label="Visibility">
      <option value="">any visibility</option>
      <option value="public">public</option>
      <option value="unlisted">unlisted</option>
      <option value="private">private</option>
    </select>
    <select v-model="filters.sort" aria-label="Sort" :disabled="filters.duplicates">
      <option value="newest">newest first</option>
      <option value="oldest">oldest first</option>
      <option value="title">title A to Z</option>
      <option value="title-desc">title Z to A</option>
    </select>
    <label class="check"><input v-model="filters.incomplete" type="checkbox" /> missing a title, date or people</label>
    <label v-if="!member" class="check"><input v-model="filters.duplicates" type="checkbox" /> duplicates</label>
  </div>

  <div class="status">
    <span aria-live="polite">{{ items.length }} of {{ total }} shown, {{ selected.size }} selected<template v-if="filters.duplicates && pending">, still comparing {{ pending }} {{ pending === 1 ? 'photo' : 'photos' }} by look</template></span>
    <button class="chip" :class="{ on: multi }" type="button" :aria-pressed="multi" @click="emit('toggle-multi')">multi-select</button>
    <button class="chip" type="button" @click="emit('select-shown')">select all shown</button>
    <button v-if="selected.size" class="chip" type="button" @click="emit('clear')">clear selection</button>
  </div>

  <p v-if="error" class="problem" role="alert">could not load the photos ({{ error }})</p>
  <p v-else-if="!loading && !items.length" class="empty">no photos match.</p>

  <div class="grid" :class="{ multi }">
    <template v-for="photo in items" :key="photo.id">
      <h3 v-if="photo.dup?.first" class="group">{{ photo.dup.kind === 'same' ? 'the same file' : 'look alike' }} <small>{{ photo.dup.size }} photos, the biggest first</small></h3>
      <label class="card pick" :class="{ on: selected.has(photo.id), off: photo.status !== 'ok' }">
        <input
          type="checkbox"
          :checked="selected.has(photo.id)"
          :disabled="photo.status !== 'ok'"
          :aria-label="`Select ${photo.title || photo.id}`"
          @click="emit('toggle', photo.id, $event.shiftKey)"
        />
        <span class="box" aria-hidden="true">✓</span>
        <img :src="photo.thumb" alt="" loading="lazy" decoding="async" />
        <span class="name">{{ photo.title || photo.id }}</span>
        <span class="badges">
          <b v-if="photo.dup?.first" class="vis public">biggest</b>
          <b v-if="photo.favorite" class="vis favorite" title="favorite">★</b>
          <b v-if="photo.visibility !== 'public'" class="vis" :class="photo.visibility">{{ photo.visibility }}</b>
          <b v-if="photo.status !== 'ok'" class="vis gone">{{ photo.status }}</b>
        </span>
      </label>
    </template>
  </div>

  <button v-if="hasMore" class="chip more" type="button" :disabled="loading" @click="emit('more')">{{ loading ? 'loading…' : 'load more' }}</button>
</template>

<style scoped>
.filters { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 16px; }
.filters input[type='search'] { flex: 1 1 260px; box-shadow: var(--shadow); background: var(--surface); }
.filters select { box-shadow: var(--shadow); background: var(--surface); }
.check { display: inline-flex; align-items: center; gap: 8px; padding: 6px 16px; border-radius: var(--radius-pill); background: var(--surface); box-shadow: var(--shadow); cursor: pointer; }
.check input { width: 18px; height: 18px; accent-color: var(--ink); }

.status { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 20px; color: var(--ink-soft); }
.status .chip { box-shadow: var(--shadow); background: var(--surface); color: var(--ink); }
.status .chip.on { background: var(--ink); color: var(--bg); }
.problem { color: var(--danger); }
.empty { color: var(--ink-soft); font-size: 1.6rem; }

.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 16px; }
.group { grid-column: 1 / -1; margin-top: 8px; font-size: 1.6rem; } /* a divider between groups of duplicates */
.group small { color: var(--ink-soft); font-size: 1.2rem; font-weight: 400; }
/* a calmer hover than the rest of the site: this is a tool, and the cards sit close together */
.pick { position: relative; display: block; overflow: hidden; cursor: pointer; }
.pick:hover { transform: translateY(-2px); }
.grid:not(.multi) .box { display: none; } /* one photo at a time: the outline alone shows the pick; ticks only appear in multi-select */
.pick input { position: absolute; inset: 0; z-index: 2; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.pick:has(input:focus-visible) { box-shadow: 0 0 0 3px var(--ink); } /* where the keyboard is */
.pick img { width: 100%; aspect-ratio: 4 / 5; object-fit: cover; background: var(--pink-soft); }
.name { display: block; padding: 8px 12px; overflow: hidden; font-size: 1.3rem; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.box { position: absolute; top: 10px; left: 10px; z-index: 1; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; background: var(--surface); color: transparent; box-shadow: 2px 2px 0 var(--outline); font-size: 1.8rem; line-height: 1; }
.on { outline: 4px solid var(--blue); outline-offset: -4px; }
.on .box { background: var(--blue); color: var(--outline); }
.off img { opacity: 0.35; }
.off { cursor: not-allowed; }
.badges { position: absolute; top: 10px; right: 10px; display: flex; gap: 4px; }
.badges .gone { --mark: var(--outline); color: #fff; }

.more { margin: 28px auto 0; box-shadow: var(--shadow); background: var(--surface); color: var(--ink); }

/* on a phone the photos sit two across, like the gallery */
@media (max-width: 760px) {
  .grid { grid-template-columns: repeat(2, 1fr); gap: 12px; }
  .name { padding: 6px 10px; font-size: 1.15rem; }
}
</style>
