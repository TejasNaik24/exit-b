import type { Matrix } from "../floor/types";

// Small helpers for pictures. In all of them, the middle of the first pixel is at (0.5, 0.5).

/** RGBA, like a canvas. */
export type Pixels = { width: number; height: number; data: Uint8ClampedArray };

/** One number for each pixel. */
export type Layer = { width: number; height: number; values: Float32Array };

/** A new picture. `source` says where in `pixels` each place of it comes from. Outside, the edge goes on. */
export function warp(pixels: Pixels, width: number, height: number, source: Matrix): Pixels {
  const { data } = pixels;
  const [lastX, lastY] = [pixels.width - 1, pixels.height - 1];
  const warped = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, to = 0; y < height; y++) {
    for (let x = 0; x < width; x++, to += 4) {
      const scale = source[6] * (x + 0.5) + source[7] * (y + 0.5) + source[8];
      const fromX = (source[0] * (x + 0.5) + source[1] * (y + 0.5) + source[2]) / scale - 0.5;
      const fromY = (source[3] * (x + 0.5) + source[4] * (y + 0.5) + source[5]) / scale - 0.5;
      const left = Math.min(lastX, Math.max(0, Math.floor(fromX)));
      const top = Math.min(lastY, Math.max(0, Math.floor(fromY)));
      const right = Math.min(1, Math.max(0, fromX - left));
      const down = Math.min(1, Math.max(0, fromY - top));
      const i = (top * pixels.width + left) * 4;
      const beside = left < lastX ? 4 : 0;
      const below = top < lastY ? pixels.width * 4 : 0;
      for (let c = 0; c < 3; c++) {
        const upper = data[i + c] * (1 - right) + data[i + beside + c] * right;
        const lower = data[i + below + c] * (1 - right) + data[i + below + beside + c] * right;
        warped[to + c] = upper * (1 - down) + lower * down;
      }
      warped[to + 3] = 255;
    }
  }
  return { width, height, data: warped };
}

/** The highest value in the square that reaches `radius` pixels from each pixel. */
export function brightest({ width, height, values }: Layer, radius: number): Layer {
  const highest = Float32Array.from(values);
  for (let y = 0; y < height; y++) raiseLine(highest, y * width, 1, width, radius);
  for (let x = 0; x < width; x++) raiseLine(highest, x, width, height, radius);
  return { width, height, values: highest };
}

export function darkest(layer: Layer, radius: number): Layer {
  const negative = (values: Float32Array) => values.map((value) => -value);
  const highest = brightest({ ...layer, values: negative(layer.values) }, radius);
  return { ...layer, values: negative(highest.values) };
}

/**
 * Replaces each value on a line by the highest within `radius`. However large the radius, each value is
 * looked at three times: the line is cut into blocks, and every window is the end of one and the start of the next.
 */
function raiseLine(values: Float32Array, start: number, step: number, count: number, radius: number) {
  const size = 2 * radius + 1;
  const padded = Math.ceil((count + 2 * radius) / size) * size;
  const line = new Float32Array(padded).fill(-Infinity);
  for (let i = 0; i < count; i++) line[i + radius] = values[start + i * step];
  const [fromStart, fromEnd] = [Float32Array.from(line), Float32Array.from(line)];
  for (let i = 1; i < padded; i++) if (i % size !== 0) fromStart[i] = Math.max(fromStart[i], fromStart[i - 1]);
  for (let i = padded - 2; i >= 0; i--) if (i % size !== size - 1) fromEnd[i] = Math.max(fromEnd[i], fromEnd[i + 1]);
  for (let i = 0; i < count; i++) values[start + i * step] = Math.max(fromEnd[i], fromStart[i + 2 * radius]);
}

/** Blurs a layer a little, which takes out the grain of a photo. */
export function soften({ width, height, values }: Layer): Layer {
  const [across, both] = [new Float32Array(values.length), new Float32Array(values.length)];
  const blend = (from: Float32Array, to: Float32Array, i: number, before: number, after: number) => {
    to[i] = (from[before] + 2 * from[i] + from[after]) / 4;
  };
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) blend(values, across, i, x > 0 ? i - 1 : i, x < width - 1 ? i + 1 : i);
  }
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) blend(across, both, i, y > 0 ? i - width : i, y < height - 1 ? i + width : i);
  }
  return { width, height, values: both };
}

/** The value that this share of all values stays below. */
export function percentile(values: ArrayLike<number>, share: number): number {
  const sorted = Float64Array.from(values).sort();
  return sorted.length === 0 ? NaN : sorted[Math.floor(share * (sorted.length - 1))];
}

/** Groups of pixels that touch each other, corners included. Each pixel is given by its place, row by row. */
export function connect(width: number, height: number, isPart: (i: number) => boolean): number[][] {
  const isSeen = new Uint8Array(width * height);
  const groups: number[][] = [];
  for (let start = 0; start < isSeen.length; start++) {
    if (isSeen[start] || !isPart(start)) continue;
    isSeen[start] = 1;
    const group = [start];
    for (let g = 0; g < group.length; g++) {
      const [x, y] = [group[g] % width, Math.floor(group[g] / width)];
      for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
        for (let column = Math.max(0, x - 1); column <= Math.min(width - 1, x + 1); column++) {
          const i = row * width + column;
          if (isSeen[i] || !isPart(i)) continue;
          isSeen[i] = 1;
          group.push(i);
        }
      }
    }
    groups.push(group);
  }
  return groups;
}
