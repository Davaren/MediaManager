import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PhoneContact } from '../../../src/shared/types';
import {
  contactHandleKeys,
  handleMatchesContactKeys,
  phoneLookupKeys,
} from './contactLookup';

describe('contactLookup media keys', () => {
  const contact: PhoneContact = {
    id: '1',
    displayName: 'Alice',
    phones: ['+1 (555) 123-4567', '5559876543'],
    emails: ['Alice@Example.com'],
  };

  it('phoneLookupKeys normalizes 11-digit US numbers', () => {
    assert.deepEqual(phoneLookupKeys('+15551234567'), ['15551234567', '5551234567']);
  });

  it('contactHandleKeys includes phone and email variants', () => {
    const keys = contactHandleKeys(contact);
    assert.ok(keys.has('5551234567'));
    assert.ok(keys.has('5559876543'));
    assert.ok(keys.has('alice@example.com'));
  });

  it('handleMatchesContactKeys matches formatted phone handles', () => {
    const keys = contactHandleKeys(contact);
    assert.equal(handleMatchesContactKeys('(555) 123-4567', keys), true);
    assert.equal(handleMatchesContactKeys('+15551234567', keys), true);
    assert.equal(handleMatchesContactKeys('5550000000', keys), false);
  });

  it('handleMatchesContactKeys matches email handles case-insensitively', () => {
    const keys = contactHandleKeys(contact);
    assert.equal(handleMatchesContactKeys('alice@example.com', keys), true);
    assert.equal(handleMatchesContactKeys('bob@example.com', keys), false);
  });
});
