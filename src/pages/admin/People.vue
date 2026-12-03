<script setup>
import { ref } from 'vue'
import * as api from '../../api.js'
import AdminGate from '../../components/edit/AdminGate.vue'
import PeopleTab from '../../components/edit/PeopleTab.vue'

// The people registry: who is who, and the Discord account each person signs in with.
const people = ref([])
const problems = ref([]) // person files on the box that could not be read
async function loadPeople() {
  try {
    const answer = await api.admin.people()
    people.value = answer.people
    problems.value = answer.problems ?? []
  } catch { /* the list just stays as it was */ }
}
</script>

<template>
  <AdminGate @ready="loadPeople">
    <PeopleTab :people="people" :problems="problems" @saved="loadPeople" />
  </AdminGate>
</template>
