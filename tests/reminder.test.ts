import { expect, it } from 'vitest';
import { DAY, shouldRemind } from '../src/lib/backup/reminder';

const now = Date.UTC(2026, 11, 13);
it('follows §2.5 (AC-B5)', () => {
  // never backed up: only once there is a trip
  expect(shouldRemind({ now, lastChangeAt: now, liveTrips: 0 })).toBe(false);
  expect(shouldRemind({ now, lastChangeAt: now, liveTrips: 1 })).toBe(true);
  expect(shouldRemind({ now, liveTrips: 0 })).toBe(false);
  // backed up: only with changes since, and after 14 days
  const old = now - 15 * DAY;
  expect(shouldRemind({ now, lastBackupAt: old, lastChangeAt: old - 1, liveTrips: 3 })).toBe(false);
  expect(shouldRemind({ now, lastBackupAt: old, lastChangeAt: now, liveTrips: 3 })).toBe(true);
  expect(shouldRemind({ now, lastBackupAt: now - 13 * DAY, lastChangeAt: now, liveTrips: 3 })).toBe(
    false,
  );
  // "later" hides it for 3 days
  const snoozed = { now, lastChangeAt: now, liveTrips: 1, snoozedUntil: now + 3 * DAY };
  expect(shouldRemind(snoozed)).toBe(false);
  expect(shouldRemind({ ...snoozed, now: now + 3 * DAY })).toBe(true);
});
