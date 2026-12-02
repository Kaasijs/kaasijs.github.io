<script setup>
import { ref } from 'vue'
import * as api from '../../api.js'
import AdminGate from '../../components/edit/AdminGate.vue'
import PeopleTab from '../../components/edit/PeopleTab.vue'

// The people registry: who is who, and the Discord account each person signs in with.
const people = ref([])
async function loadPeople() {
  try { people.value = (await api.admin.people()).people } catch { /* the list just stays as it was */ }
}
</script>

<template>
  <AdminGate title="people" @ready="loadPeople">
    <PeopleTab :people="people" @saved="loadPeople" />
  </AdminGate>
</template>
