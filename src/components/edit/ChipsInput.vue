<script setup>
import { computed, ref, useId } from 'vue'

// A list of words as chips, with a box to add more. Enter or a comma adds what is typed; Backspace in the empty box removes the
// last chip; suggestions (people already known) are offered by the browser while you type.
const model = defineModel({ type: Array, default: () => [] })
const props = defineProps({ suggestions: { type: Array, default: () => [] }, label: { type: String, default: '' } })

const text = ref('')
const listId = useId()
const same = (a, b) => a.toLowerCase() === b.toLowerCase()
const offered = computed(() => props.suggestions.filter((name) => !model.value.some((chosen) => same(chosen, name))))

function add(raw) {
  const words = String(raw).split(',').map((word) => word.trim()).filter(Boolean)
  const next = [...model.value]
  for (const word of words) if (!next.some((chosen) => same(chosen, word))) next.push(word)
  if (next.length !== model.value.length) model.value = next
  text.value = ''
}
const remove = (i) => { model.value = model.value.filter((_, j) => j !== i) }
function onKey(e) {
  if ((e.key === 'Enter' || e.key === ',') && text.value.trim()) {
    e.preventDefault()
    add(text.value)
  } else if (e.key === 'Backspace' && !text.value && model.value.length) {
    remove(model.value.length - 1)
  }
}
</script>

<template>
  <div class="chips-input">
    <span v-for="(word, i) in model" :key="word" class="chip">
      {{ word }}
      <button type="button" :aria-label="`Remove ${word}`" @click="remove(i)">×</button>
    </span>
    <input v-model="text" type="text" :list="listId" :aria-label="label || 'Add'" placeholder="add…" @keydown="onKey" @change="add(text)" @blur="add(text)" />
    <datalist :id="listId">
      <option v-for="name in offered" :key="name" :value="name" />
    </datalist>
  </div>
</template>

<style scoped>
.chips-input { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; padding: 4px; border-radius: 20px; background: var(--pink-soft); }
.chips-input .chip { padding: 2px 6px 2px 12px; background: var(--surface); box-shadow: 2px 2px 0 rgba(58, 21, 48, 0.25); font-size: 1.25rem; }
.chips-input button { width: 22px; height: 22px; padding: 0; border-radius: 50%; background: none; font-size: 1.3rem; line-height: 1; }
.chips-input button:hover { background: var(--pink-soft); }
.chips-input input { flex: 1; min-width: 7ch; background: none; box-shadow: none; }
</style>
