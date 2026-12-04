<script setup>
import { siTelegram, siDiscord, siInstagram, siYoutube, siTiktok, siBluesky, siSpotify, siGithub, siX, siFacebook, siTwitch, siReddit, siPinterest, siSnapchat, siThreads, siWhatsapp, siSteam, siTumblr, siPatreon, siKofi, siSoundcloud, siMastodon, siDeviantart, siArtstation } from 'simple-icons'

// barq and FurAffinity have their own logo pictures (public/assets) instead of an icon from simple-icons
const barq = { title: 'barq', slug: 'barq', image: '/assets/barq.webp' }
const furaffinity = { title: 'Fur Affinity', slug: 'furaffinity', image: '/assets/furaffinity.webp' }
const insta = 'radial-gradient(circle at 30% 107%, #fdf497 0%, #fd5949 45%, #d6249f 60%, #285aeb 90%)'

// per platform (see shared/platforms.js): [icon, tile background, logo colour] — styled after each site's own favicon
const LOOK = {
  telegram: [siTelegram, '#fff', '#26a5e4'],
  discord: [siDiscord, '#5865f2', '#fff'],
  instagram: [siInstagram, insta, '#fff'],
  youtube: [siYoutube, '#fff', '#ff0000'],
  tiktok: [siTiktok, '#000', '#fff'],
  bluesky: [siBluesky, '#fff', '#1185fe'],
  spotify: [siSpotify, '#121212', '#1ed760'],
  github: [siGithub, '#fff', '#181717'],
  x: [siX, '#000', '#fff'],
  facebook: [siFacebook, '#1877f2', '#fff'],
  twitch: [siTwitch, '#9146ff', '#fff'],
  reddit: [siReddit, '#ff4500', '#fff'],
  pinterest: [siPinterest, '#fff', '#e60023'],
  snapchat: [siSnapchat, '#fffc00', '#000'],
  threads: [siThreads, '#000', '#fff'],
  whatsapp: [siWhatsapp, '#25d366', '#fff'],
  steam: [siSteam, '#171a21', '#fff'],
  tumblr: [siTumblr, '#001935', '#fff'],
  patreon: [siPatreon, '#fff', '#ff424d'],
  kofi: [siKofi, '#ff5e5b', '#fff'],
  soundcloud: [siSoundcloud, '#ff5500', '#fff'],
  mastodon: [siMastodon, '#6364ff', '#fff'],
  deviantart: [siDeviantart, '#05cc47', '#fff'],
  artstation: [siArtstation, '#13aff0', '#fff'],
  barq: [barq, 'transparent'],
  furaffinity: [furaffinity, 'transparent'],
}

// The home page's own links; a person's card passes theirs: [{ platform, label?, url }]
const props = defineProps({
  links: {
    type: Array,
    default: () => [
      { platform: 'telegram', label: '@kaasijs', url: 'https://t.me/kaasijs' },
      { platform: 'discord', label: '@kaasijs', url: 'https://discordapp.com/users/1133811648747016242' },
      { platform: 'instagram', label: '@kaas.ijs', url: 'https://www.instagram.com/kaas.ijs/' },
      { platform: 'youtube', label: '@cheese_ice_cream', url: 'https://www.youtube.com/@cheese_ice_cream' },
      { platform: 'tiktok', label: '@kaasijstwink', url: 'https://www.tiktok.com/@kaasijstwink' },
      { platform: 'bluesky', label: '@kaasijs.bsky.social', url: 'https://bsky.app/profile/kaasijs.bsky.social' },
      { platform: 'spotify', label: "what I'm listening to", url: 'https://open.spotify.com/user/31kuds4gvqf3ldm6mgi4k7spsshi' },
      { platform: 'github', label: '@Kaasijs', url: 'https://github.com/Kaasijs' },
    ],
  },
})
const handle = (link) => link.label || new URL(link.url).hostname.replace(/^www\./, '')
</script>

<template>
  <div class="socials">
    <a v-for="link in props.links" :key="link.url" class="card" :href="link.url" target="_blank" rel="noopener noreferrer">
      <img v-if="LOOK[link.platform][0].image" :src="LOOK[link.platform][0].image" alt="" />
      <svg v-else :class="LOOK[link.platform][0].slug" :style="{ background: LOOK[link.platform][1], fill: LOOK[link.platform][2] }" viewBox="0 0 24 24" aria-hidden="true"><path :d="LOOK[link.platform][0].path" /></svg>
      <span><strong>{{ LOOK[link.platform][0].title }}</strong><small>{{ handle(link) }}</small></span>
    </a>
  </div>
</template>

<style scoped>
.socials { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; }
a { display: flex; align-items: center; gap: 16px; padding: 16px; }
svg, img {
  flex: none;
  width: 60px;
  height: 60px;
  padding: 13px;
  border-radius: calc(var(--radius) - 4px);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
  transition: transform 0.4s var(--ease);
}
img { padding: 0; box-shadow: none; }
a:hover :is(svg, img) { transform: scale(1.12) rotate(8deg); }
.tiktok path { filter: drop-shadow(-1.5px -1.5px 0 #25f4ee) drop-shadow(1.5px 1.5px 0 #fe2c55); }
span { display: flex; flex-direction: column; min-width: 0; }
strong { font-size: 1.35rem; }
small { color: var(--ink-soft); font-size: 1.1rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
