import { describe, expect, it } from 'vitest';
import { europe, orrenmark } from '../src/index.ts';

// Machado et al. (2009) colour-vision matrices at full severity, applied in linear RGB.
const deficiencies = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
} as const;

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function lab(hex: string, m?: readonly (readonly number[])[]): number[] {
  const n = parseInt(hex.slice(1), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => linear(v / 255));
  const [r, g, b] = m
    ? m.map((row) =>
        Math.min(
          1,
          Math.max(
            0,
            row.reduce((t, k, i) => t + k * (rgb[i] ?? 0), 0),
          ),
        ),
      )
    : rgb;
  const x = (0.4124 * r! + 0.3576 * g! + 0.1805 * b!) / 0.95047;
  const y = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  const z = (0.0193 * r! + 0.1192 * g! + 0.9505 * b!) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

describe.each([europe, orrenmark])('$name Nation colours', (map) => {
  const colors = map.nations.map((n) => [n.id, n.color] as const);

  it.each([['normal vision', undefined], ...Object.entries(deficiencies)])(
    'are clearly different under %s',
    (_name, matrix) => {
      for (const [i, [a, ca]] of colors.entries()) {
        for (const [b, cb] of colors.slice(i + 1)) {
          const la = lab(ca, matrix);
          const lb = lab(cb, matrix);
          const delta = Math.hypot(la[0]! - lb[0]!, la[1]! - lb[1]!, la[2]! - lb[2]!);
          expect(delta, `${a} and ${b}`).toBeGreaterThan(14);
        }
      }
    },
  );
});
