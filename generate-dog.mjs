// generate-dog.mjs — draws the Cutest Dog Picture Showdown entry procedurally.
// Pure Node stdlib (no network, no deps). Deterministic: same bytes every run.
// Renders a cute golden puppy portrait (768x768) with a tiny software rasterizer
// and encodes it as PNG (zlib deflate + hand-rolled CRC32).
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const W = 768;
const H = 768;

// ---------- tiny raster helpers ----------
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
// Smooth coverage of a point inside an ellipse (1 inside, 0 outside, feathered edge).
function ellipseCov(px, py, cx, cy, rx, ry, rotDeg, feather = 1.6) {
  const dx = px - cx;
  const dy = py - cy;
  let x = dx;
  let y = dy;
  if (rotDeg !== 0) {
    const a = (rotDeg * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    x = dx * c + dy * s;
    y = -dx * s + dy * c;
  }
  const d = Math.sqrt((x / rx) * (x / rx) + (y / ry) * (y / ry));
  if (d >= 1.05) return 0;
  const f = feather / Math.min(rx, ry);
  return clamp01(0.5 + (1 - d) / (2 * f));
}
function circleCov(px, py, cx, cy, r, feather = 1.6) {
  return ellipseCov(px, py, cx, cy, r, r, 0, feather);
}
// Coverage inside a triangle (barycentric, feathered by edge distance approx).
function triCov(px, py, ax, ay, bx, by, cx, cy) {
  // Inside iff P is on the same side of all three edges (cross-product signs).
  const side = (x1, y1, x2, y2) => (px - x1) * (y2 - y1) - (py - y1) * (x2 - x1);
  const s1 = side(ax, ay, bx, by);
  const s2 = side(bx, by, cx, cy);
  const s3 = side(cx, cy, ax, ay);
  const inside = (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
  if (!inside) return 0;
  // distance to nearest edge for a soft rim
  const edge = (x1, y1, x2, y2) => {
    const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
    let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
  };
  const m = Math.min(edge(ax, ay, bx, by), edge(bx, by, cx, cy), edge(cx, cy, ax, ay));
  return clamp01(m / 1.6);
}

// Mouth curve dots, precomputed once (two quadratic beziers from the nose).
const MOUTH_DOTS = [];
for (const [x0, y0, cx, cy, x1, y1] of [
  [384, 414, 362, 448, 338, 446],
  [384, 414, 406, 448, 430, 446],
]) {
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    MOUTH_DOTS.push([
      (1 - u) * (1 - u) * x0 + 2 * (1 - u) * u * cx + u * u * x1,
      (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * cy + u * u * y1,
    ]);
  }
}

// Paint one pixel: layers composited back to front. Returns [r, g, b] 0..255.
function paint(px, py) {
  // Background: warm vertical gradient, cream -> soft peach.
  const t = py / H;
  let r = 255 + (255 - 255) * t;
  let g = 243 + (224 - 243) * t;
  let b = 224 + (178 - 224) * t;
  const over = (cr, cg, cb, a) => {
    r = cr * a + r * (1 - a);
    g = cg * a + g * (1 - a);
    b = cb * a + b * (1 - a);
  };
  // Soft bokeh dots in the background.
  const bokeh = [
    [110, 130, 46, 0.16], [660, 110, 60, 0.14], [700, 420, 38, 0.12],
    [70, 560, 52, 0.13], [640, 640, 44, 0.12], [150, 700, 34, 0.12],
  ];
  for (const [bx, by, br, ba] of bokeh) over(255, 255, 255, circleCov(px, py, bx, by, br) * ba);

  // Body / shoulders (behind head).
  over(221, 161, 94, ellipseCov(px, py, 384, 800, 270, 190, 0)); // golden body
  over(255, 246, 232, ellipseCov(px, py, 384, 790, 150, 120, 0)); // cream chest

  // Floppy ears (behind head, darker golden).
  over(166, 106, 46, ellipseCov(px, py, 178, 340, 64, 132, 24));
  over(166, 106, 46, ellipseCov(px, py, 590, 340, 64, 132, -24));
  over(196, 138, 74, ellipseCov(px, py, 190, 350, 40, 96, 24)); // inner ear
  over(196, 138, 74, ellipseCov(px, py, 578, 350, 40, 96, -24));

  // Head rim (dark outline) then head.
  over(138, 90, 43, ellipseCov(px, py, 384, 330, 214, 198, 0));
  over(232, 176, 106, ellipseCov(px, py, 384, 330, 206, 190, 0)); // golden head
  // Forehead tuft highlight.
  over(245, 205, 140, ellipseCov(px, py, 384, 185, 62, 42, 0) * 0.7);

  // Cream muzzle patch.
  over(255, 246, 232, ellipseCov(px, py, 384, 425, 118, 82, 0));
  // Blush cheeks.
  over(245, 163, 163, ellipseCov(px, py, 252, 402, 36, 22, 0) * 0.55);
  over(245, 163, 163, ellipseCov(px, py, 516, 402, 36, 22, 0) * 0.55);

  // Eyes: big dark ovals with sparkle highlights.
  for (const ex of [300, 468]) {
    over(36, 22, 16, ellipseCov(px, py, ex, 300, 36, 43, 0));
    over(255, 255, 255, circleCov(px, py, ex - 12, 284, 11) * 0.95);
    over(255, 255, 255, circleCov(px, py, ex + 12, 316, 5) * 0.9);
  }
  // Eyebrow dots of lighter fur above the eyes.
  over(245, 205, 140, ellipseCov(px, py, 300, 246, 26, 12, -8) * 0.8);
  over(245, 205, 140, ellipseCov(px, py, 468, 246, 26, 12, 8) * 0.8);

  // Nose: shiny black, rounded.
  over(26, 18, 16, ellipseCov(px, py, 384, 382, 47, 33, 0));
  over(255, 255, 255, ellipseCov(px, py, 370, 370, 13, 8, -15) * 0.85);

  // Mouth: two curves down from the nose (only near the mouth region).
  if (py > 400 && py < 490 && px > 320 && px < 450) {
    for (const [mx, my] of MOUTH_DOTS) over(90, 58, 40, circleCov(px, py, mx, my, 4.5) * 0.95);
  }

  // Tongue peeking out, pink with a centre line.
  over(242, 125, 141, ellipseCov(px, py, 384, 472, 34, 42, 0));
  over(214, 90, 110, ellipseCov(px, py, 384, 472, 3, 30, 0) * 0.8);

  // Red bandana on the neck, with white polka dots.
  over(214, 69, 69, triCov(px, py, 248, 636, 520, 636, 384, 772));
  for (const [dx, dy] of [[-58, 26], [58, 26], [0, 62], [-28, 78], [28, 78]]) {
    over(255, 255, 255, circleCov(px, py, 384 + dx, 648 + dy, 7) * 0.9);
  }

  // Gentle vignette.
  const dx = (px - 384) / 384;
  const dy = (py - 384) / 384;
  const v = clamp01(1 - 0.10 * Math.max(0, dx * dx + dy * dy - 0.55));
  return [r * v, g * v, b * v];
}

// ---------- PNG encode (stdlib zlib + CRC32) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function encodePNG(rgb) {
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0; // filter: none
    rgb.copy(raw, y * (1 + W * 3) + 1, y * W * 3, (y + 1) * W * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- render (2x2 supersampling, deterministic) ----------
const rgb = Buffer.alloc(W * H * 3);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const [pr, pg, pb] = paint(x + ox, y + oy);
      r += pr; g += pg; b += pb;
    }
    const i = (y * W + x) * 3;
    rgb[i] = Math.round(r / 4);
    rgb[i + 1] = Math.round(g / 4);
    rgb[i + 2] = Math.round(b / 4);
  }
  if (y % 192 === 0) console.log(`row ${y}/${H}`);
}
const png = encodePNG(rgb);
writeFileSync("dog.png", png);
console.log(`wrote dog.png ${png.length} bytes ${W}x${H}`);
