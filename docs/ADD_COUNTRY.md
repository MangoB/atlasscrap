# Adding a country with provinces

Everything is data: no component needs a change. Japan (`JPN`) is the worked example.

## 1. Check the source data

The source is Natural Earth 10m admin-1 (public domain). Run `npm run geo:build` once so it is in `.cache/geo/`, then list the country:

```sh
node -e 'const g=JSON.parse(require("fs").readFileSync(".cache/geo/ne_10m_admin_1_states_provinces.geojson"));for(const f of g.features.filter(f=>f.properties.adm0_a3==="JPN"))console.log(f.properties.iso_3166_2,f.properties.name_en)'
```

Check, against an official list:

- the number of regions, and that every id is a real ISO 3166-2 code (`JP-13`). User data is stored under these ids, so they must not change later;
- that the borders are current. Vietnam, for example, still has 63 provinces in this source, from before the 2025 merger;
- that islands belong to the right region. The source draws Amami in Okinawa; `MOVE` in `scripts/geo/build.mjs` fixes it.

## 2. Add the registry entry (`src/lib/geo/registry.json`)

| Field | Meaning |
|---|---|
| `iso3`, `iso2` | ISO 3166-1 codes; region ids must start with `iso2-` |
| `name` | Thai and English name, the same as on the world map |
| `file`, `hiFile` | `geo/XXX.topo.json`, `geo/XXX.hi.topo.json` (written by the build) |
| `projection` | `mercator`, or `conicEqualArea` with `projectionParams` for wide countries |
| `fit` | optional `[[west, south], [east, north]]`: the frame, when far islands would shrink the mainland |
| `subdivisionLabel` | "จังหวัด" / "prefectures" |
| `total` | the official count, checked by `geo:verify` |
| `inset` | optional enlarged card: `ids`, `label`, `box` = `[x, y, size]` as fractions of the map |

## 3. Names

- Thai names: `scripts/geo/names-th.json`, one line per region id. A missing one fails `geo:verify`.
- Cities and sights people search for: `src/lib/geo/aliases.json` (`id`, `en`, `th`). List every common Thai spelling, also of the region's own name (โอซาก้า for โอซากะ): search matches letters, not sounds.

## 4. Islands (only if needed, `scripts/geo/build.mjs`)

- `MOVE`: gives islands to another region.
- `DROP`: leaves out far, tiny islands that would stretch a region's frame. A photo is fitted to that frame, so without this a photo in Tokyo would be spread over 1,000 km of sea.
- Add one point inside each island that must survive simplification to `ISLANDS` in `scripts/geo/verify.mjs`.

## 5. Data people already have

Nothing to migrate. Region ids of a country without a map are kept, and `parentId` is worked out again on export and import (`src/lib/db/validate.ts`), so older rows and backups stay valid.

## 6. Build and check

```sh
npm run geo:build    # also regenerates src/lib/geo/ids.ts; other countries' files must not change
npm run geo:verify
npm test && npm run e2e
```

Also add the `iso2` to the country map in `e2e/seed.ts`, and the count to README and `tests/stats.test.ts`.

Then open `#/map/XXX` on a wide and a narrow window: the mainland fills the frame, the inset covers no land, small regions can be selected. The stats page, search and share images pick the country up by themselves.

Size budget: at most 300 KB per file before gzip (Japan: 30 KB, `.hi` 49 KB).
