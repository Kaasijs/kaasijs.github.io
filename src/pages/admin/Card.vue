<script setup>
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import * as api from '../../api.js'
import { viewer } from '../../photoStore.js'
import AdminGate from '../../components/edit/AdminGate.vue'
import CardEditor from '../../components/edit/CardEditor.vue'

// admin > card: your own card. For an admin, /admin/people/<name>/card edits anyone's. The server holds to it too.
const route = useRoute()
const name = computed(() => (viewer.value?.admin && route.params.name) || viewer.value?.person || '')
const card = ref(null)
const problem = ref('')

async function load() {
  problem.value = ''
  if (!name.value) return (problem.value = 'Your account is not linked to a person yet. Open the card of anyone from the people tab, or add your Discord ID there.')
  try { card.value = (await api.card(name.value)).card } catch { problem.value = 'That card could not be loaded.' }
}
</script>

<template>
  <AdminGate members @ready="load">
    <p v-if="problem" class="note">{{ problem }}</p>
    <CardEditor v-else-if="card" :card="card" :admin="!!viewer?.admin" @saved="card = $event" />
  </AdminGate>
</template>

<style scoped>
.note { color: var(--ink-soft); }
</style>
