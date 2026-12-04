import { Memory, attrAddr, pixelAddr, prevLine } from "./memory.ts";
import { OBJ, redrawObject, saveOldState } from "./sprites.ts";
import {
  type Hardware,
  Regs,
  Unported,
  V_CELL_BYTE,
  V_CYCLE,
  V_FIRE_COUNTER,
  V_FRAMES,
  cellOf,
  collideLedges,
  collideSurfaces,
  collideThrown,
  fireWeapon,
  readControls,
  rbx,
  wbx,
} from "./player.ts";
import { Obj } from "./player_air.ts";
import { enterRoom } from "./world.ts";
import { beginCarried } from "./grab.ts";
import { mapCellAddr } from "./room.ts";

// Rope state variables ($AA93..$AAA9)
const R_DY = 0xaa93; // |dy| of the last line drawn
const R_FLAGS = 0xaa94;
const R_END = 0xaa95; // x, y of the lower end of the rope (the player's hands)
const R_OLD_END = 0xaa97;
const R_FRAC_NEW = 0xaaa0;
const R_FRAC_OLD = 0xaaa1;
const R_VEL = 0xaaa2; // swing velocity
const R_PHASE = 0xaaa3; // swing angle (16 bit, high byte signed)
const R_LEN = 0xaaa5; // position along the rope (16 bit)
const R_PIVOT = 0xaaa7; // x, y of the top end
const R_OLD_PIVOT = 0xaaa9;

const ROPE_OBJECT = 0x8f2a;

const rw = (m: Memory, a: number): number => m.b[a] | (m.b[a + 1] << 8);
const u16 = (v: number): number => v & 0xffff;

/** $AC68: 8 x 16 bit multiply (16 bit result). */
function mul(a: number, de: number): number {
  let hl = 0;
  for (let i = 0; i < 8; i++) {
    hl = u16(hl << 1);
    if (a & (0x80 >> i)) hl = u16(hl + de);
  }
  return hl;
}

/** $AE56: square root of the 16 bit number h:l, computed bit by bit exactly as the original does. */
export function sqrt16(h: number, l: number): number {
  let hl = h;
  let a = l;
  let d = 0;
  let carry = 0;
  for (let i = 0; i < 8; i++) {
    const de = (d << 8) | 0x40; // d is the root so far and is the high byte of the trial value
    const r = hl - de - carry;
    const borrow = r < 0;
    hl = borrow ? u16(hl - carry) : r;
    d = ((d << 1) | (borrow ? 0 : 1)) & 0xff;
    const c1 = a >> 7;
    a = (a << 1) & 0xff;
    hl = u16(hl * 2 + c1);
    const c3 = a >> 7;
    a = (a << 1) & 0xff;
    const full = hl * 2 + c3;
    carry = full >> 16;
    hl = u16(full);
  }
  return d;
}

/** $AC75: 8 bit by 8 bit restoring division of (value << 8): returns quotient (16 bit) as the original computes it. */
function divide(value: number, divisor: number): number {
  let hl = value;
  let q = 0;
  for (let i = 0; i < 8; i++) {
    hl = u16(hl << 1);
    if (hl - divisor >= 0) {
      hl -= divisor;
      q = u16(q * 2 + 1);
    } else q = u16(q * 2);
  }
  return q;
}

/** Registers of one line while it is being drawn ($ACAB result). */
interface Line {
  hl: number; // screen address of the current pixel row
  de: number; // slope (8.8 fixed point)
  b: number; // number of steps
  c: number; // current x
  frac: number; // address of the fractional x accumulator
}

