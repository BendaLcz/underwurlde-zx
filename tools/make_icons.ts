// Renders the title logo (the four big sprites) into the PWA icons: node --experimental-strip-types tools/make_icons.ts
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { Game } from "../src/game/game.ts";

const g = new Game({ keyboard: () => 0xff, kempston: () => 0, tone: () => {} });
// icon motif: the starting room with the hero in it
for (let i = 0; i < 40; i++) g.runFrame();
const PX = g.m.b[0x8f1b], PY = g.m.b[0x8f1d];
console.log("player", PX, PY);
const COL = [[0, 0, 0], [0, 0, 215], [215, 0, 0], [215, 0, 215], [0, 215, 0], [0, 215, 215], [215, 215, 0], [215, 215, 215]];
const BRIGHT = (c: number[]): number[] => c.map((v) => (v ? 255 : 0));
const px = (x: number, y: number): number[] => {
  const a = 0x4000 | ((y & 0xc0) << 5) | ((y & 7) << 8) | ((y & 0x38) << 2) | (x >> 3);
  const bit = (g.m.b[a] >> (7 - (x & 7))) & 1;
  const at = g.m.b[0x5800 + (y >> 3) * 32 + (x >> 3)];
  const br = at & 0x40;
  const c = COL[bit ? at & 7 : (at >> 3) & 7];
  return br ? BRIGHT(c) : c;
};
// logo area: left of the menu text
const X0 = PX - 36, X1 = PX + 60, Y0 = PY - 82, Y1 = PY + 14;
const minX = X0, minY = Y0, w = X1 - X0, h = Y1 - Y0;
console.log("crop", minX, minY, w, h);

function png(size: number, scaleFrac: number): Buffer {
  const s = Math.max(1, Math.floor((size * scaleFrac) / Math.max(w, h)));
  const ox = Math.floor((size - w * s) / 2), oy = Math.floor((size - h * s) / 2);
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const sx = Math.floor((x - ox) / s), sy = Math.floor((y - oy) / s);
      const c = sx >= 0 && sy >= 0 && sx < w && sy < h ? px(minX + sx, minY + sy) : [0, 0, 0];
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; raw[o + 3] = 255;
    }
  }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer): number => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t: string, d: Buffer): Buffer => {
    const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
    const td = Buffer.concat([Buffer.from(t), d]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
mkdirSync("public/icons", { recursive: true });
writeFileSync("public/icons/icon-192.png", png(192, 0.94));
writeFileSync("public/icons/icon-512.png", png(512, 0.94));
writeFileSync("public/icons/icon-maskable-512.png", png(512, 0.72));
writeFileSync("public/icons/apple-touch-icon.png", png(180, 0.94));
