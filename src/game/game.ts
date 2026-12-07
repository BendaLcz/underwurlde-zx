import { handlerCost } from "./timing.ts";
import { LOADING_SCREEN } from "../data/loadingScreen.ts";
import { drawStats } from "./sprites.ts";
import { V_METHOD, endingScreen, gameOverScreen, titleFrame, titleInit, titleReset } from "./title.ts";
import { Memory } from "./memory.ts";
import { initShiftTables } from "./sprites.ts";
import { printGems, printLives, printString } from "./hud.ts";
import type { Hardware } from "./player.ts";
import {
  PLAYER,
  Regs,
  Unported,
  V_CELL_BYTE,
  V_CYCLE,
  V_FRAMES,
  rbx,
} from "./player.ts";
import { HANDLER_TABLE } from "./handlers.ts";
import { assist } from "./assist.ts";
import { GameOver, perPassSpawners } from "./objects.ts";
import {
  Ending,
  RoomChange,
  V_LAST_FRAMES,
  V_PAUSE_FLAGS,
  enterRoom,
  printDepth,
} from "./world.ts";
import { V_GEMS, V_LIVES } from "./hud.ts";

// ---- Variables ----

export const V_CYCLE_FLAGS = 0x8ef1;
export const V_CYCLE_FLAGS_PREV = 0x8ef2;

const DISPATCH = 0x921a; // behaviour handler address per sprite id
const EMPTY_SLOT = 0x9454; // the "no object" handler: a delay loop
const FIRST_OBJECT = 0x8efa;
const BIG_LIST_END = 0x902a;
const SMALL_LIST_END = 0x9052;
const PLAYER_TEMPLATE = 0xaa3c;

/** CPU time of one 50 Hz frame and rough per-handler costs (T-states), used to pace the object loop like the original. */
export const T_FRAME = 69888;
const T_EMPTY = 4361;
/**
 * Real-hardware overhead the reference emulator does not model: 48K memory contention (~3% measured on data
 * accesses) and the ROM keyboard interrupt (~2%). Handler costs are scaled by this.
 */
const HW_OVERHEAD = 1.05;
/** T-states of one period of the beeper loop at $A06A (two DJNZ delays plus the fixed instructions). */
const tonePeriodT = (loops: number): number => 2 * ((loops || 256) * 13 - 5) + 91;
const T_HANDLER = 3000; // used when a handler is not ported or throws

/** Behaviour handlers that are ported so far, keyed by their original address. */
const HANDLERS: Record<number, (g: Game, ix: number) => void> = {};
for (const h of HANDLER_TABLE) HANDLERS[h.addr] = (g, ix) => h.fn(g.m, g.hw, g.regs, ix);

/** The game: memory image plus the object scheduler ($91C0 start-up, $9207 object loop). */
export class Game {
  readonly m = new Memory();
  readonly regs = new Regs();
  /** virtual CPU clock in T-states */
  private clock = 0;
  /** the clock value at which the current 50 Hz frame ends (a sound can push the clock beyond it) */
  private frameEnd = 0;
  private ix = 0;
  private small = false;
  /** handlers that threw Unported, for diagnostics */
  readonly missing = new Set<string>();
  /** set when the last life is lost; the shell shows the game over screen and restarts */
  gameOver = false;

  readonly hw: Hardware;
  /** "title" menu, "play", or "over" (the statistics screen); without the title the game starts at once */
  phase: "loading" | "title" | "play" | "ending" | "over" = "play";
  private overFrames = 0;
  /** replaces the original selection menu (the touch shell draws its own and calls startFromMenu) */
  /** centre the game over and ending texts (touch devices) */
  centredText = false;
  titleOverride: ((m: Memory) => void) | null = null;
  /** the last game ended by escaping */
  won = false;
  private readonly useTitle: boolean;

  constructor(hw: Hardware, useTitle = false) {
    // The original's tone routine busy-waits, so the CPU (and the whole game) is stalled while a sound plays.
    this.hw = {
      keyboard: (sel) => hw.keyboard(sel),
      kempston: () => hw.kempston(),
      tone: (loops, cycles) => {
        hw.tone(loops, cycles);
        this.clock += ((cycles & 0xff) || 256) * tonePeriodT(loops & 0xff);
      },
    };
    this.useTitle = useTitle;
    initShiftTables(this.m);
    if (useTitle) this.toLoading();
    else this.start();
  }

  /** The tape loader's picture, shown until a key or tap (the shell calls dismissIntro). */
  toLoading(): void {
    this.m.b.set(LOADING_SCREEN, 0x4000);
    this.phase = "loading";
  }

  /** Whether the player is hanging on the rope (the only time the "let go" key does anything). */
  get onRope(): boolean {
    return this.phase === "play" && this.m.rw(DISPATCH + this.m.b[PLAYER] * 2) === 0xa316;
  }

