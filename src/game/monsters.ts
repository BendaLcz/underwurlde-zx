import { Memory, pixelAddr } from "./memory.ts";
import { OBJ, eraseObject, recolourObject, redrawObject, saveOldState } from "./sprites.ts";
import {
  type Hardware,
  PLAYER,
  Unported,
  Regs,
  V_CYCLE,
  V_FRAMES,
  cellOf,
  collideLedges,
  collideSurfaces,
  rbx,
  wbx,
} from "./player.ts";
import { Obj, s8 } from "./player_air.ts";
import { hitSound, killSound, noiseBurst, whistle } from "./sound.ts";
import { printBcd } from "./world.ts";
import { carryMove } from "./grab.ts";

// ---------------------------------------------------------------------------------------------
// Small helpers shared by all object handlers
// ---------------------------------------------------------------------------------------------

/** Z80 DAA after an add (n = false) or subtract (n = true). */
export function daa(a: number, n: boolean, h: boolean, c: boolean): { a: number; c: boolean } {
  let corr = 0;
  let cOut = c;
  if (h || (a & 0x0f) > 9) corr |= 6;
  if (c || a > 0x99) {
    corr |= 0x60;
    cOut = true;
  }
  return { a: (n ? a - corr : a + corr) & 0xff, c: cOut };
}

function add8(a: number, b: number, cin: number): { r: number; h: boolean; c: boolean } {
  const s = a + b + cin;
  return { r: s & 0xff, h: (a & 15) + (b & 15) + cin > 15, c: s > 0xff };
}

/** $A045: add (c-1) + 256*b... to the 6 digit score at $8EF3 (BCD) and print it. */
export function addScore(m: Memory, c: number, b: number): void {
  let t = daa((c - 1) & 0xff, true, (c & 15) === 0, false).a;
  let s = add8(t, m.b[0x8ef5], 0);
  let d = daa(s.r, false, s.h, s.c);
  m.b[0x8ef5] = d.a;
  s = add8(m.b[0x8ef4], b, d.c ? 1 : 0);
  d = daa(s.r, false, s.h, s.c);
  m.b[0x8ef4] = d.a;
  s = add8(m.b[0x8ef3], 0, d.c ? 1 : 0);
  d = daa(s.r, false, s.h, s.c);
  m.b[0x8ef3] = d.a;
  printBcd(m, pixelAddr(0, 0x30), 0x8ef3, 3);
  t = 0;
}

/** $98CC: the map cell of the object's room, OR-ed with the sticky flags in +$0B for the `e` register. */
export function cellWithFlags(m: Memory, ix: number): number {
  return cellOf(m, ix).e | rbx(m, ix, 0x0b);
}

/** $E28D / $E285: contact test against the player. Returns the flag byte c (bit2 = touching). */
export function playerContact(m: Memory, hw: Hardware, ix: number, anyState = false): number {
  let c = 0;
  if (!anyState && m.b[PLAYER] >= 0x1d) return c;
  if (m.b[0x8f29] & 0x40) return c;
  let a = s8((m.b[0x8f1b] - rbx(m, ix, 1)) & 0xff);
  if (a < 0) {
    c |= 0x80;
    a = -a;
  }
  if ((a & 0xff) >= 0x10) return c;
  if (m.b[0x8f1c] !== rbx(m, ix, 2)) return c;
  a = s8((m.b[0x8f1d] - 4 - rbx(m, ix, 3)) & 0xff);
  if (a < 0) {
    a = -a;
    c |= 2;
  }
  if ((a & 0xff) >= 0x0a) return c;
  if (m.b[0x8f1e] !== rbx(m, ix, 4)) return c;
  c |= 4;
  hitSound(hw, rbx(m, ix, 3));
  return c;
}

/** $B6E8: has one of the two thrown objects ($8EFA, $8F0A) hit this object? Marks the hitter. Returns the hitter id or -1 */
export function thrownHit(m: Memory, ix: number): { hit: boolean; e: number } {
  for (const hl of [0x8efa, 0x8f0a]) {
    const id = m.b[hl];
    if (id === 0) continue;
    let a = s8((m.b[hl + 1] - rbx(m, ix, 1) + 4) & 0xff);
    if (a < 0) a = -a;
    if ((a & 0xff) >= 0x10) continue;
    if (m.b[hl + 2] !== rbx(m, ix, 2)) continue;
    a = s8((m.b[hl + 3] - rbx(m, ix, 3) + 4) & 0xff);
    if (a < 0) a = -a;
    if ((a & 0xff) >= 0x10) continue;
    if (m.b[hl + 4] !== rbx(m, ix, 4)) continue;
    m.b[hl + 7] = 1;
    return { hit: true, e: id };
  }
  return { hit: false, e: 0 };
}

