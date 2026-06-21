import type { PhoneBrowserCapabilities } from '../../../../../src/shared/types';
import type { PhoneDbKey } from '../../handlers/types';
import type { ContactNameIndex } from '../../phone/contactLookup';

export class PhoneDbPathCache {
  private paths = new Map<PhoneDbKey, string | null>();
  private capabilities: PhoneBrowserCapabilities | null = null;
  private contactNameIndex: ContactNameIndex | null = null;

  getPath(key: PhoneDbKey): string | null | undefined {
    return this.paths.has(key) ? this.paths.get(key)! : undefined;
  }

  setPath(key: PhoneDbKey, value: string | null): void {
    this.paths.set(key, value);
  }

  getCapabilities(): PhoneBrowserCapabilities | null {
    return this.capabilities;
  }

  setCapabilities(value: PhoneBrowserCapabilities): void {
    this.capabilities = value;
  }

  getContactNameIndex(): ContactNameIndex | null {
    return this.contactNameIndex;
  }

  setContactNameIndex(value: ContactNameIndex): void {
    this.contactNameIndex = value;
  }

  clear(): void {
    this.paths.clear();
    this.capabilities = null;
    this.contactNameIndex = null;
  }
}
