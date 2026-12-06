<script setup>
import { computed, ref, watch } from 'vue'
import { profilePicture } from '../api.js'
import { profileUrl } from '../profile.js'

// A round profile picture, or the first letter of the name when there is no picture for it. A picture put in public/profiles by hand
// comes first, then the one taken from their Discord when they were registered. --size sets how big (44px by default).
const props = defineProps({ name: { type: String, required: true } })
const tried = ref(0) // how many of the sources have failed
const sources = computed(() => [profileUrl(props.name), profilePicture(props.name)])
watch(() => props.name, () => { tried.value = 0 })
</script>

<template>
  <span class="pic">
    {{ [...name][0] }}
    <img v-if="tried < sources.length" :key="tried" :src="sources[tried]" alt="" @error="tried++" />
  </span>
</template>

<style scoped>
.pic { position: relative; display: grid; place-items: center; flex: none; width: var(--size, 44px); height: var(--size, 44px); overflow: hidden; border-radius: 50%; background: var(--blue-soft); color: var(--ink); }
.pic img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
</style>
