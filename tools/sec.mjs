// node tools/sec.mjs <from-hex> <to-hex> : print static listing lines with address in [from,to)
import { readFileSync } from "node:fs";
const [a, b] = process.argv.slice(2).map((x) => parseInt(x, 16));
for (const l of readFileSync("work/static.txt", "utf8").split("\n")) {
  const mm = /^ {2}([0-9A-F]{4}) /.exec(l);
  if (mm) { const v = parseInt(mm[1], 16); if (v >= a && v < b) console.log(l.slice(2, 62)); }
  else if (/^L[0-9A-F]{4}:/.test(l)) { const v = parseInt(l.slice(1, 5), 16); if (v >= a && v < b) console.log(l); }
}
