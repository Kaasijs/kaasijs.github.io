# kaasijs.github.io

Personal site: Vue 3 + Vite + three.js on GitHub Pages, and a small photo server that the gallery loads its photos from.

```sh
npm install
npm run edit     # the photo server, http://localhost:8787 (needs .env, see Configuration)
npm run dev      # the site, http://localhost:8080
npm run build    # static site in dist/ (needs VITE_API_URL, see Going live)
npm test         # the photo server's tests
```

Both processes run while developing: the site asks the server for every photo. No Storage Box handy? Set `LOCAL_STORAGE_DIR` in `.env` to a plain folder with a `photos/originals/` inside and the server uses that instead.

## How it fits together

```
browser ── https://<domain>        GitHub Pages: the site and the /edit page, no photos at all
   │  every request carries the login cookie
   ▼
https://api.<domain> ── Cloudflare Tunnel ── home server: `npm run edit` (server/)
                                              └─ SFTP ──► Hetzner Storage Box: the master copy of every photo
```

The photos never touch GitHub: the build refuses to ship if any end up in `dist/` (`scripts/check-dist.mjs`). When the photo server is unreachable the gallery says the photos are offline and the rest of the site keeps working.

## Photos

The Storage Box holds `/photos/originals` (the JPGs, with their metadata inside), `/photos/web` (the WebP sizes the site loads) and `/photos/meta` (the index, the people registry, access lists and a `history/` of what was overwritten). The server never deletes anything on the box.

**Adding photos:** copy JPGs into `/photos/originals` with any SFTP tool. The server finds them within `SYNC_MINUTES` (10 by default) or straight away with **rescan** in `/edit`, reads their metadata and makes the WebPs. Photo ids are the file names, so a replaced image needs a new file name.

**Who sees what**

| | public photo | private photo |
| --- | --- | --- |
| anyone | yes | no, and its image answers 404 like a missing file |
| signed in with Discord, tagged in the photo or given access | yes | yes, that photo (marked "private") |
| admin (`ADMIN_DISCORD_IDS`) | yes | yes, and can edit everything |

A photo is private when it has the keyword `private` (set it in Lightroom or similar, or tick *private* in `/edit`); the word is never shown as a tag. For someone to recognise themselves in a photo, add them in `/edit` under **people** with their Discord user ID; their name in the photo's *people* then lets them in, and a photo's *access* field lets in others who are not in it.

Profile pictures for the people filter go in `public/profiles/<name in lowercase>.webp` (or `.png`); restart `npm run dev` after adding one.

## The editor

`/edit` (admins only; the **edit** chip in the navigation takes you there). Click photos to select them, shift-click for a range, or *select all shown*; search and the person, private and incomplete filters narrow the list.

- One photo selected: a form with every field. **save** writes it.
- Several selected: add changes (field, *set*, *add* or *remove*, value), **preview changes** to see exactly what changes per photo, then **apply**. Changes go through in groups of 25 and the report lists anything that failed.
- Fields: title, description (also the alt text), photographer, date taken, event, copyright, people, keywords, city, country, private, and access. Camera, lens and settings are read-only. People are suggested from the names found in the photos and in the registry.

Saving rewrites the XMP inside the original on the box. Before that the old file is kept in `DATA_DIR/backup` for 30 days, the result is read back and the upload is checked by hash. Nothing is written to the box unless `WRITE_TO_BOX=1`; without it the editor is read-only.

## Configuration

The photo server reads `.env` (copy `.env.example`; it is gitignored and holds secrets, so it is never committed). The site only has one setting, `VITE_API_URL`, in `.env.development` and `.env.production`; it is an address, not a secret, and those files are committed.

| variable | |
| --- | --- |
| `HETZNER_HOST`, `HETZNER_USER`, `HETZNER_SSH_KEY_PATH` | the Storage Box. Key login only, passwords are never used: `ssh-keygen -t ed25519 -f ~/.ssh/kaasijs_box`, add the public key to the box, and connect once by hand so its host key is recorded. On Windows write the path like `C:/Users/you/.ssh/kaasijs_box`, and make the key file readable by your account only or ssh refuses it: `icacls <key file> /inheritance:r`, then `icacls <key file> /grant:r "$env:USERNAME:(F)"`. The server says so in its log and in the editor when it cannot log in |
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

## Where things live

| | |
| --- | --- |
| `server/` | the photo server: sessions and Discord login, who may see what (`policy.mjs`), the Storage Box adapter, sync, the edit pipeline. Tests sit in `server/test/` |
| `shared/fields.js` | the editable fields, used by the server and the editor |
| `src/api.js`, `src/photoStore.js`, `src/usePhoto.js` | talking to the server, the shared list of photos and who is signed in, the photo dialog |
| `src/pages/`, `src/router.js` | home (`/`), gallery (`/gallery`), editor (`/edit`, loaded on demand) |
| `src/components/edit/` | the editor's pieces: picker, bulk bar, people tab |
| `src/styles/base.css` | design tokens (colours, shadows, radius), shared `.chip` and `.card`, page transition |
| `src/avatar.js`, `src/stage.js`, `src/components/AvatarViewer.vue` | the 3D avatar: materials, then lighting, outline and framing |
| `public/assets/`, `public/profiles/` | fonts, logo, backgrounds, avatar model and textures, profile pictures |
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
- **New photos:** copy them into `/photos/originals` on the box; they appear within 10 minutes, or at once with *rescan* in `/edit`.
- **Building the images yourself:** `docker build -f docker/api.Dockerfile -t ghcr.io/kaasijs/kaasijs-api .`, the same for web with `docker/web.Dockerfile`, then `docker push`. The site's api address is baked in from `.env.production` (override with `--build-arg VITE_API_URL=...`).
- To try everything locally, `docker compose up -d --build` in the project folder uses `docker-compose.yml`.
