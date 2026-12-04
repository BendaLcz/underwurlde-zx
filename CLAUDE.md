# Underwurlde remake — working notes

Faithful TypeScript port of the 1984 ZX Spectrum game, hand-ported from the disassembled Z80 code (see README.md
for layout, controls and commands). Original addresses are kept in names and comments (`$8F1A` = player, etc.).

## State
Everything is ported and playable: all object handlers, rooms, rope, grab-and-carry, guardians, title/menu, game
over, win room, beeper, touch UI, map drawer, CRT overlay, PWA, measured handler timings. `npm test` and
`npm run build` pass. The owner is comparing play against the original and will report differences.

## Workflow
- Differential testing is the oracle: `tools/handler_ref.mjs` / `rooms_ref.mjs` / `sprites_ref.mjs` / `enter_ref.mjs`
  record the original (Z80 emulator in `tools/`, loads `Underwurlde.tap` via `work/ram.bin`) and `tests/` replay
  against the TS port. When a behaviour differs from the original, first reproduce it in the emulator, then fix the
  port and add a sample.
- `tools/sec.mjs <from-hex> <to-hex>` prints the trace-driven listing; `work/static.txt` holds the whole listing.
- Run TS tests with `node --experimental-strip-types tests/<name>.test.ts` (imports use `.ts` extensions; no TS
  parameter properties).
- Large generated files: use the Write tool rather than long shell heredocs; avoid template literals inside
  `node -e` shell strings.
- This folder is not a git repository.

## Known gaps
Kill noise (`$A131`) approximated; randomness (Z80 R register) approximated from frame/cycle counters; one accepted
`arc` test mismatch (timing-dependent random ledge layout). The CPU clock is stalled during sounds (like the original) and
handler costs carry a 5% allowance for 48K contention and the ROM interrupt (`HW_OVERHEAD` in `game.ts`).