  /** Back to the game selection menu (the shell's EXIT TO MENU), as after a game over. */
  returnToMenu(): void {
    titleReset(this.m);
    this.phase = "title";
    this.gameOver = false;
    this.won = false;
  }

  /** Start the game from a menu the shell provides. */
  startFromMenu(): void {
    if (this.phase !== "title") return;
    this.phase = "play";
    this.gameOver = false;
    this.start();
  }

  dismissIntro(): void {
    if (this.phase === "loading") this.toTitle();
  }

  /** $9052: the title screen with the menu. */
  toTitle(): void {
    titleInit(this.m);
    this.phase = "title";
    this.gameOver = false;
    this.won = false;
  }

  /** $9052 + $91C0: reset all variables and objects, draw the status line and enter the first room. */
  start(): void {
    const m = this.m;
    const method = m.b[V_METHOD];
    m.b.fill(0, 0x8ed5, 0x9052);
    m.b[V_METHOD] = method;
    m.b[V_LIVES] = 6;
    // $E8BE: the four weapon items lie in the small object list, one of four layouts
    const layout = 0xe9fd + (((m.b[V_FRAMES] << 4) | (m.b[V_FRAMES] >> 4)) & 0x60);
    for (let i = 0; i < 0x20; i++) m.b[0x902a + i] = m.b[layout + i];
    m.b.fill(0, 0x6000, 0x6800); // $9C62
    m.b.fill(0, 0x8ee1, 0x8ee1 + 0x19); // $9563
    m.b.fill(0, 0x8f1a, 0x8f1a + 0x110); // $E825
    m.b.fill(0x47, 0x5800, 0x5b00); // $9573
    m.b.fill(0, 0x4000, 0x5800); // $957D
    for (let i = 0; i < 0x14; i++) m.b[0xedc6 + i * 3] = 0; // $ECBD
    for (let i = 0; i < 16; i++) m.b[PLAYER + i] = m.b[PLAYER_TEMPLATE + i]; // $A3DD
    printLives(m);
    // $9E16: status line
    printString(m, 8, 0x40, 0x9e9b, 0x45);
    printDepth(m, PLAYER);
    printString(m, 8, 0, 0x9e97, 0x45);
    printGems(m);
    printString(m, 0, 0, 0x9f3f, 0x46); // $9E4A: title line
    // $9E4C: the print routine ($91B0) takes its colour from $8EE8; the game over statistics rely on this being yellow
    m.b[0x8ee8] = 0x46;
    this.enter(PLAYER);
    this.toTop();
    this.frameEnd = this.clock;
  }

  private enter(ix: number): void {
    try {
      enterRoom(this.m, ix);
    } catch (e) {
      if (e instanceof Ending) return this.win();
      if (!(e instanceof RoomChange)) throw e;
    }
  }

  /** $91E5: start of a cycle through the object list. */
  private toTop(): void {
    const m = this.m;
    const id = m.b[PLAYER];
    this.ix = id < 0x1c && id >= 9 ? 0x8f2a : PLAYER;
    this.small = false;
    perPassSpawners(m, this.ix);
  }

  /** Run one object handler (the original `jp (hl)` through the table at $921A). Returns its cost in T-states. */
  private dispatch(ix: number): number {
    const m = this.m;
    const addr = m.rw(DISPATCH + m.b[ix] * 2);
    if (addr === EMPTY_SLOT) return T_EMPTY;
    const fn = HANDLERS[addr];
    if (!fn) {
      this.missing.add(addr.toString(16));
      return T_EMPTY;
    }
    const before = drawStats.count;
    try {
      fn(this, ix);
    } catch (e) {
      if (e instanceof GameOver) {
        this.gameOver = true;
        return T_HANDLER;
      }
      if (e instanceof Ending) {
        this.win();
        return T_HANDLER;
      }
      if (e instanceof RoomChange) {
        // $9906 reset the stack and restarted the object loop at $8F2A
        this.ix = 0x8f2a;
        this.small = false;
        return -1;
      }
      if (e instanceof Unported) {
        this.missing.add(e.message);
        return T_HANDLER;
      }
      throw e;
    }
    return Math.round(handlerCost(addr, drawStats.count - before) * HW_OVERHEAD);
  }

  private frames(): number {
    return this.m.rw(V_FRAMES);
  }

  /** Advance the machine by one 50 Hz frame. */
  runFrame(): void {
    const m = this.m;
    m.ww(V_FRAMES, (this.frames() + 1) & 0xffff); // the interrupt
    if (this.useTitle && this.phase !== "play") return this.runMenu();
    if (this.useTitle && this.gameOver) {
      if (this.won) endingScreen(m, this.centredText);
      else gameOverScreen(m, this.centredText);
      this.phase = this.won ? "ending" : "over";
      this.overFrames = 0;
      return;
    }
    this.frameEnd += T_FRAME;
    while (this.clock < this.frameEnd) this.step();
  }

