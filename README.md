# Underwurlde (ZX Spectrum, 1984) — TypeScript remake

A faithful port of Ultimate Play The Game's *Underwurlde* that runs in the browser on desktop and mobile
(installable PWA, offline, touch controls, 1-bit beeper sound).

The game logic is not a re-imagining: the original Z80 code was disassembled and hand-ported to readable
TypeScript, routine by routine, with the original memory layout and addresses kept (`$8F1A` is still the player,
`$6000` the room state, and so on). Every ported routine is checked against the original running in a small Z80
emulator.

## Run

```
npm install
npm run dev        # dev server (also reachable from a phone on the LAN)
npm run build      # type-check, production build and service worker in dist/
npm run preview
npm test           # differential tests against the reference emulator traces
```

## Releases

The version lives only in `package.json` (and the lockfile header). The build stamps it into `dist/sw.js` as the offline cache name, so installed copies refresh on every release. **Bump it before each deploy** (1.0.0 is the first release; then 1.0.1, 1.0.2, ...): `npm version patch --no-git-tag-version`.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Left / right | A or ←, D or → | Joystick left/right |
| Jump / climb up | W or ↑ | JUMP key; joystick up only climbs the rope |
| Down | S or ↓ | Joystick down |
| Fire weapon | J, E or Ctrl | AUTO FIRE key (tap on, tap off) |
| Let go of a rope | Z, X or Shift | the JUMP key becomes LET GO on the rope |
| Cycle carried weapon | Space | ITEM |
| Title screen | Space, Enter, 0 or a click on the prompt starts | Tap START GAME / OPTIONS (/ QUIT in the installed app) |
| Sound, CRT, fullscreen; pause, map, exit (in a game) | Buttons in the top bar | MENU key, top right |
| Assist mode (outside a game) | ASSIST MODE button in the top bar | OPTIONS on the title screen |
| Pause / sound / CRT / map | F1 (or P, Esc) / F2 / F3 / Tab | in the menu |

The game pauses when the window loses focus.

**Assist mode** switches on the well-known pokes: infinite lives, infinite gem power (once a gem is picked up) and no
enemies (no creatures fly into the rooms; the guardians stay). The settings are remembered.

## Layout

- `src/game/` — the port. `game.ts` is the object scheduler (the loop at `$9207`) and the title / play / ending /
  game over states; the rest are the behaviour handlers: `player*.ts`, `rope.ts`, `grab.ts`, `monsters.ts`,
  `objects.ts`, `guardians.ts`, room drawing in `world.ts` / `room.ts`, `title.ts`, `sound.ts`.
- `src/uiArt.ts` — the shell's lettering and the castle / cave strips, taken from the game's font and room renderer.
- `src/zx/` — the screen renderer (256×192 bitmap plus attributes) and the beeper.
- `src/main.ts` — keyboard, touch buttons, pause / mute, service worker registration.
- `tools/` — analysis scripts (Node): a Z80 emulator, `.tap` reader, disassembler and listing generator, and the
  reference recorders (`handler_ref.mjs`, `rooms_ref.mjs`, `sprites_ref.mjs`, `enter_ref.mjs`) that produce the
  samples the tests replay. `make_icons.ts` renders the PWA icons, `make_map.ts` the room sheet (`src/assets/map.png`) used by the map drawer.
- `tests/` — replay of the reference samples for every handler, room drawing, sprites and room entry; a fuzz test
  with random input and teleports; title and ending checks.

The reference material (`Underwurlde.tap`, `Underwurlde.png`, `work/`) is only needed to regenerate the samples and
is not part of the shipped bundle.

## Fidelity and known gaps

- Timing: the scheduler runs on a virtual T-state clock with handler costs measured on the reference emulator (`tools/handler_time.mjs`, `src/game/timing.ts`). The object loop takes 2.20 frames per pass, the same median as the original.
- The original takes some randomness from the Z80 refresh register; here it is derived from the frame and cycle
  counters.
- Sound follows the original tone routine, but the "kill" noise reads ROM bytes in the original and is only
  approximated; the original also stalled the CPU while a sound played, which is not modelled.

## Credits

*Underwurlde* © 1984 Ultimate Play The Game / A.C.G. This is a fan project for study and preservation; the original
game data is not redistributed beyond what the port needs to run.
