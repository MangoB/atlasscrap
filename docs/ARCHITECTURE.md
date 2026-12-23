# AtlasScrap: Architecture

> เวอร์ชัน 1.0 · 14 ธ.ค. 2026 · สถานะ: รอ Mango รีวิว
> หลักการ: 100% client-side, local-first, ไม่มี backend, โฮสต์เป็น static site ฟรี

---

## 1. เป้าหมายและข้อจำกัด

| หัวข้อ | ข้อตกลง |
|---|---|
| แพลตฟอร์มหลัก | PC (Chrome / Edge / Firefox / Safari) ใช้บนมือถือได้เป็น bonus |
| Backend | ไม่มี ข้อมูลทั้งหมดอยู่ในเบราว์เซอร์ของผู้ใช้ |
| โฮสต์ | Cloudflare (Workers static assets, ฟรี) โดเมนแยกของตัวเอง `atlasscrap.<account>.workers.dev` |
| ภาษา | UI และชื่อสถานที่ 2 ภาษา (ไทย / English) |
| Cloud | Google Drive ของผู้ใช้เอง แบบกดแบ็กอัป/กู้คืนเอง |

---

## 2. Tech Stack

| ส่วน | ไลบรารี (เวอร์ชัน ณ 13 ธ.ค. 2026) | เหตุผล |
|---|---|---|
| Build | `vite` 8.x + TypeScript | build เป็นไฟล์ static ล้วน |
| UI | `svelte` 5.x (Vite SPA ไม่ใช้ SvelteKit) | bundle เล็ก, ลื่นกับ SVG หลายร้อย path |
| แผนที่ | `d3-geo` 3.x, `d3-zoom`, `topojson-client` 3.x | วาด path เอง ไม่ต้องมี tile server, ใช้ `clipPath` ทำ photo mask ได้ตรงๆ |
| เตรียมข้อมูลแผนที่ | `mapshaper` (dev only) | simplify และแปลงเป็น TopoJSON |
| ฐานข้อมูล | `dexie` 4.x | IndexedDB wrapper, เก็บ `Blob`, schema migration, `liveQuery` |
| ย่อรูป | Native: `createImageBitmap` + `OffscreenCanvas` ใน Web Worker | ไม่ต้องพึ่งไลบรารี, ไม่บล็อก UI |
| HEIC | `libheif-js` (lazy import + .wasm) | โหลดเฉพาะเมื่อเบราว์เซอร์ถอด HEIC เองไม่ได้ |
| EXIF | `exifr` (lite build) | อ่านวันที่ถ่ายก่อนย่อรูป |
| Validation | `valibot` | ตรวจข้อมูลจาก zip ที่ import (เล็ก ~2 KB gzip) |
| Zip | `@zip.js/zip.js` 2.x | อ่าน/เขียนแบบ streaming, ไม่โหลดทั้งไฟล์เข้า RAM, รองรับ Zip64 |
| PWA | `vite-plugin-pwa` | ใช้ offline และติดตั้งเป็นแอปได้ |
| ฟอนต์ | `@fontsource` (Thai + Latin) self-host | ใช้ offline ได้ และวาดลง Canvas ตอน export ได้แน่นอน |
| Google | Google Identity Services (token model) + Drive REST v3 ผ่าน `fetch` | ไม่ต้องใช้ `gapi` |
| Test | `vitest` + `fake-indexeddb` | ทดสอบ logic ล้วนและ backup round-trip |

ไม่ใช้: MapLibre / Leaflet (ทำ mask รายพื้นที่และ export ความละเอียดสูงยาก), `html-to-image` (export ไม่แน่นอน), state library (ใช้ Svelte runes + Dexie `liveQuery` พอ), i18n library (dictionary + ฟังก์ชัน `t()` เล็กๆ พอ)

---

## 3. โครงสร้างโปรเจ็ค

