import { Memory } from "./memory.ts";
import { enterRoom } from "./world.ts";
import { grabRope } from "./rope.ts";
import { beginCarried } from "./grab.ts";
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

/** Per-call helpers so the label-per-function structure below reads like the original's jumps. */
export class Obj {
  readonly m: Memory;
  readonly ix: number;
  constructor(m: Memory, ix: number) {
    this.m = m;
    this.ix = ix;
  }
  r(n: number): number {
    return rbx(this.m, this.ix, n);
  }
  w(n: number, v: number): void {
    wbx(this.m, this.ix, n, v);
  }
  redraw(): void {
    redrawObject(this.m, this.ix);
  }
}

export const s8 = (v: number): number => (v << 24) >> 24;

/** $A068/$A0E4: descending sweep played at the top of a jump. */
export function jumpApexSound(hw: Hardware): void {
  for (let d = 0x10; d > 0; d--) {
    let a = ((d << 2) | (d >> 6)) & 0xff;
    a ^= 7;
    a = ((a << 2) | (a >> 6)) & 0xff;
    hw.tone(a, 1);
  }
}

/** $EBC0: keep the player inside the walls while he is carried sideways. */
function clampX(o: Obj): number {
  o.w(0, 0x18);
  const e = cellOf(o.m, o.ix).e;
  const x = o.r(1);
  if (e & 4) {
    if (x >= 0xc0) o.w(1, 0xc0);
  } else if (x >= 0xe8) o.w(1, 0xe8);
  return x; // the original leaves the old x in A
}

/** $A406: stunned/hanging state: bounce sideways while falling. */
export function stagger(m: Memory, ix: number): void {
  const o = new Obj(m, ix);
  o.w(0, 0x18);
  o.w(9, 0xc0);
  o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) & ~0x80);
  const dx = o.r(6);
  if (dx !== 0) {
    o.w(6, -dx);
  } else {
    o.w(6, 2);
    if (m.b[V_FRAMES] & 0x80) o.w(6, 0xfe);
  }
  o.redraw();
}

/** $E8A2: knocked up and sideways by a hit; continues as a fall. */
export function hitKnock(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  o.w(0, 0x18 + (m.b[V_FRAMES] & 3));
  o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) & 0xe7);
  o.w(3, o.r(3) - 1);
  o.w(0x0a, 0x14);
  fall(m, hw, regs, ix);
}

/** $E7D0: landing too hard; plays the splat animation. */
export function splat(m: Memory, ix: number): void {
  const o = new Obj(m, ix);
  o.w(0, 0x3e + ((o.r(0) >> 2) & 1));
  o.w(0x0a, 0x20);
  o.redraw();
}

/** $A925: falling / drifting through the air (sprites 24-27). */
export function fallHandler(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  saveOldState(m, ix);
  fall(m, hw, regs, ix);
}

/** $A928: the fall without remembering the old state again (also entered from other handlers). */
export function fall(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  if (o.r(OBJ.FLAGS) & 0x40) return beginCarried(m, hw, regs, ix);
  if (o.r(OBJ.FLAGS) & 0x80) return stagger(m, ix);
  const cell = cellOf(m, ix).e;
  if (o.r(0x0a) !== 0) o.w(0x0a, o.r(0x0a) - 1);
  m.b[V_CELL_BYTE] = cell;
  const led = collideLedges(m, ix, cell);
  if (led.done) return;
  let e = led.e;
  let c = led.c;
  let b = led.b;
  if (c & 4) {
    if ((c & 3) === 2) o.w(9, 0); // standing on a ledge: stop falling, then treat like a floor hit ($A97A)
    return fallSurface(o, hw, regs, c, b, e);
  }
  const s = collideSurfaces(m, ix, regs);
  c = s.c;
  b = s.b;
  if (!(c & 4)) return fallMove(o, hw, regs, e);
  return fallSurface(o, hw, regs, c, b, e);
}

/** $A956: touching a surface while falling. */
function fallSurface(o: Obj, hw: Hardware, regs: Regs, c: number, b: number, e: number): void {
  const side = (): void => {
    // $A95E/$A987: bounce away from the surface
    const nb = c & 0x80 ? 0x02 : 0xfe;
    const turned = ((nb ^ o.r(6)) & 0x80) !== 0;
    o.w(6, nb);
    if (turned) hw.tone(0x40, 0x40);
    fallMove(o, hw, regs, e);
  };
  const top = (): void => {
    // $A96A
    if (c & 2) {
      o.w(3, -(b - 1) + 0xa0);
      return land(o, hw);
    }
    side();
  };
  if (!(c & 1)) return top();
  if (c & 2) return fallMove(o, hw, regs, e);
  side();
}

