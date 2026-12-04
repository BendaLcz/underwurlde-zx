import { ATTRS, Memory, MAP_BASE, attrAddr, nextLine, pixelAddr } from "./memory.ts";

/** Address of the map cell word for a room ($98B2/$98CC): 16 columns x 52 rows, 2 bytes per room. */
export function mapCellAddr(rx: number, ry: number): number {
  // $98B2: the low byte is computed with 8 bit wrap-around
  return MAP_BASE + ((ry >> 3) << 8) + ((((ry & 7) << 5) + rx * 2) & 0xff);
}

/** $9BFE: copy `rows` lines of `bytes` bytes from `src` to the screen at `dst`; returns the address after the last line. */
function blit(m: Memory, dst: number, src: number, bytes: number, rows: number): number {
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < bytes; i++) m.b[(dst + i) & 0xffff] = m.b[(src + i) & 0xffff];
    src += bytes;
    dst = nextLine(dst);
  }
  return dst;
}

/** $9BF8: blit an image whose first two bytes are (rows, bytes per row). Returns the address after the last line. */
function blitImage(m: Memory, dst: number, img: number): number {
  const rows = m.rb(img);
  const bytes = m.rb(img + 1);
  return blit(m, dst, img + 2, bytes, rows);
}

/** $9C10: fill an attribute rectangle (width in cells, height in pixels) starting at pixel (y, x). */
function fillAttrs(m: Memory, y: number, x: number, widthCells: number, heightPx: number, attr: number): void {
  let a = attrAddr(y, x);
  for (let r = 0; r < heightPx >> 3; r++) {
    for (let i = 0; i < widthCells; i++) m.b[a + i] = attr;
    a += 32;
  }
}

/** $99DF: clear a screen rectangle (width in bytes, height in lines). */
function clearRect(m: Memory, y: number, x: number, widthBytes: number, rows: number): void {
  let a = pixelAddr(y, x);
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < widthBytes; i++) m.b[a + i] = 0;
    a = nextLine(a);
  }
}

/** $99AB: clear the play area (lines 16..191) and set its attributes to bright white on black ($99C2). */
export function clearPlayArea(m: Memory): void {
  for (let y = 16; y < 192; y++) {
    const a = pixelAddr(y, 0);
    m.b.fill(0, a, a + 32);
  }
  m.b.fill(0x47, ATTRS + 0x40, ATTRS + 0x40 + 0x16 * 32);
}

const CAVE_ATTR = 0x46;

/** Cave top/bottom strips: 13 two-byte-wide pieces chosen by (roomX + roomY) ($99F5, $9B38 via $99FE). */
function caveStrip(m: Memory, present: boolean, y: number, x: number, table: number, rx: number, ry: number): void {
  if (!present) return clearRect(m, y, x, 26, 32);
  let dst = pixelAddr(y, x);
  let idx = ((rx + ry) << 1) & 0xff;
  for (let i = 0; i < 13; i++) {
    const img = m.rw(table + (idx & 0x1e));
    blitImage(m, dst, img);
    dst += 2;
    idx += 2;
  }
  fillAttrs(m, y, x, 26, 32, CAVE_ATTR);
}

/** Cave side wall segments, 3 bytes x 32 lines ($9A53, $9AF8, $9B64, $9BB8 via $9A70). */
function caveSideSmall(m: Memory, present: boolean, y: number, x: number, table: number, off: number, rx: number, ry: number): void {
  if (!present) return clearRect(m, y, x, 3, 4);
  const variant = ((rx + ry) << 3) & 0x18;
  const img = m.rw(table + off + variant);
  blit(m, pixelAddr(y, x), img, 3, 32);
  fillAttrs(m, y, x, 3, 32, CAVE_ATTR);
}

/** Cave side wall columns, two stacked pieces of 3 bytes ($9AB6, $9BA4 via $9ABF). */
function caveSideTall(m: Memory, present: boolean, y: number, x: number, table: number, rx: number, ry: number): void {
  if (!present) return clearRect(m, y, x, 3, 0x70);
  let dst = pixelAddr(y, x);
  let idx = ((rx + ry) << 1) & 6;
  for (let i = 0; i < 2; i++) {
    dst = blitImage(m, dst, m.rw(table + (idx & 6)));
    idx += 2;
  }
  fillAttrs(m, y, x, 3, 0x70, CAVE_ATTR);
}

/** Cave room drawing, map rows 16..51 ($9920-$9935). `e` is the map cell byte. */
export function drawCaveRoom(m: Memory, rx: number, ry: number, e: number): void {
  const bit = (n: number): boolean => (e & (1 << n)) !== 0;
  caveStrip(m, bit(0), 16, 24, 0x9a33, rx, ry); // $99F5
  caveSideSmall(m, bit(1), 16, 232, 0x9a96, (bit(0) ? 2 : 0) + (bit(2) ? 4 : 0), rx, ry); // $9A53
  caveSideTall(m, bit(2), 48, 232, 0x9bb0, rx, ry); // $9AB6
  caveSideSmall(m, bit(3), 160, 232, 0x9b18, (bit(4) ? 2 : 0) + (bit(2) ? 4 : 0), rx, ry); // $9AF8
  caveStrip(m, bit(4), 160, 24, 0x9b44, rx, ry); // $9B38
  caveSideSmall(m, bit(5), 160, 0, 0x9b84, (bit(4) ? 2 : 0) + (bit(6) ? 4 : 0), rx, ry); // $9B64
  caveSideTall(m, bit(6), 48, 0, 0x9af0, rx, ry); // $9BA4
  caveSideSmall(m, bit(7), 16, 0, 0x9bd8, (bit(0) ? 2 : 0) + (bit(6) ? 4 : 0), rx, ry); // $9BB8
}

