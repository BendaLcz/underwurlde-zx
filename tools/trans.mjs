import { boot, frame } from "./machine.mjs";
const m = boot(); frame(m, 100); m.keys[4] = 0xfe; frame(m, 30); m.keys[4] = 0xff; frame(m, 100);
let calls = []; const step0 = m.step.bind(m);
m.step = () => { const op = m.mem[m.pc]; if (op === 0xcd || (op & 0xc7) === 0xc4) calls.push(m.pc.toString(16) + ">" + (m.mem[m.pc + 1] | m.mem[m.pc + 2] << 8).toString(16)); step0(); };
m.keys[2] = 0xfe; let prev = m.mem.slice(0x4000, 0x5800); const res = [];
for (let i = 0; i < 120; i++) { calls = []; frame(m, 1); const cur = m.mem.slice(0x4000, 0x5800); let d = 0; for (let k = 0; k < 0x1800; k++) if (cur[k] !== prev[k]) d++; prev = cur; res.push({ i, d, calls }); }
console.log(res.map((r) => r.d).join(" "));
const b = res.reduce((a, r) => (r.d > a.d ? r : a)); console.log("max frame", b.i, b.d); console.log([...new Set(b.calls)].join(" "));
