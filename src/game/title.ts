import { Memory, attrAddr, pixelAddr } from "./memory.ts";
import { colourSprite, noteNewSprite, xorSprite } from "./sprites.ts";
import { printBcd } from "./world.ts";
import { printString } from "./hud.ts";
import type { Hardware } from "./player.ts";
import { printCentred, stringCodes } from "./centred.ts";

export const V_METHOD = 0x8ed5; // 0 keyboard, 1 Kempston, 2 cursor, 3 Interface II
const V_TITLE_DONE = 0x8ef7;
const V_PERCENT = 0x8ef8;
const V_ATTR = 0x8ee8;
const MENU_ATTR = 0x9119; // 6 colours (bit 7 = flash = selected), then 6 y positions, then the strings
const MENU_Y = 0x911f;
const MENU_STR = 0x9125;
const ROOMS = 576;

/** Length of the string at `addr` including its terminating character (bit 7 set). */
function stringEnd(m: Memory, addr: number): number {
  while (!(m.b[addr++] & 0x80));
  return addr;
}

/** $9052/$906A: the cleared state the title screen starts from. */
export function titleInit(m: Memory): void {
  m.b.fill(0, 0x8ed5, 0x8ed5 + 0x17d);
  m.b.fill(0, 0x5800, 0x5b00);
  titleReset(m);
}

/** $906A: clear the screen and the explored flags, put the weapon items out, six lives. */
export function titleReset(m: Memory): void {
  clearScreen(m);
  for (let i = 0; i < ROOMS; i++) m.b[0x7001 + i * 2] = 0; // $9588
  const layout = 0xe9fd + (((m.b[0x5c78] << 4) | (m.b[0x5c78] >> 4)) & 0x60); // $E8BE
  for (let i = 0; i < 0x20; i++) m.b[0x902a + i] = m.b[layout + i];
  m.b[0x8eda] = 6;
  m.b[V_TITLE_DONE] = 0; // the cleared screen needs the big title icons drawn again
}

/** $957D: white attributes below the status line, blank bitmap. */
function clearScreen(m: Memory): void {
  m.b.fill(0x47, 0x5840, 0x5840 + 0x16 * 0x20); // $99C2
  m.b.fill(0, 0x4000, 0x5800);
}

/** $90E4: the selection menu. */
function drawMenu(m: Memory): void {
  let str = MENU_STR;
  for (let i = 0; i < 5; i++) {
    const attr = m.b[MENU_ATTR + i];
    m.b[V_ATTR] = attr;
    printString(m, m.b[MENU_Y + i], 0x58, str, attr);
    str = stringEnd(m, str);
  }
  printString(m, 0xb8, 0, 0x9175, m.b[0x9174]); // $9C3C: the attribute is the first byte
  printString(m, 0, 0x10, 0x9196, m.b[0x9195]);
}

/** $95A3: the four big title letters are drawn once. */
function drawTitleSprites(m: Memory): void {
  if (m.b[V_TITLE_DONE]) return;
  const ix = 0x95d8;
  m.b[ix] = 0x8c;
  m.b[ix + 5] = 0x42;
  m.b[ix + 3] = 0x38;
  for (let i = 0; i < 4; i++) {
    xorSprite(m, m.b[ix], m.b[ix + 1], m.b[ix + 3]);
    noteNewSprite(m, m.b[ix], m.b[ix + 1]);
    colourSprite(m, ix);
    m.b[ix + 3] = (m.b[ix + 3] + 0x18) & 0xff;
    m.b[ix]++;
    m.b[ix + 5]++;
  }
  m.b[V_TITLE_DONE] = 1;
}

/** One pass of the loop at $9078. Returns true when "0" starts the game. */
export function titleFrame(m: Memory, hw: Hardware): boolean {
  drawMenu(m);
  drawTitleSprites(m);
  const keys = ~hw.keyboard(0xf7) & 0xff;
  let a = m.b[V_METHOD];
  for (let k = 0; k < 4; k++) if (keys & (1 << k)) a = (a & 0xfc) | k;
  m.b[V_METHOD] = a;
  if (~hw.keyboard(0xef) & 1) return true;
  for (let i = 0; i < 4; i++) {
    const p = MENU_ATTR + i;
    m.b[p] = ((a - i) & 3) === 0 ? m.b[p] | 0x80 : m.b[p] & 0x7f;
  }
  return false;
}

