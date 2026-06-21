import type {
  BackupHandlerId,
  ManagedLocation,
  PhoneBrowserCapabilities,
  PhoneBrowserHistoryEntry,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneCallEntry,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhonePlatformId,
  PhoneVoicemailEntry,
} from '../../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import type { PhoneDbKey } from '../../handlers/types';
import { PhoneDbPathCache } from '../cache/phoneDbPathCache';
import type { PhoneBackupContext, PhoneBackupRepository } from '../interfaces/phoneBackupRepository';
import { PhoneCategoryUnsupportedError } from '../phoneCategoryErrors';
import { buildDeviceInfo } from '../shared/capabilitiesHelpers';

export class IcloudBackupRepository implements PhoneBackupRepository {
  readonly handlerId: BackupHandlerId = 'icloud-backup';
  readonly platform: PhonePlatformId = 'ios';

  private readonly cache = new PhoneDbPathCache();

  constructor(
    readonly location: ManagedLocation,
    private readonly index: PhotoIndex,
  ) {}

  async getCapabilities(_ctx: PhoneBackupContext): Promise<PhoneBrowserCapabilities> {
    const cached = this.cache.getCapabilities();
    if (cached) return cached;

    const capabilities: PhoneBrowserCapabilities = {
      categories: [],
      platform: this.platform,
      handlerId: this.handlerId,
      device: buildDeviceInfo(this.location),
      unavailable: [
        {
          category: 'messages',
          reason:
            'iCloud backup download is not yet supported. Download the backup locally and add it as an iPhone backup.',
        },
      ],
    };

    this.cache.setCapabilities(capabilities);
    return capabilities;
  }

  async resolveDbPath(_key: PhoneDbKey): Promise<string | null> {
    return null;
  }

  private unsupported<T>(category: import('../../../../../src/shared/types').PhoneCategory): T {
    throw new PhoneCategoryUnsupportedError(category);
  }

  async listChats(): Promise<PhoneChatSummary[]> {
    return this.unsupported('messages');
  }

  async getMessages(_query: PhoneMessagesQuery): Promise<PhoneMessagesResult> {
    return this.unsupported('messages');
  }

  async listContacts(): Promise<PhoneContact[]> {
    return this.unsupported('contacts');
  }

  async listCalendarEvents(_query: PhoneCalendarQuery): Promise<PhoneCalendarEvent[]> {
    return this.unsupported('calendar');
  }

  async listNotes(): Promise<PhoneNote[]> {
    return this.unsupported('notes');
  }

  async listMail(): Promise<PhoneEmail[]> {
    return this.unsupported('mail');
  }

  async listCalls(): Promise<PhoneCallEntry[]> {
    return this.unsupported('calls');
  }

  async listVoicemail(): Promise<PhoneVoicemailEntry[]> {
    return this.unsupported('voicemail');
  }

  async listBrowserHistory(): Promise<PhoneBrowserHistoryEntry[]> {
    return this.unsupported('browser-history');
  }

  invalidateCache(): void {
    this.cache.clear();
  }
}
