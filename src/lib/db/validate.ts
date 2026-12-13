// Trust boundary for imported backups (R3): strict objects, bounded sizes, well-formed ids.
// Parse the raw JSON.parse value directly; never spread/copy it first.
import * as v from 'valibot';
import { checkTripDates, localToday, parsePartial } from '../dates';
import { isRegionId, parentOf } from '../geo/regions';
import { LIMITS, normalizeCompanions } from '../trips';

const DAY = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const LIMITS_ROWS = { trips: 10_000, photos: 10_000, regions: 5_000 } as const;

const text = (max: number) => v.pipe(v.string(), v.maxLength(max));
const uuid = v.pipe(v.string(), v.regex(UUID));
const regionId = v.pipe(v.string(), v.maxLength(12), v.check(isRegionId, 'bad region id'));
const partialDate = v.pipe(
  v.string(),
  v.check((s) => parsePartial(s) !== undefined, 'bad date'),
);
const int = (min: number, max: number) =>
  v.pipe(v.number(), v.integer(), v.minValue(min), v.maxValue(max));

export function rowSchemas(now = Date.now()) {
  const time = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(now + DAY));
  const tombstone = <K extends string>(key: K, id: v.GenericSchema<string>) =>
    v.strictObject({ [key]: id, updatedAt: time, deleted: v.literal(true) } as {
      [P in K]: typeof id;
    } & { updatedAt: typeof time; deleted: v.LiteralSchema<true, undefined> });

  const region = v.pipe(
    v.strictObject({
      regionId,
      parentId: v.nullable(v.pipe(v.string(), v.regex(/^[A-Z]{3}$/))),
      status: v.picklist(['none', 'visited', 'lived', 'want']),
      color: v.optional(v.pipe(v.string(), v.regex(/^#[0-9a-fA-F]{6}$/))),
      mask: v.optional(
        v.strictObject({
          photoId: uuid,
          offsetX: v.pipe(v.number(), v.minValue(-10), v.maxValue(10)),
          offsetY: v.pipe(v.number(), v.minValue(-10), v.maxValue(10)),
          scale: v.pipe(v.number(), v.minValue(0.01), v.maxValue(100)),
          rotation: v.optional(v.pipe(v.number(), v.minValue(-360), v.maxValue(360))),
        }),
      ),
      updatedAt: time,
    }),
    v.check((r) => r.parentId === parentOf(r.regionId), 'parentId does not match regionId'),
  );

  // A device clock a day ahead is tolerated, like updatedAt.
  const tomorrow = localToday(new Date(now + DAY));
  const trip = v.pipe(
    v.strictObject({
      id: uuid,
      title: text(LIMITS.title),
      startDate: partialDate,
      endDate: v.optional(partialDate),
      year: int(1000, 9999),
      regionIds: v.pipe(v.array(regionId), v.minLength(1), v.maxLength(LIMITS.regions)),
      companions: v.pipe(
        v.array(
          v.pipe(
            v.string(),
            v.check((c) => Array.from(c).length <= LIMITS.companion, 'companion too long'),
          ),
        ),
        v.maxLength(LIMITS.companions),
      ),
      note: text(LIMITS.note),
      coverPhotoId: v.optional(uuid),
      createdAt: time,
      updatedAt: time,
    }),
    v.check(
      (t) => checkTripDates(t.startDate, t.endDate, tomorrow) === undefined,
      'bad trip dates',
    ),
    v.check((t) => t.year === parsePartial(t.startDate)?.year, 'year does not match startDate'),
    v.check((t) => t.createdAt <= t.updatedAt, 'createdAt after updatedAt'),
    v.check((t) => new Set(t.regionIds).size === t.regionIds.length, 'duplicate region'),
    v.check(
      (t) => JSON.stringify(normalizeCompanions(t.companions)) === JSON.stringify(t.companions),
      'companions not normalized',
    ),
  );

  const photo = v.strictObject({
    id: uuid,
    tripId: v.optional(uuid),
    caption: text(LIMITS.caption),
    takenAt: v.optional(v.pipe(v.string(), v.regex(/^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/))),
    takenOffset: v.optional(v.pipe(v.string(), v.regex(/^[+-]\d{2}:\d{2}$/))),
    width: int(1, 2048),
    height: int(1, 2048),
    mime: v.picklist(['image/webp', 'image/jpeg']),
    bytes: int(1, 8 * 1024 * 1024),
    sha256: v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/)),
    order: int(0, 1_000_000),
    createdAt: time,
    updatedAt: time,
  });

  return {
    region,
    trip,
    photo,
    regions: v.pipe(
      v.array(v.union([region, tombstone('regionId', regionId)])),
      v.maxLength(LIMITS_ROWS.regions),
    ),
    trips: v.pipe(v.array(v.union([trip, tombstone('id', uuid)])), v.maxLength(LIMITS_ROWS.trips)),
    photos: v.pipe(
      v.array(v.union([photo, tombstone('id', uuid)])),
      v.maxLength(LIMITS_ROWS.photos),
    ),
  };
}
