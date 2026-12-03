<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { loadAvatar } from '../avatar.js'
import { startStage } from '../stage.js'

const props = defineProps({ src: { type: String, default: '' } }) // someone's own GLB; without it, the site's avatar
const host = ref(null)
const failed = ref(false) // no WebGL, or the model did not load: show the picture instead
let stop

onMounted(async () => {
  try {
    stop = startStage(host.value, await loadAvatar(props.src))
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
