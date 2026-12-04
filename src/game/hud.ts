import { Memory, attrAddr, pixelAddr } from "./memory.ts";
import { colourSprite, noteNewSprite, xorSprite } from "./sprites.ts";
import { printBcd, printChar } from "./world.ts";

export const V_LIVES = 0x8eda;
export const V_GEMS = 0x8eee; // counts down every fourth cycle ($9492)
const LIFE_ICON = 0xa03d;

/** $91B0/$9C48: print a string (last character has bit 7 set) at pixel (y, x) with the colour `attr`. */
export function printString(m: Memory, y: number, x: number, str: number, attr: number): void {
  let addr = pixelAddr(y, x);
  let at = attrAddr(y, x);
  for (;;) {
    const c = m.b[str++];
    addr = printChar(m, addr, c & 0x7f);
    m.b[at] = attr;
    at = (at & 0xff00) | ((at + 1) & 0xff);
    if (c & 0x80) return;
  }
}

/** $A021: draw the life icon and the number of lives left. */
export function printLives(m: Memory): void {
  const ix = LIFE_ICON;
  xorSprite(m, m.b[ix], m.b[ix + 1], m.b[ix + 3]);
  noteNewSprite(m, m.b[ix], m.b[ix + 1]);
  colourSprite(m, ix);
  printBcd(m, pixelAddr(8, 0xf0), V_LIVES, 1);
}

/** $9E27: the gems counter in the status line. */
export function printGems(m: Memory): void {
  printBcd(m, pixelAddr(8, 0x28), V_GEMS, 1);
}

/** $A02F: just the number of lives. */
export function printLivesNumber(m: Memory): void {
  printBcd(m, pixelAddr(8, 0xf0), V_LIVES, 1);
}
