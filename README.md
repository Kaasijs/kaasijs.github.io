# kaasijs.github.io

Personal site: Vue 3 + Vite + three.js on GitHub Pages, and a small photo server that the gallery loads its photos from.

```sh
npm install
npm run edit     # the photo server, http://localhost:8787 (needs .env, see Configuration)
npm run dev      # the site, http://localhost:8080
npm run build    # static site in dist/ (needs VITE_API_URL, see Going live)
npm test         # the photo server's tests
```

Both processes run while developing: the site asks the server for every photo. No Storage Box handy? Set `LOCAL_STORAGE_DIR` in `.env` to a plain folder with `website/photos/original/` inside and the server uses that instead.

## How it fits together

```
browser ── https://<domain>        GitHub Pages: the site and the /admin pages, no photos at all
   │  every request carries the login cookie
   ▼
https://api.<domain> ── Cloudflare Tunnel ── home server: `npm run edit` (server/)
                                              └─ SFTP ──► Hetzner Storage Box: the master copy of every photo
```

The photos never touch GitHub: the build refuses to ship if any end up in `dist/` (`scripts/check-dist.mjs`). When the photo server is unreachable the gallery says the photos are offline and the rest of the site keeps working.

## Photos

The Storage Box is laid out like this (the paths are all in `server/layout.mjs`):

```
/website/photos/original/      the JPGs, with their metadata inside
/website/photos/web/           the WebP sizes the site loads
/website/photos/index.json     a cache of the photos, rebuilt from the originals when missing
/website/photos/access.json    who may see which private photo
/website/people/<name>/        person.json (name, Discord ID, card) and the avatar .glb of that person
/website/trash/                what you remove (duplicates, replaced avatars) is moved here
/website/history/              the previous copy of every file the server overwrote
```

The server never deletes anything on the box. **Moving an older box** (the one with `/photos/...` and one `people.json`) is a one-time job, see *Moving the box to this layout* below.

**Adding photos:** copy JPGs into `/website/photos/original` with any SFTP tool. The server finds them within `SYNC_MINUTES` (10 by default) or straight away with **rescan** in `/admin/gallery`, reads their metadata and makes the WebPs. Photo ids are the file names, so a replaced image needs a new file name.

**Uploading photos:** in `/admin/gallery` press **upload photos** (or drop JPEGs on the page). Each file is checked, marked **private** (so nobody sees it until you have looked at it), put in `/website/photos/original` under a name that is free (`holiday.jpg` becomes `holiday-2.jpg` when taken, nothing is ever overwritten), confirmed on the box by its hash and added to the library with its WebPs. The new photos are selected afterwards, so one edit can make them public and fill in their details. JPEG only, 40 MB per photo, one at a time; the same file twice is refused. Needs `WRITE_TO_BOX=1`.

**Who sees what**

| | public photo | unlisted photo | private photo |
| --- | --- | --- | --- |
| anyone | yes | only with its link (`/gallery#photo-<id>`): it is in no list | no, and its image answers 404 like a missing file |
| signed in with Discord, tagged in the photo or given access | yes | only with its link | yes, that photo (marked "private") |
| admin (`ADMIN_DISCORD_IDS`) | yes | in the admin gallery, and with its link | yes, and can edit everything |

A photo's **visibility** is public, unlisted or private. It is stored as a keyword in the photo (`private` or `unlisted`; set it in Lightroom or similar, or in the editor) and the word is never shown as a tag; a file that says both is private. An unlisted photo appears in no list (gallery, home, people filter), not even for admins, but anyone who has its link can open it. A **favorite** (keyword `favorite`) is what the home page slideshow shows; with no favorites it shows the newest photos. For someone to recognise themselves in a photo, add them in `/admin/people` with their Discord user ID; their name in the photo's *people* then lets them in, and a photo's *access* field (shown for private photos) lets in others who are not in it.

Profile pictures go in `public/profiles/<name in lowercase>.webp`: they show in `/admin/people` and, for the person a signed-in Discord account is registered as, as the round picture in the navigation (its menu holds *sign out*; without a picture the first letter is shown).

