<template>
  <footer>
    <img v-reveal class="art" src="/assets/footer.webp" alt="Kaasijs and friends" loading="lazy" />
    <p><img src="/assets/paw-heart.webp" alt="" /> made with love by kaasijs · {{ new Date().getFullYear() }}</p>
  </footer>
</template>

<style scoped>
footer { margin-top: 100px; }
.art { width: 100%; }
p { display: flex; justify-content: center; align-items: center; gap: 10px; margin: 0; padding: 20px; background: var(--outline); color: var(--pink); }
p img { width: 28px; animation: wiggle 2.4s ease-in-out infinite; }

@keyframes wiggle { 0%, 100% { transform: rotate(-10deg); } 50% { transform: rotate(10deg) scale(1.1); } }
</style>
