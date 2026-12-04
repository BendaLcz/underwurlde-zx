// Compares the ported room renderer against screens captured from the original code (tools/rooms_ref.mjs).
import { readFileSync } from "node:fs";
import { Memory, SCREEN, ATTRS } from "../src/game/memory.ts";
import { drawRoomBackground } from "../src/game/room.ts";

const ref = JSON.parse(readFileSync(new URL("../work/rooms_ref.json", import.meta.url), "utf8")) as Record<string, string>;
let ok = 0;
let bad = 0;
const failures: string[] = [];
for (const [key, b64] of Object.entries(ref)) {
  const [rx, ry] = key.split(",").map(Number);
  const want = new Uint8Array(Buffer.from(b64, "base64"));
  const m = new Memory();
  m.b.set(want, SCREEN); // start from the same HUD/background as the reference
  try {
    drawRoomBackground(m, rx, ry);
  } catch (e) {
    bad++;
    if (failures.length < 12) failures.push(`${key}: ${(e as Error).message}`);
    continue;
  }
  // compare the play area only: pixel lines 16..191 and attribute rows 2..23
  let diff = 0;
  for (let y = 16; y < 192; y++) {
    const a = 0x4000 | ((y & 0xc0) << 5) | ((y & 7) << 8) | ((y & 0x38) << 2);
    for (let i = 0; i < 32; i++) if (m.b[a + i] !== want[a - 0x4000 + i]) diff++;
  }
  for (let i = 0x40; i < 0x300; i++) if (m.b[ATTRS + i] !== want[0x1800 + i]) diff++;
  if (diff) {
    bad++;
    if (failures.length < 12) failures.push(`${key}: ${diff} bytes differ`);
  } else ok++;
}
console.log(`rooms ok ${ok}, bad ${bad}`);
failures.forEach((f) => console.log(" ", f));
process.exit(bad ? 1 : 0);