## The editor

The admin area (admins only; the **admin** chip in the navigation takes you there, **exit admin** brings you back): `/admin/gallery` edits, uploads, sorts and downloads photos (and finds duplicates), and `/admin/people` is the people registry. The navigation keeps every button in place: the one for the page you are on is only grayed out, and the `admin` / `exit admin` chip always sits left of your picture. `/edit` still works and goes to the gallery.

Click a photo to edit it; the edit panel is always beside the grid, so the grid does not move when you pick one. Sort the list with the *sort* menu (newest or oldest). **Multi-select** is on while Shift is held, after pressing the *multi-select* button (a phone has no Shift key) and whenever two or more photos are selected; it ends when one is left. In multi-select clicks tick photos one by one, Shift-click ticks a run, and *select all shown* ticks everything loaded. Search and the visibility and incomplete filters narrow the list (search finds people by name too).

- One form for one photo or many. Each field shows what the photos share, or a dash when they differ ("Event: -"). Only the fields you change are sent: a changed field is set on every selected photo; in a list (people, keywords) names you add are added to all and names you remove are removed from all, and a dimmed name (only some photos have it) can be clicked to give it to all.
- One photo: **save** writes it. Several: the preview of what would change per photo follows your edits by itself and one **apply** button writes it. Changes go through in groups of 25 and the report lists anything that failed.
- **download** (in the panel and in the photo popup) gives the original JPEG, untouched: any GPS position and other metadata in the file go with it, to anyone who may see the photo. **move to trash** moves the originals to `/website/trash` on the box (nothing is deleted; move one back by hand and rescan to restore it).
- Fields: description (also the alt text), photographer, date taken, event, copyright, people, keywords, city, country, favorite, visibility (public, unlisted or private) and access (only for private photos). Favorite is a star: gold when on, and only available for public photos (making a photo unlisted or private switches it off). People mentioned in a photo can always view it, even when it is private (shown under *private*). People's names are always lowercase: they are lowercased when read and when written, and a file on the box that still has capitals changes the next time its people are edited. Camera, lens and settings are read-only. People are suggested from the names found in the photos and in the registry.

**Missing photos:** a photo whose file was deleted or moved on the box by hand shows as *missing* (admins only); a scan never forgets it. The *remove N missing* button next to *rescan* drops them all from the library (nothing is touched on the box).

**Duplicates:** the *duplicates* filter next to *missing a date or people* shows only photos that have a copy, group by group (the same file, or look-alikes: resized, re-exported or edited copies), the biggest file first. Every photo has a fingerprint (64 bits made from its small WebP, filled in during a scan; photos without one are still compared by file) and two photos with at most 6 differing bits and the same shape count as look-alikes. Pick the copies and use **move to trash** in the edit panel.

Saving rewrites the XMP inside the original on the box. Before that the old file is kept in `DATA_DIR/backup` for 30 days, the result is read back and the upload is checked by hash. Nothing is written to the box unless `WRITE_TO_BOX=1`; without it the editor is read-only.

## Person cards

