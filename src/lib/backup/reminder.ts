// When to remind about a backup (PHASE1 §2.5, AC-B5). Pure: the caller reads the inputs.
export const DAY = 86_400_000;
export const REMIND_AFTER = 14 * DAY;
export const SNOOZE = 3 * DAY;
export const SNOOZE_KEY = 'backupSnoozedUntil';
export const LAST_BACKUP_KEY = 'lastBackupAt';
/** A merge import keeps the rows' old dates: this marks it as a change for the reminder. */
export const LAST_IMPORT_KEY = 'lastImportAt';
/** Set in the import's own transaction (both modes), so watchers see the data and this together. */
export const DATA_IMPORTED_KEY = 'dataImportedAt';

export interface ReminderInput {
  now: number;
  lastBackupAt?: number;
  lastChangeAt?: number; // newest updatedAt of any row
  liveTrips: number;
  snoozedUntil?: number;
}

/** Something changed since the last backup, and (never backed up with ≥ 1 trip, or backup over 14 days old). */
export function shouldRemind({
  now,
  lastBackupAt,
  lastChangeAt,
  liveTrips,
  snoozedUntil,
}: ReminderInput) {
  if (snoozedUntil !== undefined && now < snoozedUntil) return false;
  if (lastChangeAt === undefined) return false; // no data at all
  if (lastBackupAt === undefined) return liveTrips >= 1;
  if (lastChangeAt <= lastBackupAt) return false; // the backup already has everything
  return now - lastBackupAt > REMIND_AFTER;
}
