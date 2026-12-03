<script setup>
import { computed } from 'vue'

const props = defineProps({ photos: { type: Array, required: true }, flat: Boolean }) // in the order to show; flat: one grid, no months
const emit = defineEmits(['open'])

// photos come newest first, so each month (and each year of months) is one run of neighbours
const runs = (items, keyOf) => {
  const groups = []
  for (const item of items) {
    const key = keyOf(item)
    if (groups.at(-1)?.key !== key) groups.push({ key, items: [] })
    groups.at(-1).items.push(item)
  }
  return groups
}
const UNDATED = 'undated'
const months = computed(() => (props.flat ? [{ key: 'all', items: props.photos }] : runs(props.photos, (p) => p.month || UNDATED))) // one row per month, or one grid
const years = computed(() => runs(months.value, (m) => (m.key === UNDATED ? 'Undated' : m.key.slice(0, 4)))) // for the date rail

const monthName = (key, long) => {
  if (key === UNDATED) return 'Undated'
  const [year, month] = key.split('-')
  return new Date(year, month - 1).toLocaleString('en', { month: long ? 'long' : 'short', year: long ? 'numeric' : undefined })
}
</script>

<template>
  <p v-if="!months.length" class="empty">no photos match. <RouterLink class="chip" to="/gallery">clear search</RouterLink></p>

  <div class="layout">
    <div class="months">
      <section v-for="month in months" :id="month.key" :key="month.key" class="month">
        <h2 v-if="!flat">{{ monthName(month.key, true) }}</h2>
        <div class="grid">
          <button v-for="p in month.items" :key="p.id" type="button" class="card photo" @click="emit('open', p)">
            <img :src="p.thumb" :srcset="`${p.thumb} 480w, ${p.medium} 1200w`" sizes="(max-width: 700px) 50vw, 320px" alt="" loading="lazy" decoding="async" />
            <span>{{ p.title }}</span>
            <span v-if="p.private || p.favorite" class="marks">
              <b v-if="p.favorite" class="vis favorite" title="favorite">★</b>
              <b v-if="p.private" class="vis private">private</b>
            </span>
          </button>
        </div>
      </section>
    </div>

    <nav v-if="!flat" class="rail" aria-label="Jump to month">
      <div v-for="year in years" :key="year.key" class="year">
        <b>{{ year.key }}</b>
        <a v-for="m in year.items" :key="m.key" :href="`#${m.key}`">{{ monthName(m.key) }}</a>
      </div>
    </nav>
  </div>
</template>

<style scoped>
.empty { color: var(--ink-soft); font-size: 1.6rem; }

.layout { display: flex; gap: 40px; align-items: flex-start; }
.months { flex: 1; min-width: 0; }
/* months far off screen are skipped while rendering; the padding keeps the cards' shadows inside the clipped box */
.month { margin: 0 -8px 40px; padding: 0 8px 8px; scroll-margin-top: 24px; content-visibility: auto; contain-intrinsic-size: auto 640px; }
.month h2 { margin-bottom: 16px; font-size: 2.4rem; }

.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 20px; }
.photo { position: relative; padding: 0; overflow: hidden; text-align: left; }
.photo img { width: 100%; aspect-ratio: 4 / 5; object-fit: cover; }
.photo span { display: block; padding: 10px 14px; font-size: 1.5rem; font-weight: 700; }
/* only people who may see a private photo ever get to see its label */
.photo .marks { position: absolute; top: 10px; right: 10px; display: flex; gap: 4px; padding: 0; }

.rail { position: sticky; top: 24px; display: flex; flex-direction: column; gap: 14px; max-height: 90vh; padding-left: 16px; overflow-y: auto; border-left: 2px solid var(--line); font-size: 1.3rem; }
.year b { display: block; margin-bottom: 4px; font-size: 1.5rem; }
.year a { display: block; padding: 2px 0; color: var(--ink-soft); }
.year a:hover { color: var(--ink); }

/* on a phone the date rail becomes a strip of months above the photos, and photos sit two across */
@media (max-width: 760px) {
  .layout { flex-direction: column-reverse; gap: 16px; }
  .rail { position: static; flex-direction: row; gap: 8px; max-height: none; padding: 0 0 8px; overflow: auto hidden; border-left: 0; }
  .year { display: flex; flex: none; align-items: center; gap: 8px; }
  .year b { margin: 0; }
  .year a { padding: 6px 14px; border-radius: var(--radius-pill); background: var(--surface); box-shadow: var(--shadow); color: var(--ink); }
  .grid { grid-template-columns: repeat(2, 1fr); gap: 12px; }
  .photo span { padding: 8px 10px; font-size: 1.2rem; }
}
</style>
