# AtlasScrap: Master Plan

> เวอร์ชัน 1.0 · 14 ธ.ค. 2026 · ดูรายละเอียดเทคนิคที่ `ARCHITECTURE.md` · แผนละเอียด Phase 1 ที่ `PHASE1.md`
> กติกา: ทำทีละ Phase, เริ่ม Phase ถัดไปเมื่อ Mango สั่งเท่านั้น, จบทุก Phase ต้อง deploy ได้และมี zip backup ใช้ได้

---

## ภาพรวม

| Phase | ชื่อ | ผลลัพธ์ที่ใช้งานได้ |
|---|---|---|
| 0 | Foundation | repo, โครงโปรเจ็ค, ข้อมูลแผนที่พร้อม, deploy อัตโนมัติ |
| 1 | Map + Diary Core | ระบายสีแผนที่โลก/ไทย/จีน, บันทึกทริปพร้อมรูป, แบ็กอัป zip |
| 2 | Photo Scrapbook Mask | ใส่รูปในรูปทรงพื้นที่พร้อม pan/zoom |
| 3 | Stats + Share | Dashboard, ตัวกรองปี/ผู้ร่วมทาง, export ภาพโซเชียล |
| 4 | Cloud + Polish | Google Drive แบ็กอัป/กู้คืน, PWA, ปรับมือถือ |

---

## Phase 0: Foundation

**ต้องการจาก Mango:** สร้าง GitHub repo และเชื่อมกับโปรเจ็คนี้

- [x] Scaffold: Vite 8 + Svelte 5 + TypeScript, ESLint/Prettier, Vitest
- [x] โครงโฟลเดอร์ตาม ARCHITECTURE §3
- [x] `scripts/geo/`: สร้าง `world`, `THA`, `CHN` TopoJSON (ทั้ง normal และ `.hi`)
- [x] สคริปต์ตรวจข้อมูล: ไทย 77, จีน 31, id ตรง ISO 3166-2, มีชื่อไทย/อังกฤษครบ
- [x] i18n พื้นฐาน (`t()`, th/en)
- [ ] Deploy ไป Cloudflare (Workers Builds) + CI บน GitHub Actions + security headers (ไฟล์พร้อม, รอ push เมื่อติดตั้ง GitHub App)

**เสร็จเมื่อ:** เปิดเว็บบน Cloudflare แล้วเห็นหน้าเปล่าพร้อมสลับภาษาได้, ข้อมูลแผนที่ผ่านสคริปต์ตรวจ

---

## Phase 1: Map + Diary Core

### 1A. แผนที่
- [x] MapView: แผนที่โลก (Equal Earth), zoom/pan, hover แสดงชื่อ 2 ภาษา
- [x] Drill-down ไทยและจีน พร้อม breadcrumb และ animation
- [x] ระบายสีตาม status: เคยไป / เคยอยู่ / อยากไป (palette กลาง)
- [x] Legend + ตัวนับอย่างง่ายมุมจอ (เช่น `44/77 จังหวัด`)

### 1B. ฐานข้อมูล
- [x] Dexie schema v1 (ARCHITECTURE §5) + repositories
- [x] `navigator.storage.persist()` + แสดงพื้นที่ที่ใช้ใน Settings

### 1C. ทริปและรูป
- [x] คลิกพื้นที่ → แผงข้อมูล: เปลี่ยน status, รายการทริปของพื้นที่นั้น, ปุ่มเพิ่มทริป
- [x] Trip editor: ชื่อ, วันที่ (ระบุแค่ปี/เดือนได้), เลือกหลายพื้นที่, บันทึกภาพรวม, companions (tag + autocomplete)
- [x] อัปโหลดหลายรูป: worker ย่อรูป, HEIC, EXIF date, กันรูปซ้ำ, progress
- [x] แคปชันรายรูป, เรียงลำดับรูป, ตั้งรูปปก, ลบรูป
- [x] Lightbox ดูรูปขนาด display

### 1D. Backup
- [x] Export zip (streaming) ตาม ARCHITECTURE §9
- [x] Import zip: ตรวจ manifest, เลือก แทนที่ / รวม, transaction เดียว
- [x] เตือนให้แบ็กอัป

**เสร็จเมื่อ:** เพิ่ม 3 ทริปครอบหลายจังหวัดพร้อมรูป (รวม HEIC) → export zip → ล้างเบราว์เซอร์ → import กลับมาครบทุกอย่าง, test round-trip ผ่าน

---

## Phase 2: Photo Scrapbook Mask

- [ ] เลือกรูปให้พื้นที่: จากรูปในทริปของพื้นที่นั้น หรืออัปโหลดใหม่ (ผ่าน pipeline เดิม)
- [ ] Mask editor: แสดงรูปทรงพื้นที่ใหญ่, ลากเพื่อ pan, scroll/pinch/slider เพื่อ zoom, ปุ่มรีเซ็ต
- [ ] บันทึก `RegionMask` (ค่าสัมพัทธ์กับ bbox)
- [ ] แสดง mask บนแผนที่ทุกระดับ (ประเทศและจังหวัด) ด้วยรูป thumb
- [ ] สลับโหมดแสดงผล: สี / รูป / ทั้งคู่
- [ ] ทดสอบความลื่นเมื่อมี mask 77 จังหวัดพร้อมกัน

**เสร็จเมื่อ:** ใส่รูปครบ 77 จังหวัดแล้วแผนที่ยัง zoom/pan ลื่นบน PC, export zip แล้ว import กลับ mask อยู่ตำแหน่งเดิม

