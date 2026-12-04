// Reference samples for the sprite redraw ($96CB): random object states run through the original code.
import { boot, frame } from "./machine.mjs";
import { writeFileSync } from "node:fs";

const m = boot();
frame(m, 100);
m.keys[4] = 0xfe;
frame(m, 30);
m.keys[4] = 0xff;
frame(m, 5);
const base = m.mem.slice();
const ix = 0x8fda; // an unused object slot
let s = 12345;
const rnd = (n) => ((s = (s * 1103515245 + 12345) & 0x7fffffff) >>> 8) % n;
const samples = [];
for (let i = 0; i < 400; i++) {
  m.mem.set(base);
  const id = 1 + rnd(110);
  const oldId = rnd(4) === 0 ? id : 1 + rnd(110);
  const x = 8 + rnd(230);
  const y = 40 + rnd(150);
  const flags = rnd(4) === 0 ? 1 : 0;
  const attr = [0x47, 0x45, 0x43, 0x42, 0x44][rnd(5)];
  const ox = rnd(3) === 0 ? x : 8 + rnd(230);
  const oy = rnd(3) === 0 ? y : 40 + rnd(150);
  m.mem[ix] = id; m.mem[ix + 1] = x; m.mem[ix + 3] = y; m.mem[ix + 5] = attr; m.mem[ix + 0xf] = flags;
  m.mem[0x8ee1] = oldId; m.mem[0x8ee4] = ox; m.mem[0x8ee5] = oy;
  m.ix = ix; m.sp = 0x6000; m.sp -= 2; m.mem[m.sp] = 0; m.mem[m.sp + 1] = 0; m.pc = 0x96cb; m.halted = false;
  let n = 0;
  while (m.pc !== 0 && n++ < 400000) m.step();
  if (m.pc !== 0) { console.log("hang", id, oldId); continue; }
  samples.push({
    id, oldId, x, y, ox, oy, flags, attr,
    before: Buffer.from(base.slice(0x4000, 0x5b00)).toString("base64"),
    after: Buffer.from(m.mem.slice(0x4000, 0x5b00)).toString("base64"),
  });
}
writeFileSync("work/sprites_ref.json", JSON.stringify(samples));
console.log("samples", samples.length);
