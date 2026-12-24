import type { GenParams, GenResult } from '../types';
import { bleed, blur, edgeDir, maskReader, nearFace, noise, resize, rng, tensor, type Photo, type Rgb } from './image';
import { Packer } from './pack';

export const BRUSH_LAYERS = 4;

/** Stroke proportions per brush, relative to the layer radius. `len` 0 = round stamp. */
const SHAPE: Record<GenParams['brush'], { len: number; wide: number; tilt: number }> = {
  petal: { len: 1.5, wide: 0.55, tilt: 0 },
  thread: { len: 5.5, wide: 0.2, tilt: 0 },
  wash: { len: 1.5, wide: 1.25, tilt: 0 },
  dab: { len: 1.75, wide: 0.6, tilt: 0 },
  oil: { len: 2.6, wide: 0.85, tilt: 0 },
  knife: { len: 1.7, wide: 1.0, tilt: 0 },
  splat: { len: 0, wide: 1.25, tilt: Math.PI },
  dot: { len: 0, wide: 0.72, tilt: Math.PI },
  heart: { len: 0, wide: 1.0, tilt: 0.45 },
};

/** How far single strokes stray from the exact colour, and the finest stroke away from the face. */
const HAND: Partial<Record<GenParams['brush'], { shade: number; fine: number }>> = {
  petal: { shade: 0.2, fine: 0.011 },
  thread: { shade: 0.16, fine: 0.006 },
  oil: { shade: 0.08, fine: 0.006 },
  wash: { shade: 0.08, fine: 0.009 },
};

/**
 * Painterly rendering: lay down big strokes, compare the painting so far with the photo,
 * then spend smaller strokes only where it is still wrong.
 */
