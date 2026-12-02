<script setup>
import { ref, watch } from 'vue'
import { profileUrl } from '../profile.js'

// A round profile picture, or the first letter of the name when there is no picture for it. --size sets how big (44px by default).
const props = defineProps({ name: { type: String, required: true } })
const missing = ref(false)
watch(() => props.name, () => { missing.value = false })
</script>

<template>
  <span class="pic">
    {{ [...name][0] }}
    <img v-if="!missing" :src="profileUrl(name)" alt="" @error="missing = true" />
  </span>
</template>

<style scoped>
.pic { position: relative; display: grid; place-items: center; flex: none; width: var(--size, 44px); height: var(--size, 44px); overflow: hidden; border-radius: 50%; background: var(--blue-soft); color: var(--ink); }
.pic img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
</style>
