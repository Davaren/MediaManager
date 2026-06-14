/// <reference lib="webworker" />

import { applyEffect, type EffectParams, type EffectType } from './filters/effects';

export interface EffectWorkerRequest {
  id: string;
  type: EffectType;
  params: EffectParams;
  buffer: ArrayBuffer;
  width: number;
  height: number;
}

export interface EffectWorkerResponse {
  id: string;
  buffer: ArrayBuffer;
  width: number;
  height: number;
}

self.onmessage = (e: MessageEvent<EffectWorkerRequest>) => {
  const { id, type, params, buffer, width, height } = e.data;
  const data = new ImageData(new Uint8ClampedArray(buffer), width, height);
  const result = applyEffect(data, type, params);
  const out = result.data.buffer;
  const response: EffectWorkerResponse = { id, buffer: out, width, height };
  self.postMessage(response, [out]);
};
