import type { Hardware } from "./player.ts";
import { Memory } from "./memory.ts";
import { V_FRAMES } from "./player.ts";

/** $A068: one short click of the given pitch. */
export const click = (hw: Hardware, b: number): void => hw.tone(b & 0xff, 1);

/** $A0F5: the "player hurt / hit" rattle; pitch depends on the object's y. */
export function hitSound(hw: Hardware, y: number): void {
  for (let d = 8; d > 0; d--) {
    const a = ~((d + y) & 0x0f) & 0xff;
    click(hw, ((a << 1) | (a >> 7)) & 0xff);
  }
}

/** $A107: the "creature killed" noise, started from the frame counter. */
export function killSound(m: Memory, hw: Hardware): void {
  let a = (m.b[V_FRAMES] + 1) & 0xff;
  a = ((a << 4) | (a >> 4)) & 0xff;
  let d = (a | 0x0f) & 0x7f;
  for (;;) {
    let b = d ^ 0x20;
    b = ((b << 1) | (b >> 7)) & 0xff;
    click(hw, b);
    d--;
    if (d === 0) return;
    d--;
    if (d === 0) return;
  }
}

/**
 * $A173: the bounce / drop sound. Despite the name of the routine's neighbours it is not a loop: `ld d,$40; dec d`
 * leaves d = $3F, B = rrca x3 of it = $E7, and `jp $A06A` plays one short tone (C = 4 periods, ~7 ms).
 */
export function whistle(hw: Hardware): void {
  hw.tone(0xe7, 4);
}

/** $A131: a burst of noise taken from ROM bytes in the original; there is no ROM here, so this is only a short buzz. */
export function noiseBurst(hw: Hardware): void {
  for (let i = 0; i < 8; i++) hw.tone(0x30 + ((i * 37) & 0x1f), 1);
}