```
atlasscrap/
├─ scripts/geo/            # สคริปต์ build ข้อมูลแผนที่ (Node + mapshaper), ไม่ถูก bundle
├─ public/geo/             # TopoJSON ที่ build แล้ว: world.topo.json, THA.topo.json, CHN.topo.json
├─ src/
│  ├─ app/                 # App shell, hash router, layout, หน้า (Map / Trip / Dashboard / Settings)
│  ├─ lib/
│  │  ├─ db/               # Dexie schema, migrations, repositories (trips, regions, photos)
│  │  ├─ geo/              # country registry, TopoJSON loader + cache, projections
│  │  ├─ map/              # MapView, RegionLayer, MaskLayer, zoom/drill-down
│  │  ├─ photos/           # ingest pipeline, photo.worker.ts, object URL cache
│  │  ├─ trips/            # trip editor, companions autocomplete
│  │  ├─ mask/             # mask editor (pan/zoom ภายในรูปทรง) + mask math
│  │  ├─ stats/            # ฟังก์ชันคำนวณสถิติ (pure)
│  │  ├─ export/           # Canvas renderer สำหรับภาพโซเชียล
│  │  ├─ backup/           # zip export/import, schema validation
│  │  ├─ sync/drive/       # GIS token, Drive upload/list/download
│  │  └─ i18n/             # th.json, en.json, t()
│  └─ main.ts
└─ tests/
```

กฎการแบ่งชั้น: `lib/*` ไม่ import จาก `app/`, โมดูล logic (stats, mask math, backup, geo) ไม่ผูกกับ Svelte เพื่อให้ทดสอบได้และย้าย framework ได้ถ้าจำเป็น

---

## 4. ข้อมูลแผนที่ (Geo Data)

### 4.1 แหล่งข้อมูล
- ระดับโลก: Natural Earth Admin-0 (public domain) ใช้ 50m สำหรับแสดงผล
- ไทยและจีน: Natural Earth Admin-1 10m ถ้าคุณภาพไม่พอใช้ geoBoundaries ADM1 (CC BY 4.0, ต้องใส่ attribution)
- ห้ามใช้ GADM (ห้ามใช้เชิงพาณิชย์)

### 4.2 รหัสพื้นที่ (Region ID)
ใช้มาตรฐาน ISO ไม่ผูกกับแหล่งข้อมูล ข้อมูลผู้ใช้จึงไม่พังเมื่อเปลี่ยนไฟล์แผนที่

| ระดับ | รูปแบบ | ตัวอย่าง |
|---|---|---|
| ประเทศ / ดินแดน | ISO 3166-1 alpha-3 (ถ้าไม่มี ISO ใช้ `ADM0_A3` ของ Natural Earth เช่น `KOS`, `SOL`, `CYN`, `KAS`) | `THA`, `CHN`, `TWN`, `HKG`, `MAC` |
| จังหวัด / มณฑล | ISO 3166-2 | `TH-10` (กรุงเทพฯ), `TH-50` (เชียงใหม่), `CN-GD` (กวางตุ้ง) |

หมายเหตุ: ดินแดนออสเตรเลียที่ใช้รหัส `AUS` ร่วมกัน (เกาะคริสต์มาส, หมู่เกาะโคโคส, แอชมอร์และคาร์เทียร์) ถูกรวมเข้ากับ `AUS` ทำให้ข้อมูลต้นทาง 242 รายการเหลือ 240 พื้นที่

### 4.3 ขอบเขตและการนับ
- ไทย: 77 พื้นที่ (76 จังหวัด + กรุงเทพมหานคร) ไม่รวมพัทยา (`TH-S`)
- จีน: 31 พื้นที่ระดับมณฑลของจีนแผ่นดินใหญ่ (22 มณฑล, 5 เขตปกครองตนเอง, 4 นครปกครองโดยตรง)
- ไต้หวัน ฮ่องกง มาเก๊า แสดงและนับแยกในระดับโลก ไม่วาดเส้นเก้าเส้นประ
- ตัวหารระดับประเทศ: 195 (สมาชิก UN 193 + ผู้สังเกตการณ์ 2) ดินแดนอื่น (ไต้หวัน ฮ่องกง มาเก๊า กรีนแลนด์ ฯลฯ) ระบายได้และนับเป็นหมวด "ดินแดนอื่นๆ" แยก
- ประเทศที่ยังไม่มีข้อมูลจังหวัด: ระบายได้เฉพาะระดับประเทศ

