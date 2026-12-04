import { Memory } from "./memory.ts";
import { OBJ, redrawObject, saveOldState } from "./sprites.ts";
import { mapCellAddr } from "./room.ts";
import { hitKnock, splat, stagger } from "./player_air.ts";
import { enterRoom } from "./world.ts";
import { beginCarried } from "./grab.ts";

/** Thrown when a code path that has not been ported yet is reached (the differential tests skip those samples). */
export class Unported extends Error {
  constructor(what: string) {
    super(`unported: ${what}`);
  }
}

/** Everything the original reads from or writes to the machine besides RAM. */
export interface Hardware {
  /** Port $xxFE read with the half-row select byte `sel` (bit clear = row selected); bit clear = key pressed. */
  keyboard(sel: number): number;
  /** Kempston joystick port ($1F), active high. */
  kempston(): number;
  /** Beeper pulse train ($A06A): `cycles` periods, each `loops` DJNZ loops high then low. */
  tone(loops: number, cycles: number): void;
}

// Variables ($8ED5...).
export const V_CONTROL_METHOD = 0x8ed5; // 0 keyboard, 1 Kempston, 2 cursor, 3 Interface II
export const V_CYCLE = 0x8ed6; // counts main loop cycles
export const V_FRAMES = 0x5c78; // ROM FRAMES system variable
export const V_STEP_COUNTER = 0x8ef6; // counts footsteps
export const V_FIRE_COUNTER = 0xaaab;
export const V_CELL_BYTE = 0xaaac; // map cell byte of the player's room, stored by some handlers
export const V_MOVE_A = 0xaa95; // set by other handlers (x offset sources)
export const V_MOVE_B = 0xaa97;

export const PLAYER = 0x8f1a;

export const rbx = (m: Memory, ix: number, n: number): number => m.b[(ix + n) & 0xffff];
export const wbx = (m: Memory, ix: number, n: number, v: number): void => {
  m.b[(ix + n) & 0xffff] = v & 0xff;
};

/** $98CC: the map cell word of the room an object is in (e = wall/floor flags, d = runtime flags). */
export function cellOf(m: Memory, ix: number): { e: number; d: number } {
  const a = mapCellAddr(rbx(m, ix, OBJ.ROOM_X), rbx(m, ix, OBJ.ROOM_Y));
  return { e: m.b[a], d: m.b[a + 1] };
}

/** Machine state that the original keeps in registers between routines. */
export class Regs {
  /** the alternate accumulator $A' (only the value the collision routines leave behind matters) */
  ap = 0;
}

/** $AE17: read the control method selected in $8ED5; returns the input byte (bit clear = pressed). */
export function readControls(m: Memory, hw: Hardware): number {
  const method = m.b[V_CONTROL_METHOD] & 3;
  let b: number;
  if (method === 0) {
    const c = hw.keyboard(0xfb);
    b = ((c >> 1) & 1) | ((c << 1) & 2) | (c & 0x1c);
  } else if (method === 2) {
    // $EE00: cursor keys on rows $EF and $F7
    const c = hw.keyboard(0xef);
    let e = c & 8;
    e |= (((c >> 2) | (c << 6)) & 0xff) & 0x45;
    e = (e | ((((e >> 2) | (e << 6)) & 0xff) & 0x10)) & 0x1f;
    const r = hw.keyboard(0xf7);
    b = (((r >> 3) & 0x02) | e) & 0xff;
  } else if (method === 3) {
    // $EE29: Interface II (6,7,8,9,0 on row $EF); the original chains RRA/RLA through the carry into RL B
    let acc = hw.keyboard(0xef);
    b = 0;
    let carry = 0;
    const rra = (): void => {
      const c = acc & 1;
      acc = (carry << 7) | (acc >> 1);
      carry = c;
    };
    const rla = (): void => {
      const c = acc >> 7;
      acc = ((acc << 1) | carry) & 0xff;
      carry = c;
    };
    const rlb = (): void => {
      const c = b >> 7;
      b = ((b << 1) | carry) & 0xff;
      carry = c;
    };
    rra(); rlb();
    rra(); rlb();
    rra(); rlb();
    rra(); rra(); rlb();
    rla(); rlb();
  } else {
    b = ~hw.kempston() & 0xff;
  }
  // $AE2C: bit 5 is set when no key of the bottom-left row (Caps Shift..V) is down
  const row = ~hw.keyboard(0xfe) & 0x1f;
  b = row === 0 ? b | 0x20 : b & ~0x20;
  return b;
}

