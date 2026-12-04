// Room entry ($9906): enter every sampled room from recorded game states and compare the whole memory afterwards.
import { readFileSync, existsSync } from "node:fs";
import { Memory } from "../src/game/memory.ts";
import { initShiftTables } from "../src/game/sprites.ts";
import { PLAYER, Unported } from "../src/game/player.ts";
import { RoomChange, enterRoom } from "../src/game/world.ts";

const file = new URL("../work/enter_ref.json", import.meta.url);
if (!existsSync(file)) {
  console.log("enter: no samples");
  process.exit(0);
}
interface State { before: string; rooms: { rx: number; ry: number; after: string }[] }
const states = JSON.parse(readFileSync(file, "utf8")) as State[];

const fresh = (): Memory => {
  const m = new Memory();
  initShiftTables(m);
  return m;
};
const applyDiff = (m: Memory, b64: string): void => {
  const d = Buffer.from(b64, "base64");
  for (let i = 0; i < d.length; i += 3) m.b[d[i] | (d[i + 1] << 8)] = d[i + 2];
};

let ok = 0;
let bad = 0;
let skipped = 0;
const reasons = new Map<string, number>();
for (const st of states) {
  for (const room of st.rooms) {
    const m = fresh();
    applyDiff(m, st.before);
    m.b[PLAYER + 2] = room.rx;
    m.b[PLAYER + 4] = room.ry;
    const want = fresh();
    applyDiff(want, room.after);
    try {
      enterRoom(m, PLAYER);
      throw new Error("enterRoom returned");
    } catch (e) {
      if (e instanceof Unported) {
        skipped++;
        reasons.set(e.message, (reasons.get(e.message) ?? 0) + 1);
        continue;
      }
      if (!(e instanceof RoomChange)) throw e;
    }
    const diffs: number[] = [];
    for (let a = 0x4000; a < 0xf000; a++) {
      if ((a >= 0x5e00 && a < 0x6000) || a === 0x9761 || a === 0x97e7 || a === 0x5c78 || a === 0x5c79 || a === 0x8edf || a === 0x8ee0) continue;
      if (m.b[a] !== want.b[a]) diffs.push(a);
    }
    if (diffs.length) {
      bad++;
      if (bad <= 8) console.log(`  room ${room.rx},${room.ry}: ${diffs.length} bytes, first: ` + diffs.slice(0, 6).map((a) => `${a.toString(16)} got ${m.b[a].toString(16)} want ${want.b[a].toString(16)}`).join("; "));
    } else ok++;
  }
}
console.log(`enter: ok ${ok}, bad ${bad}, skipped(unported) ${skipped}`);
for (const [k, v] of reasons) console.log("    ", v, k);
process.exit(bad ? 1 : 0);
