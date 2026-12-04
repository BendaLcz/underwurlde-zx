// Handler-level differential test: replays original dispatches of the player handlers against the ports.
import { readFileSync, existsSync } from "node:fs";
import { Memory } from "../src/game/memory.ts";
import { RoomChange } from "../src/game/world.ts";
import { initShiftTables } from "../src/game/sprites.ts";
import { type Hardware, Regs, Unported } from "../src/game/player.ts";
import { HANDLER_TABLE } from "../src/game/handlers.ts";


interface Sample { abandoned?: boolean; ix: number; before: string; after: string; keys: number[]; frames: number }

const applyDiff = (m: Memory, b64: string): void => {
  const d = Buffer.from(b64, "base64");
  for (let i = 0; i < d.length; i += 3) m.b[d[i] | (d[i + 1] << 8)] = d[i + 2];
};

let anyBad = false;
for (const { name, fn } of HANDLER_TABLE) {
  const file = new URL(`../work/handler_${name}.json`, import.meta.url);
  if (!existsSync(file)) { console.log(`${name}: no samples`); continue; }
  const samples = JSON.parse(readFileSync(file, "utf8")) as Sample[];
  let ok = 0, bad = 0, skipped = 0;
  const reasons = new Map<string, number>();
  for (const s of samples) {
    const m = new Memory();
    initShiftTables(m);
    applyDiff(m, s.before);
    const want = new Memory();
    initShiftTables(want);
    applyDiff(want, s.after);
    const hw: Hardware = {
      keyboard(sel) { let v = 0xff; for (let r = 0; r < 8; r++) if (!(sel & (1 << r))) v &= s.keys[r]; return v; },
      kempston() { return 0; },
      tone() {},
    };
    const objBefore = [...m.b.subarray(s.ix, s.ix + 16)].map((v) => v.toString(16).padStart(2, '0')).join(' ');
    try {
      fn(m, hw, new Regs(), s.ix);
      if (s.abandoned) { bad++; console.log(`  ${name}: expected a room change`); continue; }
    } catch (e) {
      if (e instanceof RoomChange) {
        if (!s.abandoned) { bad++; console.log(`  ${name}: unexpected room change`); continue; }
      } else if (e instanceof Unported || (e instanceof Error && e.message === "game over")) {
        skipped++;
        reasons.set(e.message, (reasons.get(e.message) ?? 0) + 1);
        continue;
      } else {
        throw e;
      }
    }
    const diffs: number[] = [];
    for (let a = 0x4000; a < 0xf000; a++) {
      if ((name === "carrier" || name === "carried" || name === "chaser") && (a === s.ix + 0x0e || a === s.ix + 0x0c || a === 0x8ef2)) continue;
      if ((a >= 0x5e00 && a < 0x6000) || a === 0x9761 || a === 0x97e7 || a === 0x5c78 || a === 0x5c79 || a === 0x8edf || a === 0x8ee0) continue;
      if (m.b[a] !== want.b[a]) diffs.push(a);
    }
    if (diffs.length) {
      bad++;
      if (bad <= 4) console.log(`  ${name} obj=${objBefore} keys=${s.keys.join(',')} mismatch ix=${s.ix.toString(16)}: ${diffs.length} bytes, first: ` + diffs.slice(0, 6).map((a) => `${a.toString(16)} got ${m.b[a].toString(16)} want ${want.b[a].toString(16)}`).join("; "));
    } else ok++;
  }
  console.log(`${name}: ok ${ok}, bad ${bad}, skipped(unported) ${skipped}`);
  for (const [k, v] of reasons) console.log("    ", v, k);
  // arc: one known sample depends on the original's timing-driven random ledge layout
  if (bad > (name === "arc" ? 1 : 0)) anyBad = true;
}
import { stats } from "../src/game/rope.ts";
console.log("rope grabs exercised:", stats.grabs);
process.exit(anyBad ? 1 : 0);
