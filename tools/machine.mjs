import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { Z80 } from "./z80.mjs";
const PAL = [[0,0,0],[0,0,205],[205,0,0],[205,0,205],[0,205,0],[0,205,205],[205,205,0],[205,205,205],[0,0,0],[0,0,255],[255,0,0],[255,0,255],[0,255,0],[0,255,255],[255,255,0],[255,255,255]];
export function boot() {
  const m = new Z80();
  const scr = readFileSync(new URL("../work/block3.bin", import.meta.url));
  const code = readFileSync(new URL("../work/block5.bin", import.meta.url));
  m.mem.set(scr, 0x4000); m.mem.set(code, 26610);
  m.mem[0x94e5] = 0; m.mem[0x94e6] = 0; // BASIC POKEs
  m.mem[0x38] = 0xfb; m.mem[0x39] = 0xc9; /* stub ROM IM1 handler: ei; ret */ m.pc = 26610; m.sp = 0x5fff; m.border = 0;
  m.portOut = (p, v) => { if ((p & 1) === 0) { m.border = v & 7; m.ear = (v >> 4) & 1; if (m.onEar) m.onEar(m.t, m.ear); } };
  return m;
}
export function frame(m, n = 1) {
  for (let k = 0; k < n; k++) {
    const end = m.t + 69888;
    { const f = (m.mem[0x5c78] | m.mem[0x5c79] << 8 | m.mem[0x5c7a] << 16) + 1; m.mem[0x5c78] = f & 255; m.mem[0x5c79] = f >> 8 & 255; m.mem[0x5c7a] = f >> 16 & 255; }
    m.interrupt();
    while (m.t < end) m.step();
    m.t -= 69888 * 0; // keep absolute time
    m.frames = (m.frames ?? 0) + 1;
  }
}
export function png(m, file, scale = 1) {
  const W = 256, H = 192;
  const raw = Buffer.alloc((W * scale * 3 + 1) * H * scale);
  let o = 0;
  for (let y = 0; y < H; y++) {
    const row = Buffer.alloc(W * scale * 3);
    for (let x = 0; x < W; x++) {
      const a = m.mem[0x5800 + (y >> 3) * 32 + (x >> 3)];
      const addr = 0x4000 | ((y & 0xc0) << 5) | ((y & 7) << 8) | ((y & 0x38) << 2) | (x >> 3);
      const bit = (m.mem[addr] >> (7 - (x & 7))) & 1;
      const col = (a & 7) | ((a & 64) >> 3), pap = ((a >> 3) & 7) | ((a & 64) >> 3);
      const c = PAL[bit ? col : pap];
      for (let s = 0; s < scale; s++) row.set(c, (x * scale + s) * 3);
    }
    for (let s = 0; s < scale; s++) { raw[o++] = 0; row.copy(raw, o); o += row.length; }
  }
  const crc = (buf) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let r = 0xffffffff; for (const b of buf) r = t[(r ^ b) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W * scale, 0); ihdr.writeUInt32BE(H * scale, 4); ihdr[8] = 8; ihdr[9] = 2;
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}
