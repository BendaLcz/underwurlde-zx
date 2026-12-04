import type { Memory } from "./memory.ts";
import { type Hardware, type Regs, playerWalk } from "./player.ts";
import { fallHandler, jumpArc, jumpRise } from "./player_air.ts";
import { bouncer, chaser } from "./monsters.ts";
import * as ob from "./objects.ts";
import { carriedPlayer, carrier } from "./grab.ts";
import { frameProjectile, guard, guardian, pyramid } from "./guardians.ts";
import { playerOnRope, ropeObject } from "./rope.ts";

export type Handler = (m: Memory, hw: Hardware, regs: Regs, ix: number) => void;

/** Ported object behaviour handlers: name (used for the reference sample files), original address, port. */
export const HANDLER_TABLE: { name: string; addr: number; fn: Handler }[] = [
  { name: "player", addr: 0xa433, fn: playerWalk },
  { name: "rise", addr: 0xa5f1, fn: jumpRise },
  { name: "arc", addr: 0xa6a6, fn: jumpArc },
  { name: "fall", addr: 0xa925, fn: fallHandler },
  { name: "rope", addr: 0xa316, fn: playerOnRope },
  { name: "ropeobj", addr: 0xaa4c, fn: ropeObject },
  { name: "carrier", addr: 0xe2cb, fn: carrier },
  { name: "carried", addr: 0xe570, fn: carriedPlayer },
  { name: "guard", addr: 0xee66, fn: guard },
  { name: "frameproj", addr: 0xb57a, fn: frameProjectile },
  { name: "guardian", addr: 0xecca, fn: guardian },
  { name: "pyramid", addr: 0xed2e, fn: pyramid },
  { name: "bouncer", addr: 0xb3d8, fn: bouncer },
  { name: "chaser", addr: 0xb079, fn: chaser },
  { name: "animtwo", addr: 0xdee8, fn: ob.animTwo },
  { name: "animfour", addr: 0xdf15, fn: ob.animFour },
  { name: "fallitem", addr: 0xdf98, fn: ob.fallingItem },
  { name: "sparkle", addr: 0xe027, fn: ob.sparkle },
  { name: "bubble", addr: 0xe117, fn: ob.bubble },
  { name: "bubblepop", addr: 0xe18c, fn: ob.bubblePop },
  { name: "emitter", addr: 0xe622, fn: ob.emitter },
  { name: "dying", addr: 0xe7e3, fn: ob.dying },
  { name: "treasure", addr: 0xe751, fn: ob.treasure },
  { name: "carriable", addr: 0xe8d7, fn: ob.carriable },
  { name: "swinger", addr: 0xaeb9, fn: ob.swinger },
  { name: "decoration", addr: 0xaf3f, fn: ob.decoration },
  { name: "surfdeco", addr: 0xeaf9, fn: ob.surfaceDecoration },
  { name: "attrdeco", addr: 0xeb39, fn: ob.attrDecoration },
  { name: "shimmer", addr: 0xea7d, fn: ob.shimmer },
  { name: "thrown", addr: 0xea9c, fn: ob.thrown },
];
