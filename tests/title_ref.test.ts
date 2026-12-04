import { boot, frame } from "../tools/machine.mjs";
import { Game } from "../src/game/game.ts";
const m = boot();
let n = 0; const s0 = m.step.bind(m); m.step = () => { if (m.pc === 0x907e) n++; s0(); }; for (let i = 0; i < 400 && n < 3; i++) frame(m);
const g = new Game({ keyboard: () => 0xff, kempston: () => 0, tone: () => {} }, true);
g.runFrame(); g.runFrame();
let d = 0, da = 0;
for (let a = 0x4000; a < 0x5800; a++) if (m.mem[a] !== g.m.b[a]) d++;
for (let a = 0x5800; a < 0x5b00; a++) if (m.mem[a] !== g.m.b[a]) da++;
console.log("pixel diffs", d, "attr diffs", da, "pc", m.pc.toString(16));
const rowsD = new Map<number, number>();
for (let a = 0x4000; a < 0x5800; a++) if (m.mem[a] !== g.m.b[a]) { const y = ((a >> 8) & 7) | ((a >> 2) & 0x38) | ((a >> 5) & 0xc0); rowsD.set(y >> 3, (rowsD.get(y >> 3) ?? 0) + 1); }
console.log([...rowsD]);
const ad: string[] = []; for (let a = 0x5800; a < 0x5b00; a++) if (m.mem[a] !== g.m.b[a]) ad.push(((a - 0x5800) >> 5) + ":" + ((a & 31)) + "=" + m.mem[a].toString(16) + "/" + g.m.b[a].toString(16));
console.log(ad.slice(0, 20).join(" "));
