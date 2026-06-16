import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rotateDecoded } from './imageOrientation';
import type { DecodedImage } from './ai/imageDecode';

function solidDecoded(width: number, height: number, rgba = 255): DecodedImage {
  const data = Buffer.alloc(width * height * 4, rgba);
  return { width, height, data };
}

describe('rotateDecoded', () => {
  it('returns same buffer for 0°', async () => {
    const decoded = solidDecoded(4, 2);
    const result = await rotateDecoded(decoded, 0);
    assert.equal(result.width, 4);
    assert.equal(result.height, 2);
    assert.equal(result.data.equals(decoded.data), true);
  });

  it('swaps dimensions for 90° CW', async () => {
    const decoded = solidDecoded(4, 2);
    const result = await rotateDecoded(decoded, 90);
    assert.equal(result.width, 2);
    assert.equal(result.height, 4);
  });

  it('restores dimensions after four 90° rotations', async () => {
    const decoded = solidDecoded(6, 4);
    let current = decoded;
    for (let i = 0; i < 4; i++) {
      current = await rotateDecoded(current, 90);
    }
    assert.equal(current.width, decoded.width);
    assert.equal(current.height, decoded.height);
  });
});
