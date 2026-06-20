import type { PhoneCategory } from '../../../../src/shared/types';
import type { PhoneDbKey } from '../handlers/types';

export class PhoneDbUnavailableError extends Error {
  readonly name = 'PhoneDbUnavailableError';

  constructor(
    readonly key: PhoneDbKey,
    readonly relativePath: string,
    message: string,
  ) {
    super(message);
  }
}

export function phoneDbKeyToCategory(key: PhoneDbKey): PhoneCategory {
  switch (key) {
    case 'sms':
      return 'messages';
    case 'contacts':
      return 'contacts';
    case 'calendar':
      return 'calendar';
    case 'notes':
      return 'notes';
    case 'mail':
      return 'mail';
    case 'call-history':
      return 'calls';
    case 'voicemail':
      return 'voicemail';
    case 'browser-history':
      return 'browser-history';
  }
}

export function phoneDbUnavailableMessage(relativePath: string): string {
  return (
    `${relativePath} is listed in the backup manifest but the file is not available on disk. ` +
    'If this backup is synced with OneDrive, iCloud Drive, or similar cloud storage, open the backup folder in File Explorer and ensure all files are downloaded locally ' +
    '(right-click the backup folder → "Always keep on this device"), then try again.'
  );
}
