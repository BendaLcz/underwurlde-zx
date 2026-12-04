// Cumulative coverage: node cover.mjs <frames> [seed]. Random-ish key mashing from the game start; merges into work/exec.bin etc.
import { boot, frame } from "./machine.mjs"; import { readFileSync, writeFileSync, existsSync } from "node:fs";
const N = +process.argv[2] || 3000, seed0 = +process.argv[3] || 1;
const m = boot();
const load = (f) => existsSync(f) ? new Uint8Array(readFileSync(f)) : new Uint8Array(65536);
const exec = load("work/exec.bin"), rd = load("work/rd.bin"), wr = load("work/wr.bin");
let on = false; m.rb = (a) => { a &= 0xffff; if (on) rd[a] = 1; return m.mem[a]; };
const wb0 = m.wb.bind(m); m.wb = (a, v) => { if (on) wr[a & 0xffff] = 1; wb0(a, v); };
const step0 = m.step.bind(m); m.step = () => { if (m.pc === 0x9052) on = true; exec[m.pc] = 1; step0(); };
let s = seed0; const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
frame(m, 100); m.keys[4] = 0xfe; frame(m, 30); m.keys[4] = 0xff;
let hold = 0, keys = [0xff, 0xff];
for (let i = 0; i < N; i++) {
  if (hold-- <= 0) { hold = 5 + Math.floor(rnd() * 40); keys = [0xff, 0xff, 0xff]; const r = rnd();
    if (r < .5) keys[2] &= ~(rnd() < .5 ? 1 : 2); // W / Q
    if (rnd() < .35) keys[2] &= ~(4 << Math.floor(rnd() * 3)); // E R T
    if (rnd() < .3) keys[0] &= ~1; if (rnd() < .2) keys[0] &= ~(1 << Math.floor(rnd() * 5)); }
  m.keys.fill(0xff); m.keys[2] = keys[2]; m.keys[0] = keys[0];
  frame(m, 1);
  if (m.mem[0x8ed5 + 0x2e] === 99) break;
}
let n = 0; for (let i = 0; i < 65536; i++) if (exec[i]) n++;
console.log("exec", n);
writeFileSync("work/exec.bin", exec); writeFileSync("work/rd.bin", rd); writeFileSync("work/wr.bin", wr);