Everyone in the people registry has a public card at `/card/<name>` (for example `https://www.kaasijs.com/card/rooni`; names are lowercase, any other spelling is redirected): the profile picture or their own 3D avatar, name, a tagline (80 characters, one line), a biography (3200, line breaks kept, always shown as plain text) and up to 12 links. A link has a platform (the eight on the home page, plus x, facebook, twitch, reddit, pinterest, snapchat, threads, whatsapp, steam, tumblr, patreon, kofi, soundcloud, mastodon, deviantart, artstation, furaffinity and barq, each styled after its own site; the list is `shared/platforms.js`), an optional text (40) and an http(s) address (300). `kaasijs` shows the site's own avatar. A name that is not in the registry shows a "nobody here" page. The name is on the left with a big avatar on the right; under it come the blocks the person chose, in their order: heading, text, spacer, biography, socials, pricesheet and projects blocks (a project is a card with a title, an optional chip like "in development", text, a link and a button with an optional platform icon), each kind as often as they like; there are also heading blocks (a big line of text), text blocks (plain writing on the background) and spacers (small, medium or large) to lay the page out, and a card saved with a heading of its own per block gets a heading block in front of it (a pricesheet item has a title, a price and an optional picture, shrunk to 800 pixels; an old card with a bio and links is read as such blocks). The background is a picture of exactly 754 x 754 pixels behind the whole card. Pictures are stored as `img-<hash>.webp` in the person's folder and only the ones a card uses are served. The profile picture is a file in `public/profiles` (`kaasijs.webp`) when you put one there; otherwise it is the person's Discord picture, fetched when they are registered in the people tab (needs `DISCORD_BOT_TOKEN`) or when they sign in, resized to 256 px and kept as `profile.webp` in their folder on the box (never fetched again once it is there). The Discord ID is never part of a card. `/admin/people` links every name to its card. Under the home page slideshow is the `kaasijs` card itself (edit it in the card editor). In a photo's popup the people show their profile picture and name, and a name with a card opens it.

| Who | May |
|---|---|
| anyone | read a card (`GET /api/cards/<name>`) and the avatar file (`/avatars/<hash>.glb`, only while a card uses it) |
| a signed-in person in the registry | edit their own card in **admin > card** (`/admin/card`); open the editor (`/admin/gallery`) with only the photos they are tagged in (private ones too), and change their **visibility** (public, unlisted, private) |
| an admin | everything, and edit any card via **admin > people > card** (`/admin/people/<name>/card`); only an admin adds or removes avatars |

A card can also have a **background** colour (`#rrggbb`), set in the card editor.

**Headpets.** Petting an avatar (the one on the home page is `kaasijs`'s, the one on a card is that person's) makes the Discord bot send that person a direct message, saying who petted (their display name, or their IP address when signed out) and on which page. Set `DISCORD_BOT_TOKEN` (the bot of the same Discord application) to switch it on; the person needs a `discord` ID in their `person.json`. One pet per IP address counts every `HEADPET_SECONDS` (10); more pets by the same visitor on the same page within 10 minutes edit the last message to "(5x)" instead of sending a new one. The API must sit behind a proxy that sets `X-Forwarded-For`.

A person cannot see, count, search or change any other photo: for them it answers exactly like a photo that does not exist. A change to any field but visibility is refused (403) for the whole request, and they cannot use duplicates, uploads, trash, people, scans or avatars. Making a photo non-public also switches its favorite mark off (the server does that). Each person has their own folder, `/website/people/<name>/person.json`: `{ "name", "discord"?, "card"?: { "tagline"?, "bio"?, "links"?, "background"?, "avatar"? } }`, written box first with the old copy in `/website/history/people`. A file that cannot be read (a typo in it, say) only hides that one person: the people tab lists the file and what is wrong, and the server will not overwrite it until you have fixed it. Folder names are the person's name made safe for the box (`mo chi` becomes `mo-chi`).

An avatar is one self-contained, uncompressed `.glb` (glTF 2, textures inside, at most 32 MB, checked by its header and length), uploaded by an admin on the card editor. It is stored in the person's folder as `avatar-<16 hex of its hash>.glb` (never overwritten; a removed or replaced one moves to `/website/trash`) and shown on the card with the site's cel shading and outline. The head follows the cursor and is petted like the home avatar when the model has bones named `Head` and `Neck` and morph targets `Blink` and `Happy`; without them it just stands there.

## Configuration

The photo server reads `.env` (copy `.env.example`; it is gitignored and holds secrets, so it is never committed). The site only has one setting, `VITE_API_URL`, in `.env.development` and `.env.production`; it is an address, not a secret, and those files are committed.

