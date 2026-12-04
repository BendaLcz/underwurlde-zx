import { readFileSync } from "node:fs";
import { Memory } from "../src/game/memory.ts";
import { initShiftTables } from "../src/game/sprites.ts";
import { Regs } from "../src/game/player.ts";
import { frameProjectile } from "../src/game/guardians.ts";
const ss = JSON.parse(readFileSync("work/handler_frameproj.json", "utf8"));
const ap = (m: Memory, b64: string) => { const d = Buffer.from(b64, "base64"); for (let i = 0; i < d.length; i += 3) m.b[d[i] | (d[i + 1] << 8)] = d[i + 2]; };
const h = (mm: Memory, a: number, n: number) => [...mm.b.subarray(a, a + n)].map((v) => v.toString(16).padStart(2, "0")).join(" ");
let n = 0;
for (const c of ss) {
  const m = new Memory(); initShiftTables(m); ap(m, c.before);
  const w = new Memory(); initShiftTables(w); ap(w, c.after);
  let thrown = ""; try { frameProjectile(m, { keyboard: () => 0xff, kempston: () => 0, tone() {} }, new Regs(), c.ix); } catch (e) { thrown = String(e); }
  let bad = false; for (let a = c.ix; a < c.ix + 16; a++) if (m.b[a] !== w.b[a]) bad = true;
  if (bad && n++ < 3) { console.log("before", h(m, c.ix, 16) === "" ? "" : ""); const b0 = new Memory(); ap(b0, c.before); console.log("before", h(b0, c.ix, 16), "f29", h(b0, 0x8f29, 1), "pl", h(b0, 0x8f1a, 16)); console.log("got   ", h(m, c.ix, 16), thrown); console.log("want  ", h(w, c.ix, 16)); }
}
{
  const c = ss.find((x: any) => { const b0 = new Memory(); ap(b0, x.before); return b0.b[x.ix + 3] === 0x9e && b0.b[x.ix + 9] === 0x18; });
  const m = new Memory(); initShiftTables(m); ap(m, c.before);
  console.log("cell e/d", h(m, 0x7000 + m.b[c.ix + 4] * 32 + m.b[c.ix + 2] * 2, 2), "ix room", m.b[c.ix + 2], m.b[c.ix + 4]);
  console.log("surf", h(m, 0x8f7a, 0x40));
}
