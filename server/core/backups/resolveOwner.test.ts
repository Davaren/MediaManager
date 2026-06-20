import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PhoneContact } from '../../../src/shared/types';
import {
  resolveOwnerFromContacts,
  resolveOwnerFromDeviceName,
  resolveOwnerFromIosPlist,
} from './resolveOwner';

describe('resolveOwner', () => {
  it('resolveOwnerFromIosPlist reads Display Name and Phone Number', () => {
    const result = resolveOwnerFromIosPlist({
      'Display Name': 'Sarah Chen',
      'Phone Number': '+1 (555) 123-4567',
    });
    assert.equal(result.ownerName, 'Sarah Chen');
    assert.equal(result.ownerPhone, '+1 (555) 123-4567');
  });

  it('resolveOwnerFromDeviceName extracts name from device nickname', () => {
    assert.equal(resolveOwnerFromDeviceName("Jane's iPhone"), 'Jane');
    assert.equal(resolveOwnerFromDeviceName("Jane's iPad"), 'Jane');
    assert.equal(resolveOwnerFromDeviceName('Office iPhone'), undefined);
  });

  it('resolveOwnerFromContacts matches plist phone to contact displayName', () => {
    const contacts: PhoneContact[] = [
      { id: '1', displayName: 'Sarah Chen', phones: ['5551234567'] },
    ];
    assert.equal(resolveOwnerFromContacts('+1 (555) 123-4567', contacts), 'Sarah Chen');
  });

  it('resolveOwnerFromContacts returns undefined for unknown phone', () => {
    const contacts: PhoneContact[] = [
      { id: '1', displayName: 'Sarah Chen', phones: ['5551234567'] },
    ];
    assert.equal(resolveOwnerFromContacts('+1 555 999 0000', contacts), undefined);
  });
});