/** $E833: collision with the object at $8F3A (the weapon/thrown item); returns the flag byte c and b. */
export function collideThrown(m: Memory, ix: number): { c: number; b: number } {
  let c = 0x80;
  let b = 0;
  if (m.b[0x8f3a] === 0) return { c, b };
  if (m.b[0x8eee] !== 0) return { c, b };
  if (m.b[0x8f3c] !== rbx(m, ix, 2)) return { c, b };
  if (m.b[0x8f3e] !== rbx(m, ix, 4)) return { c, b };
  let a = (m.b[0x8f3b] - rbx(m, ix, 1)) | 0;
  if (a < 0) {
    a = -a & 0xff;
    c &= ~0x80;
  }
  a &= 0xff;
  if (a >= 0x10) return { c, b };
  if (a >= 0x0a) c |= 1;
  a = (m.b[0x8f3d] - rbx(m, ix, 3)) | 0;
  if (a < 0) {
    a = -a & 0xff;
    c |= 2;
  }
  a &= 0xff;
  if (a >= 0x14) return { c, b };
  c |= 4;
  b = m.b[0x8f43];
  return { c, b };
}

/** $B46A: collision of the object `ix` with the surface/ledge object `iy`; returns flags c and the A' value. */
function collideSurface(m: Memory, ix: number, iy: number): { c: number; v: number | null; stop?: boolean } {
  let c = 0;
  const type = rbx(m, iy, 0);
  if (type === 0) return { c, v: null };
  if (rbx(m, iy, 0x0f) & 1) return { c, v: null };
  if (type === 0x88) {
    // $ED8A: the solid guardian floor is a ramp; the original leaves B = 1 so the surface loop ends here
    const y = rbx(m, ix, 3);
    if (y >= 0x90) return { c: 0, v: null, stop: true };
    const d = ((((-y & 0xff) - 0x66) & 0xff) >> 2) + 8;
    let a = (0x80 - rbx(m, ix, 1)) & 0xff;
    let c2 = 0;
    if (a & 0x80) {
      a = -a & 0xff;
      c2 |= 0x80;
    }
    if (a >= d) return { c: 0, v: null, stop: true };
    return { c: c2 | 5, v: null, stop: true };
  }
  let a = (rbx(m, iy, 1) + rbx(m, iy, 0x0e)) & 0xff;
  a = (a - rbx(m, ix, 1)) & 0xff;
  if (a & 0x80) {
    a = -a & 0xff;
    c |= 0x80;
  }
  if (a >= rbx(m, iy, 0x0a)) return { c: 0, v: null };
  if (a >= rbx(m, iy, 0x0b)) c |= 1;
  a = (rbx(m, iy, 3) - rbx(m, ix, 3)) & 0xff;
  if (a & 0x80) return { c: 0, v: null };
  const v = (-((rbx(m, iy, 3) - rbx(m, iy, 0x0c) - 0xa0) & 0xff)) & 0xff;
  if (a >= rbx(m, iy, 0x0c)) return { c: 0, v: null };
  c |= 4;
  if (a < rbx(m, iy, 0x0d)) return { c, v };
  c |= 2;
  if ((rbx(m, ix, 0) & 0xfc) === 0x68) return { c, v };
  if (c & 1) return { c, v };
  wbx(m, ix, 0x0b, rbx(m, ix, 0x0b) | 0x10);
  return { c, v };
}

/** $B43E: test `ix` against the four (or two) surface objects of the current area. */
export function collideSurfaces(m: Memory, ix: number, regs: Regs): { c: number; b: number } {
  let iy: number;
  let n: number;
  if (rbx(m, ix, 4) < 0x10) {
    iy = 0x8f7a;
    n = 4;
  } else {
    iy = 0x8f9a;
    n = 2;
  }
  let c = 0;
  for (let i = 0; i < n; i++) {
    const r = collideSurface(m, ix, iy);
    c = r.c;
    if (r.v !== null) regs.ap = r.v;
    if (c & 4 || r.stop) break;
    iy += 0x10;
  }
  return { c, b: regs.ap };
}

/** Result of $E1B4. `done` means the original abandoned the calling handler (it had already redrawn). */
export interface LedgeResult {
  c: number;
  e: number;
  /** register b left behind by $E217: distance of the player's feet above the ground line */
  b: number;
  done: boolean;
}

