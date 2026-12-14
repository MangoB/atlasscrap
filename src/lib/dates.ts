// Partial dates: 'YYYY' | 'YYYY-MM' | 'YYYY-MM-DD', always stored in CE (ค.ศ.).
export type Era = 'be' | 'ce';

export const BE_OFFSET = 543;
export const MIN_YEAR = 1900;

const PATTERN = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;
const pad = (n: number) => String(n).padStart(2, '0');

export interface PartialDate {
  year: number;
  month?: number;
  day?: number;
}

/** Parses a stored (CE) partial date; undefined when malformed or not a real calendar date. */
export function parsePartial(value: string): PartialDate | undefined {
  const m = PATTERN.exec(value);
  if (!m) return undefined;
  const year = Number(m[1]);
  const month = m[2] === undefined ? undefined : Number(m[2]);
  const day = m[3] === undefined ? undefined : Number(m[3]);
  if (month !== undefined && (month < 1 || month > 12)) return undefined;
  if (day !== undefined && (day < 1 || day > daysIn(year, month!))) return undefined;
  return { year, month, day };
}

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** First day the partial date can mean ('2019' = '2019-01-01'). Also the sort key. */
export function earliest(value: string): string {
  const d = parsePartial(value);
  if (!d) throw new Error(`bad date ${value}`);
  return `${d.year}-${pad(d.month ?? 1)}-${pad(d.day ?? 1)}`;
}

/** Last day the partial date can mean ('2019-02' = '2019-02-28'). */
export function latest(value: string): string {
  const d = parsePartial(value);
  if (!d) throw new Error(`bad date ${value}`);
  const month = d.month ?? 12;
  return `${d.year}-${pad(month)}-${pad(d.day ?? daysIn(d.year, month))}`;
}

/** Today as 'YYYY-MM-DD' in the device's local time zone. */
export function localToday(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** User-typed year to CE: in BE mode 2562 becomes 2019. */
export const toCeYear = (typed: number, era: Era) => (era === 'be' ? typed - BE_OFFSET : typed);

/** CE year to the year shown: BE only in Thai UI with the BE setting. */
export const displayYear = (year: number, locale: 'th' | 'en', era: Era) =>
  locale === 'th' && era === 'be' ? year + BE_OFFSET : year;

export type DateError =
  | 'start-invalid'
  | 'start-future'
  | 'start-too-old'
  | 'end-invalid'
  | 'end-before-start'
  | 'end-future';

/**
 * Validates a trip's dates (stored CE form). End may be partial too: it is accepted when
 * its latest possible day is not before the start's earliest day ('2019-05' ends after '2019-05-20').
 */
export function checkTripDates(
  start: string,
  end: string | undefined,
  today = localToday(),
): DateError | undefined {
  const s = parsePartial(start);
  if (!s) return 'start-invalid';
  if (s.year < MIN_YEAR) return 'start-too-old';
  if (earliest(start) > today) return 'start-future';
  if (end === undefined || end === '') return undefined;
  if (!parsePartial(end)) return 'end-invalid';
  if (latest(end) < earliest(start)) return 'end-before-start';
  // catches a BE year typed in CE mode (2563 → year 2563) as well as planned ends
  if (earliest(end) > today) return 'end-future';
  return undefined;
}