/** $ACAB: set up the line from `p` (y:x) to `q`; stores the flags in $AA93/$AA94. Returns the initial fraction and the line. */
function setupLine(m: Memory, p: number, q: number): { a: number; line: Line } {
  const py = p >> 8;
  const px = p & 0xff;
  const qy = q >> 8;
  const qx = q & 0xff;
  let flags = 0;
  let dy = py - qy;
  if (dy < 0) {
    dy = -dy;
    flags |= 1;
  }
  let dx = px - qx;
  if (dx < 0) {
    dx = -dx;
    flags |= 2;
  }
  m.b[R_FLAGS] = flags;
  m.b[R_DY] = dy;
  let slope = divide(dx, dy);
  if (!(flags & 2)) slope = u16(-slope);
  // the slope is scaled down for long ropes
  const shifts = ((rw(m, R_LEN) * 2) >> 8) & 0xff;
  let s = (slope << 16) >> 16;
  for (let i = 0; i < shifts; i++) s >>= 1;
  slope = u16(s);
  return {
    a: slope & 0xff,
    line: { hl: pixelAddr(py, px), de: slope, b: dy, c: px, frac: 0 },
  };
}

/** $AC9A: XOR one pixel. */
function plot(m: Memory, hl: number, c: number): void {
  if (hl >> 8 >= 0x58) return;
  m.b[hl] ^= 0x80 >> (c & 7);
}

/** $ADB0: plot, then advance the line by one pixel row (upwards). */
function stepLine(m: Memory, l: Line): void {
  plot(m, l.hl, l.c);
  const sum = u16(((l.c << 8) | m.b[l.frac]) + l.de);
  m.b[l.frac] = sum & 0xff;
  const x = sum >> 8;
  const lo = (l.hl & 0xe0) | ((x >> 3) & 0x1f);
  l.c = x;
  l.hl = prevLine((l.hl & 0xff00) | lo);
}

/** $AB54 + $AD02: copy new -> old, then XOR the old line away and the new one in. */
export function ropeDraw(m: Memory, ix: number): void {
  const oldP = rw(m, R_OLD_END);
  const oldQ = rw(m, R_OLD_PIVOT);
  m.ww(R_OLD_END, rw(m, R_END));
  m.ww(R_OLD_PIVOT, rw(m, R_PIVOT));
  drawLinesWith(m, ix, oldP, oldQ);
}

function drawLinesWith(m: Memory, ix: number, oldP: number, oldQ: number): void {
  const newP = rw(m, R_END);
  const newQ = rw(m, R_PIVOT);
  const first = setupLine(m, oldP, oldQ);
  m.b[R_FRAC_OLD] = first.a;
  const X = first.line;
  X.frac = R_FRAC_OLD;
  const second = setupLine(m, newP, newQ);
  m.b[R_FRAC_NEW] = second.a;
  const Y = second.line;
  Y.frac = R_FRAC_NEW;
  if (rbx(m, ix, 0) === 0x17) {
    if (!(rbx(m, ix, OBJ.FLAGS) & 1)) {
      X.b = 1;
      Y.b = 1;
    }
    wbx(m, ix, OBJ.FLAGS, rbx(m, ix, OBJ.FLAGS) & ~1);
  }
  runLines(m, X, Y);
}

function runLines(m: Memory, X: Line, Y: Line): void {
  let cur: Line;
  for (;;) {
    stepLine(m, X);
    stepLine(m, Y);
    Y.b = (Y.b - 1) & 0xff;
    if (Y.b === 0) {
      cur = X;
      X.b = (X.b - 1) & 0xff;
      while (X.b !== 0) {
        stepLine(m, X);
        X.b = (X.b - 1) & 0xff;
      }
      break;
    }
    X.b = (X.b - 1) & 0xff;
    if (X.b === 0) {
      m.b[R_FRAC_OLD] = m.b[R_FRAC_NEW];
      cur = Y;
      Y.frac = R_FRAC_OLD;
      do {
        stepLine(m, Y);
        Y.b = (Y.b - 1) & 0xff;
      } while (Y.b !== 0);
      break;
    }
  }
  const de = u16(cur.de - 0x2000);
  let hl = attrAddr(m.b[R_END + 1], (m.b[R_END] + 4) & 0xff);
  const rows = (m.b[R_DY] >> 3) & 0x1f;
  let frac = 0;
  for (let i = 0; i < rows; i++) {
    m.b[hl] = 0x47;
    const h = hl >> 8;
    const l = hl & 0xff;
    const sum = (l << 8) + frac + de;
    const carry = sum > 0xffff ? 1 : 0;
    frac = sum & 0xff;
    hl = (((h - (carry ? 0 : 1)) & 0xff) << 8) | ((sum >> 8) & 0xff);
  }
}

