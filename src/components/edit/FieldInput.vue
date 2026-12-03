<script setup>
import ChipsInput from './ChipsInput.vue'

// The right control for a field of shared/fields.js: text, a longer text, a date and time, a star (yes or no), a choice of a few, or a list of chips.
// mixed: the selected photos differ in this field. Text then shows a dash until you type; a star or choice (null) shows no answer yet.
// partial: for a list, the names that only some of the selected photos have (shown dimmed).
const model = defineModel()
const partial = defineModel('partial', { type: Array, default: () => [] })
defineProps({ field: { type: Object, required: true }, people: { type: Array, default: () => [] }, mixed: Boolean })
</script>

<template>
  <textarea v-if="field.type === 'text' && field.multiline" v-model="model" rows="3" :maxlength="field.max" :placeholder="mixed ? '-' : ''" />
  <input v-else-if="field.type === 'text'" v-model="model" type="text" :maxlength="field.max" autocomplete="off" :placeholder="mixed ? '-' : ''" />
  <span v-else-if="field.type === 'date'" class="date">
    <span v-if="mixed && !model" class="dash">-</span>
    <input v-model="model" type="datetime-local" step="1" />
    <button v-if="model" type="button" class="chip" aria-label="Clear the date" @click="model = ''">×</button>
  </span>
  <button v-else-if="field.type === 'bool'" type="button" class="star" :aria-pressed="model === true" :aria-label="field.label" @click="model = model !== true">
    {{ model === true ? '★' : '☆' }}<span v-if="model === null" class="dash">-</span>
  </button>
  <span v-else-if="field.type === 'enum'" class="choice" role="radiogroup" :aria-label="field.label">
    <button v-for="option in field.options" :key="option" type="button" role="radio" class="vis" :class="[option, { on: model === option }]" :aria-checked="model === option" @click="model = option">{{ option }}</button>
    <span v-if="mixed && model === null" class="dash">-</span>
  </span>
  <ChipsInput v-else v-model="model" v-model:partial="partial" :suggestions="field.source === 'people' ? people : []" :label="field.label" :lower="field.lower" />
</template>

<style scoped>
.date { display: flex; align-items: center; gap: 8px; min-width: 0; }
.date input { flex: 1; width: 0; min-width: 0; }
.date .chip { flex: none; padding: 2px 12px; }
.dash { color: var(--ink-soft); }
/* the favorite star: faded when off, gold when on */
.star { display: inline-flex; align-items: center; gap: 6px; width: fit-content; padding: 0 16px; border-radius: var(--radius-pill); background: var(--pink-soft); color: var(--ink-soft); font-size: 2.2rem; line-height: 1.3; opacity: 0.7; }
.star[aria-pressed='true'] { background: var(--favorite); color: var(--outline); opacity: 1; box-shadow: 2px 2px 0 var(--outline); }

/* the three visibilities: coloured like the marks on the photos, the chosen one solid and the others faded */
.choice { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.choice .vis { padding: 4px 16px; font-size: 1.3rem; line-height: 1.4; opacity: 0.45; box-shadow: none; cursor: pointer; }
.choice .vis.on { opacity: 1; box-shadow: 2px 2px 0 var(--outline); }
</style>
