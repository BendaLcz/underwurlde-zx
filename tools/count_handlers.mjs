// Which handler addresses get dispatched, with room teleports: node tools/count_handlers.mjs [frames] [tele]
import { boot, frame } from "./machine.mjs";
import { readFileSync } from "node:fs";
const pristine = new Uint8Array(readFileSync("work/ram.bin"));
const [frames = "6000", tele = "120"] = process.argv.slice(2);
const m = boot(); let s = 7; const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const cnt = new Map(); const step0 = m.step.bind(m);
m.step = () => { if (m.pc === 0x9219) { const h = m.mem[0x921a + 2 * m.mem[m.ix]] | (m.mem[0x921b + 2 * m.mem[m.ix]] << 8); cnt.set(h, (cnt.get(h) ?? 0) + 1); } step0(); };
frame(m, 100); m.keys[4] = 0xfe; frame(m, 30); m.keys[4] = 0xff;
for (let i = 0; i < +frames; i++) {
  if (i % +tele === +tele - 1) for (let t = 0; t < 50; t++) { const rx = Math.floor(rnd() * 16), ry = Math.floor(rnd() * 52); if (!pristine[0x7000 + ry * 32 + rx * 2]) continue; m.mem[0x8f1c] = rx; m.mem[0x8f1e] = ry; m.ix = 0x8f1a; m.sp = 0x5ff0; m.pc = 0x9906; m.halted = false; break; }
  if (i % 20 === 0) { m.keys.fill(0xff); if (rnd() < .6) m.keys[2] = rnd() < .5 ? 0xfe : 0xfd; }
  frame(m, 1);
}
console.log([...cnt].sort((a, b) => b[1] - a[1]).map(([h, c]) => h.toString(16) + ":" + c).join(" "));
