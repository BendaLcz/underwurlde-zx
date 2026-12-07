// The shell's artwork, taken from the game itself: ceiling and floor strips drawn by the ported room renderer, the
// loading screen's lettering and the game's font.
import { Memory, attrAddr, pixelAddr } from "./game/memory.ts";
import { clearPlayArea, drawRoomBackground } from "./game/room.ts";
import { FONT } from "./game/world.ts";
import { LOGO, LOGO_WIDTH } from "./data/logo.ts";

/** A plain castle room and a plain cave room: both have a full-width ceiling and floor. */
const CASTLE_ROOM: [number, number] = [3, 5];
const CAVE_ROOM: [number, number] = [10, 20];
const CEILING_Y = 16;
const CEILING_H = 32;
const FLOOR_H = 16;
const CASTLE_FLOOR_Y = 168;
const CAVE_FLOOR_Y = 160;

const drawRoom = ([rx, ry]: [number, number]): Memory => {
  const m = new Memory();
  clearPlayArea(m);
  drawRoomBackground(m, rx, ry);
  return m;
};

/** Lines y..y+h of the screen in `m` as a PNG data URL. */
function strip(m: Memory, y: number, h: number): string {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = h;
  const ctx = c.getContext("2d")!;
  for (let row = 0; row < h; row++) {
    for (let x = 0; x < 256; x++) {
      const attr = m.b[attrAddr(y + row, x)];
      const ink = (m.b[pixelAddr(y + row, x)] >> (7 - (x & 7))) & 1;
      const colour = ink ? attr & 7 : (attr >> 3) & 7;
      const v = attr & 0x40 ? 255 : 215;
      ctx.fillStyle = `rgb(${colour & 2 ? v : 0},${colour & 4 ? v : 0},${colour & 1 ? v : 0})`;
      ctx.fillRect(x, row, 1, 1);
    }
  }
  return `url(${c.toDataURL()})`;
}

/** Publish the strips as CSS variables; style.css picks the castle or the cave pair. */
export function installStrips(): void {
  const style = document.documentElement.style;
  const castle = drawRoom(CASTLE_ROOM);
  const cave = drawRoom(CAVE_ROOM);
  style.setProperty("--castle-ceiling", strip(castle, CEILING_Y, CEILING_H));
  style.setProperty("--castle-floor", strip(castle, CASTLE_FLOOR_Y, FLOOR_H));
  style.setProperty("--cave-ceiling", strip(cave, CEILING_Y, CEILING_H));
  style.setProperty("--cave-floor", strip(cave, CAVE_FLOOR_Y, FLOOR_H));
}

const svg = (width: number, height: number, d: string, label: string, cls: string): string =>
  `<svg class="${cls}" style="--w:${width}" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges" role="img" aria-label="${label}">` +
  `<path fill="currentColor" d="${d}"/></svg>`;

/**
 * Show `text` (capitals, digits and spaces) in the game's font; size and colour come from CSS (--gk, color). The plain text
 * comes along for places that use the page's font instead (the desktop toolbar).
 */
export function setGameText(el: HTMLElement, font: Uint8Array, text: string): void {
  let d = "";
  Array.from(text).forEach((ch, i) => {
    const glyph = FONT + (ch === " " ? 0x3d : ch.charCodeAt(0)) * 8; // the font keeps its blank in $3D
    for (let r = 0; r < 8; r++) for (let b = 0; b < 8; b++) if ((font[glyph + r] >> (7 - b)) & 1) d += `M${i * 8 + b} ${r}h1v1h-1z`;
  });
  el.innerHTML = svg(text.length * 8, 8, d, text, "gt") + `<span class="plain">${text}</span>`;
}

/** The UNDERWURLDE lettering of the loading screen. */
export function setLogo(el: HTMLElement): void {
  let d = "";
  LOGO.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === "#") d += `M${x} ${y}h1v1h-1z`;
  });
  el.innerHTML = svg(LOGO_WIDTH, LOGO.length, d, "Underwurlde", "logo");
}
