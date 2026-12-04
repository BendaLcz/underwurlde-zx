import { Memory, pixelAddr } from "./memory.ts";
import { OBJ } from "./sprites.ts";
import { clearPlayArea, drawCastleRoom, drawCaveRoom, drawRoomBackground, mapCellAddr } from "./room.ts";
import { PLAYER, Unported, V_CYCLE, V_FRAMES, cellOf, rbx, wbx } from "./player.ts";

/**
 * Thrown by room entry. The original resets its stack ($9906 ends with `ld sp,$6000 ... jp $9207`), so the
 * handler that caused the room change never continues: the scheduler restarts at object $8F2A.
 */
/** Entering the special room above the map: the game is won (EA0). */
export class Ending extends Error {}

export class RoomChange extends Error {
  constructor() {
    super("room change");
  }
}

// ---- Variables ----
export const V_PAUSE_FLAGS = 0x8ef0;
export const V_LAST_FRAMES = 0x8edf; // 16-bit copy of FRAMES used by the scheduler
export const V_DEPTH_BCD = 0x8eef;
export const V_ROPE_TOP = 0xaaa5;
export const V_ROPE_LINK = 0xaa97;
export const V_ROPE_Y = 0xaaa4;
export const V_ROPE_X = 0xaaa3;
export const V_CELL_BYTE = 0xaaac;
export const FONT = 0xed24; // 8 bytes per character code

/** $6000 table: two state bytes per room ($E6A5). The first is the "visited" flag. */
export function roomStateAddr(rx: number, ry: number): number {
  return 0x6000 + ry * 32 + rx * 2;
}

/** $98DF: print one character cell at screen address `addr`; returns the address of the next cell. */
export function printChar(m: Memory, addr: number, code: number): number {
  if (code === 0x20) code = 0x3d;
  const glyph = FONT + code * 8;
  let a = addr;
  for (let i = 0; i < 8; i++) {
    m.b[a] = m.b[glyph + i];
    a = (a + 0x100) & 0xffff;
  }
  a = (a - 0x800) & 0xffff;
  return (a & 0xff00) | ((a + 1) & 0xff);
}

/** $9E32: print `bytes` BCD bytes (two digits each) read from `src` at screen address `addr`. */
export function printBcd(m: Memory, addr: number, src: number, bytes: number): void {
  for (let i = 0; i < bytes; i++) {
    const v = m.b[src + i];
    addr = printChar(m, addr, 0x30 + (v >> 4));
    addr = printChar(m, addr, 0x30 + (v & 15));
  }
}

/** $9E66: print the depth of the current room (map row + 1, in BCD) in the status line. */
export function printDepth(m: Memory, ix: number): void {
  const ry = rbx(m, ix, 4);
  let a = m.b[0x9e93 + ((ry >> 4) & 0x0f)];
  for (let i = 0; i < (ry & 0x0f) + 1; i++) {
    a = (a + 1) & 0xff;
    // DAA after INC A (carry/half-carry untouched by INC: only the low-nibble overflow matters here)
    if ((a & 0x0f) > 9) a += 6;
    if ((a & 0xf0) > 0x90) a = (a + 0x60) & 0xff;
  }
  m.b[V_DEPTH_BCD] = a;
  printBcd(m, pixelAddr(8, 0x70), V_DEPTH_BCD, 1);
}

/** $EAA2: castle rooms: load the four platform objects ($8F7A..) from the $6800 table. */
function loadCastleSurfaces(m: Memory, ix: number): void {
  const rx = rbx(m, ix, 2);
  const ry = rbx(m, ix, 4);
  let hl = 0x6800 + (ry >> 1) * 256 + (((ry & 1) << 7) + (rx << 3));
  let iy = 0x8f7a;
  for (let i = 0; i < 4; i++) {
    m.b[iy] = m.b[hl];
    hl++;
    const p = m.b[hl];
    m.b[iy + 1] = ((p & 0xf0) + 8) & 0xff;
    m.b[iy + 3] = (((p << 3) & 0x78) + 0x3f) & 0xff;
    m.b[iy + 2] = rx;
    m.b[iy + 4] = ry;
    m.b[iy + 0x0f] = 1;
    m.b[iy + 5] = 0x45;
    hl++;
    iy += 0x10;
  }
}

