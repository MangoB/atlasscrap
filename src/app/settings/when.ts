import { i18n } from '../../lib/i18n/index.svelte';
import { prefs } from '../prefs.svelte';

export const formatWhen = (ms: number) =>
  new Intl.DateTimeFormat(
    i18n.locale === 'th' ? (prefs.era === 'be' ? 'th-TH' : 'th-TH-u-ca-gregory') : 'en-GB',
    { dateStyle: 'long', timeStyle: 'short' },
  ).format(ms);
