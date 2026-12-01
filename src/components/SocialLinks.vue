<script setup>
import { siTelegram, siDiscord, siInstagram, siYoutube, siTiktok, siBluesky, siSpotify, siGithub } from 'simple-icons'

const insta = 'radial-gradient(circle at 30% 107%, #fdf497 0%, #fd5949 45%, #d6249f 60%, #285aeb 90%)'

// [icon, handle, link, tile background, logo colour] — styled after each site's own favicon
const links = [
  [siTelegram, '@kaasijs', 'https://t.me/kaasijs', '#fff', '#26a5e4'],
  [siDiscord, '@kaasijs', 'https://discordapp.com/users/1133811648747016242', '#5865f2', '#fff'],
  [siInstagram, '@kaas.ijs', 'https://www.instagram.com/kaas.ijs/', insta, '#fff'],
  [siYoutube, '@cheese_ice_cream', 'https://www.youtube.com/@cheese_ice_cream', '#fff', '#ff0000'],
  [siTiktok, '@kaasijstwink', 'https://www.tiktok.com/@kaasijstwink', '#000', '#fff'],
  [siBluesky, '@kaasijs.bsky.social', 'https://bsky.app/profile/kaasijs.bsky.social', '#fff', '#1185fe'],
  [siSpotify, "what I'm listening to", 'https://open.spotify.com/user/31kuds4gvqf3ldm6mgi4k7spsshi', '#121212', '#1ed760'],
  [siGithub, '@Kaasijs', 'https://github.com/Kaasijs', '#fff', '#181717'],
]
</script>

<template>
  <div class="socials">
    <a v-for="[icon, handle, href, bg, fg] in links" :key="href" class="card" :href="href" target="_blank" rel="noopener">
      <svg :class="icon.slug" :style="{ background: bg, fill: fg }" viewBox="0 0 24 24" aria-hidden="true"><path :d="icon.path" /></svg>
      <span><strong>{{ icon.title }}</strong><small>{{ handle }}</small></span>
    </a>
  </div>
</template>

<style scoped>
.socials { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; }
a { display: flex; align-items: center; gap: 16px; padding: 16px; }
svg {
  flex: none;
  width: 60px;
  height: 60px;
  padding: 13px;
  border-radius: calc(var(--radius) - 4px);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
  transition: transform 0.4s var(--ease);
}
a:hover svg { transform: scale(1.12) rotate(8deg); }
.tiktok path { filter: drop-shadow(-1.5px -1.5px 0 #25f4ee) drop-shadow(1.5px 1.5px 0 #fe2c55); }
span { display: flex; flex-direction: column; min-width: 0; }
strong { font-size: 1.35rem; }
small { color: var(--ink-soft); font-size: 1.1rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
