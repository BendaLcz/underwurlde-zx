import { boot, frame } from "./machine.mjs";
const m = boot(); frame(m, 100); m.keys[4] = 0xfe; frame(m, 30); m.keys[4] = 0xff;
let last = -1, ts = []; const step0 = m.step.bind(m);
m.step = () => { if (m.pc === 0x91e5) { if (last >= 0) ts.push(m.t - last); last = m.t; } step0(); };
frame(m, 400);
const s = ts.slice(1); console.log("iterations", s.length, "min", Math.min(...s), "max", Math.max(...s), "avg", s.reduce((a, b) => a + b, 0) / s.length, "frames/iter", (s.reduce((a, b) => a + b, 0) / s.length / 69888).toFixed(2));
