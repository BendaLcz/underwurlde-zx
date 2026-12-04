import { png } from "./machine.mjs"; import { readFileSync } from "node:fs";
const j = JSON.parse(readFileSync("work/rooms_ref.json")); const mem = new Uint8Array(65536);
const keys = process.argv.slice(2);
for (const k of keys) { mem.set(Buffer.from(j[k], "base64"), 0x4000); png({ mem }, `work/room_${k.replace(",", "_")}.png`, 1); }
