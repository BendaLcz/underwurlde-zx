/**
 * T-states the original spends in each behaviour handler (measured with tools/handler_time.mjs on the reference
 * emulator: median from the `jp (hl)` at $9219 to the handler's return), as [no sprite redrawn, sprite redrawn].
 */
const COSTS: Record<number, [number, number]> = {
  0xa433: [17265, 17265], // player
  0xa5f1: [15108, 15108], // rise
  0xa6a6: [18597, 18597], // arc
  0xa925: [15369, 15369], // fall
  0xa316: [41439, 41439], // rope (draws two lines)
  0xaa4c: [7368, 7368], // rope object
  0xaeb9: [23119, 23119], // swinger
  0xaf3f: [1522, 1522], // decoration
  0xb079: [570, 19926], // chaser
  0xb3d8: [568, 21870], // bouncer
  0xe117: [338, 12311], // bubble
  0xe18c: [5435, 10137], // bubble pop
  0xe622: [1643, 1643], // emitter
  0xe751: [107, 1536], // treasure
  0xe7e3: [11236, 11236], // dying
  0xe8d7: [514, 1641], // carriable
  0xeaf9: [2593, 2593], // surface decoration
  0xeb39: [1724, 1724], // attribute decoration
  0xecca: [21178, 21178], // guardian
  0xed2e: [1836, 1836], // pyramid
  // measured with injected objects (INJECT=<ids> tools/handler_time.mjs)
  0xe2cb: [19504, 19504], // carrier
  0xe570: [13866, 13866], // carried player
  0xee66: [689, 23636], // guard
  0xb57a: [250, 10197], // projectile
  0xdee8: [4141, 7088], // two-frame animation
  0xdf15: [183, 18038], // four-frame animation
  0xdf98: [1184, 22022], // falling item
  0xe027: [183, 12470], // sparkle
  0xea7d: [303, 13212], // shimmer
  0xea9c: [193, 8373], // thrown weapon
};

/** Fixed part of a step around the handler: the dispatch before `jp (hl)` and the bookkeeping after it. */
const OVERHEAD = 252;
const DEFAULT = 3000;

export function handlerCost(addr: number, draws: number): number {
  const c = COSTS[addr];
  return (c ? c[draws > 0 ? 1 : 0] : DEFAULT) + OVERHEAD;
}
