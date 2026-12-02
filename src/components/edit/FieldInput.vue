<script setup>
import ChipsInput from './ChipsInput.vue'

// The right control for a field of shared/fields.js: text, a longer text, a date and time, a switch, or a list of chips.
const model = defineModel()
defineProps({ field: { type: Object, required: true }, people: { type: Array, default: () => [] } })
</script>

<template>
  <textarea v-if="field.type === 'text' && field.multiline" v-model="model" rows="3" :maxlength="field.max" />
  <input v-else-if="field.type === 'text'" v-model="model" type="text" :maxlength="field.max" autocomplete="off" />
  <span v-else-if="field.type === 'date'" class="date">
    <input v-model="model" type="datetime-local" step="1" />
    <button v-if="model" type="button" class="chip" aria-label="Clear the date" @click="model = ''">×</button>
  </span>
  <label v-else-if="field.type === 'bool'" class="switch">
    <input v-model="model" type="checkbox" />
    <span>{{ model ? 'yes' : 'no' }}</span>
  </label>
  <ChipsInput v-else v-model="model" :suggestions="field.source === 'people' ? people : []" :label="field.label" />
</template>

<style scoped>
.date { display: flex; align-items: center; gap: 8px; min-width: 0; }
.date input { flex: 1; width: 0; min-width: 0; }
.date .chip { flex: none; padding: 2px 12px; }
.switch { display: inline-flex; align-items: center; gap: 10px; width: fit-content; padding: 6px 16px; border-radius: var(--radius-pill); background: var(--pink-soft); cursor: pointer; }
.switch input { width: 20px; height: 20px; accent-color: var(--ink); }
</style>
