import { Game } from "../src/game/game.ts";
import { PLAYER } from "../src/game/player.ts";
let keys = 0xff;
const g = new Game({ keyboard: (sel) => (sel === 0xfb ? keys : 0xff), kempston: () => 0, tone: () => {} });
const pos = () => `id=${g.m.b[PLAYER]} x=${g.m.b[PLAYER + 1]} y=${g.m.b[PLAYER + 3]} room=${g.playerRoom}`;
console.log("start", pos());
for (let f = 0; f < 100; f++) g.runFrame();
console.log("idle", pos());
keys = 0xfd; // W = right
for (let f = 0; f < 100; f++) g.runFrame();
console.log("right", pos(), "cycle", g.m.rw(0x8ed6));
console.log("missing", [...g.missing].join(" "));
