import { Memory, attrAddr, pixelAddr, prevLine } from "./memory.ts";

/** Sprite pointer table ($9332): one word per sprite id. Each sprite = [bytesPerRow, rows, data...], bottom row first. */
export const SPRITE_TABLE = 0x9332;

// Scratch variables the original keeps for the object that is being drawn.
export const V_OLD_SPRITE = 0x8ee1; // sprite id before the object moved
export const V_OLD_ROWS = 0x8ee2;
export const V_NEW_ROWS = 0x8ee3;
export const V_OLD_X = 0x8ee4;
export const V_OLD_Y = 0x8ee5;
export const V_ATTR_COLS = 0x8ee6;
export const V_NEW_ROWS2 = 0x8ee7;

// Object record layout (16 bytes at $8EFA + 16*n, player at $8F1A).
export const OBJ = {
  SPRITE: 0, // sprite id; also selects the behaviour handler
  X: 1, // pixel x
  ROOM_X: 2,
  Y: 3, // pixel y of the bottom line
  ROOM_Y: 4,
  ATTR: 5, // colour attribute written under the sprite
  DX: 6,
  ANIM: 8,
  FLAGS: 0x0f,
} as const;

export function spriteAddr(m: Memory, id: number): number {
  return m.rw(SPRITE_TABLE + id * 2);
}

/** $9613: builds the shifted-byte lookup tables at $F000-$FFFF used by the original's blitter. */
export function initShiftTables(m: Memory): void {
  for (let l = 0; l < 256; l++) {
    let v = l;
    let h = 0xff;
    for (let k = 0; k < 8; k++) {
      m.b[(h << 8) | l] = v & 0xff;
      h--;
      m.b[(h << 8) | l] = (v >> 8) & 0xff;
      h--;
      v <<= 1;
    }
  }
}

/**
 * XOR a sprite onto the screen ($9689/$9657 set-up plus the unrolled loops at $9761/$97E7).
 * (x, y) are pixel coordinates, y being the bottom line; rows go upwards. Because XOR is commutative the
 * original's interleaved erase+draw gives the same screen as two separate calls.
 */
export function xorSprite(m: Memory, id: number, x: number, y: number): { rows: number; cols: number } {
  const p = spriteAddr(m, id);
  const w = m.rb(p);
  const rows = m.rb(p + 1);
  const shift = x & 7;
  let src = p + 2;
  let row = pixelAddr(y & 0xff, x & 0xff);
  for (let r = 0; r < rows; r++) {
    let a = row;
    for (let k = 0; k < w; k++) {
      const byte = m.b[src++];
      if (shift === 0) {
        m.b[a] ^= byte;
        a = (a & 0xff00) | ((a + 1) & 0xff);
      } else {
        m.b[a] ^= byte >> shift;
        a = (a & 0xff00) | ((a + 1) & 0xff);
        m.b[a] ^= (byte << (8 - shift)) & 0xff;
      }
    }
    row = prevLine(row);
  }
  return { rows, cols: shift === 0 ? w : w + 1 };
}

/** Number of sprites coloured so far: the scheduler reads it to tell whether a handler redrew its object. */
export const drawStats = { count: 0 };

/** $9867: paint the object's colour attribute over the cells its (new) sprite covers. */
export function colourSprite(m: Memory, ix: number): void {
  drawStats.count++;
  const x = m.rb(ix + OBJ.X);
  const y = m.rb(ix + OBJ.Y);
  const colour = m.rb(ix + OBJ.ATTR);
  const cellRows = ((m.rb(V_NEW_ROWS2) + 8 + ((~y) & 7)) >> 3) & 0x1f;
  const cols = m.rb(V_ATTR_COLS);
  let a = attrAddr(y, x);
  for (let r = 0; r < cellRows; r++) {
    if (a >> 8 >= 0x58) {
      let p = a;
      for (let c = 0; c < cols; c++) {
        m.b[p] = colour;
        p = (p & 0xff00) | ((p + 1) & 0xff);
      }
    }
    a = (a - 0x20) & 0xffff;
  }
}

/** Mirror of the bookkeeping `$9689` does for the new sprite (variables other routines read back). */
export function noteNewSprite(m: Memory, id: number, x: number): void {
  const p = spriteAddr(m, id);
  m.wb(V_ATTR_COLS, m.rb(p) + ((x & 7) !== 0 ? 1 : 0));
  m.wb(V_NEW_ROWS, m.rb(p + 1));
  m.wb(V_NEW_ROWS2, m.rb(p + 1));
}

/** $989F: remember the object's previous sprite and position before its handler moves it. */
export function saveOldState(m: Memory, ix: number): void {
  m.wb(V_OLD_X, m.rb(ix + OBJ.X));
  m.wb(V_OLD_Y, m.rb(ix + OBJ.Y));
  m.wb(V_OLD_SPRITE, m.rb(ix + OBJ.SPRITE));
}

/**
 * $96CB: erase the sprite at its remembered old state, draw it at its new state and colour it.
 * Bit 0 of the flags marks an object that has not been drawn yet (nothing to erase).
 */
export function redrawObject(m: Memory, ix: number, flagOff: number = OBJ.FLAGS): void {
  const flags = m.rb(ix + flagOff);
  const id = m.rb(ix + OBJ.SPRITE);
  const x = m.rb(ix + OBJ.X);
  const y = m.rb(ix + OBJ.Y);
  if (flags & 1) {
    m.wb(ix + flagOff, flags & ~1);
    m.wb(V_OLD_ROWS, 0);
  } else {
    const oldId = m.rb(V_OLD_SPRITE);
    const old = xorSprite(m, oldId, m.rb(V_OLD_X), m.rb(V_OLD_Y));
    m.wb(V_OLD_ROWS, old.rows);
  }
  xorSprite(m, id, x, y);
  noteNewSprite(m, id, x);
  colourSprite(m, ix);
  // the original's row loops count these down to zero
  m.wb(V_OLD_ROWS, 0);
  m.wb(V_NEW_ROWS, 0);
}

/** $9636: erase the object's previous image only (it leaves the room or disappears). */
export function eraseObject(m: Memory, _ix: number): void {
  xorSprite(m, m.rb(V_OLD_SPRITE), m.rb(V_OLD_X), m.rb(V_OLD_Y));
  m.wb(V_OLD_ROWS, 0);
  m.wb(V_NEW_ROWS, 0);
}

/** $9689 + $9867: the sprite is already on screen; refresh bookkeeping and its colour only. */
export function recolourObject(m: Memory, ix: number): void {
  noteNewSprite(m, m.rb(ix + OBJ.SPRITE), m.rb(ix + OBJ.X));
  colourSprite(m, ix);
}
