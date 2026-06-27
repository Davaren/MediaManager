import type { CharacterSheetSlotDefinition } from '../../../src/shared/characterSheet';
import type { CharacterSheetNormalizationOptions } from '../../../src/shared/characterSheet';

const CLOTHING_FRAGMENTS: Record<string, string> = {
  form_fitting_neutral:
    'form-fitting neutral gray athletic wear, minimal seams, no logos, face neck hands and forearms clearly visible with natural skin texture, photorealistic studio reference photo',
  minimal_athletic:
    'minimal athletic wear, fitted tank and shorts, no logos, natural skin texture on face and hands, photorealistic studio reference photo',
};

export function buildCharacterSheetSlotPrompt(
  slot: CharacterSheetSlotDefinition,
  options: CharacterSheetNormalizationOptions = {},
): { prompt: string; negativePrompt: string } {
  const backdrop =
    options.backdrop === 'white'
      ? 'seamless white studio backdrop, even lighting'
      : 'seamless neutral gray studio backdrop (#808080), even soft lighting';
  const clothing =
    CLOTHING_FRAGMENTS[options.clothingPreset ?? 'form_fitting_neutral'] ??
    CLOTHING_FRAGMENTS.form_fitting_neutral;
  const styleNotes = options.styleNotes?.trim();

  const prompt = [
    'photorealistic studio reference photo, single person',
    slot.poseSpec,
    backdrop,
    clothing,
    styleNotes,
  ]
    .filter(Boolean)
    .join(', ');

  const negativePrompt =
    'busy background, scenery, props, cast shadows on backdrop, loose clothing, hats, sunglasses, motion blur, duplicate people, text, watermark, logo';

  return { prompt, negativePrompt };
}
