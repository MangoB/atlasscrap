# AtlasScrap

Interactive travel map and photo scrapbook that runs entirely in the browser. No backend: data lives in IndexedDB, with `.zip` backup and optional Google Drive backup.

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Plan and phases: [docs/PLAN.md](docs/PLAN.md)

## Development

Requires Node.js 22+.

```sh
npm install
npm run dev        # start the dev server
npm run lint       # ESLint + Prettier check
npm run check      # type-check (svelte-check on TypeScript 7)
npm test           # unit tests (vitest)
npm run build      # production build into dist/
```

## Map data

`public/geo/*.topo.json` is generated from [Natural Earth](https://www.naturalearthdata.com/) (public domain) and committed.

```sh
npm run geo:build   # download sources into .cache/geo and rebuild TopoJSON
npm run geo:verify  # check counts (Thailand 77, China 31, Japan 47), ids and Thai/English names
node scripts/icons.mjs  # redraw public/icons after changing the mascot
```

To add a country with subdivisions, follow [docs/ADD_COUNTRY.md](docs/ADD_COUNTRY.md).

## Deploy

Hosted on Cloudflare (Workers static assets, `wrangler.jsonc`), connected to this repository with Workers Builds: every push to `main` deploys production and other branches get preview URLs. Build command `npm run build`, deploy command `npx wrangler deploy`. Security headers live in `public/_headers`. The build also writes a service worker (`scripts/sw.mjs`): the app opens offline after the first visit, and a new version waits until the user presses Update.

CI (`.github/workflows/ci.yml`) runs lint, type-check, tests, geo verification and build on every pull request and push to `main`.

## Tests

```sh
npm test           # unit + integration (vitest)
npm run e2e        # end-to-end in Chromium against the production build served by wrangler (with _headers)
python3 scripts/fixtures/make.py   # regenerate synthetic test images (pip install pillow pillow-heif piexif)
```

`typescript` stays on 6 for ESLint only, until typescript-eslint supports 7. Set `CHROMIUM_PATH` to run the e2e tests in a Chromium that is already installed.

Test images in `tests/fixtures/` are synthetic; never commit personal photos (the repository is public).

## Third-party licences

`libheif-js` (HEIC decoding) is LGPL-3.0 and is loaded as a separate, lazily fetched module (`heic-*.js` + `libheif-*.wasm`). Map data: Natural Earth (public domain).
