import { describe, expect, it } from 'vitest';
import { applyNsfwPolicyFromSettings } from './nsfwQueryPolicy';

describe('applyNsfwPolicyFromSettings', () => {
  it('hides NSFW by default when settings omit hideNsfw', () => {
    expect(applyNsfwPolicyFromSettings({ kind: 'photo' }, {})).toEqual({
      kind: 'photo',
      hideNsfw: true,
    });
  });

  it('shows NSFW when settings.hideNsfw is false', () => {
    expect(applyNsfwPolicyFromSettings({ kind: 'photo' }, { hideNsfw: false })).toEqual({
      kind: 'photo',
    });
  });

  it('nsfwOnly overrides hide setting', () => {
    expect(
      applyNsfwPolicyFromSettings({ nsfwOnly: true }, { hideNsfw: true }),
    ).toEqual({ nsfwOnly: true });
  });
});
