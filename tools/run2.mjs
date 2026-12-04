import { boot, frame, png } from "./machine.mjs";
const m = boot(); frame(m, 100);
m.keys[4] = 0xfe; frame(m, 30); m.keys[4] = 0xff; frame(m, 200);
png(m, "work/play1.png", 2);
console.log(m.pc.toString(16));