/** $DF42: a creature was killed: noise, score, and the death puff animation. */
function killCreature(m: Memory, hw: Hardware, ix: number): void {
  killSound(m, hw);
  addScore(m, rbx(m, ix, 0), 0);
  wbx(m, ix, 0, 0x4c);
  wbx(m, ix, 8, 9);
  redrawObject(m, ix);
}

/** $DEB8: spawn a one-off "bounce" object copy at $8F4A. */
function spawnBounce(m: Memory, hw: Hardware, ix: number): void {
  if (m.b[0x8f4a] !== 0) return;
  for (let i = 0; i < 15; i++) m.b[0x8f4a + i] = m.b[ix + i];
  m.b[0x8f4a] = 0x4a;
  m.b[0x8f52] = 4;
  m.b[0x8f59] = 1;
  whistle(hw);
}

/** $DEDA: a thrown object hit a wall: turn it into the burst sprite. */
function burst(m: Memory, hw: Hardware, ix: number): void {
  wbx(m, ix, 0, 0x48);
  wbx(m, ix, 8, 4);
  noiseBurst(hw);
  redrawObject(m, ix);
}

// ---------------------------------------------------------------------------------------------
// Bouncing / chasing creatures: $B079 (sprites $30-$33, $40-$43) and $B3D8 (sprites $44-$47)
// ---------------------------------------------------------------------------------------------

/** $B41F: advance the animation frame (cycles through 4 frames every 6 ticks). */
export function animate(m: Memory, ix: number): void {
  saveOldState(m, ix);
  let n = rbx(m, ix, 0x0e) + 1;
  if (n >= 6) n = 0;
  wbx(m, ix, 0x0e, n);
  wbx(m, ix, 0, (rbx(m, ix, 0) & 0xfc) | ((n >> 1) & 3));
}

/** Add `d` to a signed velocity; the new value is stored when it is negative or below `limit`. */
function accelerate(o: Obj, n: number, d: number, limit: number): void {
  const a = (o.r(n) + d) & 0xff;
  if (a & 0x80 || a < limit) o.w(n, a);
}

/** $B132: collisions of a flying creature with the player, thrown objects, surfaces and ledges; then movement. */
export function creatureCollide(m: Memory, hw: Hardware, regs: Regs, ix: number, eIn: number): void {
  const o = new Obj(m, ix);
  let e = eIn;
  let c = 0;
  if (!(o.r(OBJ.FLAGS) & 1)) {
    const t = thrownHit(m, ix);
    if (t.hit) return killCreature(m, hw, ix);
    c = playerContact(m, hw, ix);
    if (c & 4) {
      let a = 0;
      let b = 3;
      if (c & 0x80) {
        b = 0xfd;
        a = 0x10;
      }
      m.b[0x8f29] |= a | 8;
      m.b[0x8f20] = b;
    }
  }
  const s = collideSurfaces(m, ix, regs);
  let cc = s.c;
  const led = collideLedges(m, ix, e);
  cc |= led.c;
  // `pop de` restores e: whatever the ledge test changed is dropped
  e = eIn;
  c = cc;
  if (c & 4) {
    if (c & 2) {
      if (!(c & 0x20)) {
        const a = (o.r(9) - 2) & 0xff;
        if (!(a & 0x80)) {
          o.w(9, ~a & 0xff);
          o.w(3, o.r(3) - 2);
        }
      }
      // c & 0x20 falls to the horizontal bounce below
      if (c & 0x20) bounceX(o, c);
    } else {
      if (!(c & 1)) {
        const a = (o.r(9) + 2) & 0xff;
        if (a & 0x80) o.w(9, ~a & 0xff);
      }
      bounceX(o, c);
    }
  }
  return move(m, ix, e);
}

/** $B19E: reverse horizontal speed after hitting the side of a surface. */
function bounceX(o: Obj, c: number): void {
  let a = o.r(8);
  if (c & 0x80) {
    a = (a + 2) & 0xff;
    if (!(a & 0x80)) return;
    o.w(8, ~a & 0xff);
  } else {
    a = (a - 2) & 0xff;
    if (a & 0x80) return;
    o.w(8, ~a & 0xff);
  }
}

