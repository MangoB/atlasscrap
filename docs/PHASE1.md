# Phase 1: Map + Diary Core (แผนที่ตรวจสอบแล้ว)

> 14 ธ.ค. 2026 · สถานะ: รอ Mango ตอบคำถาม §9
> ที่มา: ทีม PO, UX/UI, Security, Lead dev, QA และ spike ทดลองจริง 3 ชุด (ข้อมูล+zip, รูปภาพ+HEIC, แผนที่) บน Chromium
> แผนนี้ผ่านการตรวจโดย QA + Lead dev แล้ว 1 รอบ และแก้ตามผลตรวจครบ

---

## 1. เป้าหมาย

บน PC ผู้ใช้ระบายสีโลก ไทย และจีนตามสถานะได้ บันทึกทริปพร้อมพื้นที่ วันที่ ผู้ร่วมทาง บันทึก และรูปประมาณ 10 รูปต่อทริป แล้วสำรองทุกอย่างเป็น zip และกู้คืนได้ครบ

**อยู่ใน Phase 1:** แผนที่โลก/ไทย/จีน + drill-down, สถานะ 4 แบบ, legend และตัวนับ, ช่องค้นหาพื้นที่, แผงพื้นที่, ทริป (วันที่บางส่วน, companions), รูป (HEIC, EXIF date, ย่อ, กันซ้ำ), แคปชัน/ปก/เรียง/ลบ/lightbox, export/import zip, เตือนแบ็กอัป, พื้นที่เก็บ, สลับภาษา, first run, empty states

**ไม่อยู่ใน Phase 1:** photo mask (P2), dashboard/ตัวกรอง/export ภาพ (P3), Drive/PWA/มือถือละเอียด (P4), สีเองต่อพื้นที่, ทริปอนาคต, ประเทศเพิ่ม

**เตรียมไว้ให้ Phase หลัง:** `Photo.tripId` optional, ลบผ่าน service เท่านั้น, ตรรกะสถานะ/การนับใน `lib/stats` (pure), layer แผนที่ `fills → masks (ว่าง) → borders → labels → selection`, ช่องว่างสำหรับ "รูปบนแผนที่" และปุ่ม Share (ซ่อน)

### 1.1 Acceptance criteria (ทุกข้อมี test ใน §7 อ้างด้วยรหัส)