---

## Phase 3: Stats + Share

### 3A. Dashboard
- [ ] ตัวเลขหลัก: ประเทศ `x/195`, ดินแดนอื่นๆ, ไทย `x/77`, จีน `x/31`, "อยากไป" แยกต่างหาก
- [ ] ตัวกรองปี (ปีเดียว / ช่วงปี / ทั้งหมด) มีผลกับแผนที่และตัวเลข
- [ ] สถิติผู้ร่วมทาง: ไปกับใครบ่อยสุด, ไปที่ไหนกับใคร, กรองแผนที่ตามคน
- [ ] Timeline ทริปรายปี

### 3B. Export ภาพโซเชียล
- [ ] Canvas renderer (ARCHITECTURE §11)
- [ ] ออกแบบ 2–3 template (Story 1080×1920, Square 1080×1080) ให้ Mango เลือก
- [ ] ตัวเลือก: ระดับแผนที่, ปี, ภาษา, ซ่อน/แสดงชื่อแอป
- [ ] ดาวน์โหลด PNG/JPEG และ `navigator.share` ถ้ามี

**เสร็จเมื่อ:** สร้างภาพทั้ง 2 ขนาดที่มีรูป mask คมชัด, ฟอนต์ไทยถูกต้อง บน Chrome และ Safari

---

## Phase 4: Cloud + Polish

**ต้องการจาก Mango:** สร้าง Google Cloud project และ OAuth Client ID (จะมีขั้นตอนให้ทำตามทีละข้อ)

- [ ] Google Drive: login ด้วย GIS, แบ็กอัป zip ไปโฟลเดอร์ `AtlasScrap`, เก็บ 5 ไฟล์ล่าสุด
- [ ] กู้คืนจาก Drive (เลือกไฟล์ → แทนที่ / รวม)
- [ ] PWA: offline, ติดตั้งได้, หน้าแนะนำการติดตั้งบน iOS
- [ ] ปรับ layout มือถือ (bottom sheet แทน side panel, pinch zoom)
- [ ] คู่มือเพิ่มประเทศใหม่ (pipeline + registry) และเพิ่มอย่างน้อย 1 ประเทศเป็นตัวอย่าง
- [ ] Accessibility: keyboard navigation บนแผนที่, contrast ของ palette

**เสร็จเมื่อ:** แบ็กอัปจาก PC แล้วกู้คืนบนมือถือได้ครบ, ใช้งาน offline ได้

---

## Backlog (หลัง Phase 4)

- หลายรูปต่อพื้นที่ / คอลลาจใน mask
- หมุนรูปใน mask (`rotation` เตรียม field ไว้แล้ว)
- รูป/สีประจำตัวของผู้ร่วมทาง
- ซิงก์อัตโนมัติหลายเครื่อง
- เพิ่มประเทศ เช่น ญี่ปุ่น เกาหลีใต้ เวียดนาม

---

## Decision Log

| วันที่ | การตัดสินใจ |
|---|---|
| 2026-12-13 | ใช้ `d3-geo` + SVG/Canvas แทน MapLibre/Leaflet |
| 2026-12-14 | Svelte 5 (Mango โอเคทั้ง React/Svelte) |
| 2026-12-14 | เน้น PC, มือถือเป็น bonus |
| 2026-12-14 | ~~โฮสต์ GitHub Pages~~ เปลี่ยนเป็น Cloudflare (origin แยก, ตั้ง security header ได้) ตามที่ Mango เลือก |
| 2026-12-14 | แยก Trip ออกจาก Region |
| 2026-12-14 | เคยไป + เคยอยู่ นับรวม, อยากไป แยก |
| 2026-12-14 | สถิติแบบนับจำนวน (44/77) |
| 2026-12-14 | ไต้หวัน/ฮ่องกง/มาเก๊า แยกในระดับโลก, จีน 31 มณฑล |
| 2026-12-14 | ตัวหารประเทศ 195 ตามที่เว็บส่วนใหญ่ใช้, ดินแดนอื่นนับแยก (Mango ยืนยัน) |
| 2026-12-14 | 1 รูปต่อพื้นที่สำหรับ mask |
| 2026-12-14 | ย่อรูปด้านยาว 2048px, รองรับ HEIC, ไม่เก็บต้นฉบับ |
| 2026-12-14 | Drive แบบกดแบ็กอัป/กู้คืนเอง, scope `drive.file` |
| 2026-12-14 | UI และชื่อสถานที่ 2 ภาษา |
| 2026-12-14 | Companions เป็น tag อิสระ + autocomplete |
| 2026-12-14 | ดีไซน์ภาพ export ตัดสินตอนทำ Phase 3 |
| 2026-12-14 | Phase 1 คำถาม 6 ข้อ (Mango ให้ใช้คำแนะนำ): ลบทริปสุดท้ายสถานะยังอยู่, ไม่รองรับทริปอนาคต, โหมดไทยแสดง พ.ศ. (เปลี่ยนได้ เก็บ ค.ศ.), ทริประดับประเทศได้, มีกรอบขยายกรุงเทพฯ, ประเทศใช้สี "เคยอยู่" ถ้ามีจังหวัดที่เคยอยู่ |
| 2026-12-14 | Import ตรวจ region id ด้วยรูปแบบ ISO (ไม่บังคับให้อยู่ใน `ids.ts`) เพื่อเก็บ id จากแผนที่เวอร์ชันอื่นไว้ตาม §2.1 ของ PHASE1, ความปลอดภัยของ id ใน markup มาจาก regex เดียวกัน |
