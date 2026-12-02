<script setup>
// The photos to choose from: filters, then a grid you can tick. Shift-click ticks a whole run. Cards that cannot be edited (the file
// is missing or unreadable) say so and cannot be ticked. The page keeps loading as you ask for more.
const filters = defineModel('filters', { type: Object, required: true })
defineProps({
  items: { type: Array, required: true },
  selected: { type: Set, required: true },
  total: { type: Number, default: 0 },
  hasMore: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  people: { type: Array, default: () => [] }, // names, for the "photos of" filter
})
const emit = defineEmits(['toggle', 'select-shown', 'clear', 'more'])
</script>

<template>
  <div class="filters" role="search">
    <input v-model="filters.q" type="search" placeholder="search title, people, place, keyword…" aria-label="Search photos" />
    <select v-model="filters.person" aria-label="Photos of">
      <option value="">everyone</option>
      <option v-for="name in people" :key="name" :value="name">{{ name }}</option>
    </select>
    <select v-model="filters.private" aria-label="Private or public">
      <option value="">private and public</option>
      <option value="1">private only</option>
      <option value="0">public only</option>
    </select>
    <label class="check"><input v-model="filters.incomplete" type="checkbox" /> missing a title, date or people</label>
  </div>

  <div class="status">
    <span aria-live="polite">{{ items.length }} of {{ total }} shown, {{ selected.size }} selected</span>
    <button class="chip" type="button" @click="emit('select-shown')">select all shown</button>
    <button v-if="selected.size" class="chip" type="button" @click="emit('clear')">clear selection</button>
  </div>

  <p v-if="error" class="problem" role="alert">could not load the photos ({{ error }})</p>
  <p v-else-if="!loading && !items.length" class="empty">no photos match.</p>

  <div class="grid">
    <label v-for="photo in items" :key="photo.id" class="card pick" :class="{ on: selected.has(photo.id), off: photo.status !== 'ok' }">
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
      <span v-if="photo.private || photo.status !== 'ok'" class="badges">
        <b v-if="photo.private">private</b>
        <b v-if="photo.status !== 'ok'">{{ photo.status }}</b>
      </span>
    </label>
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
.problem { color: #ff6b81; }
.empty { color: var(--ink-soft); font-size: 1.6rem; }

.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 16px; }
/* a calmer hover than the rest of the site: this is a tool, and the cards sit close together */
.pick { position: relative; display: block; overflow: hidden; cursor: pointer; }
.pick:hover { transform: translateY(-2px); }
.pick input { position: absolute; inset: 0; z-index: 2; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.pick input:focus-visible ~ .box { outline: 3px solid var(--blue); outline-offset: 2px; }
.pick img { width: 100%; aspect-ratio: 4 / 5; object-fit: cover; background: var(--pink-soft); }
.name { display: block; padding: 8px 12px; overflow: hidden; font-size: 1.3rem; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.box { position: absolute; top: 10px; left: 10px; z-index: 1; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; background: var(--surface); color: transparent; box-shadow: 2px 2px 0 var(--outline); font-size: 1.8rem; line-height: 1; }
.on { outline: 4px solid var(--blue); outline-offset: -4px; }
.on .box { background: var(--blue); color: var(--outline); }
.off img { opacity: 0.35; }
.off { cursor: not-allowed; }
.badges { position: absolute; top: 10px; right: 10px; display: flex; gap: 4px; }
.badges b { padding: 1px 8px; border-radius: var(--radius-pill); background: var(--outline); color: #fff; font-size: 1.05rem; font-weight: 400; }

.more { margin: 28px auto 0; box-shadow: var(--shadow); background: var(--surface); color: var(--ink); }

/* on a phone the photos sit two across, like the gallery */
@media (max-width: 760px) {
  .grid { grid-template-columns: repeat(2, 1fr); gap: 12px; }
  .name { padding: 6px 10px; font-size: 1.15rem; }
}
</style>
