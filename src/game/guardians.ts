import { Memory, attrAddr } from "./memory.ts";
import { OBJ, redrawObject, saveOldState } from "./sprites.ts";
import { type Hardware, Regs, V_CYCLE, V_FRAMES, rbx, wbx } from "./player.ts";
import { Obj } from "./player_air.ts";
import { animate, cellWithFlags, creatureCollide, drift, killCreature, playerContact, thrownHit } from "./monsters.ts";
import { projectile } from "./objects.ts";

/** $B57A: animated projectile (sprites $38-$3B): picks the frame from the cycle counter, then flies like a thrown object. */
export function frameProjectile(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  saveOldState(m, ix);
  wbx(m, ix, 0, (rbx(m, ix, 0) & 0xfc) | (m.b[V_CYCLE] & 3));
  projectile(m, hw, regs, ix);
}

/** $EE9A: the vertical/horizontal speed a creature outside the room is given. */
const driftSpeed = (m: Memory): number => ((m.b[V_FRAMES] & 0x40) | 0x20) - 0x40;

/** $EE66: flying guard creatures (sprites $34-$37). */
export function guard(m: Memory, hw: Hardware, regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  const e = cellWithFlags(m, ix);
  const px = m.b[0x8f1c];
  if (px !== o.r(2)) {
    o.w(9, driftSpeed(m));
    return drift(m, ix, e, true, px < o.r(2));
  }
  const py = m.b[0x8f1e];
  if (py !== o.r(4)) {
    o.w(8, driftSpeed(m));
    return drift(m, ix, e, false, py < o.r(4));
  }
  animate(m, ix);
  o.w(8, o.r(8) & 0x80 ? 0xd0 : 0x30);
  creatureCollide(m, hw, regs, ix, e);
}

/** $ECCA: the cavern guardians (sprites $80-$87): killed by the matching weapon, hurt the player on touch. */
export function guardian(m: Memory, hw: Hardware, _regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  saveOldState(m, ix);
  if (m.b[0x8f1c] !== o.r(2) || m.b[0x8f1e] !== o.r(4)) return wbx(m, ix, 0, 0);
  if (m.b[V_CYCLE] & 1) o.w(0, o.r(0) ^ 1);
  const t = thrownHit(m, ix);
  if (t.hit && t.e >= 0x6c) {
    const want = ((t.e >> 1) - 1) & 3;
    if (((o.r(0) >> 1) & 3) === want) {
      const idx = (8 - o.r(6)) & 0xff;
      m.b[0xedf6 + idx * 3] = 1;
      m.b[0x8ef9] = 1;
      return killCreature(m, hw, ix);
    }
  }
  const c = playerContact(m, hw, ix, true);
  if (c & 4) {
    m.b[0x8f29] |= 0x80;
    m.b[0x8f20] = 0xfe;
  }
  redrawObject(m, ix);
}

/** $ED2E: the stone block pyramid of a guardian room (sprite $88). */
export function pyramid(m: Memory, _hw: Hardware, _regs: Regs, ix: number): void {
  const o = new Obj(m, ix);
  if (o.r(OBJ.FLAGS) & 1) {
    o.w(1, 0x78);
    o.w(3, 0x30);
    o.w(5, 0x46);
    for (let c = 4; c > 0; c--) {
      for (let b = c; b > 0; b--) {
        redrawObject(m, ix);
        o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) | 1);
        o.w(1, o.r(1) + 8);
      }
      o.w(1, (0x88 - ((((c << 1) - 1) << 1) & 0xff)) & 0xff);
      o.w(3, o.r(3) + 0x18);
    }
    o.w(OBJ.FLAGS, o.r(OBJ.FLAGS) & ~1);
    return;
  }
  let hl = attrAddr(0x30, 0x78);
  for (let r = 0; r < 10; r++) {
    for (let i = 0; i < 5; i++) m.b[hl + i] = 0x46;
    hl += 0x20;
  }
}

export { Memory };
