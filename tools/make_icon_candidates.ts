// Generates the app icon candidates: OUT=icon-candidates node --experimental-strip-types tools/make_icon_candidates.ts
import { Game } from "../src/game/game.ts";
import { drawCaveRoom, drawRoomBackground, mapCellAddr } from "../src/game/room.ts";
import { writeFileSync, readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
const OUT = process.env.OUT!;
const g = new Game({ keyboard: () => 0xff, kempston: () => 0, tone: () => {} });
const m = g.m;
const PAL = [[0,0,0],[0,0,215],[215,0,0],[215,0,215],[0,215,0],[0,215,215],[215,215,0],[215,215,215],[0,0,0],[0,0,255],[255,0,0],[255,0,255],[0,255,0],[0,255,255],[255,255,0],[255,255,255]];
type Img = { w: number; h: number; d: Uint8Array }; // palette index per pixel (0..15), 255 = transparent
const mk = (w: number, h: number, c = 0): Img => ({ w, h, d: new Uint8Array(w * h).fill(c) });
const put = (im: Img, x: number, y: number, c: number): void => { if (x >= 0 && y >= 0 && x < im.w && y < im.h) im.d[y * im.w + x] = c; };
const get = (im: Img, x: number, y: number): number => im.d[y * im.w + x];
function screenImg(): Img {
  const im = mk(256, 192);
  for (let y = 0; y < 192; y++) for (let x = 0; x < 256; x++) {
    const a = 0x4000 | ((y & 0xc0) << 5) | ((y & 7) << 8) | ((y & 0x38) << 2) | (x >> 3);
    const bit = (m.b[a] >> (7 - (x & 7))) & 1, at = m.b[0x5800 + (y >> 3) * 32 + (x >> 3)];
    im.d[y * 256 + x] = (at & 0x40 ? 8 : 0) + (bit ? at & 7 : (at >> 3) & 7);
  }
  return im;
}
function sprite(id: number, ink: number): Img {
  const p = m.rw(0x9332 + id * 2), w = m.b[p], r = m.b[p + 1];
  const im = mk(w * 8, r, 255);
  for (let y = 0; y < r; y++) for (let bx = 0; bx < w; bx++) for (let b = 0; b < 8; b++) if ((m.b[p + 2 + y * w + bx] >> (7 - b)) & 1) put(im, bx * 8 + b, r - 1 - y, ink);
  return im;
}
function blit(dst: Img, src: Img, x0: number, y0: number, s: number, ink?: number): void {
  for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) { const c = get(src, x, y); if (c === 255) continue; for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) put(dst, x0 + x * s + i, y0 + y * s + j, ink ?? c); }
}
function crop(src: Img, x0: number, y0: number, w: number, h: number): Img { const im = mk(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) im.d[y * w + x] = get(src, x0 + x, y0 + y); return im; }
function scaled(src: Img, s: number): Img { const im = mk(src.w * s, src.h * s); blit(im, src, 0, 0, s); return im; }
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Buffer): number => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t: string, d: Buffer): Buffer => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
function png(im: Img, file: string): void {
  const raw = Buffer.alloc(im.h * (im.w * 3 + 1));
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) { const c = PAL[get(im, x, y) % 16]; const o = y * (im.w * 3 + 1) + 1 + x * 3; raw[o] = c[0]; raw[o+1] = c[1]; raw[o+2] = c[2]; }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(im.w, 0); ih.writeUInt32BE(im.h, 4); ih[8] = 8; ih[9] = 2;
  writeFileSync(file, Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}
// ---- A: the demon of the loading screen ----
const ls = Buffer.from(readFileSync("src/data/loadingScreen.ts", "utf8").match(/"([A-Za-z0-9+\/=]{100,})"/)![1], "base64");
{ const save = Uint8Array.from(m.b.slice(0x4000, 0x5b00)); m.b.set(ls, 0x4000); const lsImg = screenImg(); m.b.set(save, 0x4000);
  const A = mk(512, 512); const c = crop(lsImg, 20, 58, 96, 96); blit(A, c, 16, 16, 5); png(A, OUT + "/A.png"); (globalThis as any).lsImg = lsImg; }
// ---- B: a real cave room with the winged guardian ----
const cave = (rx: number, ry: number): Img => { m.b.fill(0, 0x4000, 0x5800); m.b.fill(0x47, 0x5800, 0x5b00); drawRoomBackground(m, rx, ry); return screenImg(); };
const G = sprite(0x87, 11);
{ const room = cave(1, 16); const B = mk(512, 512);
  const view = crop(room, 40, 16, 176, 176); // cave roof and floor of the room
  blit(B, view, 0, 0, 3);
  const gx = 8 * 3 + 0; void gx;
  blit(B, G, 256 - (G.w * 7) / 2, 256 - (G.h * 7) / 2 + 10, 7, 11); png(B, OUT + "/B.png"); }