export function generatePaint(
  photo: Photo,
  p: GenParams,
): GenResult {
  if (p.live) return livePaint(p);
  const side = p.strokes < 20000 ? 512 : p.strokes < 60000 ? 768 : 1024;
  const inside = maskReader(photo, p.cut);
  const whole = resize(photo.px, photo.w, photo.h, side);
  const img = p.cut && photo.mask ? bleed(whole, inside) : whole;
  const { w, h } = img;
  const rand = rng(p.seed);
  const shape = SHAPE[p.brush];
  const hand = HAND[p.brush] ?? { shade: 0.06, fine: 0 };
  // Faces have strokes of their own, so a busy background can't use them up.
  const spare = p.faces.length ? Math.round(p.strokes * 0.6) : 0;
  const out = new Packer(p.strokes + spare);
  let faceWork = 0;
  const unit = 1 / h;
  const grad = tensor(img);
  const painted = new Float32Array(w * h * 3).fill(-1);
  const long = Math.max(w, h);
  const fx = p.focus[0] * w;
  const fy = p.focus[1] * h;
  const face = nearFace(p);
  // Someone further away gets finer strokes all over, or their body would be a few blobs.
  const far = p.faces.length ? Math.min(1, Math.max(0.45, p.faces[0][2] / Math.max(1, p.aspect) / 0.14)) : 1;
  const layerEnds: number[] = [];
  // How badly bare canvas needs covering. Loose paintings are allowed to keep their gaps.
  const bare = 2 * Math.max(0, 1 - p.loose * 2.4) ** 2;

  let R = long * 0.05 * p.size;
  for (let layer = 0; layer < 9 && out.n < p.strokes + spare && R > 0.75; layer++, R *= 0.56) {
    const ref: Rgb = { w, h, d: blur(img.d, w, h, R * 0.42, 3) };
    const flow = blur(grad, w, h, Math.max(1, R * 0.8), 3);
    // The big underpainting strokes decide how much canvas stays bare.
    const spread = p.loose * (layer < 2 ? 1.25 : 0.75);
    const step = Math.max(1, R * (0.72 + spread) * (shape.len ? 1 : 0.9));
    const cols = Math.ceil(w / step);
    const rows = Math.ceil(h / step);
    const cx = new Float32Array(cols * rows);
    const cy = new Float32Array(cols * rows);
    const ce = new Float32Array(cols * rows);
    const onFace = new Uint8Array(cols * rows);
    let cn = 0;
    const threshold = layer === 0 ? -1 : 0.035;
    const sub = Math.max(1, step / 4);

    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const near = face((gx + 0.5) * step * unit, (gy + 0.5) * step * unit);
        // Fine work goes to the face; elsewhere the strokes stay big enough to be seen.
        if (R < long * hand.fine * far * p.size * (1 - near * 1.6)) continue;
        // Error of this cell, and the worst pixel in it.
        let sum = 0;
        let cnt = 0;
        let worst = -1;
        let bx = 0;
        let by = 0;
        for (let y = gy * step; y < Math.min(h, (gy + 1) * step); y += sub) {
          for (let x = gx * step; x < Math.min(w, (gx + 1) * step); x += sub) {
            const i = ((y | 0) * w + (x | 0)) * 3;
            const e =
              painted[i] < 0
                ? layer < 2 ? 2 : bare + near * 1.5
                : Math.abs(painted[i] - ref.d[i]) +
                  Math.abs(painted[i + 1] - ref.d[i + 1]) +
                  Math.abs(painted[i + 2] - ref.d[i + 2]);
            sum += e;
            cnt++;
            if (e > worst) {
              worst = e;
              bx = x;
              by = y;
            }
          }
        }
        const err = sum / Math.max(1, cnt);
        if (err < threshold) continue;
        // Only the person gets painted. A few strays past the outline let the edge dissolve.
        const m = inside(((gx + 0.5) * step) / w, ((gy + 0.5) * step) / h);
        if (m < 0.35 && !(layer > 0 && layer < 4 && m > 0.12 && rand() < 0.3)) continue;
        if (layer === 0) {
          bx = (gx + 0.15 + rand() * 0.7) * step;
          by = (gy + 0.15 + rand() * 0.7) * step;
        }
        cx[cn] = bx;
        cy[cn] = by;
        ce[cn] = err * (1 + 1.5 * near);
        onFace[cn] = spare && near > 0.45 ? 1 : 0;
        cn++;
      }
    }

    // Over budget: keep the strokes that fix the most.
    let pick = Array.from({ length: cn }, (_, i) => i);
    const best = (list: number[], room: number) => (list.length > room ? list.sort((a, b) => ce[b] - ce[a]).slice(0, Math.max(0, room)) : list);
    const faces = best(pick.filter((i) => onFace[i]), p.strokes + spare - out.n);
    faceWork += faces.length;
    // What faces take beyond their own share comes out of the common one.
    const rest = best(pick.filter((i) => !onFace[i]), p.strokes - (out.n + faces.length - Math.min(spare, faceWork)));
    pick = [...faces, ...rest];

    // Order inside the layer, so painting order and overlap agree.
    const s = 5 / long;
    const within = new Float32Array(cn);
    for (const i of pick) {
      within[i] =
        p.order === 'sweep' ? cy[i] / h + rand() * 0.03
        : p.order === 'bloom' ? Math.hypot(cx[i] - fx, cy[i] - fy) / long + rand() * 0.03
        : p.order === 'sparkle' ? rand()
        : noise(cx[i] * s, cy[i] * s, p.seed + layer) * 0.8 + rand() * 0.2;
    }
    pick.sort((a, b) => within[a] - within[b]);

    pick.forEach((i, rank) => {
      const x = Math.min(w - 1, cx[i]);
      const y = Math.min(h - 1, cy[i]);
      const at = (y | 0) * w + (x | 0);
      const r = ref.d[at * 3];
      const g = ref.d[at * 3 + 1];
      const b = ref.d[at * 3 + 2];

      const angleAt = (px: number, py: number) => {
        const [vx, vy, c] = edgeDir(flow, (py | 0) * w + (px | 0));
        const base = -0.3 + (noise(px * s * 0.6, py * s * 0.6, p.seed) - 0.5) * 1.6;
        const k = (1 - c) * 0.4;
        return 0.5 * Math.atan2(vy * c + Math.sin(2 * base) * k, vx * c + Math.cos(2 * base) * k);
      };

      let hx: number;
      let hy: number;
      let angle: number;
      let bend = 0;
      let mx = x;
      let my = y;
      const vary = 0.8 + rand() * 0.4;
      if (shape.len) {
        angle = angleAt(x, y) + (rand() - 0.5) * 0.3;
        const ca = Math.cos(angle);
        const sa = Math.sin(angle);
        const reach = R * shape.len * vary;
        // Walk both ways and stop where the colour stops matching, so edges stay crisp.
        const march = (dir: number) => {
          let d = 0;
          for (let q = R * 0.5; q <= reach; q += R * 0.5) {
            const qx = x + ca * q * dir;
            const qy = y + sa * q * dir;
            if (qx < 0 || qy < 0 || qx >= w || qy >= h) break;
            if (inside(qx / w, qy / h) < 0.3) break;
            const j = ((qy | 0) * w + (qx | 0)) * 3;
            if (Math.abs(ref.d[j] - r) + Math.abs(ref.d[j + 1] - g) + Math.abs(ref.d[j + 2] - b) > 0.26) break;
            d = q;
          }
          return d;
        };
        const f = march(1);
        const k = march(-1);
        mx = x + (ca * (f - k)) / 2;
        my = y + (sa * (f - k)) / 2;
        hx = Math.max(R * 0.7, (f + k) / 2 + R * 0.35);
        hy = Math.min(hx * 0.6, R * shape.wide * (0.8 + rand() * 0.35));
        const ex = Math.min(w - 1, Math.max(0, mx + ca * hx));
        const ey = Math.min(h - 1, Math.max(0, my + sa * hx));
        let turn = angleAt(ex, ey) - angle;
        turn -= Math.round(turn / Math.PI) * Math.PI;
        bend = Math.max(-0.7, Math.min(0.7, turn * 0.9 + (rand() - 0.5) * 0.35));
      } else {
        hx = hy = R * shape.wide * vary;
        angle = (rand() * 2 - 1) * shape.tilt;
      }

      stamp(painted, w, h, mx, my, hx, hy, angle, r, g, b);
      const nd = p.order === 'sweep' ? my / h : Math.hypot(mx - fx, my - fy) / long;
      const key =
        p.order === 'sweep' || p.order === 'bloom' ? nd + layer * 0.07 + rand() * 0.01
        : p.order === 'sparkle' ? layer * 0.45 + within[i]
        : layer + rank / pick.length;
      const shade = 1 + (rand() - 0.5) * hand.shade * (R > long * 0.008 ? 1.6 : 1);
      out.add(
        mx * unit, my * unit, hx * unit, hy * unit, angle, bend,
        Math.min(1, r * shade), Math.min(1, g * shade), Math.min(1, b * shade), Math.floor(rand() * BRUSH_LAYERS), rand(), key,
      );
    });
    layerEnds.push(out.n);
  }

  // Give each pass its own share of time: many tiny strokes should not take over the clip.
  if (p.order === 'build') {
    const share = layerEnds.map((end, i) => Math.pow(end - (i ? layerEnds[i - 1] : 0), 0.38));
    const starts = share.map((_, i) => share.slice(0, i).reduce((a, b) => a + b, 0));
    for (let i = 0; i < out.n; i++) {
      const l = Math.min(share.length - 1, Math.floor(out.key[i]));
      out.key[i] = starts[l] + (out.key[i] - l) * share[l];
    }
  }
  return out.finish(out.n);
}

