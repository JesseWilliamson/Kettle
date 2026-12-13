// Sample all six sides of each solid using a shared radial function.
const { abs, sqrt, max, min, sin, cos } = Math;
function soft(a: number, b: number, k: number) {
  return min(a, b) - max(0, k - abs(a - b)) ** 2 / (4 * k);
}
function field(i: number, x: number, y: number, z: number) {
  const r = x * x + z * z;
  switch (i) {
    case 0:
      return x ** 3 * x + y ** 4 + z ** 4 - 0.77;
    case 1:
      return x ** 6 + y ** 6 + (z / 0.88) ** 6 - 0.67;
    case 2:
      return (r / 0.77) ** 5 + (y / 0.91) ** 10 - 1;
    case 3: {
      const d = -soft(-sqrt(x * x + 0.038) * 0.857 - y * 0.515, y - 0.13, 0.48);
      return -soft(-d, -abs(z) * 0.78, 0.42) + 0.065 * (r + y * y) - 0.643;
    }
    case 4: {
      const ball = (a: number, b: number, c: number, h: number) =>
        sqrt((x - a) ** 2 + (y - b) ** 2 + (z - c) ** 2) - h;
      let d = ball(0, 0, 0, 0.77);
      for (const s of [-1, 1]) {
        d = soft(d, ball(0.59 * s, -0.19, 0, 0.49), 0.23);
        d = soft(d, ball(0.31 * s, 0.35, 0, 0.5), 0.24);
        d = soft(d, ball(0.34 * s, -0.37, -0.27, 0.46), 0.19);
      }
      return d;
    }
    case 5:
      return r * (1 + 0.21 * y) + (y / 0.9) ** 2 - 1;
    case 7:
      return r * (1 + 0.53 * y) + (y / 1.04) ** 2 - 0.84;
    case 9:
    case 13:
    case 17: {
      // Each lobe sweeps around the centre of a rounded, solid cushion.
      // The face stays smooth and broad even at the creases between petals.
      const d = x * x + y * y;
      const a = Math.atan2(x, y);
      const wave =
        i === 9
          ? Math.cos(5 * a)
          : i === 13
            ? Math.cos(8 * a)
            : -Math.cos(4 * a);
      const radius =
        i === 9
          ? 0.89 + 0.225 * wave
          : i === 13
            ? 0.953 + 0.115 * wave
            : 0.91 + 0.21 * wave;
      return (d / (radius * radius)) ** 3 + (z / 0.72) ** 4 - 1;
    }
    case 10: {
      const spread = sqrt(x * x + 0.005);
      const v = y - 0.64 * (spread - 0.32);
      return x * x + (v / 0.84) ** 2 + (z / 0.73) ** 2 - 1;
    }
    case 11:
      return (
        (sqrt(x * x + 0.03) + sqrt(y * y + 0.03)) ** 2 +
        (z / 0.8) ** 4 -
        1.27 ** 2
      );
    case 12:
      return (
        (x / 0.68) ** 2 +
        (z / 0.68) ** 2 +
        (max(0, abs(y) - 0.4) / 0.68) ** 2 -
        1
      );
    case 14:
      return (x / 1.13) ** 4 + (y / 0.642) ** 4 + (z / 0.74) ** 4 - 1;
    case 15: {
      // Narrow the head between two rounded ear tips.
      const arch = soft(
        sqrt((abs(x) - 0.6) ** 2 + (y - 0.71) ** 2 + z * z) - 0.343,
        sqrt((x / 0.96) ** 2 + ((y + 0.124) / 0.816) ** 2 + (z / 0.8) ** 2) - 1,
        0.29,
      );
      return arch;
    }
    case 16:
      return (
        (x / 0.92) ** 2 +
        (max(0, y + 0.082) / 1.06) ** 2 +
        (min(0, y + 0.082) / 0.779) ** 8 +
        (z / 0.85) ** 2 -
        1
      );
    default:
      return r + y * y - 1;
  }
}
function root(i: number, dx: number, dy: number, dz: number, x = 0, y = 0) {
  let lo = 0,
    hi = 1.9;
  for (let j = 0; j < 17; j++) {
    const t = (lo + hi) / 2;
    if (field(i, x + dx * t, y + dy * t, dz * t) < 0) lo = t;
    else hi = t;
  }
  return lo;
}
type Mesh = { v: Float32Array; f: Uint16Array };
function surface(
  n: number,
  point: (side: number, x: number, y: number, z: number) => number[],
): Mesh {
  const v: number[] = [],
    f: number[] = [];
  for (let s = 0; s < 6; s++)
    for (let a = 0; a <= n; a++)
      for (let b = 0; b <= n; b++) {
        const x = (a * 2) / n - 1,
          y = (b * 2) / n - 1,
          z = s % 2 ? 1 : -1;
        const k = v.length / 3;
        v.push(
          ...(s < 2
            ? point(s, x, y, z)
            : s < 4
              ? point(s, z, x, y)
              : point(s, y, z, x)),
        );
        // Use consistent winding so back-facing triangles can be culled
        // before both the pixel-centre and boundary passes.
        if (a * b) {
          if (s % 2) f.push(k, k - 1, k - n - 2, k, k - n - 2, k - n - 1);
          else f.push(k, k - n - 2, k - 1, k, k - n - 1, k - n - 2);
        }
      }
  return { v: new Float32Array(v), f: new Uint16Array(f) };
}
const meshes = new Map<number, Mesh>();
function body(face: number) {
  const old = meshes.get(face);
  if (old) return old;
  const m = surface(
    face === 4 || [9, 13, 15, 17].includes(face) ? 36 : 22,
    (_, x, y, z) => {
      const t = root(face, x, y, z);
      return [x * t, y * t, z * t];
    },
  );
  meshes.set(face, m);
  return m;
}
const eye = surface(10, (_, x, y, z) => {
  const t = 1 / Math.hypot(x, y, z);
  return [x * t, y * t, z * t];
});
// Half width, half height, spacing and resting eye line for each sculpt.
const features = [
  [0.133, 0.316, 0.239, -0.012],
  [0.117, 0.23, 0.235, 0.01],
  [0.206, 0.215, 0.263, 0],
  [0.108, 0.194, 0.197, -0.085],
  [0.125, 0.303, 0.235, -0.045],
  [0.093, 0.26, 0.246, 0.04],
  [0.123, 0.28, 0.238, 0.03],
  [0.146, 0.164, 0.23, -0.12],
  [0.164, 0.358, 0.25, 0.012],
  [0.115, 0.217, 0.212, 0.012],
  [0.138, 0.244, 0.244, 0.055],
  [0.117, 0.252, 0.204, 0.002],
  [0.112, 0.278, 0.216, 0.026],
  [0.151, 0.163, 0.242, 0],
  [0.119, 0.254, 0.325, 0],
  [0.125, 0.249, 0.286, -0.082],
  [0.133, 0.155, 0.252, -0.14],
  [0.163, 0.261, 0.277, 0],
];
export type Pose = {
  yaw: number;
  pitch: number;
  roll: number;
  lift: number;
  stretch: number;
  blink: number;
  gazeX: number;
  gazeY: number;
  joy: number;
};
// Bind the eye meshes to a cached front surface so they follow the cheeks
// through a blink without floating away at the silhouette.
const cheeks = new Map<number, Float32Array>();
function skin(face: number) {
  let grid = cheeks.get(face);
  if (!grid) {
    grid = new Float32Array(65 * 65);
    for (let i = 0; i < grid.length; i++)
      grid[i] = root(
        face,
        0,
        0,
        1,
        ((i % 65) - 32) / 50,
        (Math.floor(i / 65) - 32) / 50,
      );
    cheeks.set(face, grid);
  }
  const values = grid;
  return (x: number, y: number) => {
    const u = 32 + x * 50,
      v = 32 + y * 50;
    const i = Math.floor(u) + 65 * Math.floor(v),
      a = u % 1,
      b = v % 1;
    return (
      (values[i] * (1 - a) + values[i + 1] * a) * (1 - b) +
      (values[i + 65] * (1 - a) + values[i + 66] * a) * b
    );
  };
}
export function studio(canvas: HTMLCanvasElement, face: number, color: string) {
  const ctx = canvas.getContext("2d")!;
  const model = body(face),
    front = skin(face);
  const rgb = [1, 3, 5].map((k) => parseInt(color.slice(k, k + 2), 16));
  const eyeColour = Math.min(...rgb) > 220 ? [34, 34, 38] : [244, 245, 247];
  const projected = [model, eye, eye].map(
    (mesh) => new Float32Array(mesh.v.length),
  );
  // A rotated grid gives sixteen distinct horizontal and vertical sample positions.
  const offsets = Array.from({ length: 16 }, (_, i) => {
    const col = i % 4,
      row = i >> 2;
    return [(4 * col + 3 - row - 7.5) / 16, (4 * row + col - 7.5) / 16];
  });
  let subDepth = new Float32Array(0),
    subMaterial = new Uint8Array(0);
  let size = 0,
    buffer: ImageData,
    depth: Float32Array,
    material: Uint8Array,
    boundary: Int32Array;
  return (pose: Pose) => {
    const w = canvas.width;
    if (!w) return;
    if (size !== w) {
      size = w;
      buffer = ctx.createImageData(w, w);
      depth = new Float32Array(w * w);
      material = new Uint8Array(w * w);
      boundary = new Int32Array(w * w);
    }
    const pixels = buffer.data;
    depth.fill(-10);
    material.fill(0);
    boundary.fill(-1);
    const { yaw, pitch, roll, lift, stretch, blink, gazeX, gazeY, joy } = pose;
    const a = cos(yaw),
      b = sin(yaw),
      c = cos(pitch),
      d = sin(pitch),
      e = cos(roll),
      g = sin(roll);
    const scale = w * (face === 3 ? 0.37 : face === 1 ? 0.336 : 0.362);
    const [width, height, gap, line] = features[face];
    function project({ v }: Mesh, side: number, p: Float32Array) {
      let ew = width * (face === 7 && side > 0 ? 0.65 : 1),
        eh = height * (face === 7 && side > 0 ? 0.65 : 1);
      const cx = side * gap + gazeX,
        cy = line + gazeY;
      const slope = face === 5 ? side * 0.41 : 0;
      for (let j = 0; j < v.length; j += 3) {
        let x = v[j],
          y = v[j + 1],
          z = v[j + 2];
        if (side) {
          const dy = y * min(ew, eh) + Math.tanh(9 * y) * max(0, eh - ew);
          x = cx + x * ew - dy * slope;
          y =
            cy +
            dy * blink * (1 - 0.64 * joy) +
            joy * (0.04 - 0.09 * v[j] ** 2);
          z = front(x, y) + z * 0.032 + 0.004;
        }
        const X = x / sqrt(stretch),
          Y = y * stretch,
          Z = z / sqrt(stretch);
        const u = X * a + Z * b,
          t = Z * a - X * b,
          r = Y * c - t * d,
          n = Y * d + t * c;
        const perspective = (scale * 7) / (7 - n);
        p[j] = w * 0.5 - 0.5 + perspective * (u * e - r * g);
        p[j + 1] = w * (0.49 - lift) - 0.5 - perspective * (u * g + r * e);
        p[j + 2] = n;
      }
    }
    // First establish exact flat colours and occlusion at each pixel centre.
    // Only the pixels straddling a material change need per-sample depth.
    function raster({ f }: Mesh, p: Float32Array, id: number, refine: boolean) {
      const pad = refine ? 0.5 : 0;
      for (let k = 0; k < f.length; k += 3) {
        const i = f[k] * 3,
          j = f[k + 1] * 3,
          l = f[k + 2] * 3;
        const x = p[i],
          y = p[i + 1],
          u = p[j] - x,
          vv = p[j + 1] - y,
          r = p[l] - x,
          s = p[l + 1] - y;
        const det = u * s - r * vv;
        if (det < 0.00001) continue;
        const x0 = max(0, Math.ceil(x + min(0, u, r) - pad)),
          x1 = min(w - 1, x + max(0, u, r) + pad);
        const y0 = max(0, Math.ceil(y + min(0, vv, s) - pad)),
          y1 = min(w - 1, y + max(0, vv, s) + pad);
        for (let Y = y0; Y <= y1; Y++)
          for (let X = x0; X <= x1; X++) {
            const index = Y * w + X;
            if (refine && boundary[index] < 0) continue;
            const start = refine ? boundary[index] * 16 : 0;
            const count = refine ? 16 : 1;
            for (let t = 0; t < count; t++) {
              const dx = X - x + (refine ? offsets[t][0] : 0),
                dy = Y - y + (refine ? offsets[t][1] : 0);
              const a = (dx * s - dy * r) / det,
                b = (dy * u - dx * vv) / det,
                c = 1 - a - b;
              if (min(a, b, c) < -1e-6) continue;
              const z = p[i + 2] * c + p[j + 2] * a + p[l + 2] * b;
              if (refine) {
                if (subDepth[start + t] >= z) continue;
                subDepth[start + t] = z;
                subMaterial[start + t] = id;
              } else if (depth[index] < z) {
                depth[index] = z;
                material[index] = id;
              }
            }
          }
      }
    }
    project(model, 0, projected[0]);
    project(eye, -1, projected[1]);
    project(eye, 1, projected[2]);
    function pass(refine: boolean) {
      raster(model, projected[0], 1, refine);
      raster(eye, projected[1], 2, refine);
      raster(eye, projected[2], 2, refine);
    }
    pass(false);
    let edges = 0;
    for (let i = w + 1; i < material.length - w - 1; i++) {
      const id = material[i];
      if (
        id !== material[i - 1] ||
        id !== material[i + 1] ||
        id !== material[i - w] ||
        id !== material[i + w]
      )
        boundary[i] = edges++;
    }
    const slots = edges * 16;
    if (subDepth.length < slots) {
      subDepth = new Float32Array(slots + 4096);
      subMaterial = new Uint8Array(subDepth.length);
    }
    subDepth.fill(-10, 0, slots);
    subMaterial.fill(0, 0, slots);
    pass(true);
    pixels.fill(0);
    for (let i = 0; i < material.length; i++) {
      const edge = boundary[i],
        out = i * 4;
      if (edge < 0) {
        if (!material[i]) continue;
        const color = material[i] === 1 ? rgb : eyeColour;
        pixels[out] = color[0];
        pixels[out + 1] = color[1];
        pixels[out + 2] = color[2];
        pixels[out + 3] = 255;
        continue;
      }
      let covered = 0,
        eyes = 0;
      for (let t = edge * 16; t < (edge + 1) * 16; t++) {
        if (subMaterial[t]) covered++;
        if (subMaterial[t] === 2) eyes++;
      }
      if (!covered) continue;
      for (let k = 0; k < 3; k++)
        pixels[out + k] =
          (rgb[k] * (covered - eyes) + eyeColour[k] * eyes) / covered;
      pixels[out + 3] = (255 * covered) / 16;
    }
    ctx.putImageData(buffer, 0, 0);
  };
}