/** $E6BE: instantiate a cave ledge object from a template pointer table. */
function spawnLedge(m: Memory, ix: number, table: number, state: number, baseX: number, slot: number): void {
  const tpl = m.rw(table + (state & 6));
  for (let i = 0; i < 16; i++) m.b[slot + i] = m.b[tpl + i];
  m.b[slot + 1] = ((state & 0x30) + baseX) & 0xff;
  m.b[slot + 2] = rbx(m, ix, 2);
  m.b[slot + 3] = (((state >> 2) & 0x30) + 0x77) & 0xff;
  m.b[slot + 4] = rbx(m, ix, 4);
  m.b[slot + 5] = 0x46;
  m.b[slot + 6] = state;
}

/** $E6EE: caves without a floor strip get two ledges whose layout is decided at random the first time. */
function loadCaveLedges(m: Memory, ix: number, e: number): void {
  const st = roomStateAddr(rbx(m, ix, 2), rbx(m, ix, 4));
  let a = m.b[st];
  if (a === 0) {
    // $E714: the original leaves B = $40 here (register left over from the drawing code)
    const b = 0x40;
    a = m.b[V_CYCLE] | 1;
    if (!(a & 4)) a = b & 0xcf;
    if (!(e & 0x40)) a |= 0xa4;
    m.b[st] = a;
    a = m.b[V_FRAMES] & 0xfe;
    if (!(a & 4)) a = b | 0x30;
    if (!(e & 4)) {
      a |= 0x84;
      a &= 0xdf;
    }
    m.b[st + 1] = a;
    a = m.b[st];
  }
  spawnLedge(m, ix, 0xe741, a, 0x18, 0x8f9a);
  spawnLedge(m, ix, 0xe749, m.b[st + 1], 0xa0, 0x8faa);
}

/** $AF56: extra objects of cave rooms (ledges, the cavern guardian platforms). */
function loadCaveObjects(m: Memory, ix: number): void {
  const e = cellOf(m, ix).e;
  m.b[0x8f9a] = 0;
  m.b[0x8faa] = 0;
  if ((m.b[0x8f7a] & 0xfc) !== 0x58) m.b[0x8f7a] = 0;
  if ((m.b[0x8f8a] & 0xfc) !== 0x58) m.b[0x8f8a] = 0;
  if ((e & 0x11) === 0x11) {
    const px = m.b[PLAYER + 2];
    const py = m.b[PLAYER + 4];
    const idx = (px + py) & 0x0f;
    m.b[0x8f7b] = m.b[0xb757 + idx];
    m.b[0x8f7d] = 0x9f;
    m.b[0x8f7a] = 0x1c;
    m.b[0x8f89] = 1;
    const tpl = 0xb76b + ((px << 4) & 0x30);
    for (let i = 0; i < 16; i++) m.b[0x8f9a + i] = m.b[tpl + i];
    m.b[0x8f9b] = m.b[0xb757 + idx + 1];
    return;
  }
  if (!(e & 0x10)) {
    loadCaveLedges(m, ix, e);
    return;
  }
  for (let i = 0; i < 0x20; i++) m.b[0x8f9a + i] = m.b[0xb7ab + i];
}

/** $EC1C: guardian rooms replace the surfaces by a single solid one. */
function clearSurfaces(m: Memory): void {
  if (m.b[PLAYER + 4] < 0x10) return;
  for (let i = 0; i < 4; i++) m.b[0x8f7a + i * 16] = 0;
  m.b[0x8f9a] = 0x88;
  m.b[0x8fa9] = 1;
}

