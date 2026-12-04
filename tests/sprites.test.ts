// Compares the ported object redraw against the original code (tools/sprites_ref.mjs).
import { readFileSync } from "node:fs";
import { Memory, SCREEN } from "../src/game/memory.ts";
import { initShiftTables, redrawObject, V_OLD_SPRITE, V_OLD_X, V_OLD_Y } from "../src/game/sprites.ts";

interface Sample { id: number; oldId: number; x: number; y: number; ox: number; oy: number; flags: number; attr: number; before: string; after: string }
const samples = JSON.parse(readFileSync(new URL("../work/sprites_ref.json", import.meta.url), "utf8")) as Sample[];
const IX = 0x8fda;
let ok = 0;
let bad = 0;
for (const s of samples) {
  if ([0, 23].includes(s.id) || [0, 23].includes(s.oldId)) continue; // null sprites (width 0) are never drawn
  const m = new Memory();
  initShiftTables(m);
  m.b.set(new Uint8Array(Buffer.from(s.before, "base64")), SCREEN);
  m.b[IX] = s.id; m.b[IX + 1] = s.x; m.b[IX + 3] = s.y; m.b[IX + 5] = s.attr; m.b[IX + 0xf] = s.flags;
  m.b[V_OLD_SPRITE] = s.oldId; m.b[V_OLD_X] = s.ox; m.b[V_OLD_Y] = s.oy;
  redrawObject(m, IX);
  const want = new Uint8Array(Buffer.from(s.after, "base64"));
  let diff = 0;
  for (let i = 0; i < 0x1b00; i++) if (m.b[SCREEN + i] !== want[i]) diff++;
  if (diff) { bad++; if (bad <= 8) console.log(`id ${s.id} old ${s.oldId} at ${s.x},${s.y} old ${s.ox},${s.oy} flags ${s.flags}: ${diff} bytes differ`); } else ok++;
}
console.log(`sprite samples ok ${ok}, bad ${bad}`);
process.exit(bad ? 1 : 0);