| รหัส | เกณฑ์ |
|---|---|
| AC-M1 | เปิดแอปเห็นโลก 240 พื้นที่ ระบายตามสถานะ, hover แสดง "ชื่อ (ชื่ออีกภาษา) · สถานะ", scroll ซูม ลากเลื่อน ปุ่มรีเซ็ตมุมมอง |
| AC-M2 | ดับเบิลคลิกไทย/จีน หรือปุ่ม "สำรวจจังหวัด" ไปที่ `#/map/THA` เห็นจังหวัด breadcrumb `โลก › ไทย`, Esc/Back/breadcrumb กลับ, เปิด `#/map/CHN` ตรงๆ ได้ |
| AC-M3 | คลิกประเทศที่ไม่มีข้อมูลจังหวัด เปิดแผง ไม่ drill-down |
| AC-M4 | ตัวนับ: โลก `x/195 · ดินแดนอื่นๆ n · อยากไป n`, ไทย `x/77`, จีน `x/31`, อยากไปไม่อยู่ใน x |
| AC-M5 | ช่องค้นหาหาพื้นที่ได้ทั้งไทย/อังกฤษ รวมประเทศเล็ก (วาติกัน, ตูวาลู) และจังหวัดเล็ก |
| AC-M6 | คีย์บอร์ด: Tab เข้าแผนที่ 1 ครั้ง, ลูกศรย้ายพื้นที่, Enter เลือก, Shift+Enter drill-down, Backspace ขึ้นระดับ, `1` เคยไป `2` เคยอยู่ `3` อยากไป `0` ไม่มี, `/` ค้นหา |
| AC-S1 | ตั้งสถานะในแผง สี legend ตัวนับเปลี่ยนทันที และอยู่หลัง reload |
| AC-S2 | สถานะประเทศ = ค่าสูงสุดของตัวเองกับจังหวัด (`lived > visited > want > none`) แผงบอกที่มา |
| AC-S3 | "ไม่มี" ล้างเฉพาะพื้นที่นั้น |
| AC-S4 | เพิ่มพื้นที่ใหม่เข้าทริปที่บันทึกแล้ว: none/want → visited, lived ไม่ลด, toast "เลิกทำ" 8 วินาทีย้อนเฉพาะการเปลี่ยนนี้ |
| AC-S5 | ลบทริปหรือเอาพื้นที่ออก: พื้นที่ที่ทริปตั้งเป็น "เคยไป" ให้อัตโนมัติ และไม่มีทริปอื่นแล้ว กลับเป็นสถานะเดิม (`autoFrom`); สถานะที่ผู้ใช้ตั้งเองไม่เปลี่ยน |
| AC-T1 | ทริปใหม่ยังไม่บันทึกจนมี ≥ 1 พื้นที่และวันเริ่มถูกต้อง ระหว่างนั้นแสดง error inline และปิดช่องวางรูป |
| AC-T2 | เลือกพื้นที่ผสม (`TH-50`, `CN-GD`, `JPN`, ทั้ง `THA`) ทางช่องค้นหาหรือ "เลือกบนแผนที่" (คลิก = สลับเข้า/ออก ไม่เปลี่ยนสถานะ, ดับเบิลคลิก = drill-down) |
| AC-T3 | วันที่ `YYYY`/`YYYY-MM`/`YYYY-MM-DD`, จบไม่ก่อนเริ่ม, เริ่มไม่เกินวันนี้ (วันที่ท้องถิ่น), ค่าเริ่มต้นแสดง ค.ศ.; โหมด พ.ศ. พิมพ์ 2562 เก็บ 2019 |
| AC-T4 | Companions: Enter/comma เพิ่ม, trim, รวมซ้ำไม่สนตัวพิมพ์, autocomplete ไม่แสดงชื่อจากทริปที่ลบแล้ว |
| AC-T5 | Autosave 500ms แสดง "บันทึกแล้ว", ลบทริปถามยืนยันพร้อมจำนวนรูป |
| AC-T6 | ทริปเรียงใหม่สุดก่อน (ส่วนที่ไม่ระบุ = วันแรกสุด, เท่ากันเรียงตาม `createdAt`) |
| AC-P1 | วาง/เลือกหลายไฟล์ ทำทีละ 2 แต่ละรูปมีสถานะและตัวนับรวม ออกจากหน้าได้ระหว่างทำ |
| AC-P2 | ไฟล์เสีย/ไม่รองรับ/เกิน 50 MB ล้มเหลวเฉพาะรูปนั้น พร้อม Retry/Remove, HEIC แปลงไม่ได้แสดง "แปลง HEIC ไม่ได้" |
| AC-P3 | รูปซ้ำในทริปเดียวกันถูกข้าม พร้อม "เพิ่มอยู่ดี" |
| AC-P4 | รูปเก็บเป็น 2048/512px ไม่มี EXIF/GPS, วันที่ถ่ายถูกเก็บ, HEIC iPhone ใช้ได้บน Chrome |
| AC-P5 | แคปชัน, ตั้งปก (ลบปกแล้วรูปแรกเป็นปก), เรียงด้วยการลากและปุ่ม, ลบรูปแล้วพื้นที่ใช้ลดลง, lightbox ลูกศร/Esc |
| AC-P6 | พื้นที่เต็มระหว่างอัปโหลด: หยุดคิว แสดงพื้นที่ที่ใช้ ข้อมูลที่บันทึกแล้วไม่เสีย |
| AC-B1 | Export ได้ `atlasscrap-backup-YYYY-MM-DD.zip` มี progress, ยกเลิกได้, เกิน limit ปฏิเสธพร้อมข้อความ |
| AC-B2 | Import ปฏิเสธไฟล์ไม่ใช่ zip, `manifest.app` ผิด, `schemaVersion` ใหม่กว่า, zip อันตราย พร้อมข้อความ |
| AC-B3 | Import แบบรวม (ค่าเริ่มต้น) / แทนที่ (ปุ่มแดง โฟกัสที่ยกเลิก) แสดงสรุปจำนวนก่อนยืนยันและหลังเสร็จ |
| AC-B4 | Import ล้มกลางทาง (ไฟล์ขาด, พื้นที่เต็ม) ข้อมูลเดิมไม่เปลี่ยน |
| AC-B5 | เตือนแบ็กอัปตามกติกา §2.5, "ภายหลัง" ซ่อน 3 วัน |
| AC-B6 | Settings แสดงพื้นที่ใช้/โควตา, persist หรือไม่ (ถ้าไม่ อธิบายความเสี่ยง), เตือนที่ 80% |
| AC-L1 | ภาษาเริ่มจากเบราว์เซอร์ สลับทันทีทั้ง UI และชื่อสถานที่ จำค่าไว้, `<html lang>` ตรงเสมอ |
| AC-F1 | ครั้งแรกเห็นการ์ดต้อนรับ (ภาษา, 3 ขั้น, "ข้อมูลอยู่ในเบราว์เซอร์นี้เท่านั้น", กู้คืนจาก backup) ปิดแล้วไม่ขึ้นอีก |
| AC-E1 | Empty states ทุกจุดตาม §5 |
| AC-Q1 | Performance: โลก interactive < 2 วินาที (cold), drill-down p95 frame < 20 ms ที่ CPU ปกติ, อัปโหลด 10 รูป 12MP < 30 วินาที ไม่มี main-thread long task > 200 ms |
| AC-Q2 | Accessibility: axe ไม่มี violation ระดับ serious, contrast ข้อความ ≥ 4.5:1 และ UI ≥ 3:1 |
| AC-Q3 | Security: R2–R12 ใน §4 ผ่าน test, ไม่มี CSP violation และไม่มี request ออกนอก origin |

