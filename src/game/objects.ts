import { assist } from "./assist.ts";
import { Memory, attrAddr } from "./memory.ts";
import { OBJ, eraseObject, noteNewSprite, recolourObject, redrawObject, saveOldState, xorSprite } from "./sprites.ts";
import { type Hardware, PLAYER, Regs, V_CYCLE, V_FRAMES, cellOf, collideSurfaces, rbx, wbx } from "./player.ts";
import { Obj, jumpApexSound, s8 } from "./player_air.ts";
import { V_GEMS, V_LIVES, printGems, printLivesNumber } from "./hud.ts";
import { addScore, daa, killCreature, playerContact, spawnBounce, burst } from "./monsters.ts";
import { enterRoom, roomStateAddr } from "./world.ts";
import { hitSound } from "./sound.ts";

/** Thrown when the last life is lost ($E821 jumps to the game over screen at $95DE). */
export class GameOver extends Error {
  constructor() {
    super("game over");
  }
}

/** $B6D3: remove the object and erase its image. */
function die(m: Memory, ix: number): void {
  wbx(m, ix, 0, 0);
  wbx(m, ix, 7, 0);
  if (rbx(m, ix, OBJ.FLAGS) & 1) return;
  eraseObject(m, ix);
}

/** $B6E3 / $E7A8: remove the object without touching the screen. */
const vanish = (m: Memory, ix: number): void => wbx(m, ix, 0, 0);

const inPlayerRoom = (m: Memory, ix: number): boolean =>
  m.b[0x8f1c] === rbx(m, ix, 2) && m.b[0x8f1e] === rbx(m, ix, 4);

// ---------------------------------------------------------------------------------------------
// Scenery and simple animations
// ---------------------------------------------------------------------------------------------

/** $DEE8: a short animation (2 frames) that vanishes when over (sprites $48-$4B). */
export function animTwo(m: Memory, _hw: Hardware, _regs: Regs, ix: number): void {
  saveOldState(m, ix);
  if (!inPlayerRoom(m, ix)) return vanish(m, ix);
  const n = (rbx(m, ix, 8) - 1) & 0xff;
  wbx(m, ix, 8, n);
  if (n === 0) return die(m, ix);
  wbx(m, ix, 0, (rbx(m, ix, 0) & 0xfe) + (n & 1));
  redrawObject(m, ix);
}

/** $DF15: as above with four frames (sprites $4C-$4F). */
export function animFour(m: Memory, _hw: Hardware, _regs: Regs, ix: number): void {
  saveOldState(m, ix);
  if (!inPlayerRoom(m, ix)) return vanish(m, ix);
  const n = (rbx(m, ix, 8) - 1) & 0xff;
  wbx(m, ix, 8, n);
  if (n === 0) return die(m, ix);
  wbx(m, ix, 0, (rbx(m, ix, 0) & 0xfc) + (n & 3));
  redrawObject(m, ix);
}

/** $E18C: popping bubble (sprites $72, $73). */
export function bubblePop(m: Memory, _hw: Hardware, _regs: Regs, ix: number): void {
  saveOldState(m, ix);
  if (!inPlayerRoom(m, ix)) return vanish(m, ix);
  const n = (rbx(m, ix, 8) - 1) & 0xff;
  wbx(m, ix, 8, n);
  if (n === 0) return die(m, ix);
  wbx(m, ix, 0, 0x72 + (n & 1));
  redrawObject(m, ix);
}

/** $E0E8: a bubble in another room keeps rising unseen. */
function bubbleAway(m: Memory, ix: number): void {
  const o = new Obj(m, ix);
  const n = (o.r(0x0a) - 1) & 0xff;
  o.w(0x0a, n);
  if (n === 0) return vanish(m, ix);
  o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) | 1);
  const y = (o.r(3) - 2) & 0xff;
  o.w(3, y);
  if (o.r(0x0b) & 1) {
    if (y < 0x42) vanish(m, ix);
    return;
  }
  if (y >= 0x22) return;
  o.w(3, 0xbf);
  o.w(4, o.r(4) - 1);
  o.w(0x0b, cellOf(m, ix).e);
}

