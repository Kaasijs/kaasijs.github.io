<template>
  <main class="container missing">
    <section class="card">
      <h1>nobody here</h1>
      <p>There is no page or person with that name.</p>
      <RouterLink class="chip" to="/">back home</RouterLink>
    </section>
  </main>
</template>

<style scoped>
.missing { padding: var(--nav-space) 0 80px; }
.card { display: grid; justify-items: start; gap: 12px; max-width: 520px; padding: 28px 32px; }
.card:hover { transform: none; }
h1, p { margin: 0; }
.chip { background: var(--ink); color: var(--bg); box-shadow: var(--shadow); }
</style>