// ---------------------------------------------------------------------------------------------
// Swing physics
// ---------------------------------------------------------------------------------------------

/** $AB78: where the rope's lower end is, from the swing angle and the position on the rope. */
function ropeEnd(m: Memory): void {
  let a = m.b[R_PHASE + 1];
  if (a & 0x80) a = -a & 0xff;
  let hl = mul(a, a);
  const high = m.b[R_LEN + 1];
  let l: number;
  if (high !== 0) {
    hl >>= 1;
    l = (rw(m, R_LEN) >> 1) & 0xff;
  } else l = m.b[R_LEN];
  const sq = mul(l, l);
  const diff = u16(sq - hl);
  const root = sqrt16(diff >> 8, diff & 0xff);
  const len2 = u16(rw(m, R_LEN) * 2);
  const h = len2 >> 8;
  let de: number;
  let y: number;
  if (h === 0) {
    de = 0x2480;
    y = (root + 0x18) & 0xff;
  } else {
    de = 0x1080;
    let c = 0xd7;
    if (h & 1) c = 0x58;
    let v = root;
    if (h & 2) v = (v << 1) & 0xff;
    y = (v - c) & 0xff;
  }
  y = (y + 0x0c) & 0xff;
  m.b[R_END + 1] = y;
  m.ww(R_PIVOT, de);
  m.b[R_END] = (m.b[R_PHASE + 1] + 0x80) & 0xff;
}

/** $ABE5 + $AC17: friction and the pendulum motion itself. */
function swing(m: Memory): void {
  let a = m.b[R_PHASE + 1];
  const vel = R_VEL;
  if (a === 0 && m.b[vel] === 0) return;
  if (a & 0x80) {
    if (!(m.b[vel] & 0x80) && (m.b[V_CYCLE] & 7) === 0) {
      // no change
    } else m.b[vel] = (m.b[vel] + 4) & 0xff;
  } else if (m.b[vel] & 0x80 && (m.b[V_FRAMES] & 7) === 0) {
    // no change
  } else m.b[vel] = (m.b[vel] - 4) & 0xff;
  // $AC17
  const v = (m.b[vel] << 24) >> 24;
  const hl = u16(v * 32 + rw(m, R_PHASE));
  if (((rw(m, R_LEN) >> 1) & 0xc0) !== 0) {
    m.ww(R_PHASE, hl);
    return;
  }
  a = (mul(m.b[R_LEN], 0xb0) >> 8) & 0xff;
  const hh = hl >> 8;
  if (hh & 0x80) {
    a = -a & 0xff;
    if (a === hh || a < hh) {
      m.ww(R_PHASE, hl);
      return;
    }
  } else if (a >= hh) {
    m.ww(R_PHASE, hl);
    return;
  }
  m.b[R_PHASE + 1] = a;
  m.b[R_PHASE] = 0;
  m.b[vel] = 0;
}

/** $AAF4: climb down the rope. May enter the next room. */
function ropeDown(m: Memory, ix: number): void {
  let hl = u16(rw(m, R_LEN) + 2);
  if ((hl & 0x7e) !== 0) return m.ww(R_LEN, hl);
  const e = cellOf(m, ix).e;
  m.b[V_CELL_BYTE] = e;
  if (e & 0x10) return m.ww(R_LEN, hl - 1);
  hl = u16(hl + 2);
  m.ww(R_LEN, hl);
  const a = ((hl * 2) >> 8) & 0xff;
  const cell = mapCellAddr(rbx(m, ix, 2), rbx(m, ix, 4)) + 1;
  m.b[cell] = ((a - 1) & 0xff) | 0x0c;
  m.b[cell + 0x20] = ((((a - 1) & 0xff) | 0x0c) + 1) & 0xfb;
  wbx(m, ix, 4, rbx(m, ix, 4) + 1);
  enterRoom(m, ix);
}

