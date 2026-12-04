import { Memory } from "./memory.ts";
import { OBJ, redrawObject, saveOldState } from "./sprites.ts";
import {
  type Hardware,
  PLAYER,
  Regs,
  V_CYCLE,
  V_FRAMES,
  cellOf,
  collideLedges,
  collideSurfaces,
  fireWeapon,
  readControls,
  rbx,
  wbx,
} from "./player.ts";
import { Obj, s8 } from "./player_air.ts";
import { enterRoom } from "./world.ts";
import { killCreature } from "./monsters.ts";

/** $B73F: pick new random wander limits (the original uses the Z80 refresh register as its random source). */
function newLimits(m: Memory, ix: number): void {
  wbx(m, ix, 0x0c, (m.b[V_FRAMES] & 0x7f) + 0x40);
  wbx(m, ix, 0x0e, ((m.b[V_CYCLE] * 5 + m.b[V_FRAMES] * 3) & 0x1f) + 0x4c);
}

/** $E420: the player's controls nudge the creature that carries him. */
function steer(m: Memory, hw: Hardware, ix: number): void {
  const a = readControls(m, hw);
  if (!(a & 1)) return wbx(m, ix, 1, rbx(m, ix, 1) + 1);
  if (!(a & 2)) return wbx(m, ix, 1, rbx(m, ix, 1) - 1);
  if (!(a & 8)) return wbx(m, ix, 3, rbx(m, ix, 3) - 1);
  if (!(a & 4)) return wbx(m, ix, 3, rbx(m, ix, 3) + 1);
  wbx(m, ix, 1, rbx(m, ix, 1) + 1);
}

/** $E556: the creature lets go of the player. */
function release(m: Memory, hw: Hardware, ix: number): void {
  const o = new Obj(m, ix);
  const a = m.b[0x8f29] | 0x40;
  m.b[0x8f29] = a & 0x7f;
  if (a & 0x80) return killCreature(m, hw, ix);
  o.w(0, 0x30);
  o.w(9, 0xf0);
  redrawObject(m, ix);
}

/** $E51B: the creature may drop the player if it is well inside the room. Returns true if it did. */
function maybeDrop(m: Memory, hw: Hardware, ix: number, e: number): boolean {
  const o = new Obj(m, ix);
  const x = o.r(1);
  if (x < 0x18 || x >= 0xd0) return false;
  const y = o.r(3);
  if (y < 0x48 || y >= 0xa0) return false;
  e |= o.r(0x0b);
  let t = (y + 0x10) & 0xff;
  if (e & 0x10 && t >= 0x9f) t = 0x9f;
  m.b[0x8f23] = t;
  m.b[0x8f22] = x;
  m.b[0x8f25] = 0;
  o.w(0x0c, 0);
  o.w(0x0e, 0);
  release(m, hw, ix);
  return true;
}

/** $E3AF..: free flight of the carrier with the player dangling from it. */
function fly(m: Memory, ix: number, e0: number): void {
  const o = new Obj(m, ix);
  let e = e0;
  o.w(0x0b, o.r(0x0b) & 0xee);
  const dx = s8(o.r(8));
  m.b[0x8f20] = (dx >> 4) & 0xff;
  let hl = (dx * 16 + ((o.r(1) << 8) | o.r(0x0a))) & 0xffff;
  o.w(0x0a, hl & 0xff);
  let a = hl >> 8;
  const enter = (): void => {
    o.w(OBJ.FLAGS, 1);
    redrawObject(m, ix);
    enterRoom(m, ix);
  };
  const toX = (nx: number, side: number): void => {
    o.w(2, side);
    o.w(1, nx);
    m.b[0x8f22] = nx;
    m.b[0x8f1c] = side & 0xff;
    m.b[0x8f25] = 0x11;
    enter();
  };
  if (!(a & 0x80)) {
    if (a < 0x18) {
      if (e & 0x40) {
        o.w(8, ~o.r(8) & 0xff);
        newLimits(m, ix);
        a = 0x18;
      } else if (a < 8) return toX(0xe7, o.r(2) - 1);
      else {
        o.w(0x0b, o.r(0x0b) | 0x11);
        e |= 0x11;
      }
    }
  } else if (a >= 0xd0) {
    if (e & 4) {
      o.w(8, ~o.r(8) & 0xff);
      newLimits(m, ix);
      a = 0xcf;
    } else if (a >= 0xe7) return toX(8, o.r(2) + 1);
    else {
      o.w(0x0b, o.r(0x0b) | 0x11);
      e |= 0x11;
    }
  }
  o.w(1, a);
  o.w(0x0b, o.r(0x0b) & 0xbb);
  hl = (s8(o.r(9)) * 16 + ((o.r(3) << 8) | o.r(0x0d))) & 0xffff;
  o.w(0x0d, hl & 0xff);
  a = hl >> 8;
  const toY = (ny: number, tgt: number, room: number): void => {
    o.w(4, room);
    o.w(3, ny);
    m.b[0x8f23] = tgt;
    m.b[0x8f1e] = room & 0xff;
    enter();
  };
  if (!(a & 0x80)) {
    if (a < 0x4c) {
      if (e & 1) {
        o.w(9, ~o.r(9) & 0xff);
        newLimits(m, ix);
        a = 0x4c;
      } else if (a < 0x28) return toY(0xa8, 0xb8, o.r(4) - 1);
      else o.w(0x0b, o.r(0x0b) | 0x44);
    }
  } else if (a >= 0x9f) {
    if (e & 0x10) {
      o.w(9, ~o.r(9) & 0xff);
      newLimits(m, ix);
      a = 0x9f;
    } else if (a >= 0xaf) return toY(0x28, 0x38, o.r(4) + 1);
    else o.w(0x0b, o.r(0x0b) | 0x44);
  }
  o.w(3, a);
  redrawObject(m, ix);
}