### 4.4 Pipeline (`scripts/geo/`)
1. ดาวน์โหลด shapefile/GeoJSON ต้นฉบับ
2. map field ให้เป็น `{ id, name_th, name_en }` (Natural Earth มี `NAME_TH` อยู่แล้ว ตรวจและเติมที่ขาด)
3. `mapshaper` simplify (เก็บเกาะเล็กไว้ด้วย `keep-shapes`) แล้วส่งออก TopoJSON
4. เป้าหมายขนาด: `world` ≤ 400 KB, ต่อประเทศ ≤ 300 KB (ก่อน gzip)
5. simplify: world 25%, ประเทศ (แสดงผล) 20%, `.hi` 40% ทดสอบแล้วว่า 10% ทำให้เกาะลันตาหาย; `geo:verify` ตรวจว่าเกาะสำคัญยังอยู่และจังหวัดต่อกันไม่มีช่องว่าง
6. ข้อจำกัดที่รู้: เกาะเต่าไม่มีในข้อมูล Natural Earth 10m ต้นทาง (ถ้าต้องการต้องเปลี่ยนแหล่งข้อมูลไทยเป็น geoBoundaries)
7. ต่อประเทศมี 2 ระดับ: `THA.topo.json` (แสดงผล) และ `THA.hi.topo.json` (ใช้ตอน export, lazy)

### 4.5 Country Registry
```ts
// lib/geo/registry.ts
type CountryGeo = {
  iso3: string;            // 'THA'
  file: string;            // 'geo/THA.topo.json'
  hiFile?: string;
  projection: 'mercator' | 'conicEqualArea';
  projectionParams?: Record<string, number[]>;
  subdivisionLabel: { th: string; en: string }; // 'จังหวัด' / 'provinces' (ใช้ในประโยค)
  total: number;           // 77
};
```
การเพิ่มประเทศใหม่ = รัน pipeline + เพิ่ม 1 entry ใน registry ไม่ต้องแก้โค้ดส่วนอื่น

### 4.6 Projection
- โลก: `geoEqualEarth`
- ไทย: `geoMercator` แบบ `fitSize`
- จีน: `geoConicEqualArea` (parallels 25°, 47°, rotate −105°) ให้รูปทรงไม่บิด

---

## 5. Data Model (Dexie)

```ts
// สถานะของพื้นที่ (1 แถวต่อพื้นที่ที่ผู้ใช้เคยแตะ)
interface RegionState {
  regionId: string;              // 'TH-50'
  parentId: string | null;       // 'THA' หรือ null ถ้าเป็นประเทศ
  status: 'none' | 'visited' | 'lived' | 'want';
  color?: string;                // override สีเอง (ถ้าไม่ตั้ง ใช้สีตาม status)
  mask?: RegionMask;             // รูปแรก + collage อีกได้ถึง 3 รูป (docs/PHASE5.md)
  updatedAt: number;
}

interface RegionMask {
  photoId: string;
  offsetX: number;               // เลื่อนจากจุดกึ่งกลาง bbox, หน่วย = สัดส่วนของ bbox
  offsetY: number;
  scale: number;                 // 1 = cover พอดี bbox
  rotation?: number;             // สำรองไว้, Phase 2 ยังไม่ทำ UI
}

// ทริป (แยกจากพื้นที่: 1 ทริปครอบได้หลายพื้นที่, 1 พื้นที่มีได้หลายทริป)
interface Trip {
  id: string;                    // crypto.randomUUID()
  title: string;
  startDate: string;             // 'YYYY-MM-DD' หรือ 'YYYY-MM' หรือ 'YYYY' (รองรับจำวันไม่ได้)
  endDate?: string;
  year: number;                  // คำนวณจาก startDate เพื่อ index
  regionIds: string[];           // ['TH-50', 'TH-57']
  companions: string[];          // tag อิสระ
  note: string;                  // บันทึกภาพรวม
  coverPhotoId?: string;
  createdAt: number;
  updatedAt: number;
}

interface Photo {
  id: string;
  tripId?: string;               // optional: Phase 2 อัปโหลดรูปให้พื้นที่โดยไม่มีทริปได้
  caption: string;
  takenAt?: string;              // จาก EXIF "YYYY:MM:DD hh:mm:ss" เวลาท้องถิ่นของกล้อง
  takenOffset?: string;          // "+07:00" ถ้ากล้องบันทึกไว้
  width: number;
  height: number;
  mime: 'image/webp' | 'image/jpeg';
  bytes: number;
  sha256: string;                // ของไฟล์ต้นฉบับ ใช้กันอัปโหลดซ้ำ
  order: number;
  createdAt: number;
  updatedAt: number;
}

// Tombstone: แถวที่ถูกลบเหลือแค่นี้ (ไม่มี field ที่ index) จึงหลุดจาก index เช่น *companions อัตโนมัติ
// spike ยืนยันแล้วว่าถ้าเก็บทั้งแถว ชื่อผู้ร่วมทางของทริปที่ลบยังโผล่ใน autocomplete
type Tombstone<K extends string> = { [P in K]: string } & { updatedAt: number; deleted: true };
type RegionRow = RegionState | Tombstone<'regionId'>;
type TripRow = Trip | Tombstone<'id'>;
type PhotoRow = Photo | Tombstone<'id'>;   // ลบรูป = tombstone + ลบ photoBlobs ทันที

// แยก Blob ออกจาก metadata เพื่อให้ query รายการรูปไม่ต้องโหลดไฟล์รูป
interface PhotoBlob {
  photoId: string;
  variant: 'display' | 'thumb';
  blob: Blob;
}

// ค่าเฉพาะเครื่อง (lastBackupAt, backupSnoozeUntil, firstRunDone, eraDisplay) ไม่อยู่ใน backup
interface Setting { key: string; value: unknown; }

// ใช้ระหว่าง import เท่านั้น ไม่ export
interface ImportStagingBlob { photoId: string; variant: 'display' | 'thumb'; blob: Blob; }
```

