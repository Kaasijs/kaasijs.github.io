# kaasijs.github.io

Personal site: Vue 3 + Vite + three.js, deployed to GitHub Pages by `.github/workflows/deploy.yml`.

```sh
npm install
npm run dev      # http://localhost:8080
npm run build    # static site in dist/
```

## Hosting

GitHub Pages cannot rewrite URLs, so the build copies `index.html` to `404.html`: a link straight to `/gallery` gets the app, and the router shows the right page.

## Photos

Drop JPGs into `public/photos/` and tag them in any photo tool (Lightroom, digiKam, exiftool, ...):

- **People in image** (XMP `PersonInImage`): the gallery filters and searches on these names
- Title, Creator, City, Country, Keywords, plus the capture date and camera data the camera already wrote

`npm run dev` and `npm run build` read that metadata (`scripts/build-index.mjs`) into `src/photos.json`, `src/recent.json` and `src/people.json`, so there is nothing else to edit.
To add people from the command line (the vendored exiftool, no install needed; Windows PowerShell):

```powershell
node_modules\exiftool-vendored.exe\bin\exiftool.exe -overwrite_original -XMP-iptcExt:PersonInImage+=Luna -XMP-iptcExt:PersonInImage+=Mochi public\photos\photo.jpg
```

`+=` adds a name, `=` replaces them all. Tagging a whole folder at once works too (`public\photos\*.jpg`).
Profile pictures for the people filter go in `public/profiles/<name in lowercase>.webp` (or `.png`).

## Where things live

| | |
| --- | --- |
| `src/styles/base.css` | design tokens (colours, shadows, radius), shared `.chip` and `.card`, page transition |
| `src/router.js`, `src/pages/` | vue-router: the home page (`/`) and the photo page (`/gallery`), plus the page transition |
| `src/avatar.js`, `src/stage.js`, `src/components/AvatarViewer.vue` | the 3D avatar: materials, then lighting, outline and framing |
| `public/assets/` | fonts, logo, backgrounds, avatar model and textures |