/** $E1B4: landing on / riding the ledge objects ($8F5A..$8F9A, sprite $58-$5B). */
export function collideLedges(m: Memory, ix: number, e: number): LedgeResult {
  let c = 0;
  let b = 0;
  if (rbx(m, ix, 0x0a) & 0x30) return { c, e, b, done: false };
  let hl = 0x8f5a;
  for (let i = 0; i < 4; i++, hl += 0x10) {
    if ((m.b[hl] & 0xfc) !== 0x58) continue;
    c = 0;
    let a = (m.b[hl + 1] - rbx(m, ix, 1)) & 0xff;
    if (a & 0x80) {
      a = -a & 0xff;
      c |= 0x80;
    }
    if (a >= 0x0d) continue;
    if (a >= 0x0a) c |= 0x21;
    if (m.b[hl + 2] !== rbx(m, ix, 2)) continue;
    a = (m.b[hl + 3] - rbx(m, ix, 3)) & 0xff;
    if (a >= 0x0f) continue;
    if (m.b[hl + 4] !== rbx(m, ix, 4)) continue;
    c |= 6;
    if (!(c & 1)) wbx(m, ix, 3, (m.b[hl + 3] - 0x0e) & 0xff);
    b = (-((rbx(m, ix, 3) - 0xa0) & 0xff)) & 0xff;
    if (!(c & 1)) {
      e |= 0x10;
      wbx(m, ix, 0x0b, rbx(m, ix, 0x0b) | 0x10);
    }
    const id = rbx(m, ix, 0);
    if (id >= 0x1c || id < 9) return { c, e, b, done: false };
    const y = rbx(m, ix, 3);
    if (y >= 0x48) return { c, e, b, done: false };
    if (e & 1) return { c, e, b, done: ledgeRelease(m, ix) };
    if (y >= 0x2c) return { c, e, b, done: false };
    // $E241: climb up into the room above, leaving a ledge object behind in the new room
    wbx(m, ix, 4, rbx(m, ix, 4) - 1);
    wbx(m, ix, 3, 0xaf);
    for (let i = 0; i < 15; i++) m.b[0x8f5a + i] = m.b[PLAYER + i];
    m.b[0x8f5d] = 0xb8;
    m.b[0x8f5a] = 0x58;
    m.b[0x8f69] = 1;
    m.b[0x8f5f] = 0x46;
    enterRoom(m, ix);
  }
  return { c: 0, e, b, done: false };
}

/** $E272: the player is knocked off / dropped; ends the calling handler. */
export function ledgeRelease(m: Memory, ix: number): boolean {
  wbx(m, ix, 0, 0x18);
  wbx(m, ix, 0x0a, 0x1a);
  wbx(m, ix, 9, 0x20);
  wbx(m, ix, 0x0b, 0);
  redrawObject(m, ix);
  return true;
}

/** $A087: footstep sound every fourth step. */
export function footstep(m: Memory, hw: Hardware): void {
  const v = (m.b[V_STEP_COUNTER] + 1) & 0xff;
  m.b[V_STEP_COUNTER] = v;
  if (v & 3) return;
  if (v & 4) hw.tone(0x40, 4);
  else hw.tone(0x60, 4);
}

/** $B4D1: fire the carried weapon (spawns a projectile object in one of the two free slots). */
export function fireWeapon(m: Memory, ix: number): void {
  if (m.b[0x8f29] & 1) return;
  let c = -1;
  for (let i = 0; i < 3; i++) {
    if ((m.b[0x8eeb + i] & 0xfc) === 0x68) {
      c = m.b[0x8eeb + i];
      break;
    }
  }
  if (c < 0) return;
  const busy = (m.b[0x8efa] | m.b[0x8f0a]) !== 0;
  const counter = busy ? (m.b[V_FIRE_COUNTER] + 1) & 0xff : 0;
  m.b[V_FIRE_COUNTER] = counter;
  if (counter & 7) return;
  let slot = 0x8efa;
  if (m.b[slot] !== 0) {
    slot = 0x8f0a;
    if (m.b[slot] !== 0) return;
  }
  for (let i = 0; i < 6; i++) m.b[slot + i] = m.b[PLAYER + i];
  let b = ((m.b[V_FRAMES] + m.b[V_CYCLE]) & 0x7f) | 0x40;
  let sprite = m.b[0xb753 + (c & 3)];
  let a = rbx(m, ix, 0);
  a = a >= 0x15 ? a - 2 : a - 1;
  let hl = slot + 1;
  let x = m.b[hl];
  if (a & 4) {
    x = (x + 8) & 0xff;
  } else {
    if (x < 8) {
      m.b[slot] = 0; // $B576: no room to the left, cancel
      return;
    }
    x -= 8;
    b = ~b & 0xff;
    sprite = (sprite + 1) & 0xff;
  }
  m.b[hl] = x;
  m.b[slot] = sprite;
  hl = slot + 3;
  m.b[hl] = (m.b[hl] - 8) & 0xff;
  m.b[slot + 6] = 0;
  m.b[slot + 8] = b;
  m.b[slot + 9] = -(((m.b[V_FRAMES] << 2) | (m.b[V_FRAMES] >> 7)) & 0x7f) & 0xff;
  m.b[slot + 0x0b] = m.b[0x8f25];
  m.b[slot + 0x0f] = 1;
}

