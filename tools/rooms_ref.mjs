// Reference room renders from the original code: force room entry ($9906 .. $993B) for every room; save screen+attrs.
import { boot, frame } from "./machine.mjs"; import { writeFileSync } from "node:fs";
const m = boot(); frame(m, 100); m.keys[4] = 0xfe; frame(m, 30); m.keys[4] = 0xff; frame(m, 5);
const base = m.mem.slice(); const out = {};
const player = 0x8f1a;
let count = 0;
for (let ry = 0; ry < 52; ry++) for (let rx = 0; rx < 16; rx++) {
  m.mem.set(base);
  const cell = 0x7000 + ry * 32 + rx * 2; if (!m.mem[cell]) continue;
  m.mem[player + 2] = rx; m.mem[player + 4] = ry;
  m.ix = player; m.sp = 0x6000; m.pc = 0x9906; m.halted = false;
  let n = 0; while (m.pc !== 0x993b && n++ < 3000000) m.step();
  if (m.pc !== 0x993b) { console.log("fail", rx, ry); continue; }
  out[`${rx},${ry}`] = Buffer.from(m.mem.slice(0x4000, 0x5b00)).toString("base64"); count++;
}
writeFileSync("work/rooms_ref.json", JSON.stringify(out)); console.log("rooms", count);