---

## 2. กติกาที่ตัดสินแล้ว

### 2.1 สถานะพื้นที่
- ลำดับ **เคยอยู่ > เคยไป > อยากไป > ไม่มี**, สถานะประเทศ = ค่าสูงสุดของตัวเองกับทุกจังหวัด (คำนวณ ไม่เก็บ) ไทยตั้งอยากไปแต่ไปแล้ว 3 จังหวัด = แสดงเคยไป และบอก "นับเป็นเคยไปจาก 3 จังหวัด" ค่าเดิมยังเก็บ
- ตั้งไทยเป็นเคยไปโดยไม่มีจังหวัดได้ (เช่นแวะสนามบิน)
- "ไม่มี" เก็บเป็น `status:'none'` + `updatedAt` ใหม่ (merge แยก "ล้าง" กับ "ไม่เคยตั้ง" ได้)
- การเปลี่ยนสถานะอัตโนมัติจากทริป ใช้เฉพาะพื้นที่ที่เพิ่งเพิ่ม, ลบ/เอาออกไม่ย้อนสถานะ
- id ที่ไม่มีในแผนที่: เก็บไว้ ไม่นับ แสดงใน Settings

### 2.2 การนับ
- 195 = รายการเขียนเองจากสมาชิก UN 193 + `VAT` + `PSE` อยู่ที่ `lib/stats/countries195.ts`, test ว่าครบ 195 และทุก id มีใน `world.topo.json` (ตรวจแล้วว่าประเทศเล็กอย่าง TUV, NRU, VAT, PSE มีครบ)
- พื้นที่อื่นใน 240 นับเป็น "ดินแดนอื่นๆ"
- `geo:build` สร้าง `lib/geo/ids.ts` (240 + 77 + 31 id) ใช้ทั้ง validate และ Worker

### 2.3 ทริป
- บันทึกได้เมื่อมี ≥ 1 พื้นที่และวันเริ่มถูกต้อง ชื่อว่าง = "เชียงใหม่, ลำปาง · 2562"
- วันที่บางส่วน, ไม่รองรับทริปอนาคต, เก็บปีเป็น ค.ศ. เสมอ
- Companions normalize ตามข้อ AC-T4
- จำกัด: ชื่อ ≤ 200, บันทึก ≤ 20,000, แคปชัน ≤ 2,000 ตัวอักษร (UI มีตัวนับ), companions ≤ 50 ต่อทริป (≤ 80 ตัวอักษร), พื้นที่ ≤ 500 ต่อทริป

### 2.4 รูป
- JPEG/PNG/WebP/HEIC/HEIF ≤ 50 MB, ทีละ 2, timeout ต่อรูป, Retry/Remove
- ซ้ำในทริปเดียวกัน (sha256 ต้นฉบับ) ข้าม + "เพิ่มอยู่ดี" (รูปที่ไม่มีทริปใน Phase 2 ตรวจซ้ำต่อพื้นที่)
- ไม่จำกัดจำนวนต่อทริป (เกิน 10 แสดงคำแนะนำ) แต่รวมทั้งแอป ≤ 10,000 รูปเพื่อให้ backup นำเข้าได้เสมอ
- ไม่เก็บชื่อไฟล์และ EXIF ใดๆ ยกเว้นวันที่ถ่าย (string + timezone)
- (1G) ขีดจำกัด 10,000 รูป / 10,000 ทริป / 5,000 พื้นที่ นับเฉพาะแถวที่ยังอยู่ tombstone มีเพดานแยก 50,000 ต่อตาราง (`TOMBSTONE_LIMIT`) การลบจึงไม่ทำให้ backup นำเข้าไม่ได้ และ merge ที่ผลรวมเกินขีดจำกัดถูกปฏิเสธ (`too-many`)
- (1F) ปกตั้งผ่าน `setCover` เท่านั้น autosave ของฟอร์มทริปไม่แตะปก