/** $E117: rising bubble (sprites $58-$5B). */
export function bubble(m: Memory, _hw: Hardware, _regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  saveOldState(m, ix);
  if (!inPlayerRoom(m, ix)) return bubbleAway(m, ix);
  o.w(3, o.r(3) - 2);
  o.w(0x0a, 0x50);
  const e = cellOf(m, ix).e;
  o.w(0x0b, e);
  const y = o.r(3);
  const wobble = (): void => {
    o.w(6, o.r(6) + 1);
    o.w(0, 0x58 + (o.r(6) & 3));
    redrawObject(m, ix);
  };
  if (!(e & 1)) {
    if (y >= 0x22) return wobble();
    o.w(4, o.r(4) - 1);
    if (o.r(OBJ.FLAGS) & 1) return;
    return eraseObject(m, ix);
  }
  if (y < 0x42) {
    if (o.r(OBJ.FLAGS) & 1) return vanish(m, ix);
    o.w(0, 0x72);
    o.w(8, 3);
    return redrawObject(m, ix);
  }
  if (y >= 0xaf && e & 0x10 && o.r(OBJ.FLAGS) & 1) return vanish(m, ix);
  wobble();
}

/** $E0A9: a bubble rises from an object ($8F5A.. slots, sprite $58). */
function spawnBubbleFrom(m: Memory, ix: number): void {
  let slot = 0x8f5a;
  let i = 0;
  for (; i < 4; i++, slot += 0x10) if (m.b[slot] === 0) break;
  if (i === 4) return;
  if (((m.b[V_FRAMES] + (ix & 0xff)) & 0x3f) !== 0) return;
  for (let k = 0; k < 15; k++) m.b[slot + k] = m.b[ix + k];
  m.b[slot] = 0x58;
  m.b[slot + 1] = (m.b[ix + 1] + 0x0c) & 0xff;
  m.b[slot + 2] = m.b[0x8f1c];
  m.b[slot + 4] = m.b[0x8f1e];
  m.b[slot + 0x0f] = 1;
}

/** $E05F: bubbles from the player while swimming. */
export function spawnBubbleFromPlayer(m: Memory): void {
  if (m.b[PLAYER] >= 0x3c) return;
  if (m.b[0x8f1e] < 0x10) return;
  let slot = 0x8f5a;
  let i = 0;
  for (; i < 4; i++, slot += 0x10) if (m.b[slot] === 0) break;
  if (i === 4) return;
  if (((m.b[V_FRAMES] + (PLAYER & 0xff)) & 0x3f) !== 0) return;
  for (let k = 0; k < 15; k++) m.b[slot + k] = m.b[PLAYER + k];
  m.b[slot] = 0x58;
  m.b[slot + 1] = ((m.b[V_CYCLE] & 0x80) + 0x40) & 0xff;
  m.b[slot + 3] = 0xbf;
  m.b[slot + 5] = 0x46;
  m.b[slot + 0x0f] = 1;
}

/** $AF3F: static decoration (sprite $54 also emits bubbles). */
export function decoration(m: Memory, _hw: Hardware, _regs: Regs, ix: number): void {
  if (rbx(m, ix, OBJ.FLAGS) & 1) return redrawObject(m, ix);
  if (rbx(m, ix, 0) === 0x54) spawnBubbleFrom(m, ix);
  recolourObject(m, ix);
}

/** $E675: write an attribute pattern (rows x cols of the current sprite) at the object's position. */
function paintPattern(m: Memory, ix: number, pattern: number): void {
  let hl = attrAddr(rbx(m, ix, 3), rbx(m, ix, 1));
  const cols = m.b[0x8ee6];
  const rows = (m.b[0x8ee7] >> 3) & 0x1f;
  let de = pattern;
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < cols; i++) m.b[(hl + i) & 0xffff] = m.b[de++ & 0xffff];
    hl = (hl - 0x20) & 0xffff;
  }
}