```ts
db.version(1).stores({
  regions:    'regionId, parentId, status, updatedAt',
  trips:      'id, year, startDate, *regionIds, *companions, updatedAt',
  photos:     'id, tripId, sha256, updatedAt',
  photoBlobs: '[photoId+variant]',
  settings:   'key',
  importStaging: '[photoId+variant]',
});
db.version(2).stores({ companions: 'key, updatedAt' }); // Phase 5: ตารางใหม่ ไม่แปลงข้อมูลเดิม
```
- Dexie version กับ `schemaVersion` ของ backup เป็นคนละตัวเลข, v1 ตายตัวเมื่อปล่อยใช้งาน, backup ที่ `schemaVersion` ใหม่กว่าแอป = ปฏิเสธ, เก่ากว่า = ผ่าน `migrate[n]` ทีละขั้น (มี test ทุกขั้น)
- ลบทุกอย่างผ่าน service (`deleteTrip`, `deletePhoto`) เท่านั้น

กติกาสถานะ:
- เพิ่มทริปที่มีพื้นที่ X: ถ้า X เป็น `none` หรือ `want` จะเปลี่ยนเป็น `visited` อัตโนมัติ (ผู้ใช้แก้ทีหลังได้)
- สถานะที่แสดงของประเทศ = ค่าสูงสุดของสถานะตัวเองกับทุกจังหวัด ตามลำดับ `lived > visited > want > none` (คำนวณ ไม่ได้เก็บ) เช่นเคยอยู่กรุงเทพฯ ทำให้ไทยเป็น "เคยอยู่"
- ลบทริปหรือเอาพื้นที่ออกจากทริป สถานะไม่เปลี่ยน
- id ที่ไม่มีในแผนที่ (เช่นจากข้อมูลเวอร์ชันเก่า) เก็บไว้ ไม่นับ และแสดงใน Settings ไม่ลบข้อมูลผู้ใช้
- ทริปเก็บชื่อ companions เป็นข้อความ, autocomplete ดึงจาก index `*companions`; ตาราง `companions` (Dexie v2) เก็บเฉพาะสีและรูปเล็กต่อชื่อ แถวที่ไม่มีทริปไหนเอ่ยชื่อแล้วถูกลบตอนเปิดแอป จึงไม่ต้องมี tombstone

---

## 6. การแสดงผลแผนที่

- 1 พื้นที่ = 1 `<path>` ใน SVG, สีตาม status (มี palette กลาง ปรับได้ใน Settings)
- พื้นที่ที่มี mask: `<clipPath id="clip-TH-50">` + `<image href={thumbURL}>` วาง transform ตาม `RegionMask`
- รูปบนแผนที่ใช้ `thumb` เสมอ (ด้านยาว 512px) เพื่อให้ลื่น
- Zoom/pan ด้วย `d3-zoom` บน `<g>` เดียว
- Drill-down: คลิกประเทศที่มีใน registry แล้วโหลด TopoJSON (cache ใน memory) และ animate เข้า bbox, มี breadcrumb `World › Thailand` สำหรับย้อนกลับ
- Object URL ของรูปจัดการผ่าน cache กลาง (`lib/photos/urlCache.ts`) ที่ `revokeObjectURL` เมื่อไม่ใช้ เพื่อกัน memory leak

