import { boot, frame, png } from "./machine.mjs";
const m = boot();
const n = +process.argv[2] || 200;
frame(m, n);
console.log("pc", m.pc.toString(16), "sp", m.sp.toString(16), "iff", m.iff1, "im", m.im, "halt", m.halted);
png(m, process.argv[3] || "work/shot.png", 2);