/** $EB18: load the object's parameters (+$0A..+$0E) from the table at $EB7E. */
function loadParams(m: Memory, ix: number): void {
  const src = 0xeb7e + (rbx(m, ix, 0) - 0x74) * 5;
  for (let i = 0; i < 5; i++) m.b[ix + 0x0a + i] = m.b[src + i];
}

/** $EAF9: decoration objects of the surface rooms (sprites $74-$78). */
export function surfaceDecoration(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  if (!inPlayerRoom(m, ix)) return vanish(m, ix);
  if (rbx(m, ix, OBJ.FLAGS) & 1) loadParams(m, ix);
  decoration(m, hw, regs, ix);
}

/** $EB39: attribute-only decoration (sprites $79-$7E). */
export function attrDecoration(m: Memory, _hw: Hardware, _regs: Regs, ix: number): void {
  if (!inPlayerRoom(m, ix)) return vanish(m, ix);
  noteNewSprite(m, rbx(m, ix, 0), rbx(m, ix, 1));
  if (rbx(m, ix, OBJ.FLAGS) & 1) {
    wbx(m, ix, OBJ.FLAGS, rbx(m, ix, OBJ.FLAGS) & ~1);
    loadParams(m, ix);
    // $962A: the sprite itself is drawn once
    drawOnce(m, ix);
  }
  paintPattern(m, ix, m.rw(0xeb72 + ((rbx(m, ix, 0) - 0x79) << 1)));
}

function drawOnce(m: Memory, ix: number): void {
  xorSprite(m, rbx(m, ix, 0), rbx(m, ix, 1), rbx(m, ix, 3));
  noteNewSprite(m, rbx(m, ix, 0), rbx(m, ix, 1));
  m.b[0x8ee2] = 0;
  m.b[0x8ee3] = 0;
}

/** $E622: animated attribute decoration that can spawn a child ($64-$67) (sprites $3C, $3D, $55-$57). */
export function emitter(m: Memory, _hw: Hardware, _regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  noteNewSprite(m, o.r(0), o.r(1));
  if (o.r(OBJ.FLAGS) & 1) {
    if (o.r(6) & 8) {
      const dst = ix + 0x20;
      for (let i = 0; i < 16; i++) m.b[dst + i] = m.b[ix + i];
      m.b[dst] = 0x64 + ((o.r(2) + o.r(4) + o.r(6)) & 3);
      m.b[dst + 3] = (m.b[dst + 3] - o.r(0x0c)) & 0xff;
      m.b[dst + 5] = 0x45;
      o.w(6, 0);
    }
    o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) & ~1);
    drawOnce(m, ix);
  }
  paintPattern(m, ix, m.rw(0xe69d + ((o.r(0) & 3) << 1)));
}

/** $E027: growing gem sparkle (sprites $51-$53): grows, then pops as a kill. */
export function sparkle(m: Memory, hw: Hardware, _regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  saveOldState(m, ix);
  if (!inPlayerRoom(m, ix)) return vanish(m, ix);
  o.w(6, o.r(6) + 1);
  if (o.r(6) & 1) return redrawObject(m, ix);
  const id = o.r(0) + 1;
  if (id < 0x54) {
    o.w(0, id);
    return redrawObject(m, ix);
  }
  o.w(1, o.r(1) - 4);
  killCreature(m, hw, ix);
}