/** $B1B9: move by the 12.4 fixed point velocities, bouncing off the room edges or crossing into the next room. */
function move(m: Memory, ix: number, eIn: number): void {
  const o = new Obj(m, ix);
  let e = eIn;
  o.w(0x0b, o.r(0x0b) & 0xee);
  // horizontal: hl = sign-extended dx * 16 + x (fraction kept in +$0A)
  let hl = (s8(o.r(8)) * 16 + ((o.r(1) << 8) | o.r(0x0a))) & 0xffff;
  o.w(0x0a, hl & 0xff);
  let a = hl >> 8;
  if (!(a & 0x80)) {
    // $B236
    if (a < 0x18) {
      if (e & 0x40) {
        o.w(8, ~o.r(8) & 0xff);
        a = 0x18;
      } else if (a < 8) {
        o.w(2, o.r(2) - 1);
        o.w(1, 0xd0);
        if (!(o.r(OBJ.FLAGS) & 1)) eraseObject(m, ix);
        return;
      } else {
        o.w(0x0b, o.r(0x0b) | 0x11);
        e |= 0x11;
      }
    }
  } else if (a >= 0xd0) {
    if (!(e & 4)) {
      // $B25E
      if (a >= 0xe7) {
        o.w(2, o.r(2) + 1);
        o.w(1, 0x18);
        if (!(o.r(OBJ.FLAGS) & 1)) eraseObject(m, ix);
        return;
      }
      o.w(0x0b, o.r(0x0b) | 0x11);
      e |= 0x11;
    } else {
      o.w(8, ~o.r(8) & 0xff);
      a = 0xcf;
    }
  }
  o.w(1, a);
  o.w(0x0b, o.r(0x0b) & 0xbb);
  // vertical
  hl = ((s8(o.r(9)) * 16) + ((o.r(3) << 8) | o.r(0x0d))) & 0xffff;
  o.w(0x0d, hl & 0xff);
  a = hl >> 8;
  if (!(a & 0x80)) {
    // $B282
    if (a < 0x4c) {
      if (e & 1) {
        o.w(9, ~o.r(9) & 0xff);
        a = 0x4c;
      } else if (a < 0x2a) {
        o.w(4, o.r(4) - 1);
        o.w(3, 0x90);
        if (!(o.r(OBJ.FLAGS) & 1)) eraseObject(m, ix);
        return;
      } else {
        o.w(0x0b, o.r(0x0b) | 0x44);
      }
    }
  } else if (a >= 0x9f) {
    if (!(e & 0x10)) {
      // $B2AA
      if (a >= 0xbf) {
        o.w(4, o.r(4) + 1);
        o.w(3, 0x40);
        if (!(o.r(OBJ.FLAGS) & 1)) eraseObject(m, ix);
        return;
      }
      o.w(0x0b, o.r(0x0b) | 0x44);
    } else {
      o.w(9, ~o.r(9) & 0xff);
      a = 0x9f;
    }
  }
  o.w(3, a);
  redrawObject(m, ix);
}

/** $B2CF / $B358: the creature is in a neighbouring room and drifts on, unseen, until it wanders into the player's room. */
export function drift(m: Memory, ix: number, e: number, horizontal: boolean, carry: boolean): void {
  const o = new Obj(m, ix);
  o.w(OBJ.FLAGS, 1);
  o.w(0x0b, 0);
  if (horizontal) {
    if (carry) {
      // $B31B: player's room is to the left
      if (!(e & 0x40)) {
        const a = (o.r(8) - 2) & 0xff;
        if (!(a & 0x80) || a >= 0xd0) o.w(8, a);
        let x = (s8(o.r(8)) >> 4) + o.r(1);
        x &= 0xff;
        if (x < 0x18) {
          o.w(2, o.r(2) - 1);
          x = 0xdf;
        }
        o.w(1, x);
        return driftY(o);
      }
    } else if (!(e & 4)) {
      const a = (o.r(8) + 2) & 0xff;
      if (a & 0x80 || a < 0x31) o.w(8, a);
      let x = ((s8(o.r(8)) >> 4) + o.r(1)) & 0xff;
      if (x >= 0xd0) {
        o.w(2, o.r(2) + 1);
        x = 8;
      }
      o.w(1, x);
      return driftY(o);
    }
    // $B34B
    if (o.m.b[0x8f1e] === o.r(4)) {
      o.w(0, 0);
      return;
    }
    return drift(m, ix, e, false, o.m.b[0x8f1e] < o.r(4));
  }
  // vertical
  if (carry) {
    // $B3A3: player's room is above
    if (e & 1) {
      o.w(0, 0);
      return;
    }
    const a = (o.r(9) - 2) & 0xff;
    if (!(a & 0x80) || a >= 0xd0) o.w(9, a);
    let y = ((s8(o.r(9)) >> 4) + o.r(3)) & 0xff;
    if (y < 0x40) {
      o.w(4, o.r(4) - 1);
      y = 0xbf;
    }
    o.w(3, y);
  } else {
    if (e & 0x10) {
      o.w(0, 0);
      return;
    }
    const a = (o.r(9) + 2) & 0xff;
    if (a & 0x80 || a < 0x31) o.w(9, a);
    let y = ((s8(o.r(9)) >> 4) + o.r(3)) & 0xff;
    if (y >= 0x9f) {
      o.w(4, o.r(4) + 1);
      y = 0x2c;
    }
    o.w(3, y);
  }
  // $B390
  let x = o.r(1);
  if (x < 0x18) o.w(1, 0x18);
  else if (x >= 0xe0) o.w(1, 0xe0);
}

