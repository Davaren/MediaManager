import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertDownloadableImageUrl,
  suggestGeneratedImageFilename,
} from './saveGeneratedImage';

describe('saveGeneratedImage', () => {
  it('builds a safe filename from the prompt', () => {
    assert.equal(
      suggestGeneratedImageFilename('Beach sunset watercolor', 'png'),
      'beach-sunset-watercolor.png',
    );
  });

  it('includes the person name when the subject does not mention them', () => {
    assert.equal(
      suggestGeneratedImageFilename('walking on the beach', 'png', { personName: 'Darren' }),
      'darren-walking-on-the-beach.png',
    );
  });

  it('avoids duplicating the person name when already in the subject', () => {
    assert.equal(
      suggestGeneratedImageFilename('Darren at the beach', 'png', { personName: 'Darren' }),
      'darren-at-the-beach.png',
    );
  });

  it('rejects unsupported image urls', () => {
    assert.throws(() => assertDownloadableImageUrl('file:///tmp/x.png'), /Unsupported/);
    assert.doesNotThrow(() => assertDownloadableImageUrl('https://example.com/a.png'));
  });
});