/** $DF98: a dropped item falls until it hits a surface or the floor. */
export function fallingItem(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  saveOldState(m, ix);
  const vy = (o.r(9) + 2) & 0xff;
  if (vy < 0x6e) o.w(9, vy);
  const hl = ((o.r(9) << 4) + ((o.r(3) << 8) | o.r(0x0d))) & 0xffff;
  o.w(0x0d, hl & 0xff);
  o.w(3, hl >> 8);
  const e = cellOf(m, ix).e;
  const y = hl >> 8;
  let land = false;
  if (e & 0x10) {
    if (y >= 0x9f) {
      o.w(3, o.r(3) & 0xf8);
      o.w(3, (o.r(3) - 1) & 0xff);
      land = true;
    }
  } else if (y >= 0xbf) {
    o.w(3, 0x40);
    o.w(4, o.r(4) + 1);
    if (!(o.r(OBJ.FLAGS) & 1)) eraseObject(m, ix);
    return;
  }
  if (!land) {
    const s = collideSurfaces(m, ix, regs);
    if ((s.c & 2) && !(s.c & 1)) {
      o.w(3, (0xa1 - s.b) & 0xff);
      land = true;
    }
  }
  if (land) {
    o.w(0, 0x51);
    o.w(6, 0);
  }
  if (inPlayerRoom(m, ix)) {
    o.w(0x0a, 0x50);
    return redrawObject(m, ix);
  }
  const n = (o.r(0x0a) - 1) & 0xff;
  o.w(0x0a, n);
  if (n === 0) return vanish(m, ix);
  o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) | 1);
}

// ---------------------------------------------------------------------------------------------
// Collectable items ($E8D7, $E751) and the cave swinger ($AEB9)
// ---------------------------------------------------------------------------------------------

const eraseKeep = eraseObject;

/** $E8D7: pick-up objects (sprites $68-$6B): lie around, are carried in the status line, or fall when dropped. */
export function carriable(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  const redraw7 = (): void => redrawObject(m, ix, 7);
  saveOldState(m, ix);
  if (o.r(7) & 2) return carried(m, ix, redraw7);
  if (!inPlayerRoom(m, ix)) {
    // $E9DF
    o.w(7, o.r(7) | 1);
    if (!(o.r(7) & 4)) return;
    fallToFloor(m, ix);
    return;
  }
  if (o.r(7) & 1) return redraw7();
  if (o.r(7) & 4) return falling(m, hw, regs, ix, redraw7);
  if (m.b[0x8eea] === 0xff) {
    const c = playerContact(m, hw, ix);
    if (c & 4) {
      o.w(1, 0x88);
      o.w(3, 0x0f);
      o.w(7, o.r(7) | 2);
      m.b[0x8eea] = 0xfe;
      m.b[0x8eeb] = o.r(0);
      return redraw7();
    }
  }
  recolourObject(m, ix);
}

function carried(m: Memory, ix: number, redraw7: () => void): void {
  const o = new Obj(m, ix);
  o.w(7, o.r(7) & ~1);
  if (m.b[0x8eea] === 0) return recolourObject(m, ix);
  const x = (o.r(1) + 0x18) & 0xff;
  if (x >= 0xc8) {
    // $E93D: dropped at the player's feet
    o.w(1, m.b[0x8f1b]);
    o.w(2, m.b[0x8f1c]);
    o.w(3, m.b[0x8f1d]);
    o.w(4, m.b[0x8f1e]);
    o.w(7, (o.r(7) & ~2) | 4);
    o.w(6, 0x10);
    return redraw7();
  }
  o.w(1, x);
  let idx = (x >> 4) & 3;
  if (idx === 3) idx = 2;
  m.b[0x8eeb + idx] = o.r(0);
  redraw7();
}

function falling(m: Memory, _hw: Hardware, regs: Regs, ix: number, redraw7: () => void): void {
  const o = new Obj(m, ix);
  const v = o.r(6);
  o.w(6, v + 1);
  o.w(3, o.r(3) + ((v >> 4) & 0x0f));
  const s = collideSurfaces(m, ix, regs);
  if (s.c & 4) {
    o.w(3, (0xa1 - s.b) & 0xff);
    o.w(7, o.r(7) & ~4);
    return redraw7();
  }
  const y = o.r(3);
  if (y < 0x9f) return redraw7();
  if (cellOf(m, ix).e & 0x10) {
    o.w(3, 0x9f);
    o.w(7, o.r(7) & ~4);
    return redraw7();
  }
  if (y < 0xbf) return redraw7();
  fallToFloor(m, ix);
  eraseKeep(m, ix);
}