/** $EC3A: spawn the roaming creature that belongs to this room, if any (tables $EDC4 and $EDF4). */
function spawnCreatures(m: Memory): void {
  const rx = m.b[PLAYER + 2];
  const ry = m.b[PLAYER + 4];
  const TEMPLATE = 0xedb4;
  const SLOT = 0x8fba;
  for (let i = 0; i < 16; i++) {
    const t = 0xedc4 + i * 3;
    if (m.b[t] === rx && m.b[t + 1] === ry) {
      if (m.b[t + 2] !== 0) return;
      const idx = 16 - i;
      for (let k = 0; k < 16; k++) m.b[SLOT + k] = m.b[TEMPLATE + k];
      m.b[0x8fc0] = idx;
      const iy = (ry & 1) !== 0 ? 0x8f9a : 0x8faa;
      m.b[SLOT + 1] = (m.b[iy + 1] + 8) & 0xff;
      m.b[SLOT + 2] = rx;
      if (ry < 0x10) m.b[iy + 0x0c] = m.b[0xebb5 + (m.b[iy] - 0x74)];
      m.b[SLOT + 3] = (m.b[iy + 3] - m.b[iy + 0x0c]) & 0xff;
      m.b[SLOT + 4] = ry;
      return;
    }
  }
  for (let i = 0; i < 8; i++) {
    const t = 0xedf4 + i * 3;
    if (m.b[t] === rx && m.b[t + 1] === ry) {
      clearSurfaces(m);
      if (m.b[t + 2] !== 0) return;
      const idx = 8 - i;
      for (let k = 0; k < 16; k++) m.b[SLOT + k] = m.b[TEMPLATE + k];
      m.b[0x8fc0] = idx;
      m.b[SLOT] = 0x80 + ((idx << 1) & 6);
      m.b[SLOT + 2] = rx;
      m.b[SLOT + 4] = ry;
      m.b[SLOT + 1] = 0x80;
      m.b[SLOT + 3] = 0x9f;
      m.b[SLOT + 5] = 3;
      return;
    }
  }
}

/** $AE81: set up the rope state of the room the player entered. */
function loadRope(m: Memory, ix: number): void {
  const { e, d } = cellOf(m, ix);
  m.b[V_CELL_BYTE] = e;
  m.b[V_ROPE_Y] = 0;
  m.b[V_ROPE_X] = 0;
  if (!(d & 8)) {
    m.b[0x8f2a] = 0;
    return;
  }
  m.b[0x8f2a] = 0x17;
  m.ww(V_ROPE_LINK, 0);
  let l = d & 4 ? 0xff : 0xa0;
  let h = d & 3;
  l = ((h & 1) << 7) | (l >> 1);
  h >>= 1;
  m.ww(V_ROPE_TOP, (h << 8) | l);
}

/**
 * $9906: draw room (ix.roomX, ix.roomY) and set up its objects, then abandon the calling handler by
 * restarting the object loop at $8F2A.
 */
export function enterRoom(m: Memory, ix: number): never {
  clearPlayArea(m);
  m.ww(V_ROPE_LINK, 0);
  const { e } = cellOf(m, ix);
  const rx = rbx(m, ix, 2);
  const ry = rbx(m, ix, 4);
  if (ry === 0xff) throw new Ending();
  if (ry < 0x10) {
    drawCastleRoom(m, e);
    for (let i = 0; i < 0x40; i++) m.b[0x8f9a + i] = 0;
    loadCastleSurfaces(m, ix);
  } else {
    drawCaveRoom(m, rx, ry, e);
    loadCaveObjects(m, ix);
  }
  // $993B
  const st = roomStateAddr(rx, ry);
  if (m.b[st] === 0) m.b[st] = 1;
  printDepth(m, ix);
  for (let i = 0; i < 0x13; i++) m.b[0x8f09 + i * 16] = 1; // every object must be drawn afresh
  for (let i = 0; i < 4; i++) m.b[0x9031 + i * 8] |= 1;
  spawnCreatures(m);
  m.b[V_CELL_BYTE] = 0;
  m.b[0x8f29] |= 1;
  m.b[0x8f39] = m.b[0x8f29];
  m.b[V_PAUSE_FLAGS] = m.b[0x8f29];
  if (m.b[PLAYER] >= 9) loadRope(m, ix);
  const f = (m.b[V_FRAMES] | (m.b[V_FRAMES + 1] << 8)) - 1;
  m.ww(V_LAST_FRAMES, f);
  throw new RoomChange();
}

export { drawRoomBackground, mapCellAddr, OBJ, wbx };