### Mask math (ใช้ร่วมกันทั้ง SVG และ Canvas)
```
bbox     = path.bounds(feature)                     // พิกัดหลัง projection
cover    = max(bbox.w / img.w, bbox.h / img.h)      // ขนาดที่ทำให้รูปคลุม bbox พอดี
s        = cover * mask.scale
center   = bbox.center + (mask.offsetX * bbox.w, mask.offsetY * bbox.h)
imgRect  = { x: center.x - img.w*s/2, y: center.y - img.h*s/2, w: img.w*s, h: img.h*s }
```
ค่าเป็นสัดส่วนของ bbox จึงได้ผลเหมือนกันทุกขนาดภาพ export

---

## 7. Photo Pipeline (Web Worker)

```
File
 ├─ sha256 (crypto.subtle) → ถ้าซ้ำในทริปเดียวกัน ข้ามและเสนอ "เพิ่มอยู่ดี"
 ├─ exifr (`exifr/dist/lite.esm.mjs`, reviveValues:false): เก็บ DateTimeOriginal + OffsetTimeOriginal เป็น string เท่านั้น
 ├─ createImageBitmap(file, { imageOrientation: 'from-image' })  ← ลองก่อนเสมอ (Safari ถอด HEIC เองได้)
 │    └─ ล้มเหลวและเป็น HEIC → lazy import libheif-js (+ .wasm) → ImageData → ImageBitmap
 ├─ display: ด้านยาว 2048px, WebP q0.80 (ตรวจครั้งเดียวด้วย canvas 1×1 หลัง getContext; ไม่ได้ → JPEG q0.82)
 ├─ thumb:   ด้านยาว 512px, WebP q0.75
 └─ bitmap.close() ใน finally, timeout ต่อรูป
```
- `libheif-js` แทน `heic-to`: spike พบว่าเร็วกว่าและไม่ต้องใช้ blob worker (ยืนยันภายใต้ CSP จริงใน Phase 1 ขั้น 1A) ทั้งคู่เป็น LGPL-3.0 ใช้เป็น chunk แยก
- `exifr` ไม่มีรุ่นใหม่ตั้งแต่ 2022 (ความเสี่ยงที่ต้องติดตาม)
- Chromium หมุนรูปตาม EXIF ให้เสมอ (JPEG) ไม่หมุนเอง, HEIC ที่หมุนยังไม่ได้ทดสอบ
- การ re-encode ตัด EXIF ทั้งหมดรวมถึง GPS โดยธรรมชาติ (ความเป็นส่วนตัว)
- ไม่เก็บไฟล์ต้นฉบับ
- วัดจริง (WebP): display ~350 KB + thumb ~24 KB ต่อรูป 12MP, HEIC สูงสุด ~0.6 MB; 500 รูป ≈ 200–300 MB
- ประมวลผลทีละ 2 รูปพร้อมกัน แสดง progress

---

## 8. Storage และความปลอดภัยของข้อมูล

- เรียก `navigator.storage.persist()` ครั้งแรกที่ผู้ใช้บันทึกข้อมูล
- หน้า Settings แสดง `navigator.storage.estimate()` (ใช้ไปเท่าไร / โควตา)
- เตือนแบ็กอัปเมื่อมีการเปลี่ยนแปลงและไม่ได้แบ็กอัปเกิน 14 วัน (สำคัญบน iOS Safari ที่อาจลบข้อมูลถ้าไม่ได้เปิดเว็บ ~7 วัน)
- Schema migration ผ่าน `db.version(n).upgrade()` เท่านั้น

---

## 9. Backup Format (.zip)

```
atlasscrap-backup-2026-12-14.zip
├─ manifest.json        { app: 'atlasscrap', schemaVersion: 3, exportedAt, counts, appVersion }
├─ data/regions.json
├─ data/trips.json
├─ data/photos.json
├─ data/companions.json # ตั้งแต่ schemaVersion 3
└─ photos/
   ├─ {photoId}.webp          # display
   └─ thumb/{photoId}.webp
```
- รูปบีบอัดแล้ว จึงเก็บใน zip แบบ `level: 0` (store) ให้เร็ว
- Export แบบ streaming ลงไฟล์ (ใช้ `showSaveFilePicker` ถ้ามี, ไม่มีก็ดาวน์โหลด Blob)
- Import: ตรวจ `manifest.app` และ `schemaVersion` → migrate ถ้าเวอร์ชันเก่า → ให้เลือก
  - **แทนที่ทั้งหมด** (ล้างแล้วใส่ใหม่ใน transaction เดียว)
  - **รวม (merge)**: ต่อ record เลือกตัวที่ `updatedAt` ใหม่กว่า, เคารพ tombstone