### 2.5 Backup
- Import ค่าเริ่มต้น **รวม**; แทนที่ = ปุ่มแดง โฟกัสที่ยกเลิก, มีลิงก์ "export ข้อมูลปัจจุบันก่อน"
- Export ตรวจ limit ก่อน (zip ≤ 4 GiB, entries ≤ 20,050, photos ≤ 10,000) เกินปฏิเสธ, test: export ที่ขอบ limit แล้ว import กลับได้
- Settings เป็นค่าเฉพาะเครื่อง ไม่อยู่ใน backup
- Migration: Dexie version กับ backup `schemaVersion` แยกกัน, v1 ตายตัวเมื่อปล่อย, ใหม่กว่า = ปฏิเสธ, เก่ากว่า = `migrate[n]` มี test ทุกขั้น
- เตือนแบ็กอัป: มีการเปลี่ยนแปลงหลังแบ็กอัปล่าสุด และ (ไม่เคยแบ็กอัปแต่มี ≥ 1 ทริป หรือแบ็กอัปล่าสุดเกิน 14 วัน), "ภายหลัง" ซ่อน 3 วัน
- บอกข้างปุ่ม export ว่า zip ไม่ได้เข้ารหัส

---

## 3. สิ่งที่ยืนยันด้วย spike

ระดับหลักฐาน: **[บันทึก]** = มีไฟล์ผลลัพธ์, **[วัด]** = วัดแล้วแต่ผลอยู่ใน console ของ spike, **[ยืนยันใน 1A]** = ต้องวัดซ้ำในขั้นแรกของ Phase 1

### 3.1 แผนที่

| เรื่อง | ผล | ข้อตัดสิน |
|---|---|---|
| โลก 240 พื้นที่ | render 69 ms, zoom 60 fps, CPU ช้าลง 4 เท่ายัง 59.8 fps [บันทึก] | SVG ตัวเดียว + d3-zoom เขียน `transform` ลง `<g>` ตรงๆ ไม่ผ่าน state |
| Drill-down | crossfade เฉยๆ = 39 fps และกระตุก 200 ms ที่ CPU 4x; บินไป bbox แล้ว crossfade = เห็นไทยซ้อน 2 อันเพราะ projection ต่างกัน [บันทึก] | บินไป bbox (~750 ms) แล้ว morph projection (~500 ms) รวม ~1.15 วินาที (บิน 700 ms + morph 450 ms), วัดใน 1D: p95 frame 16.7 ms (Chromium headless, e2e `drill.e2e.ts`), reduced-motion = สลับทันที; ที่ CPU 4x (QA 1D): p95 16.8 ms (THA) / 33 ms (CHN) แต่มีจังหวะค้าง 160–270 ms ตอนสลับระดับ (render ระดับใหม่ ไม่ใช่ตัว morph) ผ่าน AC-Q1 ที่ CPU ปกติ ทางแก้ถ้าต้องการ: คำนวณ scene ถัดไประหว่างบิน |
| 77 photo masks (สำหรับ P2) | SVG 60 fps +184 MB; Canvas 31.5 fps ที่ CPU 4x [บันทึก]; โลก + 77 masks +397–480 MB | SVG, ไม่ทำ Canvas fallback, Phase 2 แสดง mask เฉพาะระดับที่เปิดอยู่ |
| จังหวัดเล็ก | สมุทรสงคราม 11×12 px, ภูเก็ต 8×20 px [วัด] | ช่องค้นหา + roving tabindex + พื้นที่คลิกขยาย + กรอบขยายกรุงเทพฯ (รอคำตอบ §9 ข้อ 5) |
| เส้นขอบ / event | | `mesh` path เดียวด้านบน `non-scaling-stroke`, event delegation ที่ `<svg>` |
| ข้อมูลแผนที่ | 10% ทำเกาะลันตาหาย [วัด และ `geo:verify` จับได้จริง] | ใช้ 20% แล้วใน Phase 0, เกาะเต่าไม่มีในข้อมูลต้นทาง |

