// Genera el icono provisional (pulso al 25 %) como SVG y PNG de 1024 px, sin dependencias.
// Uso: node scripts/make-icon.mjs && pnpm tauri icon src-tauri/icons/source.png (y borrar lo que no sea de escritorio)
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const SIZE = 1024;
const BG = [0x1b, 0x17, 0x2b];
const FG = [0x6e, 0xe7, 0xb7];
const RADIUS = 200;
// Onda de pulso: alto 25 %, bajo 75 %, tres periodos. Rectángulos [x, y, w, h].
const period = 240;
const x0 = 152;
const hi = 330;
const lo = 694;
const thick = 60;
const rects = [];
for (let i = 0; i < 3; i++) {
  const x = x0 + i * period;
  rects.push([x, hi, period / 4 + thick, thick]); // tramo alto
  rects.push([x, hi, thick, lo - hi + thick]); // flanco de subida/bajada
  rects.push([x + period / 4, hi, thick, lo - hi + thick]); // flanco de bajada
  rects.push([x + period / 4, lo, (period * 3) / 4 + thick * (i === 2 ? 1 : 0), thick]); // tramo bajo
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
<rect width="${SIZE}" height="${SIZE}" rx="${RADIUS}" fill="rgb(${BG})"/>
${rects.map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="rgb(${FG})"/>`).join('\n')}
</svg>
`;
writeFileSync(new URL('../src-tauri/icons/source.svg', import.meta.url), svg);

const inRoundedSquare = (x, y) => {
  const cx = Math.min(Math.max(x, RADIUS), SIZE - RADIUS);
  const cy = Math.min(Math.max(y, RADIUS), SIZE - RADIUS);
  return (x - cx) ** 2 + (y - cy) ** 2 <= RADIUS ** 2;
};
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0;
  for (let x = 0; x < SIZE; x++) {
    const o = y * (SIZE * 4 + 1) + 1 + x * 4;
    const on = rects.some(([rx, ry, w, h]) => x >= rx && x < rx + w && y >= ry && y < ry + h);
    const colour = on ? FG : BG;
    raw[o] = colour[0];
    raw[o + 1] = colour[1];
    raw[o + 2] = colour[2];
    raw[o + 3] = inRoundedSquare(x, y) ? 255 : 0;
  }
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc(body), body.length + 4);
  return out;
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr.set([8, 6, 0, 0, 0], 8);
writeFileSync(
  new URL('../src-tauri/icons/source.png', import.meta.url),
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]),
);
