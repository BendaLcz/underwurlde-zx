import { Game } from "../src/game/game.ts";
const rows: Record<number, number> = {};
const g = new Game({ keyboard: (sel) => rows[sel] ?? 0xff, kempston: () => 0, tone: () => {} }, true);
if (g.phase !== "loading") { console.error("FAIL loading"); process.exit(1); }
g.runFrame(); g.dismissIntro();
const fail = (s: string) => { console.error("FAIL", s); process.exit(1); };
g.runFrame();
if (g.phase !== "title") fail("phase");
rows[0xf7] = ~2 & 0xff; g.runFrame(); rows[0xf7] = 0xff; g.runFrame();
if (g.m.b[0x8ed5] !== 1) fail("method " + g.m.b[0x8ed5]);
let ink = 0; for (let i = 0x4000; i < 0x5800; i++) if (g.m.b[i]) ink++;
if (ink < 500) fail("screen empty " + ink);
rows[0xef] = 0xfe; g.runFrame(); rows[0xef] = 0xff;
if (g.phase !== "play" || g.m.b[0x8ed5] !== 1) fail("start");
for (let i = 0; i < 100; i++) g.runFrame();
g.gameOver = true; g.runFrame();
if (g.phase !== "over") fail("over");
for (let i = 0; i < 301; i++) g.runFrame();
if (g.phase !== "title") fail("back to title " + g.phase);
console.log("title ok");
// the win room
const w = new Game({ keyboard: () => 0xff, kempston: () => 0, tone: () => {} }, true);
w.dismissIntro();
w.runFrame(); w.m.b[0x8ef7] = 1;
rows[0xef] = 0xfe;
const w2 = new Game({ keyboard: (s) => (s === 0xef ? 0xfe : 0xff), kempston: () => 0, tone: () => {} }, true);
w2.dismissIntro();
w2.runFrame(); w2.runFrame();
if (w2.phase !== "play") fail("w2 start");
w2.m.b[0x8f1e] = 0xff; // player room y
w2.m.b[0x8f1c] = 9;
(w2 as any).enter(0x8f1a);
console.log("won", w2.won, w2.phase);
w2.runFrame();
if (w2.phase !== "ending") fail("ending " + w2.phase);
let px = 0; for (let i = 0x4000; i < 0x5800; i++) if (w2.m.b[i]) px++;
if (px < 500) fail("ending screen empty");
console.log("ending ok");
