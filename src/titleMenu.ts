import type { Game } from "./game/game.ts";
import { Memory, attrAddr, pixelAddr } from "./game/memory.ts";
import { LOGO, LOGO_WIDTH } from "./data/logo.ts";
import { codesOf, printCentred } from "./game/centred.ts";

/** What the shell offers the touch menu (everything else it does itself). */
export interface TitleMenuHooks {
  /** keyboard and mouse: the settings are in the page's toolbar, so the screen only asks to start */
  desktop(): boolean;
  standalone(): boolean;
  soundOn(): boolean;
  toggleSound(): void;
  crtOn(): boolean;
  toggleCrt(): void;
  assist(key: AssistKey): boolean;
  toggleAssist(key: AssistKey): void;
  canFullscreen(): boolean;
  fullscreenOn(): boolean;
  toggleFullscreen(): void;
  quit(): void;
  unlock(): void;
}

type AssistKey = "lives" | "gems" | "noEnemies";
const ASSIST_ITEMS: [AssistKey, string][] = [["lives", "INFINITE LIVES"], ["gems", "INFINITE GEMS"], ["noEnemies", "NO ENEMIES"]];

interface Item {
  y: number;
  attr: number;
  text: string;
  action: () => void;
}


/** The loading screen's UNDERWURLDE lettering, centred, in bright yellow. */
function printLogo(m: Memory, y: number): void {
  const left = (256 - LOGO_WIDTH) >> 1;
  LOGO.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      if (row[c] !== "#") continue;
      const x = left + c;
      m.b[pixelAddr(y + r, x & ~7)] |= 0x80 >> (x & 7);
    }
  });
  for (let r = 0; r < LOGO.length + 7; r += 8) {
    for (let cx = left >> 3; cx <= (left + LOGO_WIDTH - 1) >> 3; cx++) m.b[attrAddr(y + r, cx * 8)] = 0x46;
  }
}
/**
 * The game selection screen for touch devices: START GAME / OPTIONS (/ QUIT in an installed app) drawn on the
 * Spectrum screen itself and operated by tapping, instead of the original's keys 1-4 and 0.
 */