/** $E9CA: an item that left the room falls through the rooms below until it finds a floor. */
function fallToFloor(m: Memory, ix: number): void {
  const o = new Obj(m, ix);
  for (;;) {
    if (cellOf(m, ix).e & 0x10) break;
    o.w(4, o.r(4) + 1);
  }
  o.w(3, 0x9e);
  o.w(6, 0);
}

/** $E751: gems, treasure and extra lives (sprites $64-$67 and $7F). */
export function treasure(m: Memory, hw: Hardware, _regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  if (!inPlayerRoom(m, ix)) return vanish(m, ix);
  if (o.r(OBJ.FLAGS) & 1) return redrawObject(m, ix);
  const c = playerContact(m, hw, ix);
  if (!(c & 4)) return recolourObject(m, ix);
  saveOldState(m, ix);
  eraseObject(m, ix);
  jumpApexSound(hw);
  if (o.r(0) === 0x7f) {
    // $E7AD: extra life
    const a = (m.b[V_LIVES] + 1) & 0xff;
    m.b[V_LIVES] = daa(a, false, (m.b[V_LIVES] & 15) === 15, false).a;
    printLivesNumber(m);
    const idx = (0x10 - o.r(6)) & 0xff;
    m.b[0xedc6 + idx * 3] = 1;
    return vanish(m, ix);
  }
  addScore(m, 0, o.r(0) >> 1);
  m.b[0x8f1f] = 0x45;
  m.b[V_GEMS] = 0x50;
  printGems(m);
  let hl = roomStateAddr(o.r(2), o.r(4));
  if (!(o.r(6) & 1)) hl++;
  m.b[hl] &= ~8;
  vanish(m, ix);
}

/** $AEB9: swinging stalactite-like hazard (sprites $1C-$2B). */
export function swinger(m: Memory, _hw: Hardware, _regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  if (o.r(OBJ.FLAGS) & 1) {
    // $AF12: set up for the player's room
    o.w(2, m.b[0x8f1c]);
    o.w(4, m.b[0x8f1e]);
    o.w(5, 0x45);
    const id = (((o.r(1) >> 2) + o.r(2)) & 0x0e) + 0x1c;
    o.w(0, id);
    o.w(6, id);
    o.w(5, 0x42 + ((id >> 1) & 3));
    return redrawObject(m, ix);
  }
  saveOldState(m, ix);
  if (!inPlayerRoom(m, ix)) return vanish(m, ix);
  if (((m.b[0x8f1d] - o.r(3)) & 0xff) < 0x14) {
    const dx = s8((m.b[0x8f1b] - o.r(1) - 4) & 0xff);
    if (Math.abs(dx) < 0x14) m.b[0x8f29] |= 0x80;
  }
  o.w(6, o.r(6) + 1);
  o.w(0, (o.r(0) & 0xfe) + ((o.r(6) >> 3) & 1));
  redrawObject(m, ix);
}

// ---------------------------------------------------------------------------------------------
// Thrown objects and splashes ($B58C)
// ---------------------------------------------------------------------------------------------

