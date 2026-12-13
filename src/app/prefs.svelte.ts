import type { Era } from '../lib/dates';
import { getEra, setEra as saveEra } from '../lib/db/services';

/** Device settings the UI reacts to (stored in the settings table, not in backups). */
export const prefs = $state<{ era: Era }>({ era: 'be' });

if (typeof indexedDB !== 'undefined') {
  getEra().then(
    (era) => (prefs.era = era),
    () => {},
  );
}

export async function setEra(era: Era) {
  prefs.era = era;
  await saveEra(era).catch(() => {}); // the choice still applies to this page view
}
