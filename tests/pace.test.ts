import { Game } from "../src/game/game.ts";
const g = new Game({ keyboard: () => 0xff, kempston: () => 0, tone: () => {} });
for (let i = 0; i < 30; i++) g.runFrame();
const c0 = g.m.rw(0x8ed6);
for (let i = 0; i < 400; i++) g.runFrame();
const c = g.m.rw(0x8ed6) - c0;
console.log("cycles in 400 frames", c, "frames/cycle", (400 / c).toFixed(2), "missing", [...g.missing]);
// the original measures ~2.4 frames/cycle in the reference emulator; sound stalls and the contention allowance add ~10%
if (400 / c < 2.2 || 400 / c > 2.9) { console.error("FAIL pace"); process.exit(1); }
