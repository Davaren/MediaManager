import { colorsMatch, type Rgba } from './color';

export function floodFillMask(
  imageData: ImageData,
  startX: number,
  startY: number,
  tolerance: number,
  contiguous: boolean,
  targetColor?: Rgba,
): ImageData {
  const { width, height, data } = imageData;
  const mask = new ImageData(width, height);
  const idx = (startY * width + startX) * 4;
  const src: Rgba = targetColor ?? {
    r: data[idx],
    g: data[idx + 1],
    b: data[idx + 2],
    a: data[idx + 3],
  };

  if (contiguous) {
    const visited = new Uint8Array(width * height);
    const stack: [number, number][] = [[startX, startY]];
    while (stack.length) {
      const [x, y] = stack.pop()!;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const pi = y * width + x;
      if (visited[pi]) continue;
      visited[pi] = 1;
      const i = pi * 4;
      const c: Rgba = { r: data[i], g: data[i + 1], b: data[i + 2], a: data[i + 3] };
      if (!colorsMatch(c, src, tolerance)) continue;
      mask.data[i + 3] = 255;
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
  } else {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const c: Rgba = { r: data[i], g: data[i + 1], b: data[i + 2], a: data[i + 3] };
        if (colorsMatch(c, src, tolerance)) mask.data[i + 3] = 255;
      }
    }
  }
  return mask;
}

export function fillImageData(
  imageData: ImageData,
  color: Rgba,
  mask?: ImageData,
): ImageData {
  const out = new ImageData(imageData.width, imageData.height);
  out.data.set(imageData.data);
  for (let i = 0; i < out.data.length; i += 4) {
    if (mask && mask.data[i + 3] === 0) continue;
    out.data[i] = color.r;
    out.data[i + 1] = color.g;
    out.data[i + 2] = color.b;
    out.data[i + 3] = color.a;
  }
  return out;
}