  /** $9EA0: the player reached the end; the shell shows the congratulations before the statistics. */
  private win(): void {
    this.gameOver = true;
    this.won = true;
  }

  /** Title menu and game over screen. */
  private runMenu(): void {
    const m = this.m;
    if (this.phase === "loading") return;
    if (this.phase === "title") {
      if (this.titleOverride) {
        this.titleOverride(m);
        return;
      }
      if (titleFrame(m, this.hw)) {
        this.phase = "play";
        this.gameOver = false;
        this.start();
      }
      return;
    }
    // 5F3: wait for a while or until "0" is pressed
    if (++this.overFrames > 300 || ~this.hw.keyboard(0xef) & 1) {
      if (this.phase === "ending") {
        // $95DE: after the congratulations come the statistics
        this.won = false;
        this.phase = "over";
        this.overFrames = 0;
        gameOverScreen(m, this.centredText);
        return;
      }
      titleReset(m);
      this.phase = "title";
      this.gameOver = false;
    }
  }

  /** One scheduler step: a handler call plus the loop bookkeeping after it ($9459/$954C). */
  private step(): void {
    if (this.small) return this.stepSmall();
    const cost = this.dispatch(this.ix);
    if (cost < 0) {
      this.clock += T_EMPTY;
      return;
    }
    this.clock += cost;
    this.ix += 0x10;
    const m = this.m;
    const now = this.frames();
    const last = m.rw(V_LAST_FRAMES);
    m.ww(V_LAST_FRAMES, now);
    if (now !== last) this.fastPass();
    if (this.ix >= BIG_LIST_END) this.endOfCycle();
  }

  /** $951D: the frame ticked, so the fast objects ($8EFA, $8F0A and the player when ix is $8F2A) run first. */
  private fastPass(): void {
    const next = this.ix;
    const limit = this.m.b[PLAYER] < 0x1c && this.m.b[PLAYER] >= 9 ? 0x8f2a : PLAYER;
    let ix = FIRST_OBJECT;
    while (ix < limit) {
      const cost = this.dispatch(ix);
      if (cost < 0) {
        this.clock += T_EMPTY;
        return; // the room changed: the loop restarted at $8F2A
      }
      this.clock += cost;
      ix += 0x10;
    }
    this.ix = next;
  }

  /** $9470..$950C: end of the long object list: timers. */
  private endOfCycle(): void {
    const m = this.m;
    m.ww(V_CYCLE, (m.rw(V_CYCLE) + 1) & 0xffff);
    m.b[V_CYCLE_FLAGS_PREV] = m.b[V_CYCLE_FLAGS];
    m.b[V_CYCLE_FLAGS] = 0;
    if ((m.b[V_CYCLE] & 3) === 0 && m.b[V_GEMS] !== 0) {
      let a = m.b[V_GEMS] - 1; // DEC A; DAA
      if ((a & 0x0f) === 0x0f) a -= 6;
      a &= 0xff;
      if (!assist.gems) {
        m.b[V_GEMS] = a;
        printGems(m);
      }
      if (a === 0) m.b[PLAYER + 5] = 0x47;
    }
    this.readExtraKeys();
    this.small = true;
    this.ix = BIG_LIST_END;
  }

  /** $94DC: the key row Space..B cycles the carried objects; $8EEA is set for one pass on a new key press. */
  private readExtraKeys(): void {
    const m = this.m;
    if (m.b[V_PAUSE_FLAGS] !== 0) return;
    const pressed = ~this.hw.keyboard(0x7f) & 0x1f;
    if (pressed === 0) {
      m.b[0x8ee9] = 0;
      m.b[0x8eea] = 0;
    } else if (m.b[0x8ee9] === 0) {
      m.b[0x8eeb] = 0;
      m.b[0x8eec] = 0;
      m.b[0x8eed] = 0;
      m.b[0x8ee9] = 0xff;
      m.b[0x8eea] = 0xff;
    } else m.b[0x8eea] = 0;
  }

  /** $954C: the second list of 8-byte records ($902A..$9052). */
  private stepSmall(): void {
    const cost = this.dispatch(this.ix);
    if (cost < 0) {
      this.clock += T_EMPTY;
      return;
    }
    this.clock += cost;
    this.ix += 8;
    if (this.ix >= SMALL_LIST_END) {
      this.m.b[V_PAUSE_FLAGS] = 0;
      this.toTop();
    }
  }

  get cellByte(): number {
    return this.m.b[V_CELL_BYTE];
  }

  get playerRoom(): [number, number] {
    return [rbx(this.m, PLAYER, 2), rbx(this.m, PLAYER, 4)];
  }
}