/** $B58C: ballistic flight of a thrown object (sprites $6C-$71). */
export function projectile(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  if (!inPlayerRoom(m, ix)) return vanish(m, ix);
  if (o.r(7) & 1) return die(m, ix);
  const s = collideSurfaces(m, ix, regs);
  if (s.c & 4) {
    if (!(s.c & 2)) return burst(m, hw, ix);
    o.w(9, ~o.r(9) & 0xff);
    o.w(3, (0xa0 - s.b) & 0xff);
    spawnBounce(m, hw, ix);
    return redrawObject(m, ix);
  }
  let e = cellOf(m, ix).e | o.r(0x0b);
  o.w(0x0b, 0);
  let a = (o.r(9) + 4) & 0xff;
  if (!(a & 0x80) && a >= 0x78) a = 0x78;
  o.w(9, a);
  const dx = s8(o.r(8));
  let hl = dx * 16 + ((o.r(1) << 8) | o.r(0x0a));
  if (hl < 0 || hl > 0xffff) return vanish(m, ix);
  o.w(0x0a, hl & 0xff);
  a = hl >> 8;
  const storeX = (): void => o.w(1, a);
  let flagged = false;
  if (!(a & 0x80)) {
    if (a < 0x18) {
      if (e & 0x40) {
        o.w(1, 0x18);
        return burst(m, hw, ix);
      }
      if (a < 8) return die2(m, ix);
      flagged = true;
    }
  } else if (a >= 0xd8) {
    if (e & 4) {
      o.w(1, 0xd7);
      return burst(m, hw, ix);
    }
    if (a >= 0xf0) return die2(m, ix);
    flagged = true;
  }
  if (flagged) {
    o.w(0x0b, o.r(0x0b) | 0x11);
    e |= 0x11;
  }
  storeX();
  const dy = s8(o.r(9));
  hl = dy * 16 + ((o.r(3) << 8) | o.r(0x0d));
  o.w(0x0d, hl & 0xffff & 0xff);
  a = (hl >> 8) & 0xff;
  flagged = false;
  if (!(a & 0x80)) {
    if (a < 0x40) {
      if (e & 1) {
        o.w(9, ~o.r(9) & 0xff);
        a = 0x40;
      } else {
        if (a < 0x20) return die2(m, ix);
        flagged = true;
      }
    }
  } else if (a >= 0x9f) {
    if (e & 0x10) {
      o.w(9, ~o.r(9) & 0xff);
      spawnBounce(m, hw, ix);
      a = 0x9f;
    } else {
      if (a >= 0xbf) return die2(m, ix);
      flagged = true;
    }
  }
  if (flagged) o.w(0x0b, o.r(0x0b) | 0x44);
  o.w(3, a);
  redrawObject(m, ix);
}

/** $B6AE/$B67A: leaving the room: vanish if not yet drawn, else erase. */
function die2(m: Memory, ix: number): void {
  if (rbx(m, ix, OBJ.FLAGS) & 1) return vanish(m, ix);
  die(m, ix);
}

/** $EA7D: shimmering projectile (sprites $70, $71). */
export function shimmer(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  saveOldState(m, ix);
  const c = m.b[V_CYCLE] & 1;
  o.w(0, (o.r(0) & 0xfe) + c);
  o.w(5, 0x42 + c);
  projectile(m, hw, regs, ix);
}

/** $EA9C */
export function thrown(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  saveOldState(m, ix);
  projectile(m, hw, regs, ix);
}

// ---------------------------------------------------------------------------------------------
// Player death and respawn ($E7E3)
// ---------------------------------------------------------------------------------------------

/** $E825 + $A3DD: clear all objects but the first two and put a fresh player in place. */
export function resetObjects(m: Memory): void {
  m.b.fill(0, 0x8f1a, 0x8f1a + 0x110);
  for (let i = 0; i < 16; i++) m.b[PLAYER + i] = m.b[0xaa3c + i];
}

/** $E7E3: the player is dead (sprites $3E, $3F): count down, then respawn in the same room or end the game. */
export function dying(m: Memory, hw: Hardware, _regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  saveOldState(m, ix);
  const n = (o.r(0x0a) - 1) & 0xff;
  o.w(0x0a, n);
  if (n !== 0) return redrawObject(m, ix);
  if (!assist.lives) {
    const lives = (m.b[V_LIVES] - 1) & 0xff;
    if (lives & 0x80) throw new GameOver();
    m.b[V_LIVES] = daa(lives, true, (m.b[V_LIVES] & 15) === 0, false).a;
    printLivesNumber(m);
  }
  for (let i = 0; i < 4; i++) m.b[0x8edb + i] = m.b[0x8f1b + i];
  resetObjects(m);
  for (let i = 0; i < 4; i++) m.b[0x8f1b + i] = m.b[0x8edb + i];
  m.b[0x8f25] = 0x10;
  enterRoom(m, ix);
}