/** $E390 */
function bounceSide(m: Memory, ix: number, c: number): void {
  const o = new Obj(m, ix);
  const a = o.r(8);
  if (c & 0x80) {
    if (!(a & 0x80)) return;
  } else if (a & 0x80) return;
  o.w(8, ~a & 0xff);
  newLimits(m, ix);
}

/** $E2F0: steer, bounce and move the carrier; the player is dragged along through $8F22/$8F23. */
export function carryMove(m: Memory, _hw: Hardware, regs: Regs, ix: number, e: number): void {
  const o = new Obj(m, ix);
  m.b[0x8ef1] = 1;
  let t = (o.r(3) + 0x10) & 0xff;
  if (t >= 0x9f && e & 0x10) t = 0x9f;
  m.b[0x8f23] = t;
  m.b[0x8f22] = o.r(1);
  let id = (o.r(0) & 0xfe) + ((m.b[V_CYCLE] >> 1) & 1);
  id = o.r(8) & 0x80 ? id | 2 : id & ~2;
  o.w(0, id);
  let a: number;
  if (o.r(1) >= o.r(0x0c)) {
    a = (o.r(8) - 1) & 0xff;
    if (!(a & 0x80) || a >= 0xd0) o.w(8, a);
  } else {
    a = (o.r(8) + 1) & 0xff;
    if (a & 0x80 || a < 0x38) o.w(8, a);
  }
  if (o.r(3) >= o.r(0x0e)) {
    a = (o.r(9) - 1) & 0xff;
    if (!(a & 0x80) || a >= 0xc7) o.w(9, a);
  } else {
    a = (o.r(9) + 1) & 0xff;
    if (a & 0x80 || a < 0x38) o.w(9, a);
  }
  const s = collideSurfaces(m, ix, regs);
  const led = collideLedges(m, ix, e);
  const c = s.c | led.c;
  if (c & 4) {
    if (c & 2) {
      if (!(c & 0x20)) {
        a = o.r(9);
        if (!(a & 0x80)) {
          o.w(9, ~a & 0xff);
          newLimits(m, ix);
        }
      } else bounceSide(m, ix, c);
    } else {
      if (!(c & 1)) {
        a = o.r(9);
        if (a & 0x80) o.w(9, ~a & 0xff);
      }
      bounceSide(m, ix, c);
    }
  }
  fly(m, ix, e);
}

/** $E2CB: the creature that carries the player (sprites $5C-$5F). */
export function carrier(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  saveOldState(m, ix);
  if (m.b[PLAYER] < 0x1c) return release(m, hw, ix);
  steer(m, hw, ix);
  const e = cellOf(m, ix).e;
  if (m.b[V_FRAMES] === 0 && maybeDrop(m, hw, ix, e)) return;
  const shake = (m.b[0x8f29] & 0x20) !== 0;
  m.b[0x8f29] &= ~0x20;
  if (shake && maybeDrop(m, hw, ix, e)) return;
  carryMove(m, hw, regs, ix, e);
}

/** $B72C: the player is taken (sprites $60-$63 from now on). */
export function beginCarried(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  wbx(m, ix, OBJ.FLAGS, rbx(m, ix, OBJ.FLAGS) & ~0x60);
  wbx(m, ix, 0x0b, 0);
  wbx(m, ix, 0, 0x60);
  carried(m, hw, regs, ix);
}

/** $E570: the player dangling from the carrier (sprites $60-$63). */
export function carriedPlayer(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  saveOldState(m, ix);
  if (o.r(OBJ.FLAGS) & 0x80) {
    o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) | 0x20);
    o.w(0x0a, 0x0f);
  }
  carried(m, hw, regs, ix);
}

/** $E582 */
function carried(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  let c = ((o.r(8) - o.r(1)) & 0x80) >> 6;
  c += (m.b[V_CYCLE] >> 1) & 1;
  o.w(0, (o.r(0) & 0xfc) + c);
  o.w(3, o.r(9));
  o.w(1, o.r(8));
  if (m.b[0x8ef2] === 0) return drop(m, ix);
  const s = collideSurfaces(m, ix, regs);
  if (s.c & 4) {
    if (s.c & 2 || !(s.c & 1)) {
      o.w(3, (0xa0 - ((s.b - 1) & 0xff)) & 0xff);
      return redrawObject(m, ix);
    }
    o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) | 0x20);
  }
  const e = cellOf(m, ix).e;
  const x = o.r(1);
  let edge = false;
  if (x >= 0xcf) {
    if (e & 4) o.w(1, 0xcf);
    edge = true;
  } else if (x < 0x18) {
    if (e & 0x40) o.w(1, 0x18);
    edge = true;
  }
  if (edge && !(e & 0x10) && o.r(3) >= 0x9f) o.w(3, 0x9f);
  if (o.r(OBJ.FLAGS) & 0x40) return drop(m, ix);
  const a = readControls(m, hw);
  if (a & 0x10) return redrawObject(m, ix);
  fireWeapon(m, ix);
  redrawObject(m, ix);
}

/** $E606: the player is free again. */
function drop(m: Memory, ix: number): void {
  const o = new Obj(m, ix);
  o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) & ~0x40);
  o.w(0, 0x18);
  o.w(9, 0x10);
  redrawObject(m, ix);
}