| variable | |
| --- | --- |
| `HETZNER_HOST`, `HETZNER_USER`, `HETZNER_SSH_KEY_PATH` | the Storage Box. Key login only, passwords are never used: `ssh-keygen -t ed25519 -f ~/.ssh/kaasijs_box`, add the public key to the box, and connect once by hand so its host key is recorded. On Windows write the path like `C:/Users/you/.ssh/kaasijs_box`, and make the key file readable by your account only or ssh refuses it: `icacls <key file> /inheritance:r`, then `icacls <key file> /grant:r "$env:USERNAME:(F)"`. The server says so in its log and in the editor when it cannot log in. **Speed:** every call to the box is a login (about 0.5 s for ssh, 0.9 s for sftp). On Linux and macOS the server keeps one connection open (for two minutes after its last use) and sends every call through it, which brings an ssh call to 0.07 s and a save from about 3 s to about 1 s. Windows' OpenSSH cannot share a connection, so there a card save takes about 2 s: run the server in WSL or Docker for the quicker one. The photo list on the box (`index.json`) is a cache, so edits, uploads and trashing do not wait for it: it is saved in the background about five seconds after the last change (a bulk edit is one upload) and when the server stops |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | a Discord application (https://discord.com/developers/applications) with `<BASE_URL>/auth/callback` as a redirect |
| `SESSION_SECRET` | 32 or more random characters. Changing it signs everyone out |
| `ADMIN_DISCORD_IDS` | Discord user IDs (comma separated) that may edit |
| `BASE_URL` | the public address of the server, `https://api.<domain>` in production |
| `SITE_ORIGINS` | the website's address(es) allowed to call it, `https://<domain>` in production |
| `WRITE_TO_BOX` | `1` lets the editor change the box |
| `DATA_DIR`, `SYNC_MINUTES`, `HOST`, `PORT`, `LOCAL_STORAGE_DIR` | optional, see `.env.example` |

`npm run reindex` re-reads every original on the box and rebuilds the index.

## Going live

The site is nothing without the photo server, so set that up first and deploy the site last. Each of these is done by hand:

1. Register a domain and use Cloudflare for its DNS.
2. GitHub, Settings, Pages: set the custom domain and add the DNS records GitHub lists (leave them "DNS only" so it can issue the certificate), then enforce HTTPS.
3. Home server: Node 22+, Perl (exiftool needs it outside Windows), OpenSSH, the Storage Box key, a checkout with a full `npm ci`, and a `.env` as above (`BASE_URL=https://api.<domain>`, `SITE_ORIGINS=https://<domain>`, `WRITE_TO_BOX=1`). Run `npm run edit` as a service.
4. Cloudflare Tunnel: create one, run the `cloudflared service install` command it shows on the home server and point `api.<domain>` at `http://127.0.0.1:8787`. Keep Bot Fight Mode off for that hostname and add a Cache Rule that bypasses the cache for `/api/*` and `/auth/*` (never turn on "Cache Everything").
5. Discord: add `https://api.<domain>/auth/callback` as a redirect.
6. Check `https://api.<domain>/api/photos` answers, then create `.env.production` containing `VITE_API_URL=https://api.<domain>` and push. The build stops when that address is missing or not https, so a broken site is never published.

GitHub Pages cannot rewrite URLs, so the build copies `index.html` to `404.html`: a link straight to `/gallery` gets the app and the router shows the right page.

Public images are cached for 5 minutes, so a photo that just became private can linger in a cache for that long.

## Moving the box to this layout

Only needed once, for a box that still has `/photos/originals`, `/photos/meta/people.json` and so on. Everything is **moved** (nothing is copied or deleted), every move is written to a manifest, and a dry run comes first.

1. Stop the photo server (the dev one, and the container on the home server): the old and the new layout must never be used at the same time.
2. `npm run migrate-box` shows what would move and which people it found. It also repairs a missing comma in the old people file and tells you about Discord IDs that are not IDs (like a leftover `YOUR_DISCORD_USER_ID`).
3. `npm run migrate-box -- --apply` does it (`WRITE_TO_BOX=1` in `.env`). The manifest is saved in `DATA_DIR` and in `/website/history`.
4. Start the **new** server version. To go back: `npm run migrate-box -- --undo <manifest.json> --apply`, and start the old one.

## Where things live