/** $B307: clamp y of a drifting creature. */
function driftY(o: Obj): void {
  const y = o.r(3);
  if (y < 0x40) {
    o.w(3, 0x40);
    return;
  }
  if (y < 0x80) return;
  o.w(3, y - 2);
}

/** $B3D8: bouncing creatures (sprites $44-$47). */
export function bouncer(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const e = cellWithFlags(m, ix);
  const px = m.b[0x8f1c];
  const o = new Obj(m, ix);
  if (px !== o.r(2)) return drift(m, ix, e, true, px < o.r(2));
  const py = m.b[0x8f1e];
  if (py !== o.r(4)) {
    if (py >= o.r(4)) return drift(m, ix, e, false, false);
    o.w(0, 0);
    return;
  }
  animate(m, ix);
  const vy = (o.r(9) + 1) & 0xff;
  if (vy & 0x80 || vy < 0x21) o.w(9, vy);
  o.w(8, o.r(8) & 0x80 ? 0xd0 : 0x30);
  creatureCollide(m, hw, regs, ix, e);
}

/** $B079: chasing creatures (sprites $30-$33 and $40-$43). */
export function chaser(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const e = cellWithFlags(m, ix);
  const o = new Obj(m, ix);
  const px = m.b[0x8f1c];
  if (px !== o.r(2)) return drift(m, ix, e, true, px < o.r(2));
  const py = m.b[0x8f1e];
  if (py !== o.r(4)) return drift(m, ix, e, false, py < o.r(4));
  saveOldState(m, ix);
  if ((o.r(0) & 0xfc) === 0x30 && !(o.r(OBJ.FLAGS) & 1)) {
    const x = o.r(1);
    const y = o.r(3);
    if (x < 0xd0 && x >= 0x18 && y < 0xa8 && y >= 0x41 && m.b[PLAYER] >= 9) {
      const c = playerContact(m, hw, ix);
      if ((c & 6) === 4) {
        o.w(0, 0x5c);
        m.b[0x8f29] = 0x40;
        const f = m.b[V_FRAMES] | 0x40;
        m.b[V_FRAMES] = f;
        m.b[0x8ef2] = f;
        return carryMove(m, hw, regs, ix, e);
      }
    }
  }
  // $B0E4: animation
  let id = (o.r(0) & 0xfe) + ((m.b[V_CYCLE] >> 1) & 1);
  id = o.r(8) & 0x80 ? id | 2 : id & ~2;
  o.w(0, id);
  // steer towards the player
  const dxNeg = m.b[0x8f1b] < o.r(1);
  const a8 = o.r(8);
  if (dxNeg) {
    const n = (a8 - 2) & 0xff;
    if (!(n & 0x80) || n >= 0xc0) o.w(8, n);
  } else accelerate(o, 8, 2, 0x40);
  const dyNeg = m.b[0x8f1d] < o.r(3);
  if (dyNeg) {
    const n = (o.r(9) - 2) & 0xff;
    if (!(n & 0x80) || n >= 0xc0) o.w(9, n);
  } else accelerate(o, 9, 2, 0x40);
  creatureCollide(m, hw, regs, ix, e);
}

export { killCreature, burst, spawnBounce, recolourObject, Regs, Memory };