/** $9FA3: "you have completed N% of the adventure" statistics. */
function statistics(m: Memory, centred: boolean): void {
  const attr = m.b[V_ATTR];
  if (centred) {
    // touch devices: every line centred on the screen (the original's lines sit at fixed columns)
    let count = 0;
    for (let i = 0; i < ROOMS; i++) if (m.b[0x6000 + i * 2]) count++;
    const h = ((count * 32 + 0x80) >> 8) & 0xff;
    const pct = Math.floor((h * 256) / 0xc0) & 0xff;
    const percent = pct < 100 ? [0x30 + Math.floor(pct / 10) % 10, 0x30 + (pct % 10), 0x3b] : [0x31, 0x30, 0x30, 0x3b];
    printCentred(m, 0x48, attr, stringCodes(m, 0x9f88));
    printCentred(m, 0x60, attr, percent);
    printCentred(m, 0x78, attr, stringCodes(m, 0x9fa0));
    printCentred(m, 0x90, attr, stringCodes(m, 0x9f61));
    return;
  }
  printString(m, 0x48, 0x38, 0x9f88, attr);
  printString(m, 0x78, 0x78, 0x9fa0, attr);
  printString(m, 0x90, 0x48, 0x9f61, attr);
  let count = 0;
  for (let i = 0; i < ROOMS; i++) if (m.b[0x6000 + i * 2]) count++;
  const h = ((count * 32 + 0x80) >> 8) & 0xff;
  const pct = Math.floor((h * 256) / 0xc0) & 0xff; // $AC75
  const bcd = (n: number): number => ((Math.floor(n / 10) % 10) << 4) | n % 10;
  if (pct < 100) {
    m.b[V_PERCENT] = bcd(pct);
    printBcd(m, pixelAddr(0x60, 0x70), V_PERCENT, 1);
  } else {
    printString(m, 0x60, 0x68, 0x9f9c, attr);
  }
  printString(m, 0x60, 0x88, 0x9f9b, attr);
  // the digits ($98DF) are not coloured: they keep the white of the cleared screen
}

/** $95DE: the game over screen; the caller shows it until the wait ends ($95F3), then calls titleReset. */
export function gameOverScreen(m: Memory, centred = false): void {
  clearScreen(m);
  statistics(m, centred);
  if (centred) printCentred(m, 0x30, m.b[0x9609], stringCodes(m, 0x960a));
  else printString(m, 0x30, 0x58, 0x960a, m.b[0x9609]);
}

/** $9EA0: the congratulations screen; the text depends on the room column the player arrived in ($8F1C). */
export function endingScreen(m: Memory, centred = false): void {
  m.b[V_ATTR] = 0x47;
  const attr = 0x47;
  if (centred && m.b[0x8f1c] !== 9) {
    const room = m.b[0x8f1c];
    printCentred(m, 0x30, attr, stringCodes(m, 0x9f0d));
    printCentred(m, 0x48, attr, stringCodes(m, 0x9f4b));
    printCentred(m, 0x60, attr, stringCodes(m, 0x9f61));
    printCentred(m, 0x78, attr, stringCodes(m, 0x9f71));
    printCentred(m, 0x90, attr, stringCodes(m, room === 3 ? 0x9f1c : 0x9f35));
    return;
  }
  printString(m, 0x30, 0x40, 0x9f0d, attr);
  printString(m, 0x48, 0x28, 0x9f4b, attr);
  printString(m, 0x60, 0x40, 0x9f61, attr);
  printString(m, 0x78, 0x28, 0x9f71, attr);
  const room = m.b[0x8f1c];
  if (room === 3) return printString(m, 0x90, 0x50, 0x9f1c, attr);
  if (room !== 9) return printString(m, 0x90, 0x58, 0x9f35, attr);
  printString(m, 0x90, 0x50, 0x9f28, attr);
  const ix = 0x9f07;
  for (const x of [0x70, 0x90]) {
    m.b[ix + 1] = x;
    xorSprite(m, m.b[ix], x, m.b[ix + 3]);
    noteNewSprite(m, m.b[ix], x);
    colourSprite(m, ix);
  }
}
