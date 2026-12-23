import { describe, expect, it } from 'vitest';
import aliases from '../src/lib/geo/aliases.json';
import { SUBDIVISION_IDS } from '../src/lib/geo/ids';
import { searchPlaces, type Alias, type Place } from '../src/app/map/search-index';

const list = aliases as Alias[];
const all = new Set(Object.values(SUBDIVISION_IDS).flat());
const places: Place[] = [
  { id: 'CHN', parent: null, name_th: 'จีน', name_en: 'China' },
  { id: 'CN-SC', parent: 'CHN', name_th: 'เสฉวน', name_en: 'Sichuan' },
  { id: 'CN-SH', parent: 'CHN', name_th: 'เซี่ยงไฮ้', name_en: 'Shanghai' },
  { id: 'CN-GX', parent: 'CHN', name_th: 'กว่างซี', name_en: 'Guangxi' },
  { id: 'TH-20', parent: 'THA', name_th: 'ชลบุรี', name_en: 'Chon Buri' },
  { id: 'TH-77', parent: 'THA', name_th: 'ประจวบคีรีขันธ์', name_en: 'Prachuap Khiri Khan' },
  { id: 'TH-81', parent: 'THA', name_th: 'กระบี่', name_en: 'Krabi' },
  { id: 'CN-SN', parent: 'CHN', name_th: 'ส่านซี', name_en: 'Shaanxi' },
  { id: 'JP-06', parent: 'JPN', name_th: 'ยามากาตะ', name_en: 'Yamagata' },
  { id: 'JP-13', parent: 'JPN', name_th: 'โตเกียว', name_en: 'Tokyo' },
  { id: 'JP-27', parent: 'JPN', name_th: 'โอซากะ', name_en: 'Osaka' },
  { id: 'JP-19', parent: 'JPN', name_th: 'ยามานาชิ', name_en: 'Yamanashi' },
  { id: 'TH-76', parent: 'THA', name_th: 'เพชรบุรี', name_en: 'Phetchaburi' },
];

describe('city and spot aliases', () => {
  it('every alias points at a province on the map and has both languages', () => {
    for (const a of list) {
      expect(all.has(a.id), a.en[0]).toBe(true);
      expect(a.th.length && a.en.length).toBeTruthy();
    }
  });
  it('no alias name is listed twice', () => {
    const names = list.flatMap((a) => [...a.th, ...a.en]).map((n) => n.toLowerCase());
    expect(names.length).toBe(new Set(names).size);
  });
  it.each([
    ['เฉิงตู', 'CN-SC', 'เฉิงตู'],
    ['chengdu', 'CN-SC', 'Chengdu'],
    ['พัทยา', 'TH-20', 'พัทยา'],
    ['Hua Hin', 'TH-77', 'Hua Hin'],
    ['กุ้ยหลิน', 'CN-GX', 'กุ้ยหลิน'],
    ['phi phi', 'TH-81', 'Ko Phi Phi'],
    ['xian', 'CN-SN', "Xi'an"],
    ['chaam', 'TH-76', 'Cha-am'],
    ['คาวากู', 'JP-19', 'คาวากูจิโกะ'],
    ['คาวากุจิ', 'JP-19', 'คาวากุจิโกะ'],
    ['Mount Fuji', 'JP-19', 'Mount Fuji'],
    ['โอซาก้า', 'JP-27', 'โอซาก้า'],
    ['usj', 'JP-27', 'USJ'],
    ['ginza', 'JP-13', 'Ginza'],
  ])('%s leads to %s', (q, id, via) => {
    const [hit] = searchPlaces(places, q, 8, list);
    expect(hit.id).toBe(id);
    expect([hit.via?.th, hit.via?.en]).toContain(via);
  });
  it('a region name beats an alias and each region shows once', () => {
    const hits = searchPlaces(places, 'เซี่ยงไฮ้', 8, list);
    expect(hits[0]).toEqual(places[2]); // own name, no "via"
    expect(new Set(hits.map((h) => h.id)).size).toBe(hits.length);
  });
});