/**
 * Behaviour of the player while walking on a floor (sprites 9-16, handler $A433).
 * Only the main paths are ported; anything else throws Unported.
 */
export function playerWalk(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const w = (n: number, v: number): void => wbx(m, ix, n, v);
  const r = (n: number): number => rbx(m, ix, n);
  saveOldState(m, ix);
  if (r(OBJ.FLAGS) & 0x40) return beginCarried(m, hw, regs, ix);
  w(0x0a, 0);
  w(0x0b, 0);
  if (r(3) < 0x48) w(0x0b, 0x44);
  if (r(OBJ.FLAGS) & 0x80) return stagger(m, ix);
  if (r(OBJ.FLAGS) & 0x08) return hitKnock(m, hw, regs, ix);
  let { e } = cellOf(m, ix);
  const led = collideLedges(m, ix, e);
  if (led.done) return;
  e = led.e;
  w(0x0e, led.c);
  let { c, b } = collideThrown(m, ix);
  if (c & 4) {
    if (r(0x0e) & 4) {
      // $E894: hit while already standing on something
      w(0x0a, 0x14);
      w(9, b);
      w(0, 0x18);
      redrawObject(m, ix);
      return;
    }
    // $A3E9
    w(6, c & 0x80 ? 0xfe : 0x02);
    if (!(c & 1)) return splat(m, ix);
    w(0, 0x18);
    w(9, 0xc0);
    redrawObject(m, ix);
    return;
  }
  if (!(r(0x0e) & 4)) {
    const s = collideSurfaces(m, ix, regs);
    c = s.c;
    b = s.b;
    if ((c & 0x7f) === 4) {
      ledgeRelease(m, ix);
      return;
    }
    w(0x0e, c);
  }
  const input = readControls(m, hw);
  if (input & 0x10) m.b[V_FIRE_COUNTER] = 0xff;
  else fireWeapon(m, ix);

  const jump = (): void => {
    // $A59A
    w(0x0a, 8);
    w(0, 0x11 + (((r(0) - 1) & 4) >> 1));
    const dx = r(6);
    if (dx !== 0) w(0, dx & 0x80 ? 0x11 : 0x13);
    redrawObject(m, ix);
  };

  if (!(input & 0x08)) {
    w(9, 0xd0);
    jump();
    return;
  }
  if (!(input & 0x01)) {
    // $A54A: right
    if ((r(0x0e) & 0x86) === 0x04) {
      w(6, 0);
    } else {
      w(6, 2);
      w(8, r(8) + 1);
      w(0, ((r(8) >> 1) & 3) + 0x0d);
      footstep(m, hw);
    }
  } else if (!(input & 0x02)) {
    // $A56E: left
    if ((r(0x0e) & 0x86) === 0x84) {
      w(6, 0);
    } else {
      w(6, 0xfe);
      w(8, r(8) + 1);
      w(0, ((r(8) >> 1) & 3) + 0x09);
      footstep(m, hw);
    }
  } else {
    w(6, 0);
  }

  // $A4B3
  if ((r(0x0e) & 7) === 7) {
    w(9, 0);
    jump();
    return;
  }
  w(1, r(1) + r(6));
  m.b[V_CELL_BYTE] = cellOf(m, ix).e;
  e = cellOf(m, ix).e | r(0x0b);
  const x = r(1);
  if (x >= 0x10 && x < 0xe8 && !(m.b[0x8ef0] & 1) && !(e & 0x10)) {
    // $A5C3: walked off the edge of the floor
    w(9, 0xc0);
    if (x & 0x80) {
      w(6, 0xfe);
      w(0x0a, 8);
      w(0, 0x11);
    } else {
      w(6, 2);
      w(0x0a, 8);
      w(0, 0x13);
    }
    redrawObject(m, ix);
    return;
  }
  // $A4EB
  w(9, 0);
  const facingRight = ((r(0) - 1) & 4) !== 0;
  if (!facingRight) {
    if (x & 0x80 || x >= 0x18) {
      redrawObject(m, ix);
      return;
    }
    if (e & 0x40) {
      w(1, 0x18);
      redrawObject(m, ix);
      return;
    }
    if (x >= 0x08) {
      redrawObject(m, ix);
      return;
    }
    w(1, 0xf0);
    w(2, r(2) - 1);
    enterRoom(m, ix);
  }
  if (!(x & 0x80) || x < 0xd8) {
    redrawObject(m, ix);
    return;
  }
  if (e & 0x04) {
    w(1, 0xd8);
    redrawObject(m, ix);
    return;
  }
  if (x < 0xf1) {
    redrawObject(m, ix);
    return;
  }
  w(1, 0x08);
  w(2, r(2) + 1);
  enterRoom(m, ix);
}