// ---- Castle rooms (map rows 0..15): four 3-bit fields each pick a drawing routine ($9DA0) ----

/** $9CF5: 3 byte x 32 line block preceded by its own 12 attribute bytes. */
function castleBlock(m: Memory, y: number, x: number, src: number): void {
  let a = attrAddr(y, x);
  for (let r = 0; r < 4; r++) {
    for (let i = 0; i < 3; i++) m.b[a + i] = m.b[src++];
    a += 32;
  }
  blit(m, pixelAddr(y, x), src, 3, 32);
}

/** $9C78: 26 byte x 32 line brick strip with a flat attribute ($9C70 top, $9CA7 bottom). */
function castleStrip(m: Memory, y: number, x: number, src: number, attr: number): void {
  let a = attrAddr(y, x);
  for (let r = 0; r < 4; r++) {
    m.b.fill(attr, a, a + 26);
    a += 32;
  }
  blit(m, pixelAddr(y, x), src, 26, 32);
}

/** $9CB9: 3 byte x 112 line wall with a flat attribute ($9CB1 left, $9CE8 right). */
function castleWall(m: Memory, y: number, x: number, src: number, attr: number): void {
  let a = attrAddr(y, x);
  for (let r = 0; r < 14; r++) {
    m.b.fill(attr, a, a + 3);
    a += 32;
  }
  blit(m, pixelAddr(y, x), src, 3, 0x70);
}

const topLeft = (m: Memory, src: number) => castleBlock(m, 16, 0, src); // $9CF2
const topRight = (m: Memory, src: number) => castleBlock(m, 16, 232, src); // $9D19
const botLeft = (m: Memory, src: number) => castleBlock(m, 160, 0, src); // $9D1E
const botRight = (m: Memory, src: number) => castleBlock(m, 160, 232, src); // $9D23
const topStrip = (m: Memory) => castleStrip(m, 16, 24, 0x7d27, 0x42); // $9C70
const botStrip = (m: Memory) => castleStrip(m, 160, 24, 0x78a3, 0x4b); // $9CA7
const leftWall = (m: Memory) => castleWall(m, 48, 0, 0x8367, 0x4d); // $9CB1
const rightWall = (m: Memory) => castleWall(m, 48, 232, 0x8217, 0x4d); // $9CE8

/** Routines that the castle jump tables ($9DD6-$9E15) point to, keyed by original address. */
const CASTLE_ROUTINES: Record<number, (m: Memory) => void> = {
  0x9d28: (m) => { topStrip(m); topRight(m, 0x81ab); },
  0x9d30: (m) => { topRight(m, 0x80d3); rightWall(m); },
  0x9d39: (m) => { topStrip(m); topRight(m, 0x7cbb); rightWall(m); },
  0x9d45: (m) => botRight(m, 0x77cb),
  0x9d4a: (m) => { botRight(m, 0x76f3); botStrip(m); },
  0x9d53: (m) => { botRight(m, 0x7be3); botStrip(m); },
  0x9d5c: (m) => { botStrip(m); botLeft(m, 0x7687); },
  0x9d64: (m) => { botLeft(m, 0x775f); leftWall(m); },
  0x9d6d: (m) => { botLeft(m, 0x7837); leftWall(m); },
  0x9d76: (m) => topLeft(m, 0x8067),
  0x9d7c: (m) => topLeft(m, 0x813f),
  0x9d82: (m) => topLeft(m, 0x7c4f),
  0x9d88: (m) => topRight(m, 0x858f),
  0x9d8e: (m) => botRight(m, 0x84b7),
  0x9d94: (m) => botLeft(m, 0x8523),
  0x9d9a: (m) => topLeft(m, 0x85fb),
  0x9c70: (m) => topStrip(m),
  0x9ca7: (m) => botStrip(m),
  0x9ce8: (m) => rightWall(m),
  0x9cb1: (m) => leftWall(m),
  0x9dd5: () => {},
};

export function drawCastleRoom(m: Memory, e: number): void {
  const fields: [number, number][] = [
    [0x9dd6, e & 7],
    [0x9de6, (e >> 2) & 7],
    [0x9df6, (e >> 4) & 7],
    [0x9e06, ((e & 1) << 2) | (e >> 6)],
  ];
  for (const [table, f] of fields) {
    const target = m.rw(table + f * 2);
    const fn = CASTLE_ROUTINES[target];
    if (!fn) throw new Error(`castle routine $${target.toString(16)} not ported`);
    fn(m);
  }
}

/** Draws the static background of room (rx, ry) the way $9906 does, up to the point where objects are set up. */
export function drawRoomBackground(m: Memory, rx: number, ry: number): void {
  clearPlayArea(m);
  const e = m.rb(mapCellAddr(rx, ry));
  if (ry < 0x10) drawCastleRoom(m, e);
  else drawCaveRoom(m, rx, ry, e);
}
