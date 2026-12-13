# AtlasScrap

Interactive travel map and photo scrapbook that runs entirely in the browser. No backend: data lives in IndexedDB, with `.zip` backup and optional Google Drive backup.

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Plan and phases: [docs/PLAN.md](docs/PLAN.md)

## Development

Requires Node.js 22+.

```sh
npm install
npm run dev        # start the dev server
npm run check      # type-check (svelte-check)
npm test           # unit tests (vitest)
npm run build      # production build into dist/
```

## Map data

`public/geo/*.topo.json` is generated from [Natural Earth](https://www.naturalearthdata.com/) (public domain) and committed.

```sh
npm run geo:build   # download sources into .cache/geo and rebuild TopoJSON
npm run geo:verify  # check counts (Thailand 77, China 31), ids and Thai/English names
```

To add a country with subdivisions: add an entry to `src/lib/geo/registry.json`, add Thai names to `scripts/geo/names-th.json`, then run both commands.

## Deploy

Every push to `main` builds and deploys to GitHub Pages (`.github/workflows/deploy.yml`). Repository setting: **Settings › Pages › Source = GitHub Actions**.
