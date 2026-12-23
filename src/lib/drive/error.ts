export type DriveErrorCode =
  | 'popup-blocked'
  | 'popup-closed'
  | 'denied' // the Drive permission was not given
  | 'expired' // sign in again
  | 'full'
  | 'disabled' // Drive API is off in the Google Cloud project
  | 'gone'
  | 'offline'
  | 'failed';

export class DriveError extends Error {
  constructor(public code: DriveErrorCode) {
    super(code);
  }
}