### 3.2 ข้อมูลและ backup

| เรื่อง | ผล | ข้อตัดสิน |
|---|---|---|
| Dexie 4.4.7 schema + multiEntry | ผ่านทั้ง Node และ Chromium [บันทึก] | ตาม ARCHITECTURE §5 |
| Tombstone ทั้งแถว | ชื่อผู้ร่วมทางของทริปที่ลบยังขึ้น autocomplete [บันทึก] | tombstone แบบย่อ `{id, updatedAt, deleted}` |
| Export 200 MB | 2.3 วินาที, heap 57 MB [บันทึก] | zip.js stream `level: 0` |
| อ่าน zip ใน transaction | `PrematureCommitError` และเขียนไม่ครบ [บันทึก] | ห้าม I/O อื่นใน transaction |
| อ่านทั้งหมดก่อนแล้วเขียน transaction เดียว | atomic จริง (ล้มกลางทาง 1000 → 1000) แต่ RAM +378 MB [บันทึก] | |
| Staging table | RAM +217 MB, ช้ากว่าเล็กน้อย 5.5 vs 4.7 วินาที [บันทึก] | ใช้ staging เพื่อประหยัด RAM (สำคัญบน iOS) |
| Import ทั้งระบบ (QA 1G) | อ่าน zip 450 MB: +194 MB; commit transaction เดียว: +700 MB (Chromium desktop) [วัด] | ยังคง atomic; **ต้องวัดบนมือถือจริงใน 1I** ถ้าเกินให้ลดขีดจำกัดขนาด backup หรือ commit เป็นชุด |
| Export ด้วย save picker | ยกเลิกกลางทางอาจเหลือไฟล์ 0 byte (Chromium สร้างไฟล์ตอนเลือก) [ยังไม่ได้ทดสอบกับ picker จริง] | ตรวจใน 1I |
| liveQuery + Svelte 5 | `$derived(liveQuery(...))` ไม่ตาม state, `fromStore` crash [บันทึก] | `$derived.by` อ่าน dependency ก่อน, ห้าม `fromStore`, ใช้ `toSorted()` |
| Merge | 12 test ผ่าน [บันทึก] | ใหม่กว่าชนะ, เท่ากัน tombstone ชนะ, merge ซ้ำไม่เขียน |
| `persist()` | headless = `false` [บันทึก] | UI รองรับ `false` เสมอ |

### 3.3 รูปภาพ

| เรื่อง | ผล | ข้อตัดสิน |
|---|---|---|
| JPEG 12MP | ~0.45 วินาที/รูป, display ~350 KB + thumb ~24 KB WebP [วัด] | WebP, ตรวจครั้งเดียว (ต้อง `getContext` ก่อน) ไม่ได้ใช้ JPEG |
| HEIC บน Chrome | Chrome ถอดเองไม่ได้ [วัด]; libheif ทั้งกระบวนการ 0.24–1.23 วินาที/รูป, ผลไม่มี EXIF [บันทึก] | `libheif-js` lazy (JS 27.5 KB + wasm 492 KB gzip) [บันทึก], พฤติกรรมภายใต้ CSP จริง [ยืนยันใน 1A] |
| ทิศทางรูป | Chromium หมุน JPEG ตาม EXIF เสมอ [วัด] | ไม่หมุนเอง, HEIC ที่หมุนยังไม่ทดสอบ |
| EXIF date | exifr lite อ่าน JPEG + HEIC, mini อ่าน HEIC ไม่ได้ [วัด] | เก็บ string + timezone |
| หน่วยความจำ 10 รูป | ไม่ `close()` +428 MB, มี +294 MB [วัด] | `close()` ใน `finally` |

ใบอนุญาต `libheif-js` LGPL-3.0 (chunk แยก บันทึกใน README) · `exifr` ไม่มีรุ่นใหม่ตั้งแต่ 2022

---

## 4. ความปลอดภัย