export function createTitleMenu(game: Game, hooks: TitleMenuHooks) {
  let sub: "main" | "options" | "assist" = "main";
  /** keyboard selection (-1: none yet) */
  let selected = -1;

  const start = (): void => {
    hooks.unlock();
    game.startFromMenu();
  };

  const items = (): Item[] => {
    if (hooks.desktop()) return [{ y: 0x68, attr: 0x46, text: "PRESS SPACE TO START", action: start }];
    if (sub === "assist") {
      const list: Item[] = ASSIST_ITEMS.map(([key, name], i) => ({
        y: 0x44 + i * 26,
        attr: hooks.assist(key) ? 0x46 : 0x45,
        text: name + (hooks.assist(key) ? " ON" : " OFF"),
        action: () => hooks.toggleAssist(key),
      }));
      list.push({ y: 0x92, attr: 0x47, text: "BACK", action: () => { sub = "options"; } });
      return list;
    }
    if (sub === "options") {
      const list: Item[] = [
        { y: 0x40, attr: hooks.soundOn() ? 0x46 : 0x45, text: hooks.soundOn() ? "SOUND ON" : "SOUND OFF", action: hooks.toggleSound },
        { y: 0x60, attr: hooks.crtOn() ? 0x46 : 0x45, text: hooks.crtOn() ? "CRT ON" : "CRT OFF", action: hooks.toggleCrt },
      ];
      if (!hooks.standalone() && hooks.canFullscreen()) {
        list.push({ y: 0x80, attr: hooks.fullscreenOn() ? 0x46 : 0x45, text: hooks.fullscreenOn() ? "FULLSCREEN ON" : "FULLSCREEN OFF", action: hooks.toggleFullscreen });
      }
      const assisted = ASSIST_ITEMS.some(([key]) => hooks.assist(key));
      list.push({ y: 0, attr: assisted ? 0x46 : 0x45, text: "ASSIST MODE", action: () => { sub = "assist"; } });
      list.push({ y: 0, attr: 0x47, text: "BACK", action: () => { sub = "main"; } });
      // evenly spaced and about centred, with or without the fullscreen row
      list.forEach((it, i) => { it.y = (list.length === 5 ? 0x24 : 0x32) + i * 26; });
      return list;
    }
    const list: Item[] = [
      { y: 0x58, attr: 0x46, text: "START GAME", action: start },
      { y: 0x72, attr: 0x45, text: "OPTIONS", action: () => { sub = "options"; } },
    ];
    if (hooks.standalone()) list.push({ y: 0x8c, attr: 0x47, text: "QUIT", action: hooks.quit });
    return list;
  };

  /** Run an item; a change of sub-menu restarts the keyboard selection at the first entry. */
  const run = (i: number): void => {
    const before = sub;
    items()[i].action();
    if (sub !== before) selected = selected < 0 ? -1 : 0;
  };

  /** 50 Hz frames the screen has been drawn: the desktop prompt blinks, half a second on, half a second off */
  let frames = 0;

  game.titleOverride = (m: Memory): void => {
    const hidden = hooks.desktop() && frames++ % 50 >= 25;
    m.b.fill(0, 0x4000, 0x5800);
    m.b.fill(0x47, 0x5800, 0x5b00);
    const main = sub === "main" || hooks.desktop();
    if (main) printLogo(m, 0x18);
    if (sub === "assist") printCentred(m, 0x24, 0x47, codesOf("ASSIST MODE"));
    items().forEach((it, i) => {
      // the keyboard selection blinks, as the highlighted option did in the original (the FLASH attribute bit)
      const attr = i === selected ? it.attr | 0x80 : it.attr;
      if (!hidden) printCentred(m, it.y, attr, codesOf(it.text));
    });
    if (!main) return;
    // the original's copyright line (terminated by a character with bit 7 set)
    const line: number[] = [];
    for (let p = 0x9175; ; p++) {
      line.push(m.b[p] & 0x7f);
      if (m.b[p] & 0x80) break;
    }
    printCentred(m, 0xb8, m.b[0x9174], line);
  };

  return {
    /** A tap at Spectrum screen coordinates (0..255, 0..191). */
    tap(x: number, y: number): void {
      selected = -1; // using the mouse or a finger ends the keyboard highlight
      if (x < 24 || x >= 232) return;
      const list = items();
      for (let i = 0; i < list.length; i++) {
        const top = i === 0 ? list[i].y - 12 : (list[i - 1].y + 8 + list[i].y) >> 1;
        const bottom = i === list.length - 1 ? list[i].y + 20 : (list[i].y + 8 + list[i + 1].y) >> 1;
        if (y >= top && y < bottom) {
          run(i);
          return;
        }
      }
    },
    /** Keyboard control; true when the key was used. */
    key(k: string): boolean {
      if (hooks.desktop()) {
        if (k !== " " && k !== "Enter" && k !== "0") return false;
        start();
        return true;
      }
      const n = items().length;
      switch (k) {
        case "ArrowDown":
        case "s":
        case "S":
          selected = (selected + 1) % n;
          return true;
        case "ArrowUp":
        case "w":
        case "W":
          selected = (selected <= 0 ? n : selected) - 1;
          return true;
        case "ArrowLeft":
        case "ArrowRight":
        case "a":
        case "A":
        case "d":
        case "D":
          // in OPTIONS and ASSIST MODE the side arrows flip the highlighted setting (BACK, the last entry, is left alone)
          if (sub === "main") return false;
          if (selected < 0) selected = 0;
          if (selected < n - 1) run(selected);
          return true;
        case "0":
          if (sub === "main") run(0);
          return sub === "main";
        case "Enter":
        case " ":
          if (selected < 0) selected = 0;
          run(selected);
          return true;
        case "Escape":
          if (sub !== "main") {
            sub = sub === "assist" ? "options" : "main";
            selected = 0;
            return true;
          }
          return false;
        default:
          return false;
      }
    },
    reset(): void {
      sub = "main";
      selected = -1;
    },
  };
}
