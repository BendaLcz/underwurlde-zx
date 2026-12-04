// Recursive-descent listing from seeds (executed addrs + dispatch table at $921A). Output work/static.txt and region map.
import { readFileSync, writeFileSync } from "node:fs"; import { dis } from "./dis.mjs";
const mem = new Uint8Array(65536); mem.set(readFileSync("work/ram.bin"));
const ex = readFileSync("work/exec.bin");
const seen = new Uint8Array(65536); const starts = new Set(); const labels = new Set();
const q = [];
for (let a = 0x6800; a < 0xf800; a++) if (ex[a]) q.push(a);
for (let a = 0x921a; a < 0x9332; a += 2) { const t = mem[a] | mem[a + 1] << 8; q.push(t); labels.add(t); }
for (const a of [0x9052, 0x9455, 0xe05f]) q.push(a);
for (let a = 0x9dd6; a < 0x9e16; a += 2) { const t = mem[a] | mem[a + 1] << 8; q.push(t); labels.add(t); }
while (q.length) {
  let a = q.pop();
  while (a >= 0x7680 && a < 0xf800 && !seen[a]) {
    const d = dis(mem, a); if (d.text.startsWith("db")) break;
    seen[a] = 1; starts.add(a); for (let i = 1; i < d.len; i++) seen[a + i] = 2;
    const mm = /^(call|jp|jr|djnz)(?: (?:nz|z|nc|c|po|pe|p|m),|[ ])\$([0-9A-F]{4})/.exec(d.text) ;
    const t = d.text; const mt = /\$([0-9A-F]{4})$/.exec(t);
    if (/^(call|jp|jr|djnz)/.test(t) && mt) { const tg = parseInt(mt[1], 16); q.push(tg); labels.add(tg); }
    if (/^(jp \$|jr \$|ret$|reti|retn|jp \(|rst)/.test(t) || t === "ret") break;
    a += d.len;
  }
}
const out = []; let prev = -1;
for (let a = 0x7680; a < 0xf800; a++) if (starts.has(a)) {
  const d = dis(mem, a); if (a !== prev) out.push("");
  if (labels.has(a)) out.push(`L${a.toString(16).toUpperCase()}:`);
  out.push(`  ${a.toString(16).toUpperCase().padStart(4, "0")}  ${[...mem.subarray(a, a + d.len)].map((v) => v.toString(16).padStart(2, "0")).join(" ").padEnd(11)} ${d.text}`);
  prev = a + d.len;
}
writeFileSync("work/static.txt", out.join("\n"));
let s = -1; const reg = [];
for (let a = 0x7680; a <= 0xf800; a++) { const c = a < 0xf800 && seen[a]; if (c && s < 0) s = a; else if (!c && s >= 0) { reg.push([s, a - 1]); s = -1; } }
// merge ranges separated by <=3 bytes
const mg = []; for (const r of reg) { if (mg.length && r[0] - mg[mg.length - 1][1] <= 3) mg[mg.length - 1][1] = r[1]; else mg.push([...r]); }
console.log(mg.filter((r) => r[1] - r[0] > 8).map((r) => r[0].toString(16) + "-" + r[1].toString(16)).join(" "));
