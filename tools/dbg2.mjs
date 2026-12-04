import { readFileSync } from "node:fs";
const S = JSON.parse(readFileSync("work/handler_arc.json", "utf8"));
const ram = new Uint8Array(readFileSync("work/ram.bin")); ram.fill(0, 0x4000, 0x6800);
const ap = (b64, mem) => { const d = Buffer.from(b64, "base64"); for (let i = 0; i < d.length; i += 3) mem[d[i] | d[i + 1] << 8] = d[i + 2]; };
const hx = (m, x, n) => [...m.subarray(x, x + n)].map((v) => v.toString(16).padStart(2, "0")).join(" ");
let k = 0;
for (const s of S) { const b = ram.slice(), a = ram.slice(); ap(s.before, b); ap(s.after, a);
  if (b[0x8f1a] !== 0x15 && b[0x8f1a] !== 0x16) continue; // only look at arc sprites
  k++; if (k > 400) break;
  if (s.abandoned) console.log("abandoned obj", hx(b, 0x8f1a, 16), "->", hx(a, 0x8f1a, 16));
}