// ---- C: medallion framed by cave stone (like the wolf medallion in the jungle) ----
{ const room = cave(1, 16); const strip = crop(room, 24, 16, 104, 32); const C = mk(512, 512);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) { let sx = x % 104, sy = y % 64; if (sy >= 32) sy = 63 - sy; let c = get(strip, sx, sy); if (c === 0) c = (x + y) % 7 === 0 ? 6 : 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) put(C, x * 4 + i, y * 4 + j, c); }
  // medallion: black rounded plate with a cyan frame
  const cx = 256, cy = 256, hw = 190, hh = 170, r = 44;
  const inside = (x: number, y: number, a: number, b: number): boolean => { const dx = Math.max(Math.abs(x - cx) - (a - r), 0), dy = Math.max(Math.abs(y - cy) - (b - r), 0); return dx * dx + dy * dy <= r * r; };
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const px = Math.floor(x / 4) * 4, py = Math.floor(y / 4) * 4; if (inside(px, py, hw, hh)) put(C, x, y, inside(px, py, hw - 16, hh - 16) ? 0 : 13); }
  blit(C, G, 256 - (G.w * 7) / 2, 256 - (G.h * 7) / 2, 7, 11); png(C, OUT + "/C.png"); }
// ---- D: poster: the gothic logo above the guardian ----
{ const lsImg = (globalThis as any).lsImg as Img; const D = mk(512, 512);
  // logo cut from the yellow lettering of the loading screen
  const logo = mk(176, 46, 255); for (let y = 0; y < 46; y++) for (let x = 0; x < 176; x++) { const c = get(lsImg, 40 + x, 22 + y); if (c === 14 || c === 6) put(logo, x, y, 14); }
  blit(D, logo, 256 - 264, 40, 3);
  blit(D, G, 256 - (G.w * 5) / 2, 230, 5, 11);
  for (let x = 0; x < 512; x++) for (let y = 440; y < 480; y++) put(D, x, y, ((x >> 4) + (y >> 4)) % 2 ? 3 : 1);
  png(D, OUT + "/D.png"); }

// ---- B3: the cave guardian framed by cave rock, about equally thick on all four sides, guardian larger ----
{ m.b.fill(0, 0x4000, 0x5800); m.b.fill(0x47, 0x5800, 0x5b00); drawCaveRoom(m, 1, 16, 0xff); const room = screenImg();
  const ET = Number(process.env.ET ?? 13), EB = Number(process.env.EB ?? 10), EL = Number(process.env.EL ?? 12), TOP = Number(process.env.TOP ?? 8);
  const NX = 64, NY = 64, K = 8; // 64 x 64 game pixels at 8x fill the 512 icon exactly
  const B3 = mk(512, 512);
  const srcX = (tx: number): number => (tx < EL ? 24 - EL + tx : tx >= NX - EL ? 232 + (tx - (NX - EL)) : 100 + (tx - EL));
  const srcY = (ty: number): number => (ty < ET ? 16 + TOP + ty : ty >= NY - EB ? 160 + (ty - (NY - EB)) : 70 + (ty - ET));
  for (let ty = 0; ty < NY; ty++) for (let tx = 0; tx < NX; tx++) { const c = get(room, srcX(tx), srcY(ty)); for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) put(B3, tx * K + i, ty * K + j, c); }
  const innerH = NY - ET - EB;
  blit(B3, G, Math.round((NX - G.w) / 2) * K, (ET + Math.round((innerH - G.h) / 2)) * K, K, 11);
  png(B3, OUT + "/B3.png"); }

// ---- B4: B2 frame (fine rock on all sides), thinner floor, B3-sized guardian ----
{ m.b.fill(0, 0x4000, 0x5800); m.b.fill(0x47, 0x5800, 0x5b00); drawCaveRoom(m, 1, 16, 0xff); const room = screenImg();
  const N = 104, K = 5, EB = Number(process.env.EB ?? 26), B4 = mk(512, 512);
  const srcX = (tx: number): number => (tx < 24 ? tx : tx >= N - 24 ? 232 + (tx - (N - 24)) : 100 + (tx - 24));
  const srcY = (ty: number): number => (ty < 32 ? 16 + ty : ty >= N - EB ? 160 + (ty - (N - EB)) : 70 + (ty - 32));
  for (let ty = 0; ty < N; ty++) for (let tx = 0; tx < N; tx++) { const c = get(room, srcX(tx), srcY(ty)); for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) put(B4, tx * K + i - 4, ty * K + j - 4, c); }
  const GK = 8, gx = Math.round(256 - (G.w * GK) / 2), gy = Math.round(256 - (G.h * GK) / 2);
  blit(B4, G, gx, gy, GK, 11); png(B4, OUT + "/B4-thin-floor.png"); }
