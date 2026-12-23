import { i18n } from '../../lib/i18n/index.svelte';
import { prefs } from '../prefs.svelte';

/** `date` leaves the time of day out. */
export const formatWhen = (ms: number, date = false) =>
  new Intl.DateTimeFormat(
    i18n.locale === 'th' ? (prefs.era === 'be' ? 'th-TH' : 'th-TH-u-ca-gregory') : 'en-GB',
    { dateStyle: 'long', timeStyle: date ? undefined : 'short' },
  ).format(ms);
