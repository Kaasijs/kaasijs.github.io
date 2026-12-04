<script setup>
import Navbar from './components/Navbar.vue'
</script>

<template>
  <!-- one navbar for every page, so it stays put while pages change -->
  <Navbar class="site-nav" />
  <RouterView />
</template>

<style>
.site-nav { position: fixed; inset: 0 0 auto; z-index: 10; view-transition-name: nav; }
:root[data-crossing] .site-nav { view-transition-name: none; } /* see router.js */
</style>