| # | Requirement | Test |
|---|---|---|
| R1 | origin ของแอปเอง (Cloudflare) ✓ | header test |
| R2 | Import ใน Worker: `ZipReader(new BlobReader(file), { checkAmbiguity: true, checkSignature: true })`, อ่านเฉพาะ path ที่คาด (id จาก `photos.json` ที่ validate แล้ว), ปฏิเสธชื่อ `..` `\` `/`นำหน้า, นับขนาดจริงระหว่าง stream | fixture ต่อกรณี |
| R2b | zip ≤ 4 GiB และ ≤ พื้นที่ว่าง, entries ≤ 20,050, manifest ≤ 64 KiB, JSON ≤ 32 MiB, display ≤ 8 MiB, thumb ≤ 1 MiB, ratio ≤ 100:1, trips ≤ 10k, photos ≤ 10k, regions ≤ 5k | fixture ต่อ limit |
| R3 | valibot `strictObject`, `updatedAt` ≤ ตอนนี้ + 1 วัน, region id ต้องเป็นรูปแบบ ISO (id ที่ไม่อยู่ใน `ids.ts` เก็บไว้แต่ไม่นับ ตาม §2.1), ห้ามคัดลอก object ก่อน validate | unit ต่อ field, `__proto__` |
| R4 | magic bytes JPEG/WebP เท่านั้น, Blob type จาก metadata, decode thumb ได้และขนาดตรง | fixture |
| R5 | ห้าม `{@html}` ✓ (ESLint), ห้าม `innerHTML` | lint + XSS fixture |
| R6 | blob URL จาก `urlCache` เท่านั้นและ revoke เมื่อเลิกใช้, ไม่ navigate blob URL, ไม่รับ SVG | unit + e2e |
| R7 | id ใน `clip-path` จาก registry, ชื่อไฟล์ export sanitize | unit |
| R8 | CSP ใน `_headers` ✓, `'wasm-unsafe-eval'` ใน `script-src` ✓, ลบ `blob:` จาก `worker-src` แล้ว (1A ยืนยัน), worker รายงาน CSP violation ออก console ให้ e2e จับได้, 1G: zip.js ตั้ง `useWebWorkers: false` และ import รันใน `backup.worker.ts` ของแอปเอง จึงไม่ต้องเพิ่ม `blob:` | e2e ไม่มี violation |
| R9 | กันฝังใน iframe ด้วย `frame-ancestors 'none'` ✓ | header test |
| R10 | เก็บเฉพาะผล re-encode, ไม่เก็บชื่อไฟล์ | รูปสังเคราะห์มี GPS → ไม่มีใน output |
| R11 | ไม่มี request ออกนอก origin (ฟอนต์ self-host) | e2e network log |
| R12 | fixture เป็นรูปสังเคราะห์เท่านั้น (repo public) รวม HEIC (สร้างด้วย encoder ใน 1A) และ HEIC ไฟล์ขาด | review |

หมายเหตุสำหรับนักพัฒนา: `style="..."` แบบคงที่ใน markup จะโดน CSP บล็อก ใช้ class หรือ style แบบ dynamic

---

## 5. UX/UI

| Route | หน้า |
|---|---|
| `#/map`, `#/map/THA`, `#/map/CHN` | แผนที่ |
| `#/map/THA?r=TH-50` | เลือกพื้นที่ (Back = ปิดแผง) |
| `#/trip/new?regions=TH-50`, `#/trip/{id}` | แก้ทริป: แผนที่ 40% / ฟอร์ม 60% |
| `#/settings` | ภาษา, ปี พ.ศ./ค.ศ., Backup, พื้นที่เก็บ, ล้างข้อมูล, id ที่ไม่รู้จัก, attribution |

- Lightbox และ dialog ยืนยันใช้ `<dialog>` + `showModal()`, แผงพื้นที่เป็น `<aside>` ไม่บล็อกแผนที่
- คลิกเดียว = เลือก, ดับเบิลคลิก/ปุ่ม "สำรวจจังหวัด (44/77)" = drill-down
- Roving tabindex เรียงตาม `Intl.Collator` ของภาษาปัจจุบัน เฉพาะระดับที่เปิดอยู่, พื้นที่ในกรอบขยายนับครั้งเดียว

**สี** (ธีม "Sticker Passport" 2026-12-20, ตรวจ contrast และตาบอดสี protan/deutan/tritan แล้ว): น้ำ `#BFE6F5`, ไม่มี `#FFFFFF`, เคยไป `#E03A64` (4.23:1 กับพื้น), เคยอยู่ `#5B3FD9` (6.65:1), อยากไป `#FFD54A` + ลายเส้น `#A35C00` (ลายเส้น 5.14:1 คือสิ่งที่แยกออก ไม่ใช่สีเหลือง), ขอบจังหวัด `#D6CCE4` 0.75px, ขอบประเทศ `#7D6E93` 0.5px (1px ทำให้ drill ช้า), ตัวอักษร `#2A1E3B`/`#5E5270`, หลัก `#5B3FD9`, อันตราย `#C4231F`, เส้นเลือกพื้นที่ ink 3px ทับ halo ขาว 6px · การ์ด/ปุ่มขอบ ink 2px + เงาแข็ง · หัวข้อใช้ฟอนต์ Mali (OFL) · ทะเลสีเรียบ (ลายจุดทำให้ drill ช้า)
ไม่ใช้สีอย่างเดียว (ลายเส้น, ไอคอน, ข้อความ) · ฟอนต์ `@fontsource-variable/noto-sans-thai` · ไอคอน `@lucide/svelte` · line-height 1.6