/** $AB30: climb up the rope. */
function ropeUp(m: Memory, ix: number): void {
  let hl = rw(m, R_LEN);
  if (hl >> 8 === 0 && (hl & 0xff) < 0x20) return m.ww(R_LEN, hl);
  hl = u16(hl - 2);
  if ((hl & 0x7e) !== 0) return m.ww(R_LEN, hl);
  hl = u16(hl - 2);
  m.ww(R_LEN, hl);
  m.b[mapCellAddr(rbx(m, ix, 2), rbx(m, ix, 4)) + 1] = 0;
  wbx(m, ix, 4, rbx(m, ix, 4) - 1);
  enterRoom(m, ix);
}

/** $AAB0: read the controls and swing / climb. */
export function ropePhysics(m: Memory, hw: Hardware, ix: number): void {
  const a = readControls(m, hw);
  let t = (m.b[R_PHASE + 1] << 24) >> 24;
  if (t < 0) t = -t;
  const b = t & 0xff;
  let limit = (((m.b[R_LEN + 1] & 1) << 8) | m.b[R_LEN]) >> 3;
  limit &= 0x3f;
  if (limit >= 8) limit = 8;
  if (!(limit < b)) {
    if (!(a & 1)) m.b[R_VEL] = (m.b[R_VEL] + 2) & 0xff;
    if (!(a & 2)) m.b[R_VEL] = (m.b[R_VEL] - 2) & 0xff;
  }
  if (!(a & 4)) ropeDown(m, ix);
  if (!(a & 8)) ropeUp(m, ix);
  swing(m);
  ropeEnd(m);
}

// ---------------------------------------------------------------------------------------------
// Object handlers
// ---------------------------------------------------------------------------------------------

/** $AA4C: the rope itself while nobody holds it (object $8F2A, sprite $17). */
export function ropeObject(m: Memory, _hw: Hardware, _regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  let len = rw(m, R_LEN);
  if ((len & 0x7f) < 0x38) {
    m.ww(R_LEN, u16(len + 1));
    o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) | 1);
  }
  let a = m.b[R_PHASE + 1];
  if (a !== 0) {
    o.w(6, 3);
    if (!(a & 0x80)) {
      a = (a - 2) & 0xff;
      if (a & 0x80) a = 0;
    } else {
      a = (a + 2) & 0xff;
      if (!(a & 0x80)) a = 0;
    }
  }
  m.b[R_PHASE + 1] = a;
  if (o.r(6) !== 0) {
    o.w(6, o.r(6) - 1);
    o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) | 1);
  }
  ropeEnd(m);
  ropeDraw(m, ix);
  len = 0;
}

/** $A8DA: the player lets go of the rope: the rope object comes back. */
export function releaseRope(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  m.b[ROPE_OBJECT] = 0x17;
  m.b[0x8f30] = 3;
  if (rbx(m, ix, OBJ.FLAGS) & 0x40) return beginCarried(m, hw, regs, ix);
  redrawObject(m, ix);
}

/** $A365: after moving along the rope: place the player at the end of the rope. */
function ropeCarry(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  const end = rw(m, R_END);
  const v = u16(end - 0xf80c);
  m.b[V_CELL_BYTE] = cellOf(m, ix).e;
  const l = v & 0xff;
  const h = v >> 8;
  o.w(1, l);
  o.w(3, h);
  o.w(6, m.b[R_VEL]);
  const e = m.b[V_CELL_BYTE];
  if (h >= 0x9f && e & 0x10) {
    o.w(3, 0x9f);
    let id = 9;
    if (!(o.r(6) & 0x80)) id += 4;
    o.w(0, id);
    return releaseRope(m, hw, regs, ix);
  }
  let id = ((l >> 3) & 3) + 1;
  if (!(o.r(6) & 0x80)) id += 4;
  o.w(0, id);
  redrawObject(m, ix);
  ropeDraw(m, ix);
}

