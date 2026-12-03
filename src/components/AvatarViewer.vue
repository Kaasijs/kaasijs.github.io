<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { loadAvatar } from '../avatar.js'
import * as api from '../api.js'
import { startStage } from '../stage.js'

// src: someone's own GLB, or the site's avatar without it. owner: whose avatar it is, who gets a Discord message when it is petted.
const props = defineProps({ src: { type: String, default: '' }, owner: { type: String, default: '' } })
const tellOwner = () => { if (props.owner) api.headpets(props.owner).catch(() => {}) }
const host = ref(null)
const failed = ref(false) // no WebGL, or the model did not load: show the picture instead
let stop

onMounted(async () => {
  try {
    stop = startStage(host.value, await loadAvatar(props.src), tellOwner)
  } catch (err) {
    console.error('[AvatarViewer]', err)
    failed.value = true
  }
})
onBeforeUnmount(() => stop?.())
</script>

<template>
  <div ref="host" class="avatar">
    <img v-if="failed && !src" src="/assets/avatar.webp" alt="Kaasijs avatar" />
  </div>
</template>

<style scoped>
.avatar :deep(canvas) { position: absolute; inset: 0; width: 100%; height: 100%; }
.avatar img { position: absolute; right: 8vw; bottom: 0; height: 85%; width: auto; }
</style>