/** $A8A0: touching the ground: hard landings splat, otherwise stand up facing the way he was going. */
export function land(o: Obj, hw: Hardware): void {
  const m = o.m;
  if (m.b[0x8eee] === 0) {
    const vy = o.r(9);
    if (!(vy & 0x80) && vy >= 0x74) return splat(o.m, o.ix);
  }
  hw.tone(0x40, 0x40);
  o.w(0, 9 + ((((o.r(0) - 1) << 2) & 4)));
  o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) & ~0x80);
  o.redraw();
}

/** $A995: free movement while falling: sideways drift then gravity. */
function fallMove(o: Obj, hw: Hardware, regs: Regs, eIn: number): void {
  const m = o.m;
  let e = eIn | o.r(0x0b);
  o.w(0x0b, 0);
  o.w(0, 0x18 + ((m.b[V_CYCLE] >> 1) & 3));
  const dx = o.r(6);
  let x = o.r(1);
  if (dx !== 0 || x & 0x80) {
    x = (x + dx) & 0xff;
    o.w(1, x);
    if (x & 0x80) {
      // $A8EF: right half of the screen
      if (x >= 0xcf) {
        if (!(e & 4)) {
          o.w(0x0b, o.r(0x0b) | 0x11);
          e |= 0x10;
          if (x >= 0xe8) {
            o.w(2, o.r(2) + 1);
            o.w(1, 8);
            enterRoom(o.m, o.ix);
          }
        } else {
          o.w(6, -o.r(6));
          o.w(1, 0xcf);
        }
      }
      return fallVertical(o, hw, regs, e);
    }
  }
  // $A9C1
  if (x < 0x18) {
    if (e & 0x40) {
      o.w(6, -o.r(6));
      o.w(1, 0x18);
    } else {
      o.w(0x0b, o.r(0x0b) | 0x11);
      e |= 0x10;
      if (x < 0x08) {
        o.w(2, o.r(2) - 1);
        o.w(1, 0xe7);
        enterRoom(o.m, o.ix);
      }
    }
  }
  return fallVertical(o, hw, regs, e);
}

/** $A9F5: gravity. */
function fallVertical(o: Obj, hw: Hardware, regs: Regs, e: number): void {
  let vy = o.r(9);
  if (vy & 0x80 || vy < 0x76) {
    o.w(9, vy + 2);
  }
  vy = s8(vy) >> 4;
  const y = (o.r(3) + vy) & 0xff;
  o.w(3, y);
  if (y < 0x9f) return jumpCeiling(o, hw, regs, e, y);
  o.w(0x0b, o.r(0x0b) | 0x44);
  if (e & 0x10) {
    o.w(3, 0x9f);
    return land(o, hw);
  }
  if (y < 0xbc) return o.redraw();
  o.w(4, o.r(4) + 1);
  o.w(3, 0x2c);
  enterRoom(o.m, o.ix);
}

/** Rising part of a jump, sprites 17-20 (handler $A5F1). */
export function jumpRise(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  saveOldState(m, ix);
  if (o.r(OBJ.FLAGS) & 0x40) return beginCarried(m, hw, regs, ix);
  if (o.r(OBJ.FLAGS) & 0x80) return stagger(m, ix);
  let e = cellOf(m, ix).e;
  const led = collideLedges(m, ix, e);
  if (led.done) return;
  e = led.e;
  o.w(0x0a, o.r(0x0a) - 1);
  if (o.r(0x0a) === 0) {
    // $A645: top of the jump
    o.w(0, 0x15 + (((o.r(0) - 1) >> 1) & 1));
    e = cellOf(m, ix).e | o.r(0x0b);
    const y = (o.r(3) - 4) & 0xff;
    if (y < 0x49) {
      o.w(0x0b, 0x44);
      if (e & 1) return fall(m, hw, regs, ix);
    }
    o.w(3, y);
    o.w(0x0a, 0x0c);
    jumpApexSound(hw);
    return o.redraw();
  }
  if (o.r(0x0a) === 3) o.w(0, o.r(0) + 1);
  const input = readControls(m, hw);
  if (!(input & 1)) {
    o.w(6, 2);
    o.w(0, ((o.r(0) - 1) | 2) + 1);
  } else if (!(input & 2)) {
    o.w(6, 0xfe);
    o.w(0, ((o.r(0) - 1) & ~2) + 1);
  }
  o.redraw();
}

