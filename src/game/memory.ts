import { DATA_B64, DATA_BASE } from "../data/gameData.ts";

/** Base64 -> bytes that works in both the browser and Node. */
export function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const SCREEN = 0x4000;
export const ATTRS = 0x5800;
export const MAP_BASE = 0x7000;

/**
 * 64K address space of the original game. Screen memory ($4000-$5AFF) uses the real ZX Spectrum layout so
 * the ported drawing routines can stay literal; the original's data tables live at their original addresses.
 */
export class Memory {
  readonly b = new Uint8Array(65536);

  constructor() {
    this.b.set(decodeBase64(DATA_B64), DATA_BASE);
  }
  rb(a: number): number {
    return this.b[a & 0xffff];
  }
  wb(a: number, v: number): void {
    this.b[a & 0xffff] = v & 0xff;
  }
  rw(a: number): number {
    return this.b[a & 0xffff] | (this.b[(a + 1) & 0xffff] << 8);
  }
  ww(a: number, v: number): void {
    this.b[a & 0xffff] = v & 0xff;
    this.b[(a + 1) & 0xffff] = (v >> 8) & 0xff;
  }
}

/** $ADF8: pixel coordinates (y, x) -> address of the screen byte. */
export function pixelAddr(y: number, x: number): number {
  return 0x4000 | ((y & 0xc0) << 5) | ((y & 7) << 8) | ((y & 0x38) << 2) | ((x >> 3) & 0x1f);
}

/** $ADE0: pixel coordinates (y, x) -> address of the attribute byte. */
export function attrAddr(y: number, x: number): number {
  return 0x5800 + (((y >> 3) & 0x1f) << 5) + ((x >> 3) & 0x1f);
}

/** $9C2B: step a screen address one pixel line down (the original leaves the address as-is past the last line). */
export function nextLine(a: number): number {
  let h = ((a >> 8) + 1) & 0xff;
  let l = a & 0xff;
  if ((h & 7) !== 0) return (h << 8) | l;
  l = (l + 0x20) & 0xff;
  if ((l & 0xe0) === 0) return (h << 8) | l;
  return (((h - 8) & 0xff) << 8) | l;
}

/** $AE71: step a screen address one pixel line up. */
export function prevLine(a: number): number {
  let h = ((a >> 8) - 1) & 0xff;
  let l = a & 0xff;
  if ((~h & 7) !== 0) return (h << 8) | l;
  l = (l - 0x20) & 0xff;
  if (l > (a & 0xff)) return (h << 8) | l; // borrow: first line of the screen
  return (((h + 8) & 0xff) << 8) | l;
}