| | |
| --- | --- |
| `server/` | the photo server: sessions and Discord login, who may see what (`policy.mjs`), the Storage Box adapter, sync, the edit pipeline. Tests sit in `server/test/` |
| `shared/fields.js` | the editable fields, used by the server and the editor |
| `src/api.js`, `src/photoStore.js`, `src/usePhoto.js` | talking to the server, the shared list of photos and who is signed in, the photo dialog |
| `src/pages/`, `src/router.js` | home (`/`), gallery (`/gallery`, sortable), a person's card (`/card/<name>`), admin (`/admin/gallery`, `/admin/people` and `/admin/card`, loaded on demand) |
| `src/components/edit/` | the editor's pieces: admin frame, picker, edit form (`BulkBar`), upload box, people tab |
| `src/styles/base.css` | design tokens (colours, shadows, radius), shared `.chip` and `.card`, page transition |
| `src/avatar.js`, `src/stage.js`, `src/components/AvatarViewer.vue` | the 3D avatar: materials, then lighting, outline and framing |
| `public/assets/`, `public/profiles/` | fonts, logo, backgrounds, avatar model and textures, profile pictures |
| `server/layout.mjs`, `scripts/migrate-box.mjs` | every path on the Storage Box in one file, and the one-time move from the old layout |
| `scripts/check-dist.mjs` | runs after every build and fails it if a photo or its details are in `dist/` |

## Install on the home server (Docker)

Two images, `ghcr.io/kaasijs/kaasijs-web` (the site, port 5000) and `ghcr.io/kaasijs/kaasijs-api` (the photo server, port 8787), built from `docker/web.Dockerfile` and `docker/api.Dockerfile`. The photos stay on the Storage Box; the api container only needs ssh and your key. Needs Docker and a caddy-docker-proxy on an external network called `caddy`.

1. Make `/opt/website/` with:
   - `.env`, from `.env.example`: `BASE_URL=https://api.kaasijs.com`, `SITE_ORIGINS=https://kaasijs.com`, the Hetzner host and user, the Discord and session secrets, `ADMIN_DISCORD_IDS`, and `WRITE_TO_BOX=1` when edits should be allowed. The container sets the key path, data folder and listen address itself.
   - `box_key`, the Storage Box private key, readable by uid 1000 (`chown 1000 box_key && chmod 600 box_key`).
   - `docker-compose.yml`, a copy of `docker/compose.example.yml`.
2. If the packages are private: `docker login ghcr.io` with a token that can read packages.
3. `docker compose pull && docker compose up -d`. Caddy picks up the labels: `kaasijs.com` is the site, `www` redirects to it, `api.kaasijs.com` is the API.
4. In the Discord developer portal add the redirect `https://api.kaasijs.com/auth/callback`.

kaasijs.github.io forwards to https://kaasijs.com, so keep Caddy pointing kaasijs.com at the container, never back at GitHub Pages.

## Maintain it

- **Update:** `docker compose pull && docker compose up -d` in `/opt/website/`. To pin a version use a tag (`:abc1234`) instead of `:latest`; roll back by putting the old tag back.
- **Logs and health:** `docker compose logs -f api`; `docker compose ps` shows the healthcheck. A failed Storage Box login is logged with a plain-words hint and shown in the editor.
- **Change settings:** edit `/opt/website/.env`, then `docker compose up -d --force-recreate api`. A new `SESSION_SECRET` signs everyone out.
- **Backups:** the box is the master copy. The `data` volume only holds the WebP cache, the index and edit backups (kept 30 days); losing it costs a rescan, not photos.
- **New photos:** copy them into `/website/photos/original` on the box; they appear within 10 minutes, or at once with *rescan* in `/admin/gallery`.
- **Building the images yourself:** `docker build -f docker/api.Dockerfile -t ghcr.io/kaasijs/kaasijs-api .`, the same for web with `docker/web.Dockerfile`, then `docker push`. The site's api address is baked in from `.env.production` (override with `--build-arg VITE_API_URL=...`).
- To try everything locally, `docker compose up -d --build` in the project folder uses `docker-compose.yml`.