**Empty / error states:** โลกว่าง "คลิกประเทศเพื่อเริ่ม", พื้นที่ไม่มีทริป "+ ทริปใหม่ที่นี่", ทริปไม่มีรูป = ช่องวาง "รองรับ HEIC", โหลดแผนที่ไม่ได้ "Retry" อยู่ที่โลก, รูปล้มเหลว Retry/Remove, พื้นที่เกือบเต็ม/persist ไม่ได้ = banner ใน Settings, import ผิดพลาด "ข้อมูลเดิมไม่เปลี่ยน", ยกเลิก save dialog = ไม่มีอะไรเกิดขึ้น

---

## 6. ลำดับงาน (ทุกขั้นจบด้วย QA + role ที่เกี่ยวข้องตรวจ code, feature, ทดสอบจริง)

| ขั้น | งาน | ขนาด |
|---|---|---|
| 1A | **ความเสี่ยงก่อน:** e2e harness (Playwright + `wrangler dev` + ตรวจ console/CSP/network), พิสูจน์ libheif lazy-load ภายใต้ `_headers` จริง, fixture สังเคราะห์ (JPEG มี GPS, HEIC, HEIC ขาด), design tokens, ฟอนต์, ไอคอน, app shell, hash router | M |
| 1B | Schema v1 (ตายตัว), services, `live.svelte.ts`, `ids.ts`, valibot schemas, merge, `lib/stats` (สถานะ, นับ, 195), วันที่ + พ.ศ., ตั้งค่า era | M |
| 1C | MapView โลก: zoom, tooltip, เลือก, สถานะ, legend, ตัวนับ, ช่องค้นหา, roving tabindex | L |
| 1D | วัด morph ก่อนสร้าง แล้วทำ drill-down ไทย/จีน, breadcrumb, กรอบขยายกรุงเทพฯ | L |
| 1E | Trip editor, เลือกบนแผนที่, companions, autosave, auto-status + เลิกทำ | M |
| 1F | Photo worker (เริ่มคู่ขนานกับ 1C/1D ได้), อัปโหลด, lightbox, เรียงลำดับ, quota | L |
| 1G | Backup export/import (limits, staging, valibot, merge/replace) | L |
| 1H | Settings, storage, เตือนแบ็กอัป, first run, empty states | S–M |
| 1I | QA รวม + Security + UX review ทั้ง Phase, ทดสอบมือ Safari/Firefox (Mango) | M |

---

## 7. QA test plan

**เครื่องมือ:** `vitest` + `fake-indexeddb` 6.2.9, `@playwright/test` **1.63.0 (pin ตรงกับ browser ที่ติดตั้ง)** โปรเจ็ค chromium เดียว, `webServer` = `npm run build && npx wrangler dev --ip 127.0.0.1 --port 8787` (`WRANGLER_SEND_METRICS=false`), ลบ `showSaveFilePicker` ด้วย `addInitScript` แล้วรอ `download`, CPU throttling ผ่าน CDP สำหรับ performance, `@axe-core/playwright` สำหรับ AC-Q2

**Unit:** สถานะ/ลำดับ (AC-S2..S5), นับ 195/77/31/อยากไป + รายการ 195 (AC-M4), วันที่บางส่วน + พ.ศ. + อนาคต (AC-T3, T6), companions (AC-T4), merge (12+ เคส), valibot ทุก field + `__proto__` (R3), path filter + ทุก limit + ratio + ambiguity (R2, R2b), magic bytes (R4), urlCache revoke (R6), sanitize ชื่อไฟล์ (R7), ความยาวสูงสุดทุก field, กติกาเตือนแบ็กอัป (fake clock, AC-B5), i18n key ครบ, migrate ทุกขั้น

