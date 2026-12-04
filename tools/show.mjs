// node tools/show.mjs LABEL [LABEL...] : print routine(s) from work/static.txt until a terminator (ret/jp/jr unconditional) at depth where no later local jump target remains
import { readFileSync } from "node:fs";
const L = readFileSync("work/static.txt", "utf8").split("\n");
for (const lab of process.argv.slice(2)) {
  const i = L.findIndex((l) => l === `L${lab.toUpperCase()}:`);
  if (i < 0) { console.log("no label", lab); continue; }
  const start = parseInt(lab, 16); let maxTarget = start; const out = [];
  for (let k = i; k < L.length; k++) {
    const l = L[k]; out.push(l);
    const m = /^\s+([0-9A-F]{4})\s+(?:[0-9a-f]{2} ?)+\s+(.*)$/.exec(l); if (!m) { if (l === "") break; continue; }
    const addr = parseInt(m[1], 16), t = m[2];
    const j = /^(?:jr|jp|djnz)(?: [a-z]+,|\s)\$([0-9A-F]{4})$/.exec(t); if (j) { const tg = parseInt(j[1], 16); if (tg > maxTarget && tg - start < 600) maxTarget = tg; }
    if ((t === "ret" || /^jp \$|^jr \$|^jp \(/.test(t) || t.startsWith("reti")) && addr >= maxTarget) break;
  }
  console.log(out.join("\n")); console.log();
}
