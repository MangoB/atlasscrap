import { parsePartial } from '../../lib/dates';
import type { Trip } from '../../lib/db/schema';
import { i18n } from '../../lib/i18n/index.svelte';
import { prefs } from '../prefs.svelte';

/** "12 ก.พ. 2024", "ก.พ. 2024" or "2024", in the user's language and era. */
function format(value: string): string {
  const d = parsePartial(value);
  if (!d) return value;
  const cal = i18n.locale === 'th' && prefs.era === 'be' ? 'buddhist' : 'gregory';
  return new Intl.DateTimeFormat(`${i18n.locale === 'th' ? 'th-TH' : 'en-GB'}-u-ca-${cal}`, {
    timeZone: 'UTC',
    year: 'numeric',
    ...(d.month ? { month: 'short' } : {}),
    ...(d.day ? { day: 'numeric' } : {}),
  }).format(new Date(Date.UTC(d.year, (d.month ?? 1) - 1, d.day ?? 1)));
}

/** One date, or "start – end". */
export const tripDates = (tr: Trip) =>
  tr.endDate && tr.endDate !== tr.startDate
    ? `${format(tr.startDate)} – ${format(tr.endDate)}`
    : format(tr.startDate);