**Integration (fake-indexeddb):** export → ล้าง → import replace = เท่าเดิม, merge 2 ชุดที่แยกกัน, import ล้มกลางทาง/พื้นที่เต็ม (inject error) ข้อมูลเดิมไม่เปลี่ยน + staging ถูกล้าง (AC-B4), export ที่ขอบ limit แล้ว import กลับ (AC-B1), id ที่ไม่รู้จักถูกเก็บและไม่นับ

**E2E (ทุก test ตรวจ: ไม่มี console error, ไม่มี CSP violation, ไม่มี request นอก origin):**
- แผนที่: AC-M1..M6, Back ปิดแผง, reduced-motion สลับทันที, ภาพหน้าจอระหว่าง drill-down
- สถานะ: AC-S1..S5 รวม toast เลิกทำ
- ทริป: AC-T1..T5, เลือกบนแผนที่
- รูป: JPEG + HEIC สังเคราะห์, ไฟล์ขาด, เกิน 50 MB, ชนิดไม่รองรับ, ทีละ 2, Retry/Remove, รูปซ้ำ + เพิ่มอยู่ดี, ลบปกแล้วปกใหม่, เรียงด้วยคีย์บอร์ด, ไม่มี GPS ใน output, libheif โหลดไม่ได้ (block route) = AC-P2, quota เต็ม = AC-P6
- Backup: AC-B1..B4 รวม zip อันตรายทุกชนิด, `manifest.app` ผิด, schema ใหม่กว่า, dialog แทนที่โฟกัสที่ยกเลิก, XSS fixture แสดงเป็นข้อความ
- Settings/first run: AC-B5, B6 (persist false), F1, E1, L1
- Header test: CSP, `frame-ancestors`, nosniff (R1, R8, R9)
- Accessibility: axe ทุกหน้าหลัก (AC-Q2)
- Screenshot th/en ที่ 1280×800 และ 390×844

**Performance (AC-Q1):** cold load โลก, drill-down p95 frame, อัปโหลด 10 รูปพร้อมวัด long task

**ทดสอบมือ (Mango):** Safari/iPhone (HEIC native, WebP fallback, persist), Firefox เพราะที่นี่มีแค่ Chromium

---

## 8. Definition of Done
1. ทุก AC ใน §1.1 ผ่าน test อัตโนมัติ (และทดสอบมือบน Safari/Firefox สำหรับส่วนที่ระบุ)
2. CI ผ่าน: lint, type-check, unit, integration, e2e, geo:verify, build
3. Scenario: 3 ทริป ~30 รูป (HEIC ≥ 2) → export → ล้าง → import ได้ครบทุกอย่าง
4. QA + Lead dev + Security + UX review ผ่านและแก้ครบ
5. Deploy Cloudflare สำเร็จ, ARCHITECTURE/PLAN/Decision Log อัปเดต

---

## 9. คำถามสำหรับ Mango (ตอบแล้ว 2026-12-14)
1. ลบทริปสุดท้ายของจังหวัด จังหวัดยังเป็น "เคยไป" ไหม? **Mango: ดูตามประวัติที่เลือก** → ถ้าทริปเป็นตัวตั้ง "เคยไป" ให้ และไม่มีทริปอื่นแล้ว กลับเป็นสถานะเดิม; ถ้าผู้ใช้ตั้งเอง คงไว้ (ข้อจำกัด: merge แบ็กอัปจากอีกเครื่องที่ลบทริปไปแล้ว อาจทำให้พื้นที่ของทริปที่ยังอยู่กลับเป็นสถานะเดิม ผู้ใช้ตั้งเองได้; ใช้กติกาใหม่กว่าชนะเหมือนเดิม)
2. รองรับทริปวันในอนาคตไหม? **Mango: ไม่ ใช้ "อยากไป" แทน**
3. โหมดไทยแสดงปีเป็น พ.ศ. ไหม? **Mango: ค.ศ. เป็นค่าเริ่มต้น** (เลือก พ.ศ. ได้ในตั้งค่า, เก็บเป็น ค.ศ.)
4. ทริประบุแค่ "ไทย" โดยไม่ระบุจังหวัดได้ไหม? **Mango: ได้** นับระดับประเทศ จังหวัดนับเมื่อเลือกจังหวัดเท่านั้น
5. กรอบขยายกรุงเทพฯ และปริมณฑลบนแผนที่ไทย? **Mango: ใส่**
6. เคยอยู่กรุงเทพฯ แล้วประเทศไทยแสดงสี "เคยอยู่"? **Mango: ใช่**
