import type { EditorDocument } from '../../editor/document';
import type { EffectParams, EffectType } from '../../editor/filters/effects';
import { randomId } from '../../shared/randomId';

export async function applyEffectAsync(
  doc: EditorDocument,
  applyToActiveLayer: (fn: (data: ImageData) => ImageData, name: string) => void,
  type: EffectType,
  params: EffectParams,
  label: string,
): Promise<void> {
  const layer = doc.activeLayer;
  if (!layer) return;
  const data = layer.ctx.getImageData(0, 0, doc.width, doc.height);
  try {
    const worker = new Worker(new URL('../../editor/effectsWorker.ts', import.meta.url), { type: 'module' });
    const result = await new Promise<ImageData>((resolve, reject) => {
      const id = randomId();
      const buffer = data.data.buffer.slice(0);
      worker.onmessage = (e: MessageEvent) => {
        if (e.data.id === id) {
          resolve(new ImageData(new Uint8ClampedArray(e.data.buffer), e.data.width, e.data.height));
          worker.terminate();
        }
      };
      worker.onerror = reject;
      worker.postMessage({ id, type, params, buffer, width: data.width, height: data.height }, [buffer]);
    });
    applyToActiveLayer(() => result, label);
  } catch {
    const { applyEffect } = await import('../../editor/filters/effects');
    applyToActiveLayer((d) => applyEffect(d, type, params), label);
  }
}

export const DEFAULT_TOOL_OPTIONS: Record<string, number | boolean | string> = {
  brushSize: 12,
  brushHardness: 80,
  brushOpacity: 100,
  tolerance: 32,
  contiguous: true,
  selectionMode: 'replace',
  strokeWidth: 2,
  shapeFill: false,
  fontSize: 24,
  textContent: '',
  textBold: false,
  textItalic: false,
  gradientTransparent: false,
  cropAspect: 'free',
};
