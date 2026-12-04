// Handler-level reference samples: node tools/handler_ref.mjs <name> <addr-hex> [maxSamples] [frames] [seed]
// Records memory (as a diff against the pristine RAM image) before and after each dispatch of the handler at <addr>.
import { boot, frame } from "./machine.mjs";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const [name, addrHex, maxS = "300", frames = "9000", seed = "1", tele = "0", inject = "0"] = process.argv.slice(2);
const target = parseInt(addrHex, 16);
const pristine = new Uint8Array(readFileSync("work/ram.bin"));
// the pristine image after the TS side's own shift-table initialisation ($9613) is applied on both sides
const base = pristine.slice();
base.fill(0, 0x4000, 0x7000);
for (let l = 0; l < 256; l++) { let v = l, h = 0xff; for (let k = 0; k < 8; k++) { base[(h << 8) | l] = v & 255; h--; base[(h << 8) | l] = (v >> 8) & 255; h--; v <<= 1; } }

const diff = (mem) => {
  const out = [];
  for (let a = 0x4000; a < 0x10000; a++) if (mem[a] !== base[a]) out.push(a & 255, a >> 8, mem[a]);
  return Buffer.from(out).toString("base64");
};

const m = boot();
let s = +seed;
const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const samples = [];
let pending = null;
const step0 = m.step.bind(m);
m.step = () => {
  if (m.pc === 0x9219 && !pending) {
    const h = m.mem[0x921a + 2 * m.mem[m.ix]] | (m.mem[0x921b + 2 * m.mem[m.ix]] << 8);
    if (h === target && samples.length < +maxS && rnd() < 0.5) {
      pending = { ix: m.ix, sp: m.sp, before: diff(m.mem), keys: [...m.keys], frames: m.mem[0x5c78] };
    }
  }
  if (pending && m.pc === 0x9207 && m.sp === 0x6000) {
    pending.after = diff(m.mem);
    pending.abandoned = true;
    samples.push(pending);
    pending = null;
  }
  if (pending && m.pc === m.rw(pending.sp) && m.sp === pending.sp + 2) {
    pending.after = diff(m.mem);
    samples.push(pending);
    pending = null;
  }
  step0();
};
frame(m, 100);
m.keys[4] = 0xfe;
frame(m, 30);
m.keys[4] = 0xff;
let hold = 0;
let k = [0xff, 0xff, 0xff];
for (let i = 0; i < +frames && samples.length < +maxS; i++) {
  if (hold-- <= 0) {
    hold = 4 + Math.floor(rnd() * 40);
    k = [0xff, 0xff, 0xff];
    if (rnd() < 0.55) k[2] &= ~(rnd() < 0.5 ? 1 : 2);
    if (rnd() < 0.3) k[2] &= ~(4 << Math.floor(rnd() * 3));
    if (rnd() < 0.25) k[0] &= ~(1 << Math.floor(rnd() * 5));
  }
  if (+tele && i % +tele === +tele - 1 && !pending) {
    for (let t = 0; t < 50; t++) { let rx = Math.floor(rnd() * 16), ry = Math.floor(rnd() * 52); if (rnd() < 0.6) { const tb = rnd() < 0.5 ? [0xedc4, 16] : [0xedf4, 8]; const k = Math.floor(rnd() * tb[1]); rx = pristine[tb[0] + k * 3]; ry = pristine[tb[0] + k * 3 + 1]; } if (!pristine[0x7000 + ry * 32 + rx * 2]) continue; m.mem[0x8f1c] = rx; m.mem[0x8f1e] = ry; m.ix = 0x8f1a; m.sp = 0x5ff0; m.pc = 0x9906; m.halted = false; break; }
  }
  if (+inject && i % +inject === 0 && m.mem[0x8f1e] >= 0x10 && m.mem[0x8fda] === 0) {
    const px = m.mem[0x8f1b], py = m.mem[0x8f1d];
    m.mem.set([+(process.env.INJECT_ID || 0x30), (px + Math.floor(rnd() * 12) - 6) & 255, m.mem[0x8f1c], (py - 4 - Math.floor(rnd() * 9)) & 255, m.mem[0x8f1e], 0x42, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0x8fda);
  }
  m.keys.fill(0xff);
  m.keys[2] = k[2];
  m.keys[0] = k[0];
  frame(m, 1);
}
const file = `work/handler_${name}.json`;
const prev = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
writeFileSync(file, JSON.stringify(prev.concat(samples)));
console.log(name, "samples", samples.length, "total", prev.length + samples.length);