- Settings เป็นค่าเฉพาะเครื่อง ไม่อยู่ใน backup
- Export ตรวจ limit ของ import ก่อน (zip ≤ 4 GiB, entries ≤ 20,050, photos ≤ 10,000) ถ้าเกินปฏิเสธพร้อมข้อความ เพื่อให้แอปนำเข้า backup ของตัวเองได้เสมอ
- Import ทำใน Worker: validate (valibot) ทั้งหมดก่อน → อ่านรูปลงตาราง `importStaging` (นอก transaction) → สลับเข้าตารางจริงใน transaction เดียว → ล้าง staging, เริ่ม import ใหม่ล้าง staging ค้างเสมอ
- ห้ามอ่าน zip (I/O ที่ไม่ใช่ IndexedDB) ใน Dexie transaction: spike พบ `PrematureCommitError` และเขียนไม่ครบ
- staging ใช้เพื่อประหยัด RAM (+217 MB แทน +378 MB ที่ 300 MB) ส่วนความ atomic ได้จาก transaction เดียวตอนสลับ

---

## 10. Google Drive (แบ็กอัป/กู้คืนแบบกดเอง)

- โหลด `https://accounts.google.com/gsi/client` แบบ lazy เมื่อผู้ใช้กด “เข้าสู่ระบบด้วย Google” เท่านั้น แล้วเปิด popup ต่อทันทีในการกดครั้งเดียวกัน (ถ้าเบราว์เซอร์บล็อก การกดครั้งที่สองเปิดได้ทันที)
- สถานะล็อกอินอยู่ที่เดียว (`src/app/account.svelte.ts`) แถบบนและหน้าตั้งค่าแสดงตรงกันเสมอ
- จำเฉพาะอีเมลที่ใช้ล่าสุด (settings `driveAccount` อ่านจาก Drive `about.get`) เพื่อเชื่อมต่ออีกครั้งด้วยการกดครั้งเดียว (`login_hint`) ออกจากระบบแล้วลบทิ้ง ไม่เข้าไฟล์แบ็กอัป
- `google.accounts.oauth2.initTokenClient({ client_id, scope: 'https://www.googleapis.com/auth/drive.file' })`
- Access token อายุ ~1 ชม., ไม่มี refresh token, เก็บใน memory เท่านั้น (ไม่ลง IndexedDB/localStorage)
- ไม่เก็บ token ลงเครื่อง (ตัดสินใจ 2026-12-24): ใครอ่านพื้นที่ของเบราว์เซอร์ได้จะเข้าถึงไฟล์แบ็กอัปได้ และ token หมดอายุใน 1 ชม. อยู่แล้ว
- ขอ token ใหม่เฉพาะตอนผู้ใช้กดปุ่ม (popup ไม่โดนบล็อก)
- **แบ็กอัป**: สร้าง zip ด้วยโมดูลเดียวกับข้อ 9 → resumable upload ไปโฟลเดอร์ `AtlasScrap` ทีละ 8 MiB → ตรวจขนาดบน Drive → จึงบันทึกเวลาแบ็กอัปล่าสุด → เก็บ 5 ไฟล์ล่าสุดของเบราว์เซอร์นี้ (`appProperties.install`) ที่เก่ากว่าย้ายไปถังขยะ
- **กู้คืน**: แสดงรายการไฟล์แบ็กอัปใน Drive → ดาวน์โหลดทีละช่วง (หยุดแล้วทำต่อได้) → ใช้ pipeline import เดียวกับข้อ 9
- Google Cloud project: OAuth consent แบบ External, scope `drive.file` (non-sensitive), Authorized JS origin = โดเมน Cloudflare ของแอป (origin แยกเฉพาะแอปนี้) + `http://localhost:5173`
- `client_id` เป็นข้อมูลสาธารณะ ใส่ใน build ได้ ไม่มี client secret ในระบบ

---

