// create-icons.js — run once: node create-icons.js
// Generates icons/icon16.png, icon48.png, icon128.png
// No npm packages needed — only built-in Node.js modules.

const zlib = require('zlib');
const fs   = require('fs');
const path = require('path');

// ═══ PNG encoder ══════════════════════════════════════════════════════════

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = (CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)) >>> 0;
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const l = Buffer.allocUnsafe(4); l.writeUInt32BE(data.length, 0);
  const c = Buffer.allocUnsafe(4); c.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([l, t, data, c]);
}

function buildPNG(size, rgba) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const s = (y * size + x) * 4, d = y * stride + 1 + x * 4;
      raw[d]=rgba[s]; raw[d+1]=rgba[s+1]; raw[d+2]=rgba[s+2]; raw[d+3]=rgba[s+3];
    }
  }
  const hdr = Buffer.allocUnsafe(13);
  hdr.writeUInt32BE(size, 0); hdr.writeUInt32BE(size, 4);
  hdr[8]=8; hdr[9]=6; hdr[10]=hdr[11]=hdr[12]=0; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]),
    pngChunk('IHDR', hdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ═══ Drawing primitives ═══════════════════════════════════════════════════

function createCanvas(size) {
  const buf = new Float32Array(size * size * 4); // RGBA [0..1] floats

  const setPixel = (x, y, r, g, b, a) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const i = (y * size + x) * 4;
    const oa = a + buf[i+3] * (1 - a);
    if (oa < 1e-6) return;
    buf[i]   = (r * a + buf[i]   * buf[i+3] * (1 - a)) / oa;
    buf[i+1] = (g * a + buf[i+1] * buf[i+3] * (1 - a)) / oa;
    buf[i+2] = (b * a + buf[i+2] * buf[i+3] * (1 - a)) / oa;
    buf[i+3] = oa;
  };

  const fillRect = (x1, y1, x2, y2, r, g, b, a=1) => {
    for (let y=Math.max(0,Math.floor(y1)); y<=Math.min(size-1,Math.floor(y2)); y++)
      for (let x=Math.max(0,Math.floor(x1)); x<=Math.min(size-1,Math.floor(x2)); x++)
        setPixel(x, y, r, g, b, a);
  };

  // Anti-aliased filled circle (soft edge)
  const fillCircle = (cx, cy, r, red, g, b) => {
    const x0=Math.max(0,Math.floor(cx-r-1)), x1=Math.min(size-1,Math.ceil(cx+r+1));
    const y0=Math.max(0,Math.floor(cy-r-1)), y1=Math.min(size-1,Math.ceil(cy+r+1));
    for (let y=y0; y<=y1; y++) {
      for (let x=x0; x<=x1; x++) {
        const a = Math.max(0, Math.min(1, r - Math.hypot(x-cx, y-cy) + 0.5));
        if (a > 0) setPixel(x, y, red, g, b, a);
      }
    }
  };

  // Rounded rectangle
  const fillRoundRect = (x, y, w, h, r, red, g, b) => {
    fillRect(x+r, y, x+w-r, y+h, red, g, b);
    fillRect(x, y+r, x+r, y+h-r, red, g, b);
    fillRect(x+w-r, y+r, x+w, y+h-r, red, g, b);
    fillCircle(x+r,   y+r,   r, red, g, b);
    fillCircle(x+w-r, y+r,   r, red, g, b);
    fillCircle(x+r,   y+h-r, r, red, g, b);
    fillCircle(x+w-r, y+h-r, r, red, g, b);
  };

  const toUint8 = () => {
    const rgba = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < buf.length; i++) rgba[i] = Math.round(Math.max(0, Math.min(1, buf[i])) * 255);
    return rgba;
  };

  return { fillRect, fillCircle, fillRoundRect, toUint8 };
}

// ═══ Catmull-Rom spline ═══════════════════════════════════════════════════

function catmullRom(p0, p1, p2, p3, t) {
  const t2=t*t, t3=t2*t;
  return [
    0.5*(2*p1[0]+(-p0[0]+p2[0])*t+(2*p0[0]-5*p1[0]+4*p2[0]-p3[0])*t2+(-p0[0]+3*p1[0]-3*p2[0]+p3[0])*t3),
    0.5*(2*p1[1]+(-p0[1]+p2[1])*t+(2*p0[1]-5*p1[1]+4*p2[1]-p3[1])*t2+(-p0[1]+3*p1[1]-3*p2[1]+p3[1])*t3),
  ];
}

function splineSamples(pts, perSeg=40) {
  const result=[], n=pts.length;
  for (let i=0; i<n-1; i++) {
    const p0=pts[Math.max(0,i-1)], p1=pts[i], p2=pts[i+1], p3=pts[Math.min(n-1,i+2)];
    for (let j=0; j<=perSeg; j++) result.push(catmullRom(p0,p1,p2,p3,j/perSeg));
  }
  return result;
}

// ═══ Icon rendering ═══════════════════════════════════════════════════════
// Design: 3 organic leaf/petal shapes fanning upward from a shared base pivot.
// Transparent background. Warm green palette — dark behind, bright in front.

function renderIcon(size) {
  const cv = createCanvas(size);
  // Transparent background — no fill

  // Pivot is at bottom-centre of the icon
  const tipX    = size * 0.50;
  const tipY    = size * 0.88;
  const leafLen = size * 0.72;
  // Wider leaves — maxR is 28% of size (was 19.5%)
  const maxR    = size * 0.280;
  const nSamples = Math.max(80, size * 2);

  // 3 leaves: dark (back/left) → medium → bright (front/right)
  // Narrower angle spread so they overlap more (like the reference)
  const leaves = [
    { angle: -18 * Math.PI / 180, r: 0.102, g: 0.282, b: 0.125 }, // #1a4820
    { angle:   0 * Math.PI / 180, r: 0.290, g: 0.549, b: 0.220 }, // #4a8c38
    { angle:  18 * Math.PI / 180, r: 0.549, g: 0.753, b: 0.345 }, // #8cc058
  ];

  for (const { angle, r, g, b } of leaves) {
    for (let i = 1; i <= nSamples; i++) {
      const t  = i / nSamples;
      // No inward curve — straight spine per leaf
      const px = tipX + leafLen * t * Math.sin(angle);
      const py = tipY - leafLen * t * Math.cos(angle);
      // Wider bell: peaks at t=0.45, pointed tip, slightly open base
      const radius = maxR * Math.sin(t * Math.PI * 0.88 + 0.12 * Math.PI);
      if (radius > 0.4) cv.fillCircle(px, py, radius, r, g, b);
    }
  }

  return buildPNG(size, cv.toUint8());
}

// ═══ Main ═════════════════════════════════════════════════════════════════

const outDir = path.join(__dirname, 'icons');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir);

for (const size of [16, 48, 128]) {
  const data = renderIcon(size);
  const out  = path.join(outDir, `icon${size}.png`);
  fs.writeFileSync(out, data);
  process.stdout.write(`  ✓  icons/icon${size}.png  (${data.length} bytes)\n`);
}
process.stdout.write('\nIcons ready. Load the extension via chrome://extensions → Load unpacked.\n');
