<script setup>
import { computed, ref, useId } from 'vue'

// A list of words as chips, with a box to add more. Enter or a comma adds what is typed; Backspace in the empty box removes the
// last chip; suggestions (people already known) are offered by the browser while you type.
// partial: words that only some of the edited photos have. They are dimmed; clicking one makes it count for all of them.
const model = defineModel({ type: Array, default: () => [] })
const partial = defineModel('partial', { type: Array, default: () => [] })
const props = defineProps({ suggestions: { type: Array, default: () => [] }, label: { type: String, default: '' }, lower: Boolean }) // lower: what is typed is made lowercase (names)

const text = ref('')
const listId = useId()
const same = (a, b) => a.toLowerCase() === b.toLowerCase()
const isPartial = (word) => partial.value.some((other) => same(other, word))
const offered = computed(() => props.suggestions.filter((name) => !model.value.some((chosen) => same(chosen, name))))

function add(raw) {
  const words = String(raw).split(',').map((word) => (props.lower ? word.trim().toLowerCase() : word.trim())).filter(Boolean)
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
    <span v-for="(word, i) in model" :key="word" class="chip" :class="{ some: isPartial(word) }">
      <button v-if="isPartial(word)" class="all" type="button" :title="`Only some of the photos have this. Click to give it to all of them.`" @click="partial = partial.filter((other) => !same(other, word))">{{ word }}</button>
      <template v-else>{{ word }}</template>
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
.chips-input .chip.some { opacity: 0.55; border: 2px dashed var(--ink-soft); }
.chips-input button { width: 22px; height: 22px; padding: 0; border-radius: 50%; background: none; font-size: 1.3rem; line-height: 1; }
.chips-input button.all { width: auto; height: auto; padding: 0; border-radius: 0; font-size: inherit; line-height: inherit; }
.chips-input button:hover:not(.all) { background: var(--danger); color: #fff; }
.chips-input input { flex: 1; min-width: 7ch; background: none; box-shadow: none; }
</style>