/** $A3A5: let go (fall off the rope): carries the rope's momentum into a fall. */
function ropeFall(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  const end = rw(m, R_END);
  const old = rw(m, R_OLD_END);
  o.w(9, (((end >> 8) - (old >> 8)) << 3) & 0xff);
  o.w(6, ((end & 0xff) - (old & 0xff)) & 0xff);
  let id = 0x15;
  if (!(o.r(6) & 0x80)) id += 1;
  o.w(0, id);
  o.w(0x0a, 0x20);
  if ((o.r(6) | o.r(9)) === 0) o.w(9, 0x10);
  releaseRope(m, hw, regs, ix);
}

/** $E87B: a creature knocked the player off the rope. */
function ropeKnocked(m: Memory, hw: Hardware, regs: Regs, ix: number, b: number): void {
  const o = new Obj(m, ix);
  o.w(6, (m.b[R_END] - m.b[R_OLD_END]) & 0xff);
  o.w(9, b);
  o.w(0, 0x18);
  o.w(0x0a, 0x14);
  releaseRope(m, hw, regs, ix);
}

/** $A316: the player hanging on the rope (sprites 1-8). */
export function playerOnRope(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  saveOldState(m, ix);
  if (o.r(OBJ.FLAGS) & 0x48) return ropeFall(m, hw, regs, ix);
  const e0 = cellOf(m, ix).e;
  const led = collideLedges(m, ix, e0);
  if (led.done) return;
  let hit = (led.c & 4) !== 0;
  if (!hit) hit = (collideSurfaces(m, ix, regs).c & 4) !== 0;
  if (hit) return ropeKnocked(m, hw, regs, ix, 0x10);
  const thrown = collideThrown(m, ix);
  if (thrown.c & 4) return ropeKnocked(m, hw, regs, ix, thrown.b);
  const room = [o.r(2), o.r(4)];
  ropePhysics(m, hw, ix);
  if (room[0] === o.r(2) && room[1] === o.r(4)) {
    const a = readControls(m, hw);
    if (!(a & 0x20)) return ropeFall(m, hw, regs, ix);
    if (!(a & 0x10)) fireWeapon(m, ix);
    else m.b[V_FIRE_COUNTER] = 0xff;
  }
  ropeCarry(m, hw, regs, ix);
}

/** $A827 / $A835: the jumping player reaches the rope. `e` is the cell byte, `c` the height value computed by the jump code. */
/** how often a rope was grabbed (test coverage information) */
export const stats = { grabs: 0 };

export function grabRope(m: Memory, hw: Hardware, regs: Regs, ix: number, e: number, c: number): void {
  stats.grabs++;
  const o = new Obj(m, ix);
  const ropeThere = m.b[ROPE_OBJECT] !== 0;
  if (ropeThere) {
    if (m.b[R_PHASE + 1] !== 0) return redrawObject(m, ix);
  } else {
    if (!(e & 1)) return redrawObject(m, ix);
    if (e & 0x10) return redrawObject(m, ix);
    m.b[mapCellAddr(o.r(2), o.r(4)) + 1] = 8;
    m.ww(0xaa97, 0);
    m.ww(R_LEN, 0);
  }
  if (c & 0x80) return redrawObject(m, ix);
  m.b[R_LEN] = (m.b[R_LEN] & 0x80) | c;
  o.w(0, 1);
  m.b[R_VEL] = (o.r(6) << 3) & 0xff;
  m.b[ROPE_OBJECT] = 0;
  let hl = mapCellAddr(o.r(2), o.r(4));
  while (!(m.b[hl] & 0x10)) {
    hl += 0x20;
    m.b[hl + 1] = 0;
  }
  ropePhysics(m, hw, ix);
  ropeCarry(m, hw, regs, ix);
}


