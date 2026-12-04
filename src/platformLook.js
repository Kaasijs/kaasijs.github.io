// How each platform looks as a button or tile: its icon (or logo picture) and colours. The names are the ones in shared/platforms.js.
import { siTelegram, siDiscord, siInstagram, siYoutube, siTiktok, siBluesky, siSpotify, siGithub, siX, siFacebook, siTwitch, siReddit, siPinterest, siSnapchat, siThreads, siWhatsapp, siSteam, siTumblr, siPatreon, siKofi, siSoundcloud, siMastodon, siDeviantart, siArtstation } from 'simple-icons'

// barq and FurAffinity have their own logo pictures (public/assets) instead of an icon from simple-icons
const barq = { title: 'barq', slug: 'barq', image: '/assets/barq.webp' }
const furaffinity = { title: 'Fur Affinity', slug: 'furaffinity', image: '/assets/furaffinity.webp' }
const insta = 'radial-gradient(circle at 30% 107%, #fdf497 0%, #fd5949 45%, #d6249f 60%, #285aeb 90%)'

// per platform (see shared/platforms.js): [icon, tile background, logo colour] — styled after each site's own favicon
export const LOOK = {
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
