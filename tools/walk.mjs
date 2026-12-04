import { boot, frame, png } from "./machine.mjs";
const m = boot(); frame(m, 100); m.keys[4] = 0xfe; frame(m, 30); m.keys[4] = 0xff; frame(m, 100);
const hx = (a, n) => [...m.mem.subarray(a, a + n)].map((x) => x.toString(16).padStart(2, "0")).join(" ");
const dump = (t) => console.log(t, "\n vars", hx(0x8ed5, 0x25), "\n obj0", hx(0x8efa, 16), "\n obj1", hx(0x8f0a, 16), "\n obj2", hx(0x8f1a, 16), "\n obj3", hx(0x8f2a, 16));
dump("start");
for (let i = 0; i < 6; i++) { m.keys[2] = 0xfd; frame(m, 40); m.keys[2] = 0xff; dump("after right " + i); }
png(m, "work/walk.png", 2);
