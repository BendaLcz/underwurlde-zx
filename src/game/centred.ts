import { Memory, attrAddr, pixelAddr } from "./memory.ts";
import { FONT } from "./world.ts";

/** Prints character codes with their *ink* centred on the screen: the glyphs have blank columns at the right. */
export function printCentred(m: Memory, y: number, attr: number, codes: number[]): void {
  const rows: number[][] = Array.from({ length: 8 }, () => []);
  let min = Infinity;
  let max = -1;
  codes.forEach((code, i) => {
    const glyph = FONT + (code === 0x20 ? 0x3d : code) * 8;
    for (let r = 0; r < 8; r++) {
      for (let bit = 0; bit < 8; bit++) {
        if (!((m.b[glyph + r] >> (7 - bit)) & 1)) continue;
        const col = i * 8 + bit;
        rows[r].push(col);
        min = Math.min(min, col);
        max = Math.max(max, col);
      }
    }
  });
  if (max < 0) return;
  const left = Math.round(128 - (min + max + 1) / 2);
  for (let r = 0; r < 8; r++) {
    for (const col of rows[r]) {
      const x = left + col;
      m.b[pixelAddr(y + r, x & ~7)] |= 0x80 >> (x & 7);
    }
  }
  for (let cx = (left + min) >> 3; cx <= (left + max) >> 3; cx++) {
    // off the character grid the text reaches into a second row of cells
    m.b[attrAddr(y, cx * 8)] = m.b[attrAddr(y + 7, cx * 8)] = attr;
  }
}
export const codesOf = (text: string): number[] => Array.from(text, (c) => c.charCodeAt(0));

/** The character codes of a string in the original's format (the last character has bit 7 set). */
export function stringCodes(m: Memory, addr: number): number[] {
  const out: number[] = [];
  for (;;) {
    const c = m.b[addr++];
    out.push(c & 0x7f);
    if (c & 0x80) return out;
  }
}