/** Descending part of a jump (sprites 21-22, handler $A6A6): steerable until the player lands. */
export function jumpArc(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  saveOldState(m, ix);
  const hit = collideThrown(m, ix);
  if (hit.c & 4) {
    o.w(9, hit.b);
    o.w(0, 0x18);
    return o.redraw();
  }
  if (o.r(OBJ.FLAGS) & 0x40) return beginCarried(m, hw, regs, ix);
  if (o.r(OBJ.FLAGS) & 0x80) return stagger(m, ix);
  if (o.r(OBJ.FLAGS) & 0x08) return hitKnock(m, hw, regs, ix);
  const input = readControls(m, hw);
  if (o.r(6) === 0) {
    if (!(input & 1)) o.w(0, 0x16);
    if (!(input & 2)) o.w(0, 0x15);
  }
  if (input & 0x10) m.b[V_FIRE_COUNTER] = 0xff;
  else fireWeapon(m, ix);
  let e = cellOf(m, ix).e;
  m.b[V_CELL_BYTE] = e;
  const led = collideLedges(m, ix, e);
  if (led.done) return;
  e = led.e;
  let c = led.c;
  let b = led.b;
  if (!(c & 4)) {
    const s = collideSurfaces(m, ix, regs);
    c = s.c;
    b = s.b;
  }
  if (c & 4) {
    const bounce = (): void => {
      clampX(o);
      o.w(6, c & 0x80 ? 0x02 : 0xfe);
      hw.tone(0x40, 0x40);
      fall(m, hw, regs, ix);
    };
    if (!(c & 1)) {
      if (!(c & 2)) return bounce();
      o.w(3, -b + 0xa1);
      return land(o, hw);
    }
    if (!(c & 2)) return bounce();
  }
  // $A733
  e |= o.r(0x0b);
  o.w(0x0b, 0);
  const x = (o.r(1) + o.r(6)) & 0xff;
  o.w(1, x);
  const gravity = (): void => {
    // $A77E
    let vy = o.r(9);
    if (!(vy & 0x80) && vy >= 0x4c) {
      vy = clampX(o); // quirk: the sprite's drop is then taken from x, not from the speed
    } else {
      o.w(9, vy + 2);
    }
    vy = s8(vy) >> 4;
    const y = (o.r(3) + vy) & 0xff;
    if (y >= 0x9f) {
      o.w(0x0b, o.r(0x0b) | 0x44);
      if (!(e & 0x10)) {
        if (y < 0xbc) return jumpCeiling(o, hw, regs, e, y);
        o.w(4, o.r(4) + 1);
        o.w(3, 0x2a);
        enterRoom(m, ix);
      }
      o.w(3, 0x9f);
      return land(o, hw);
    }
    jumpCeiling(o, hw, regs, e, y);
  };
  if (x & 0x80) {
    // $A678
    if (x < 0xd8) return gravity();
    if (e & 4) {
      o.w(1, 0xd0);
      o.w(6, -o.r(6));
      return fall(m, hw, regs, ix);
    }
    o.w(0x0b, o.r(0x0b) | 0x11);
    e |= 0x10;
    if (x < 0xf0) return gravity();
    o.w(2, o.r(2) + 1);
    o.w(1, 8);
    enterRoom(m, ix);
  }
  if (x >= 0x18) return gravity();
  if (e & 0x40) {
    o.w(1, 0x18);
    o.w(6, -o.r(6));
    return fall(m, hw, regs, ix);
  }
  o.w(0x0b, o.r(0x0b) | 0x11);
  e |= 0x10;
  if (x >= 0x08) return gravity();
  o.w(2, o.r(2) - 1);
  o.w(1, 0xf0);
  enterRoom(m, ix);
}

/** $A7B5: hitting the ceiling / top of the room while rising or at the apex. */
function jumpCeiling(o: Obj, hw: Hardware, regs: Regs, e: number, y: number): void {
  void regs;
  let a = y;
  if (a < 0x48) {
    if (e & 1) {
      clampX(o);
      const vy = o.r(9);
      if (vy & 0x80) o.w(9, -vy);
      a = 0x48;
    } else {
      o.w(0x0b, o.r(0x0b) | 0x44);
      if (a < 0x28) {
        o.w(4, o.r(4) - 1);
        o.w(3, 0xba);
        enterRoom(o.m, o.ix);
      }
    }
  }
  o.w(3, a);
  let c = a - 0x37;
  if (c < 0) c = 2;
  if (o.r(0x0a) !== 0) {
    o.w(0x0a, o.r(0x0a) - 1);
    return o.redraw();
  }
  // $A7FF: possibly grab a rope
  if (o.r(4) < 0x10) return o.redraw();
  if ((o.m.b[0xaaa5] & 0x7f) < c) return o.redraw();
  o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) & 0xa7);
  let d = (o.r(1) - 0x78) & 0xff;
  if (d & 0x80) d = -d & 0xff;
  if (d >= 0x10) return o.redraw();
  return grabRope(o.m, hw, regs, o.ix, e, c);
}
