// Snapshot RAM after the initial relocation (before the game starts)
import { boot } from "./machine.mjs"; import { writeFileSync } from "node:fs";
const m = boot(); while (m.pc !== 0x7680) m.step();
writeFileSync("work/ram.bin", m.mem); console.log("entered 7680 at t", m.t);
