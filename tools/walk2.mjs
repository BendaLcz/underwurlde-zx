import { boot, frame, png } from "./machine.mjs";
const m = boot(); frame(m, 100); m.keys[4] = 0xfe; frame(m, 30); m.keys[4] = 0xff; frame(m, 100);
const hx = (a, n) => [...m.mem.subarray(a, a + n)].map((x) => x.toString(16).padStart(2, "0")).join(" ");
const keyspec = process.argv[2] || "2:fe"; // row:mask
const [r, k] = keyspec.split(":"); const n = +process.argv[3] || 60;
for (let i = 0; i < 4; i++) { m.keys[+r] = parseInt(k, 16); frame(m, n); console.log(i, hx(0x8f1a, 16)); }
png(m, "work/walk.png", 2);
