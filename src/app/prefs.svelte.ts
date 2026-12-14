import type { Era } from '../lib/dates';
import {
  getEra,
  getMapDisplay,
  setEra as saveEra,
  setMapDisplay as saveMapDisplay,
  type MapDisplay,
} from '../lib/db/services';

/** Device settings the UI reacts to (stored in the settings table, not in backups). */
export const prefs = $state<{ era: Era; mapDisplay: MapDisplay }>({
  era: 'ce',
  mapDisplay: 'both',
});

if (typeof indexedDB !== 'undefined') {
  getEra().then(
    (era) => (prefs.era = era),
    () => {},
  );
  getMapDisplay().then(
    (m) => (prefs.mapDisplay = m),
    () => {},
  );
}

export async function setEra(era: Era) {
  prefs.era = era;
  await saveEra(era).catch(() => {}); // the choice still applies to this page view
}

export async function setMapDisplay(mode: MapDisplay) {
  prefs.mapDisplay = mode;
  await saveMapDisplay(mode).catch(() => {});
}
