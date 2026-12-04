// Reference for room entry ($9906): from several running-game states, enter every room and record the resulting memory.
import { boot, frame } from "./machine.mjs";
import { readFileSync, writeFileSync } from "node:fs";

const pristine = new Uint8Array(readFileSync("work/ram.bin"));
const base0 = pristine.slice();
base0.fill(0, 0x4000, 0x6800);
for (let l = 0; l < 256; l++) { let v = l, h = 0xff; for (let k = 0; k < 8; k++) { base0[(h << 8) | l] = v & 255; h--; base0[(h << 8) | l] = (v >> 8) & 255; h--; v <<= 1; } }
const diff = (mem, base) => { const out = []; for (let a = 0x4000; a < 0x10000; a++) if (mem[a] !== base[a]) out.push(a & 255, a >> 8, mem[a]); return Buffer.from(out).toString("base64"); };

const result = [];
for (const [seed, frames] of [[1, 150], [2, 700], [3, 1500]]) {
  const m = boot();
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  frame(m, 100); m.keys[4] = 0xfe; frame(m, 30); m.keys[4] = 0xff;
  for (let i = 0; i < frames; i++) { if (i % 20 === 0) { m.keys.fill(0xff); if (rnd() < .6) m.keys[2] = rnd() < .5 ? 0xfe : 0xfd; } frame(m, 1); }
  const base = m.mem.slice();
  const baseDiff = diff(base, base0);
  const rooms = [];
  for (let ry = 0; ry < 52; ry++) for (let rx = 0; rx < 16; rx++) {
    if (!pristine[0x7000 + ry * 32 + rx * 2]) continue;
    if (rnd() < 0.55) continue;
    m.mem.set(base);
    m.mem[0x8f1c] = rx; m.mem[0x8f1e] = ry;
    m.ix = 0x8f1a; m.sp = 0x5ff0; m.pc = 0x9906; m.halted = false;
    let n = 0; while (!(m.pc === 0x9207 && m.sp === 0x6000) && n++ < 3000000) m.step();
    if (n >= 3000000) { console.log("hang", rx, ry); continue; }
    rooms.push({ rx, ry, after: diff(m.mem, base0) });
  }
  result.push({ before: baseDiff, rooms });
  console.log("state", seed, "rooms", rooms.length);
}
writeFileSync("work/enter_ref.json", JSON.stringify(result));
