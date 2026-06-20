import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mailtoHref, telHref } from '../../../../src/components/phone/contactLinks';

describe('contactLinks', () => {
  it('telHref keeps digits and leading plus', () => {
    assert.equal(telHref('(555) 123-4567'), 'tel:5551234567');
    assert.equal(telHref('+1 555-123-4567'), 'tel:+15551234567');
  });

  it('mailtoHref encodes email addresses', () => {
    assert.equal(mailtoHref('alice@example.com'), 'mailto:alice%40example.com');
  });
});