export { hitSound, Memory, Regs };

// ---------------------------------------------------------------------------------------------
// Spawners that run once per pass through the object list ($DF58, $AFDA, $E05F)
// ---------------------------------------------------------------------------------------------

/** $DF58: in the caves a drop falls from the top of the screen at the player's x. */
function spawnDrop(m: Memory, ix: number): void {
  if (rbx(m, ix, 4) < 0x10) return;
  if (!(m.b[0xaaac] & 1)) return;
  if (m.b[0x8f3a] !== 0) return;
  if (((m.b[V_CYCLE] | m.b[V_FRAMES]) & 0x0f) !== 0) return;
  for (let i = 0; i < 16; i++) m.b[0x8f3a + i] = m.b[PLAYER + i];
  m.b[0x8f3a] = 0x50;
  m.b[0x8f3d] = 0x40;
  m.b[0x8f3f] = 0x46;
  m.b[0x8f43] = 0x10;
  m.b[0x8f49] = 1;
}

/** $AFDA: creatures enter the room from outside every eighth pass. */
function spawnCreature(m: Memory): void {
  if (assist.noEnemies) return;
  if (((m.b[V_CYCLE] + m.b[V_FRAMES]) & 7) !== 0) return;
  let slot = 0x8fda;
  let i = 0;
  for (; i < 4; i++, slot += 0x10) if (m.b[slot] === 0) break;
  if (i === 4) return;
  const e = m.b[0xaaac];
  let a = m.b[V_CYCLE];
  if (m.b[0x8ef9] === 0) a |= 0x10;
  m.b[slot] = ((a & 0x14) + 0x30) & 0xff;
  const frames = m.b[V_FRAMES];
  const px = m.b[0x8f1c];
  const py = m.b[0x8f1e];
  const fromSide = (left: boolean): void => {
    m.b[slot + 1] = ((a & 0x7f) + 0x48) & 0xff;
    m.b[slot + 2] = (left ? px - 1 : px + 1) & 0xff;
    place();
  };
  const place = (): void => {
    m.b[slot + 3] = ((frames & 0x3f) + 0x40) & 0xff;
    m.b[slot + 4] = py;
    m.b[slot + 5] = 0x42 + (frames & 3);
  };
  const fromSideRight = (): void => {
    m.b[slot + 1] = ((a & 0x3f) + 0x40) & 0xff;
    m.b[slot + 2] = (px + 1) & 0xff;
    place();
  };
  const fromVertical = (): void => {
    m.b[slot + 1] = ((a & 0x7f) + 0x48) & 0xff;
    m.b[slot + 2] = px;
    m.b[slot + 3] = ((frames & 0x3f) + 0x40) & 0xff;
    m.b[slot + 4] = (e & 1 ? py + 1 : py - 1) & 0xff;
    m.b[slot + 5] = 0x42 + (frames & 3);
  };
  if (a & 1) {
    if (!(e & 0x40)) return fromSide(true);
    if (e & 4) return fromVertical();
    return fromSideRight();
  }
  if (!(e & 4)) return fromSideRight();
  if (e & 0x40) return fromVertical();
  fromSide(true);
}

/** $91F9-$9204: the housekeeping at the top of every pass. */
export function perPassSpawners(m: Memory, ix: number): void {
  spawnDrop(m, ix);
  spawnCreature(m);
  if (!(m.b[0xaaac] & 0x10)) spawnBubbleFromPlayer(m);
}
