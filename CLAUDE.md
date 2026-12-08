# Underwurlde remake — working notes

Faithful TypeScript port of the 1984 ZX Spectrum game, hand-ported from the disassembled Z80 code (see README.md
for layout, controls and commands). Original addresses are kept in names and comments (`$8F1A` = player, etc.).

## State
Everything is ported and playable: all object handlers, rooms, rope, grab-and-carry, guardians, title/menu, game
over, win room, beeper, touch UI, desktop toolbar, map drawer, CRT overlay, PWA, assist mode, measured handler
timings. `npm test` and `npm run build` pass. The owner is comparing play against the original and will report
differences.

## UI (agreed with the owner; ask before changing the look)
- Two looks, switched by `body.cave` (map rows 16 and below, during play): red frames in the castle, yellow in the
  caves; the content of the controls is white in both. In use is shown by brightness only (faded at rest, solid when
  used), never by another hue. Auto fire also fills dark. Tapping a pause window row does not flash.
- Touch controls are quiet: a notched pixel frame with joined corners on black, no ceiling or floor art on them. The
  pause window does carry the area's ceiling and floor (`uiArt.ts` draws them with the game's own room renderer).
- Desktop (`pointer: fine`): one set of buttons, moved by `placeToolbar` into the top bar (touch: into the pause window),
  in the `../draconus-zx` order with its keys and tooltips (F1 pause, F2 sound, F3 CRT, Tab map). White bar and picture
  frames, the page's font for the UNDERWURLDE title, a blinking PRESS SPACE TO START on the title screen.
- The touch title menu has no castle art, and the rotate prompt has no area theme (white frame; yellow, white, cyan).
- Assist mode (`game/assist.ts`) is the three pokes (lives, gems, no enemies), changeable outside a game only: a panel
  on desktop, a page under the title menu's OPTIONS on touch.

## Git and releases
- `main` pushed to GitHub deploys to GitHub Pages. Bump the version first (see README, Releases).
- `Underwurlde.tap` and `Underwurlde.png` are ignored and were removed from the history; never add them back.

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
- Checking looks: headless Chrome `--screenshot` of a built scratch copy with a small driver appended to `main.ts`
  (remote debugging is blocked on this machine). Touch layout: `--blink-settings=primaryPointerType=2,
  availablePointerTypes=2,primaryHoverType=1,availableHoverTypes=1`. Leave out `--disable-gpu` when judging the CRT
  blur, which does not render without it.

## Known gaps
Kill noise (`$A131`) approximated; randomness (Z80 R register) approximated from frame/cycle counters; one accepted
`arc` test mismatch (timing-dependent random ledge layout). The CPU clock is stalled during sounds (like the original) and
handler costs carry a 5% allowance for 48K contention and the ROM interrupt (`HW_OVERHEAD` in `game.ts`).
