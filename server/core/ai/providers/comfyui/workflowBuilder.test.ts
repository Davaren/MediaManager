import assert from 'node:assert/strict';
import { describe, it, mock, afterEach } from 'node:test';
import {
  buildComfyuiWorkflow,
  presetForGeneration,
  resolveComfyuiPresetId,
} from './workflowBuilder';
import { mergeNodeMapping } from './nodeMapping';

describe('workflowBuilder', () => {
  it('injects prompt and dimensions into flux-txt2img without reference', () => {
    const graph = buildComfyuiWorkflow('flux-txt2img', {
      prompt: 'a red barn',
      negativePrompt: 'blurry',
      seed: 42,
      width: 768,
      height: 512,
      checkpoint: 'flux1-dev.safetensors',
    });
    const map = mergeNodeMapping('flux-txt2img');
    assert.equal(graph[map.prompt!]?.inputs.text, 'a red barn');
    assert.equal(graph[map.negative!]?.inputs.text, 'blurry');
    assert.equal(graph[map.sampler!]?.inputs.seed, 42);
    assert.equal(graph[map.latent!]?.inputs.width, 768);
    assert.equal(graph[map.latent!]?.inputs.height, 512);
    assert.equal(graph[map.unet!]?.inputs.unet_name, 'flux1-dev.safetensors');
    assert.deepEqual(graph[map.sampler!]?.inputs.latent_image, [map.latent, 0]);
    assert.equal(graph[map.loadImage!], undefined);
    assert.equal(graph[map.vaeEncode!], undefined);
  });

  it('wires optional reference image into flux-txt2img', () => {
    const graph = buildComfyuiWorkflow('flux-txt2img', {
      prompt: 'stylize this',
      negativePrompt: '',
      seed: 1,
      width: 768,
      height: 512,
      checkpoint: 'flux1-dev.safetensors',
      inputImage: 'ref.jpg',
    });
    const map = mergeNodeMapping('flux-txt2img');
    assert.equal(graph[map.loadImage!]?.inputs.image, 'ref.jpg');
    assert.deepEqual(graph[map.sampler!]?.inputs.latent_image, [map.vaeEncode, 0]);
    assert.equal(graph[map.latent!], undefined);
  });

  it('injects prompt and dimensions into sdxl-img2img without reference', () => {
    const graph = buildComfyuiWorkflow('sdxl-img2img', {
      prompt: 'a mountain lake',
      negativePrompt: 'blurry',
      seed: 7,
      width: 768,
      height: 768,
      checkpoint: 'sd_xl_base_1.0.safetensors',
    });
    const map = mergeNodeMapping('sdxl-img2img');
    assert.equal(graph[map.prompt!]?.inputs.text, 'a mountain lake');
    assert.equal(graph[map.latent!]?.inputs.width, 768);
    assert.deepEqual(graph[map.sampler!]?.inputs.latent_image, [map.latent, 0]);
    assert.equal(graph[map.loadImage!], undefined);
    assert.equal(graph[map.vaeEncode!], undefined);
  });

  it('wires optional reference image into sdxl-img2img', () => {
    const graph = buildComfyuiWorkflow('sdxl-img2img', {
      prompt: 'make it sunset',
      negativePrompt: '',
      seed: 2,
      width: 1024,
      height: 1024,
      checkpoint: 'sd_xl_base_1.0.safetensors',
      inputImage: 'ref.jpg',
    });
    const map = mergeNodeMapping('sdxl-img2img');
    assert.equal(graph[map.loadImage!]?.inputs.image, 'ref.jpg');
    assert.deepEqual(graph[map.sampler!]?.inputs.latent_image, [map.vaeEncode, 0]);
    assert.equal(graph[map.latent!], undefined);
  });

  it('injects prompt and dimensions into qwen-rapid-aio without reference', () => {
    const graph = buildComfyuiWorkflow('qwen-rapid-aio', {
      prompt: 'portrait photo',
      negativePrompt: '',
      seed: 99,
      width: 768,
      height: 768,
      checkpoint: 'Qwen-Rapid-AIO-NSFW-v23.safetensors',
    });
    const map = mergeNodeMapping('qwen-rapid-aio');
    assert.equal(graph[map.prompt!]?.inputs.prompt, 'portrait photo');
    assert.equal(graph[map.sampler!]?.inputs.seed, 99);
    assert.equal(graph[map.latent!]?.inputs.width, 768);
    assert.equal(graph[map.checkpoint!]?.inputs.ckpt_name, 'Qwen-Rapid-AIO-NSFW-v23.safetensors');
    assert.equal(graph[map.prompt!]?.class_type, 'TextEncodeQwenImageEditPlus');
    assert.equal(graph[map.loadImage!], undefined);
    assert.equal(graph[map.prompt!]?.inputs.image1, undefined);
  });

  it('wires optional reference image into qwen-rapid-aio', () => {
    const graph = buildComfyuiWorkflow('qwen-rapid-aio', {
      prompt: 'edit this',
      negativePrompt: '',
      seed: 1,
      width: 512,
      height: 512,
      checkpoint: 'Qwen-Rapid-AIO-NSFW-v23.safetensors',
      inputImage: 'ref.jpg',
    });
    const map = mergeNodeMapping('qwen-rapid-aio');
    assert.equal(graph[map.loadImage!]?.inputs.image, 'ref.jpg');
    assert.deepEqual(graph[map.prompt!]?.inputs.image1, [map.loadImage, 0]);
    assert.equal(graph[map.ipAdapterApply1!], undefined);
  });

  it('wires multi-ref edit and IP paths into qwen-rapid-aio', () => {
    const graph = buildComfyuiWorkflow('qwen-rapid-aio', {
      prompt: 'portrait in paris',
      negativePrompt: '',
      seed: 2,
      width: 1024,
      height: 1024,
      checkpoint: 'Qwen-Rapid-AIO-NSFW-v23.safetensors',
      editInputImages: ['edit1.jpg', 'edit2.jpg', undefined],
      ipAdapterInputImages: ['ip1.jpg', 'ip2.jpg', undefined, undefined],
      ipAdapterName: 'ip-adapter-plus_sdxl_vit-h.safetensors',
      ipAdapterWeight: 0.65,
    });
    const map = mergeNodeMapping('qwen-rapid-aio');
    assert.equal(graph[map.editLoadImage1!]?.inputs.image, 'edit1.jpg');
    assert.equal(graph[map.editLoadImage2!]?.inputs.image, 'edit2.jpg');
    assert.deepEqual(graph[map.prompt!]?.inputs.image1, [map.editLoadImage1, 0]);
    assert.deepEqual(graph[map.prompt!]?.inputs.image2, [map.editLoadImage2, 0]);
    assert.deepEqual(graph[map.negative!]?.inputs.image1, [map.editLoadImage1, 0]);
    assert.equal(graph[map.ipLoadImage1!]?.inputs.image, 'ip1.jpg');
    assert.equal(graph[map.ipLoadImage2!]?.inputs.image, 'ip2.jpg');
    assert.equal(graph[map.ipAdapterApply1!]?.inputs.weight, 0.65);
    assert.equal(graph[map.ipAdapterApply2!]?.inputs.weight, 0.65 * 0.85);
    assert.deepEqual(graph[map.sampler!]?.inputs.model, [map.ipAdapterApply2, 0]);
    assert.equal(graph[map.sampler!]?.inputs.denoise, 1);
  });

  it('applies person-reference denoise on qwen multi-ref when passed in params', () => {
    const graph = buildComfyuiWorkflow('qwen-rapid-aio', {
      prompt: 'portrait in paris',
      negativePrompt: '',
      seed: 2,
      width: 1024,
      height: 1024,
      checkpoint: 'Qwen-Rapid-AIO-NSFW-v23.safetensors',
      editInputImages: ['edit1.jpg'],
      ipAdapterInputImages: ['ip1.jpg', undefined, undefined, undefined],
      ipAdapterName: 'ip-adapter-plus_sdxl_vit-h.safetensors',
      ipAdapterWeight: 0.85,
      denoise: 0.85,
    });
    const map = mergeNodeMapping('qwen-rapid-aio');
    assert.equal(graph[map.sampler!]?.inputs.denoise, 0.85);
    assert.equal(graph[map.ipAdapterApply1!]?.inputs.weight, 0.85);
  });

  it('wires multi-ref IP chain into flux-txt2img with empty latent', () => {
    const graph = buildComfyuiWorkflow('flux-txt2img', {
      prompt: 'portrait',
      negativePrompt: '',
      seed: 2,
      width: 1024,
      height: 1024,
      checkpoint: 'flux1-dev.safetensors',
      editInputImages: ['edit1.jpg', undefined, undefined],
      ipAdapterInputImages: ['ip1.jpg', 'ip2.jpg', undefined, undefined],
      ipAdapterName: 'ip-adapter-plus_sdxl_vit-h.safetensors',
      ipAdapterWeight: 0.7,
    });
    const map = mergeNodeMapping('flux-txt2img');
    assert.equal(graph[map.editLoadImage1!], undefined);
    assert.equal(graph[map.ipLoadImage1!]?.inputs.image, 'ip1.jpg');
    assert.equal(graph[map.ipLoadImage2!]?.inputs.image, 'ip2.jpg');
    assert.deepEqual(graph[map.sampler!]?.inputs.model, [map.ipAdapterApply2, 0]);
    assert.deepEqual(graph[map.sampler!]?.inputs.latent_image, [map.latent, 0]);
    assert.equal(graph[map.sampler!]?.inputs.denoise, 1);
  });

  it('wires multi-ref IP chain into sdxl-img2img with empty latent', () => {
    const graph = buildComfyuiWorkflow('sdxl-img2img', {
      prompt: 'portrait',
      negativePrompt: '',
      seed: 2,
      width: 1024,
      height: 1024,
      checkpoint: 'sd_xl_base_1.0.safetensors',
      editInputImages: ['edit1.jpg', 'edit2.jpg', undefined],
      ipAdapterInputImages: ['ip1.jpg', undefined, undefined, undefined],
      ipAdapterName: 'ip-adapter-plus_sdxl_vit-h.safetensors',
    });
    const map = mergeNodeMapping('sdxl-img2img');
    assert.equal(graph[map.vaeEncode!], undefined);
    assert.equal(graph[map.ipLoadImage1!]?.inputs.image, 'ip1.jpg');
    assert.deepEqual(graph[map.sampler!]?.inputs.latent_image, [map.latent, 0]);
    assert.deepEqual(graph[map.sampler!]?.inputs.model, [map.ipAdapterApply1, 0]);
  });

  it('wires optional reference image into wan-video i2v', () => {
    const graph = buildComfyuiWorkflow('wan-video', {
      prompt: 'gentle motion',
      negativePrompt: '',
      seed: 1,
      width: 832,
      height: 480,
      checkpoint: 'wan2.1_t2v_1.3B_fp16.safetensors',
      referenceCheckpoint: 'wan2.1_i2v_480p_14B_fp8_scaled.safetensors',
      clipName: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
      vaeName: 'wan_2.1_vae.safetensors',
      clipVisionName: 'clip_vision_h.safetensors',
      inputImage: 'ref.jpg',
    });
    const map = mergeNodeMapping('wan-video-i2v');
    assert.equal(graph[map.unet!]?.inputs.unet_name, 'wan2.1_i2v_480p_14B_fp8_scaled.safetensors');
    assert.equal(graph[map.clip!]?.inputs.clip_name, 'umt5_xxl_fp8_e4m3fn_scaled.safetensors');
    assert.equal(graph[map.vae!]?.inputs.vae_name, 'wan_2.1_vae.safetensors');
    assert.equal(graph[map.clipVision!]?.inputs.clip_name, 'clip_vision_h.safetensors');
    assert.equal(graph[map.loadImage!]?.inputs.image, 'ref.jpg');
    assert.deepEqual(graph[map.wanImageToVideo!]?.inputs.start_image, [map.loadImage, 0]);
    assert.deepEqual(graph[map.clipVisionEncode!]?.inputs.image, [map.loadImage, 0]);
  });

  it('builds wan-video t2v without reference', () => {
    const graph = buildComfyuiWorkflow('wan-video', {
      prompt: 'waves on a beach',
      negativePrompt: '',
      seed: 3,
      width: 832,
      height: 480,
      checkpoint: 'wan2.1_t2v_1.3B_fp16.safetensors',
      clipName: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
      vaeName: 'wan_2.1_vae.safetensors',
    });
    const map = mergeNodeMapping('wan-video-t2v');
    assert.equal(graph[map.prompt!]?.inputs.text, 'waves on a beach');
    assert.equal(graph[map.loadImage!], undefined);
    assert.equal(graph[map.wanImageToVideo!], undefined);
    assert.equal(graph[map.unet!]?.inputs.unet_name, 'wan2.1_t2v_1.3B_fp16.safetensors');
    assert.equal(graph[map.latent!]?.class_type, 'EmptyHunyuanLatentVideo');
    assert.deepEqual(graph[map.sampler!]?.inputs.latent_image, [map.latent, 0]);
    assert.equal(graph[map.videoCombine!]?.inputs.pingpong, false);
    assert.equal(graph[map.videoCombine!]?.inputs.save_output, true);
  });

  it('uses unified defaults regardless of reference presence', () => {
    assert.equal(presetForGeneration('image', true), 'qwen-rapid-aio');
    assert.equal(presetForGeneration('image', false), 'qwen-rapid-aio');
    assert.equal(presetForGeneration('video', true), 'wan-video');
    assert.equal(presetForGeneration('video', false), 'wan-video');
  });

  it('resolves legacy preset aliases', () => {
    assert.equal(resolveComfyuiPresetId('qwen-txt2img'), 'qwen-rapid-aio');
    assert.equal(resolveComfyuiPresetId('wan-i2v'), 'wan-video');
    assert.equal(presetForGeneration('image', false, 'qwen-img2img'), 'qwen-rapid-aio');
  });

  it('respects configured workflow preset id', () => {
    assert.equal(presetForGeneration('image', false, 'sdxl-img2img'), 'sdxl-img2img');
  });

  it('applies custom node mapping overrides', () => {
    const graph = buildComfyuiWorkflow(
      'flux-txt2img',
      {
        prompt: 'test',
        negativePrompt: '',
        seed: 1,
        width: 512,
        height: 512,
        checkpoint: '',
      },
      { nodeMapping: { prompt: '6' } },
    );
    assert.equal(graph['6']?.inputs.text, 'test');
  });
});

describe('comfyui client queue flow', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('queues and polls until image output is ready', async () => {
    mock.method(global, 'fetch', async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/object_info/CheckpointLoaderSimple')) {
        return new Response(
          JSON.stringify({
            CheckpointLoaderSimple: {
              input: {
                required: {
                  ckpt_name: [['flux1-dev.safetensors']],
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/prompt')) {
        return new Response(JSON.stringify({ prompt_id: 'job-1' }), { status: 200 });
      }
      if (url.includes('/history/job-1')) {
        return new Response(
          JSON.stringify({
            'job-1': {
              outputs: {
                '9': {
                  images: [{ filename: 'out.png', subfolder: '', type: 'output' }],
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    });

    const { runComfyuiGeneration } = await import('./client');
    const result = await runComfyuiGeneration(
      { kind: 'comfyui', baseUrl: 'http://127.0.0.1:8188', model: 'flux-txt2img' },
      {} as import('../../../../../src/shared/types').AiSettings,
      { kind: 'image', prompt: 'sunset' },
    );
    assert.equal(result.filename, 'out.png');
    assert.match(result.viewUrl, /\/view\?/);
  });
});