## 11. Social Export (Canvas)

- `lib/export/renderer.ts` รับ `scene` (พื้นที่ที่จะวาด, สี, mask, สถิติ, ภาษา) แล้ววาดลง Canvas
- ใช้ `Path2D` จาก `d3-geo` (`geoPath(projection, ctx)`) + `ctx.clip()` + `drawImage` ด้วยรูป `display`
- ใช้ไฟล์แผนที่ `.hi` และรอ `document.fonts.ready`
- ขนาดเริ่มต้น IG Story 1080×1920 และ Square 1080×1080 ที่ scale 2x (ไม่เกิน 16.7M พิกเซลตามข้อจำกัด iOS)
- ดีไซน์ layout ตัดสินตอนทำจริงใน Phase 3 (Mango ให้เลือกแบบที่สวยที่สุด)
- ผลลัพธ์: `canvas.toBlob` → ดาวน์โหลด หรือ `navigator.share` ถ้ามี

---

## 12. i18n

- `lib/i18n/th.json`, `en.json` + `t(key, params)` + store ภาษาปัจจุบัน (เก็บใน settings)
- ชื่อสถานที่มาจาก property `name_th` / `name_en` ใน TopoJSON
- วันที่แสดงด้วย `Intl.DateTimeFormat` (ค่าเริ่มต้น ค.ศ.; เลือกแสดง พ.ศ. ได้ด้วย `th-TH` ปฏิทินพุทธ)

---

## 13. Routing และ Deploy

- Hash router (`#/map/THA`, `#/trip/{id}`, `#/stats`, `#/settings`) ใช้ได้ทุกที่โดยไม่ต้องตั้งค่า server (Cloudflare มี SPA fallback ไว้สำรอง)
- Deploy: Cloudflare Workers Builds เชื่อม GitHub repo, push `main` = deploy production, branch อื่นได้ preview URL, build `npm run build`, deploy `npx wrangler deploy` ตาม `wrangler.jsonc`
- เหตุผลที่ไม่ใช้ GitHub Pages: ทุกเว็บ Pages ของบัญชีเดียวกันใช้ origin `<user>.github.io` ร่วมกัน จึงอ่าน/ลบ IndexedDB ของกันได้ และใช้ขอ Google token ในชื่อแอปได้
- Security headers ใน `public/_headers`: CSP (`default-src 'none'`, `script-src 'self' 'wasm-unsafe-eval'` (libheif) + `https://accounts.google.com/gsi/client`, `connect-src 'self' https://www.googleapis.com` (Drive), `worker-src 'self'` (ตรวจใน 1A ว่าไม่ต้องใช้ `blob:`), `frame-ancestors 'none'` ฯลฯ), `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `COOP: same-origin-allow-popups` (popup ของ Google)
- PWA: precache app shell + `geo/*.topo.json` ทั้งหมด ใช้ offline ได้เต็มรูปแบบ

---

## 14. Testing

| ส่วน | วิธี |
|---|---|
| stats, mask math, status rules | unit test (`vitest`) |
| backup export → import round-trip | `vitest` + `fake-indexeddb` |
| geo pipeline | สคริปต์ตรวจจำนวนพื้นที่ (ไทย = 77, จีน = 31) และ id ครบ |
| UI หลัก | ทดสอบมือบน Chrome + Safari ก่อนจบแต่ละ Phase |

---

## 15. ความเสี่ยงที่ยังเปิดอยู่

| ความเสี่ยง | ผลกระทบ | แผนรับมือ |
|---|---|---|
| iOS Safari ลบข้อมูลเมื่อไม่ได้ใช้ | ข้อมูลหาย | `persist()`, ชวนติดตั้ง PWA, เตือนแบ็กอัป, Drive |
| Natural Earth admin-1 ของจีน/ไทยไม่ตรงปัจจุบัน | ขอบเขตผิด | ตรวจใน Phase 0, สลับไป geoBoundaries |
| SVG + clipPath หลายสิบรูปช้า | แผนที่กระตุก | ใช้ thumb, ถ้ายังช้าย้ายชั้น mask ไป Canvas |
| Safari encode WebP ไม่ได้ | ไฟล์ใหญ่ขึ้น | fallback JPEG อัตโนมัติ |
| Google เปลี่ยนนโยบาย OAuth | Drive ใช้ไม่ได้ | zip backup ใช้แทนได้เสมอ |
