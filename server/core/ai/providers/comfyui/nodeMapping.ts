import type { ComfyuiPresetId } from './types';

/** Internal Wan video variants — selected by reference image presence. */
export type WanVideoVariant = 'wan-video-t2v' | 'wan-video-i2v';

/** Logical keys mapped to ComfyUI node ids per bundled preset. */
export const BUNDLED_NODE_MAPS: Record<ComfyuiPresetId | WanVideoVariant, Record<string, string>> = {
  'flux-txt2img': {
    checkpoint: '4',
    unet: '4',
    clip: '10',
    vae: '11',
    prompt: '6',
    negative: '7',
    latent: '5',
    loadImage: '12',
    vaeEncode: '13',
    sampler: '3',
    decode: '8',
    save: '9',
  },
  'qwen-rapid-aio': {
    checkpoint: '1',
    prompt: '3',
    negative: '4',
    loadImage: '7',
    promptImage: 'image1',
    latent: '9',
    sampler: '2',
    decode: '5',
    save: '6',
  },
  'sdxl-img2img': {
    checkpoint: '4',
    prompt: '6',
    negative: '7',
    loadImage: '10',
    vaeEncode: '11',
    latent: '12',
    sampler: '3',
    decode: '8',
    save: '9',
  },
  'wan-video': {
    unet: '37',
    clip: '38',
    vae: '39',
    modelSampling: '48',
    prompt: '6',
    negative: '7',
    latent: '40',
    sampler: '3',
    decode: '8',
    videoCombine: '9',
  },
  'wan-video-t2v': {
    unet: '37',
    clip: '38',
    vae: '39',
    modelSampling: '48',
    prompt: '6',
    negative: '7',
    latent: '40',
    sampler: '3',
    decode: '8',
    videoCombine: '9',
  },
  'wan-video-i2v': {
    unet: '37',
    clip: '38',
    vae: '39',
    clipVision: '49',
    clipVisionEncode: '51',
    loadImage: '52',
    wanImageToVideo: '50',
    wanStartImage: 'start_image',
    modelSampling: '54',
    prompt: '6',
    negative: '7',
    sampler: '3',
    decode: '8',
    videoCombine: '9',
  },
};

export function wanVideoVariant(hasReference: boolean): WanVideoVariant {
  return hasReference ? 'wan-video-i2v' : 'wan-video-t2v';
}

export function mergeNodeMapping(
  presetId: ComfyuiPresetId | WanVideoVariant,
  overrides?: Record<string, string>,
): Record<string, string> {
  return { ...BUNDLED_NODE_MAPS[presetId], ...overrides };
}