/** Cheap CPU copy of a stroke, only used to know what is still missing. */
function stamp(
  buf: Float32Array, w: number, h: number,
  x: number, y: number, hx: number, hy: number, a: number,
  r: number, g: number, b: number,
) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const ex = Math.abs(c) * hx + Math.abs(s) * hy;
  const ey = Math.abs(s) * hx + Math.abs(c) * hy;
  const x0 = Math.max(0, Math.floor(x - ex));
  const x1 = Math.min(w - 1, Math.ceil(x + ex));
  const y0 = Math.max(0, Math.floor(y - ey));
  const y1 = Math.min(h - 1, Math.ceil(y + ey));
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const dx = px - x;
      const dy = py - y;
      const u = (dx * c + dy * s) / hx;
      const v = (dy * c - dx * s) / hy;
      if (u * u * u * u + v * v > 0.8) continue;
      const i = (py * w + px) * 3;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
    }
  }
}

/** Even layers for the camera; colour and direction come from the video in the shader. */
function livePaint(p: GenParams): GenResult {
  const rand = rng(p.seed);
  const shape = SHAPE[p.brush];
  const out = new Packer(60000);
  const long = Math.max(1, p.aspect);
  for (const [layer, k] of [0.05, 0.026, 0.0135, 0.0078].entries()) {
    const R = long * k * Math.min(1.3, p.size);
    const step = R * (0.85 + p.loose * 0.7);
    for (let y = step / 2; y < 1 + step / 2; y += step) {
      for (let x = step / 2; x < p.aspect + step / 2; x += step) {
        const v = 0.8 + rand() * 0.4;
        const hx = R * (shape.len ? shape.len * 0.75 : shape.wide) * v;
        const hy = shape.len ? R * shape.wide : hx;
        const angle = shape.len ? -0.3 + (rand() - 0.5) * 0.7 : (rand() * 2 - 1) * shape.tilt;
        out.add(
          x + (rand() - 0.5) * step, y + (rand() - 0.5) * step, hx, hy, angle, (rand() - 0.5) * 0.4,
          0.5, 0.5, 0.5, Math.floor(rand() * BRUSH_LAYERS), rand(), layer + rand(),
        );
      }
    }
  }
  return out.finish(out.n);
}
