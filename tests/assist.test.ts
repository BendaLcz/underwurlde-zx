// The ASSIST MODE switches (src/game/assist.ts): each one on and off.
import { Game } from "../src/game/game.ts";
import { assist } from "../src/game/assist.ts";
import { V_GEMS, V_LIVES } from "../src/game/hud.ts";
import { dying } from "../src/game/objects.ts";
import { PLAYER } from "../src/game/player.ts";

const fail = (s: string): never => {
  console.error("FAIL", s);
  process.exit(1);
};
const hw = { keyboard: () => 0xff, kempston: () => 0, tone: () => {} };
const newGame = (): Game => new Game(hw);

// dying: a life is lost, or not
for (const on of [false, true]) {
  assist.lives = on;
  const g = newGame();
  g.m.b[PLAYER + 0x0a] = 1; // the death animation ends on this call
  try {
    dying(g.m, g.hw, g.regs, PLAYER);
  } catch {
    // room entry abandons the handler by throwing
  }
  if (g.m.b[V_LIVES] !== (on ? 6 : 5)) fail("lives " + on + " " + g.m.b[V_LIVES]);
}
assist.lives = false;

// gem power counts down, or stays
for (const on of [false, true]) {
  assist.gems = on;
  const g = newGame();
  g.m.b[V_GEMS] = 0x50;
  for (let i = 0; i < 600; i++) g.runFrame();
  if (on ? g.m.b[V_GEMS] !== 0x50 : g.m.b[V_GEMS] >= 0x50) fail("gems " + on + " " + g.m.b[V_GEMS].toString(16));
}
assist.gems = false;

// creatures fly in (the four slots from $8FDA), or not
for (const on of [false, true]) {
  assist.noEnemies = on;
  const g = newGame();
  let seen = 0;
  for (let i = 0; i < 600; i++) {
    g.runFrame();
    for (let s = 0x8fda; s < 0x901a; s += 0x10) if (g.m.b[s]) seen++;
  }
  if (on ? seen !== 0 : seen === 0) fail("enemies " + on + " " + seen);
}
assist.noEnemies = false;
console.log("assist ok");
