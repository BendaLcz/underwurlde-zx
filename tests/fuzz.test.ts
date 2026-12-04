// Smoke test: random input and room teleports; no exception may escape the scheduler.
import { Game } from "../src/game/game.ts";
import { enterRoom, RoomChange } from "../src/game/world.ts";
import { PLAYER } from "../src/game/player.ts";
let s = 11;
const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const rows: Record<number, number> = { 0xfb: 0xff, 0x7f: 0xff, 0xfe: 0xff };
const g = new Game({ keyboard: (sel) => rows[sel] ?? 0xff, kempston: () => 0, tone: () => {} });
let overs = 0, ropeFrames = 0;
for (let f = 0; f < 30000; f++) {
  if (f % 15 === 0) {
    rows[0xfb] = 0xff; rows[0x7f] = 0xff;
    if (rnd() < 0.6) rows[0xfb] &= ~(1 << Math.floor(rnd() * 5));
    if (rnd() < 0.3) rows[0xfb] &= ~(1 << Math.floor(rnd() * 5));
    if (rnd() < 0.1) rows[0x7f] &= ~1;
  }
  if (f % 200 === 199) {
    const rx = Math.floor(rnd() * 16), ry = Math.floor(rnd() * 52);
    if (g.m.b[0x7000 + ry * 32 + rx * 2]) {
      g.m.b[PLAYER + 2] = rx; g.m.b[PLAYER + 4] = ry;
      try { enterRoom(g.m, PLAYER); } catch (e) { if (!(e instanceof RoomChange)) throw e; }
    }
  }
  if (g.gameOver) { overs++; g.start(); g.gameOver = false; }
  g.runFrame();
  if (g.m.b[PLAYER] >= 1 && g.m.b[PLAYER] <= 8) ropeFrames++;
}
console.log("fuzz ok, rope frames", ropeFrames, "game overs", overs, "missing", [...g.missing].join(" "));
