import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseIcsFile, parseKeepJson, parseMboxHeaders, parseVcardFile } from './parsers';

describe('takeout parsers', () => {
  it('parses vCard contacts', () => {
    const vcf = `BEGIN:VCARD
FN:Jane Doe
TEL:+15551234567
EMAIL:jane@example.com
ORG:Acme
END:VCARD`;
    const contacts = parseVcardFile(vcf);
    assert.equal(contacts.length, 1);
    assert.equal(contacts[0].displayName, 'Jane Doe');
    assert.deepEqual(contacts[0].phones, ['+15551234567']);
  });

  it('parses ICS calendar events', () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART:20240615T100000Z
DTEND:20240615T110000Z
SUMMARY:Meeting
LOCATION:Office
END:VEVENT
END:VCALENDAR`;
    const events = parseIcsFile(ics);
    assert.equal(events.length, 1);
    assert.equal(events[0].title, 'Meeting');
    assert.equal(events[0].location, 'Office');
  });

  it('parses mbox headers', () => {
    const mbox = `From sender@example.com Sat Jun 15 10:00:00 2024
Subject: Hello
From: sender@example.com
To: recipient@example.com
Date: Sat, 15 Jun 2024 10:00:00 +0000

Body preview text here.`;
    const emails = parseMboxHeaders(mbox);
    assert.equal(emails.length, 1);
    assert.equal(emails[0].subject, 'Hello');
    assert.equal(emails[0].to, 'recipient@example.com');
  });

  it('parses Keep JSON notes', () => {
    const json = JSON.stringify([
      { id: '1', title: 'Note', textContent: 'Body text', userEditedTimestampUsec: 1_700_000_000_000_000 },
    ]);
    const notes = parseKeepJson(json);
    assert.equal(notes.length, 1);
    assert.equal(notes[0].title, 'Note');
    assert.equal(notes[0].body, 'Body text');
  });
});
