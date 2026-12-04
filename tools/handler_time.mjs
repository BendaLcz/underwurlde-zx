// Measures the T-states each behaviour handler takes in the original: node tools/handler_time.mjs [frames] [seed]
import { boot, frame } from "./machine.mjs";
import { readFileSync, writeFileSync } from "node:fs";
const pristine = new Uint8Array(readFileSync("work/ram.bin"));
const m = boot(); frame(m, 100); m.keys[4] = 0xfe; frame(m, 30); m.keys[4] = 0xff;
const stats = new Map();
let pend = null;
const step0 = m.step.bind(m);
m.step = () => {
  if (m.pc === 0x9219) {
    const h = m.mem[0x921a + 2 * m.mem[m.ix]] | (m.mem[0x921b + 2 * m.mem[m.ix]] << 8);
    pend = { h, draws: 0, t0: m.t, sp: m.sp, ret: m.rw(m.sp) };
  }
  if (pend && m.pc === 0x9867) pend.draws++;
  if (pend && m.pc === pend.ret && m.sp === pend.sp + 2) {
    const d = m.t - pend.t0;
    const key = pend.h * 4 + Math.min(pend.draws, 3);
    const s = stats.get(key) ?? { n: 0, sum: 0, min: 1e9, max: 0, all: [] };
    if (s.all.length < 4000) s.all.push(d);
    s.n++; s.sum += d; s.min = Math.min(s.min, d); s.max = Math.max(s.max, d);
    stats.set(key, s);
    pend = null;
  }
  step0();
};
const INJECT = (process.env.INJECT ?? "").split(",").filter(Boolean).map((v) => parseInt(v, 16));
const total = +(process.argv[2] ?? 6000);
let s = +(process.argv[3] ?? 1);
const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
let hold = 0, k = [0xff, 0xff, 0xff];
for (let i = 0; i < total; i++) {
  if (hold-- <= 0) {
    hold = 4 + Math.floor(rnd() * 40);
    k = [0xff, 0xff, 0xff];
    if (rnd() < 0.55) k[2] &= ~(rnd() < 0.5 ? 1 : 2);
    if (rnd() < 0.3) k[2] &= ~(4 << Math.floor(rnd() * 3));
    if (rnd() < 0.25) k[0] &= ~(1 << Math.floor(rnd() * 5));
  }
  if (i % 150 === 149 && !pend) {
    for (let t = 0; t < 50; t++) {
      let rx = Math.floor(rnd() * 16), ry = Math.floor(rnd() * 52);
      if (rnd() < 0.5) { const tb = rnd() < 0.5 ? [0xedc4, 16] : [0xedf4, 8]; const q = Math.floor(rnd() * tb[1]); rx = pristine[tb[0] + q * 3]; ry = pristine[tb[0] + q * 3 + 1]; }
      if (!pristine[0x7000 + ry * 32 + rx * 2]) continue;
      m.mem[0x8f1c] = rx; m.mem[0x8f1e] = ry; m.ix = 0x8f1a; m.sp = 0x5ff0; m.pc = 0x9906; m.halted = false; break;
    }
  }
  if (INJECT.length && i % 25 === 0) {
    const id = INJECT[(i / 25) % INJECT.length | 0];
    const slot = 0x8fda + 16 * (((i / 25) | 0) % 4);
    const px = m.mem[0x8f1b], py = m.mem[0x8f1d];
    m.mem.set([id, (px + Math.floor(rnd() * 20) - 10) & 255, m.mem[0x8f1c], (py - 4 - Math.floor(rnd() * 20)) & 255, m.mem[0x8f1e], 0x42, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], slot);
  }
  m.keys.fill(0xff); m.keys[2] = k[2]; m.keys[0] = k[0];
  frame(m, 1);
}
const out = {};
for (const [h, v] of [...stats].sort((a, b) => a[0] - b[0])) {
  const sorted = v.all.sort((a, b) => a - b);
  out[(h >> 2).toString(16) + "/" + (h & 3)] = { n: v.n, avg: Math.round(v.sum / v.n), median: sorted[sorted.length >> 1], min: v.min, max: v.max };
  console.log((h >> 2).toString(16).padStart(4) + "/" + (h & 3), String(v.n).padStart(7), "avg", Math.round(v.sum / v.n), "median", v.all.sort((a, b) => a - b)[v.all.length >> 1], "min", v.min, "max", v.max);
}
writeFileSync("work/handler_time.json", JSON.stringify(out));
