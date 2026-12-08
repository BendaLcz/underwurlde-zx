import { ZXScreen } from "./zx/zxScreen.ts";
import { Game } from "./game/game.ts";
import { assist } from "./game/assist.ts";
import { ZXBeeper } from "./zx/beeper.ts";
import { createMapView } from "./mapView.ts";
import { createTitleMenu } from "./titleMenu.ts";
import { FONT } from "./game/world.ts";
import { roomStateAddr } from "./game/world.ts";
import { installStrips, setGameText, setLogo } from "./uiArt.ts";
import "./style.css";

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = byId<HTMLCanvasElement>("zx-canvas");
const introPill = byId<HTMLDivElement>("intro-pill");
const pausedBanner = byId<HTMLDivElement>("paused");
const pauseBtn = byId<HTMLButtonElement>("btn-pause");
const muteBtn = byId<HTMLButtonElement>("btn-mute");
const screen = new ZXScreen(canvas);
const crtOverlay = byId<HTMLDivElement>("crt");
const crtBtn = byId<HTMLButtonElement>("btn-crt");
const setLabel = (id: string, text: string): void => setGameText(byId(id), game.m.b, text);
const mapPanel = byId<HTMLDivElement>("map");
const mapCanvas = byId<HTMLCanvasElement>("map-canvas");
const beeper = new ZXBeeper();

/** Raw keyboard half-rows ($FBFE: Q W E R T, $FEFE: shift Z X C V, $F7FE: 1-5, $EFFE: 0-6); bit clear = pressed. */
const rows: Record<number, number> = { 0xfb: 0xff, 0xfe: 0xff, 0x7f: 0xff, 0xf7: 0xff, 0xef: 0xff };
const KEYS: Record<string, [number, number]> = {
  // movement: arrows or WASD (mapped onto the original's Q W E R row); fire: J, E or Ctrl; item: Space;
  // let go of a rope / grab: Shift, Z or X (the original's Caps Shift..V row, read as one flag)
  a: [0xfb, 0], ArrowLeft: [0xfb, 0],
  d: [0xfb, 1], ArrowRight: [0xfb, 1],
  s: [0xfb, 2], ArrowDown: [0xfb, 2],
  w: [0xfb, 3], ArrowUp: [0xfb, 3],
  j: [0xfb, 4], e: [0xfb, 4], Control: [0xfb, 4], " ": [0x7f, 0],
  Shift: [0xfe, 0], z: [0xfe, 1], x: [0xfe, 2],
  "1": [0xf7, 0], "2": [0xf7, 1], "3": [0xf7, 2], "4": [0xf7, 3], "0": [0xef, 0],
};
/**
 * Every input source (a keyboard key, the stick, each on-screen key) keeps its own held bits and the row is the
 * combination of all of them. Otherwise two sources driving the same game key (the stick's up and the JUMP key)
 * would cancel each other.
 */
const sources = new Map<string, Map<number, number>>();
const press = (row: number, bit: number, down: boolean, src = "key"): void => {
  let m = sources.get(src);
  if (!m) sources.set(src, (m = new Map()));
  const cur = m.get(row) ?? 0;
  m.set(row, down ? cur | (1 << bit) : cur & ~(1 << bit));
  let held = 0;
  for (const other of sources.values()) held |= other.get(row) ?? 0;
  rows[row] = 0xff & ~held;
};
const btnSrc = (b: HTMLElement): string => "btn:" + b.dataset.row + ":" + b.dataset.bit;
/** How many times the game has read the keyboard: a tap is held until it has been read at least once. */
let keyReads = 0;
const releasers = new Map<HTMLElement, () => void>();
const pendingReleases: { due: () => boolean; fn: () => void }[] = [];

let last = performance.now();
let acc = 0;
let paused = false;
/** Text in the game's own font (read from the Spectrum memory), white with a black outline, at the size of the in-game text. */
function drawGameText(c: HTMLCanvasElement, text: string): void {
  const pixels: [number, number][] = [];
  Array.from(text).forEach((ch, i) => {
    const glyph = FONT + (ch === " " ? 0x3d : ch.charCodeAt(0)) * 8; // the font keeps its blank in $3D
    for (let r = 0; r < 8; r++) for (let b = 0; b < 8; b++) if ((game.m.b[glyph + r] >> (7 - b)) & 1) pixels.push([1 + i * 8 + b, 1 + r]);
  });
  // crop to the ink so the word (not its character cells) is what gets centred
  const x0 = Math.min(...pixels.map((p) => p[0])) - 1;
  c.width = Math.max(...pixels.map((p) => p[0])) - x0 + 2;
  c.height = 10;
  const ctx = c.getContext("2d")!;
  for (const p of pixels) p[0] -= x0;
  ctx.fillStyle = "#000";
  for (const [x, y] of pixels) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) ctx.fillRect(x + dx, y + dy, 1, 1);
  ctx.fillStyle = "#fff";
  for (const [x, y] of pixels) ctx.fillRect(x, y, 1, 1);
  const k = canvas.getBoundingClientRect().width / 320; // one Spectrum pixel per glyph pixel
  c.style.width = c.width * k + "px";
  c.style.height = c.height * k + "px";
}
const drawPaused = (): void => drawGameText(byId<HTMLCanvasElement>("paused-text"), "PAUSED");
/** The hint under the loading picture, centred in its black strip (Spectrum lines 168-191). */
let introDrawn = false;
function layoutIntro(): void {
  drawGameText(byId<HTMLCanvasElement>("intro-text"), coarse.matches ? "TAP TO CONTINUE" : "PRESS ANY KEY");
  const c = canvas.getBoundingClientRect();
  const st = byId("stage").getBoundingClientRect();
  introPill.style.left = c.left - st.left + c.width / 2 + "px";
  introPill.style.top = c.top - st.top + (c.height * (32 + 180)) / 256 + "px";
}
let mapOpen = false;
let crt = localStorage.getItem("underwurlde-crt") === "1";
/** Scanline overlay: lies exactly over the canvas, one dark line per ZX pixel row. */
function layoutCrt(): void {
  const c = canvas.getBoundingClientRect();
  const s = byId("stage").getBoundingClientRect();
  crtOverlay.style.left = (c.left - s.left) + "px";
  crtOverlay.style.top = (c.top - s.top) + "px";
  crtOverlay.style.width = c.width + "px";
  crtOverlay.style.height = c.height + "px";
  crtOverlay.style.setProperty("--row", String(c.height / 256));
  byId("crt-ui").style.setProperty("--row", String(c.height / 256));
  document.documentElement.style.setProperty("--crt-row", String(c.height / 256));
}
const setCrt = (on: boolean): void => {
  crt = on;
  localStorage.setItem("underwurlde-crt", on ? "1" : "0");
  crtOverlay.hidden = !on;
  canvas.classList.toggle("crt", on);
  document.body.classList.toggle("crt-on", on);
  document.querySelectorAll(".game-text").forEach((el) => el.classList.toggle("crt", on));
  crtBtn.classList.toggle("active", on);
  setLabel("btn-crt-label", on ? "CRT ON" : "CRT OFF");
  if (on) layoutCrt();
};
new ResizeObserver(() => crt && layoutCrt()).observe(canvas);
window.addEventListener("resize", () => {
  if (crt) layoutCrt();
  if (paused) drawPaused();
  introDrawn = false;
});
/** Explored-map view: the rooms the player has entered (the original's visited table at $6000) plus the guardian rooms ($EDF4). */
const mapView = createMapView(mapCanvas, () => ({
  visited: (rx, ry) => game.m.b[roomStateAddr(rx, ry)] !== 0,
  guardians: Array.from({ length: 4 }, (_, i) => ({
    rx: game.m.b[0xedf4 + i * 3],
    ry: game.m.b[0xedf5 + i * 3],
    done: game.m.b[0xedf6 + i * 3] !== 0,
  })),
  player: game.playerRoom,
}));
/** the map was opened from the menu panel, so closing it goes back there */
let mapFromMenu = false;
const setMap = (open: boolean): void => {
  const wasOpen = mapOpen;
  mapOpen = open;
  mapPanel.hidden = !open;
  byId("btn-map").classList.toggle("active", open);
  document.body.classList.toggle("map-open", open);
  last = performance.now();
  if (open) mapView.open();
  if (!open && wasOpen && mapFromMenu) {
    mapFromMenu = false;
    setOptionsOpen(true);
  }
};
const setPaused = (p: boolean): void => {
  paused = p;
  pausedBanner.hidden = !p;
  if (p) drawPaused();
  pauseBtn.classList.toggle("active", p);
  setLabel("btn-pause-label", p ? "RESUME" : "PAUSE");
  last = performance.now();
};
const toggleMute = (): void => {
  beeper.setMuted(!beeper.isMuted());
  muteBtn.classList.toggle("muted", beeper.isMuted());
  muteBtn.classList.toggle("active", !beeper.isMuted());
  setLabel("btn-mute-label", beeper.isMuted() ? "SOUND OFF" : "SOUND ON");
};

const onKey = (e: KeyboardEvent, down: boolean): void => {
  // the shortcuts work on every screen; the browser's own use of these keys is suppressed
  if (e.key === "F1" || e.key === "F2" || e.key === "F3") {
    e.preventDefault();
    if (!down || e.repeat) return;
    if (e.key === "F2") toggleMute();
    else if (e.key === "F3") setCrt(!crt);
    else if (game.phase === "play" && !document.body.classList.contains("options-open")) setPaused(!paused);
    return;
  }
  if (game.phase === "loading") {
    if (down && !["Shift", "Control", "Alt", "Meta"].includes(e.key)) game.dismissIntro();
    return;
  }
  const lower = e.key.toLowerCase();
  if (down && game.phase === "title" && !e.ctrlKey && !e.altKey && !e.metaKey && titleMenu.key(e.key)) {
    e.preventDefault();
    return;
  }
  if (down && mapOpen && (e.key === "+" || e.key === "=")) return mapView.zoomIn();
  if (down && mapOpen && (e.key === "-" || e.key === "_")) return mapView.zoomOut();
  if (down && mapOpen && e.key === "0") return mapView.reset();
  if (down && !e.repeat && e.key === "Tab") {
    e.preventDefault();
    if (game.phase !== "play") return;
    if (document.body.classList.contains("options-open")) {
      setOptionsOpen(false);
      mapFromMenu = true;
    }
    return setMap(!mapOpen);
  }
  if (down && !e.repeat && e.key === "Escape") {
    if (mapOpen) return setMap(false);
    if (assistOpen()) return setAssistOpen(false);
    if (game.phase !== "play") return;
    return coarse.matches ? setOptionsOpen(!document.body.classList.contains("options-open")) : setPaused(!paused);
    return;
  }
  if (down && !e.repeat && lower === "p" && game.phase === "play" && !document.body.classList.contains("options-open")) return setPaused(!paused);
  const k = KEYS[e.key] ?? KEYS[lower];
  if (!k) return;
  e.preventDefault();
  press(k[0], k[1], down, "k:" + lower);
};
window.addEventListener("keydown", (e) => onKey(e, true));
window.addEventListener("keyup", (e) => onKey(e, false));
const coarse = window.matchMedia("(pointer: coarse)");
const portrait = window.matchMedia("(pointer: coarse) and (orientation: portrait)");
// One set of buttons: in the top bar on desktop, in the pause window on touch devices.
const toolbar = document.querySelector<HTMLElement>(".toolbar")!;
const placeToolbar = (): void => {
  if (coarse.matches) byId("options-panel").insertBefore(toolbar, byId("btn-options-close"));
  else {
    setOptionsOpen(false);
    document.querySelector(".top-bar")!.appendChild(toolbar);
  }
};
coarse.addEventListener("change", placeToolbar);
// a click must not leave the focus on a button, where Space (the game's item key) would press it again
toolbar.addEventListener("mousedown", (ev) => ev.preventDefault());
// On a phone, leaving the app (or the screen turning off) opens the options panel, which pauses the game.
window.addEventListener("blur", () => {
  if (game.phase !== "play") return;
  if (coarse.matches) setOptionsOpen(true);
  else setPaused(true);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearTouch();
    if (coarse.matches && game.phase === "play") setOptionsOpen(true);
  }
});
pauseBtn.addEventListener("click", () => setPaused(!paused));
muteBtn.addEventListener("click", toggleMute);
crtBtn.addEventListener("click", () => setCrt(!crt));
byId("btn-map").addEventListener("click", () => {
  if (document.body.classList.contains("options-open")) {
    setOptionsOpen(false);
    mapFromMenu = true;
    setMap(true);
  } else setMap(!mapOpen);
});
byId("map-close").addEventListener("click", () => setMap(false));
byId("map-zoom-in").addEventListener("click", () => mapView.zoomIn());
byId("map-zoom-out").addEventListener("click", () => mapView.zoomOut());
byId("map-centre").addEventListener("click", () => mapView.reset());
// ---- Fullscreen and landscape (phones) ----
const fsBtn = byId<HTMLButtonElement>("btn-full");
const forceLandscapeBtn = byId<HTMLButtonElement>("btn-force-landscape");
const standaloneQuery = window.matchMedia("(display-mode: standalone)");
const launchedInAppFullscreen = window.matchMedia("(display-mode: fullscreen)").matches && !document.fullscreenElement;
const isInstalledApp = (): boolean =>
  launchedInAppFullscreen || standaloneQuery.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const canUseFullscreen = (): boolean => {
  const d = document as Document & { webkitFullscreenEnabled?: boolean };
  return Boolean(d.fullscreenEnabled || d.webkitFullscreenEnabled);
};
async function tryLockLandscape(): Promise<void> {
  const o = window.screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  try {
    await o?.lock?.("landscape");
  } catch {
    // refused outside fullscreen / an installed app
  }
}
async function enterFullscreenLandscape(): Promise<void> {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: "hide" });
    await tryLockLandscape();
  } catch {
    // request denied
  }
}
const syncFsButtons = (): void => {
  const hide = isInstalledApp() || !canUseFullscreen();
  fsBtn.hidden = hide;
  forceLandscapeBtn.hidden = hide;
};
syncFsButtons();
standaloneQuery.addEventListener?.("change", syncFsButtons);
if (isInstalledApp()) void tryLockLandscape();
fsBtn.addEventListener("click", () => {
  fsBtn.blur();
  if (document.fullscreenElement) void document.exitFullscreen();
  else void enterFullscreenLandscape();
});
forceLandscapeBtn.addEventListener("click", () => {
  beeper.unlock();
  void enterFullscreenLandscape();
});
document.addEventListener("fullscreenchange", () => {
  fsBtn.classList.toggle("active", Boolean(document.fullscreenElement));
});
// In fullscreen, Chrome/Edge let the page capture keys such as Ctrl+W (fire + jump) instead of closing the tab.
document.addEventListener("fullscreenchange", () => {
  const kb = (navigator as unknown as { keyboard?: { lock(keys?: string[]): Promise<void>; unlock(): void } }).keyboard;
  if (!kb) return;
  if (document.fullscreenElement) void kb.lock(["KeyW", "KeyA", "KeyS", "KeyD", "ControlLeft", "ControlRight"]).catch(() => {});
  else kb.unlock();
});

// Sound can only start after a user gesture.
const unlock = (): void => beeper.unlock();
window.addEventListener("keydown", unlock);
window.addEventListener("pointerdown", unlock);
window.addEventListener("pointerdown", () => game.dismissIntro());

function assistOpen(): boolean {
  return document.body.classList.contains("assist-open");
}
function setAssistOpen(open: boolean): void {
  document.body.classList.toggle("assist-open", open);
  byId("btn-assist").setAttribute("aria-expanded", String(open));
}

// ---- Options panel (phones): the toolbar and map live behind a MENU key; opening it pauses the game ----
function setOptionsOpen(open: boolean): void {
  if (document.body.classList.contains("options-open") === open) return;
  document.body.classList.toggle("options-open", open);
  if (!open) disarmExit();
  if (open) {
    clearTouch();
    setMap(false);
  }
  setPaused(open);
}
// The MENU key opens on release, however long it was held (a long press used to start the browser's own long-press
// handling, which swallowed the click and left the key looking pressed).
const optionsBtn = byId("btn-options");
const openOptions = (): void => {
  optionsBtn.classList.remove("pressed");
  beeper.unlock();
  setOptionsOpen(true);
};
optionsBtn.addEventListener("pointerdown", (ev) => {
  optionsBtn.setPointerCapture(ev.pointerId);
  optionsBtn.classList.add("pressed");
});
optionsBtn.addEventListener("pointerup", (ev) => {
  if (optionsBtn.hasPointerCapture(ev.pointerId)) optionsBtn.releasePointerCapture(ev.pointerId);
  openOptions();
});
for (const type of ["pointercancel", "lostpointercapture"]) optionsBtn.addEventListener(type, () => optionsBtn.classList.remove("pressed"));
optionsBtn.addEventListener("touchstart", (ev) => ev.preventDefault(), { passive: false });
optionsBtn.addEventListener("contextmenu", (ev) => ev.preventDefault());
optionsBtn.addEventListener("click", openOptions); // keyboard (Enter/Space on the focused key)
byId("btn-options-close").addEventListener("click", () => setOptionsOpen(false));
// On a phone EXIT TO MENU needs a second tap, so a stray touch can't end the run (not needed with a mouse).
let exitArmed: number | undefined;
const disarmExit = (): void => {
  clearTimeout(exitArmed);
  exitArmed = undefined;
  byId("btn-menu").classList.remove("armed");
  setLabel("btn-menu-label", "EXIT TO MENU");
};
byId("btn-menu").addEventListener("click", () => {
  byId("btn-menu").blur();
  if (coarse.matches && document.body.classList.contains("options-open") && exitArmed === undefined) {
    byId("btn-menu").classList.add("armed");
    setLabel("btn-menu-label", "TAP AGAIN TO CONFIRM");
    exitArmed = window.setTimeout(disarmExit, 3000);
    return;
  }
  disarmExit();
  setOptionsOpen(false);
  setMap(false);
  setPaused(false);
  clearTouch();
  setAutoFire(false);
  game.returnToMenu();
  titleMenu?.reset();
});
byId("options-backdrop").addEventListener("click", () => setOptionsOpen(false));

// ---- Virtual joystick: 8-way, mapped onto the left/right/down/up keys ----
const jumpBtn = byId<HTMLButtonElement>("touch-jump");
// On the rope the big key is LET GO (jumping is impossible there anyway; climbing is the stick's job).
let jumpIsLetGo = false;
const fireBtn = byId<HTMLButtonElement>("touch-fire");
// FIRE is a toggle: the original fires again and again while its key is held, so a latched key is an auto-fire.
let autoFire = false;
const setAutoFire = (on: boolean): void => {
  autoFire = on;
  press(0xfb, 4, on, "auto");
  fireBtn.classList.toggle("latched", on);
  fireBtn.setAttribute("aria-pressed", String(on));
};
fireBtn.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  beeper.unlock();
  setAutoFire(!autoFire);
});
const joystick = byId<HTMLDivElement>("joystick");
const joystickKnob = byId<HTMLDivElement>("joystick-knob");
const touchControls = byId<HTMLElement>("touch");
const STICK_KEYS: [number, number][] = [[0xfb, 0], [0xfb, 1], [0xfb, 2], [0xfb, 3]]; // left, right, down, up
const STICK_CLASSES = ["dir-left", "dir-right", "dir-down", "dir-up"];
const stickPointers = new Map<number, { x: number; y: number; t: number }>();
const stickOrigin = new Set<number>();
let stickRaw = 0;
/** The stick's up and down only count on the rope (climbing); off it, jumping is the JUMP key's job. */
const effectiveStick = (mask: number): number => (game.onRope ? mask : mask & ~(4 | 8));
function setStickDirection(mask: number): void {
  stickRaw = mask;
  mask = effectiveStick(mask);
  for (let i = 0; i < 4; i++) {
    const on = (mask & (1 << i)) !== 0;
    press(STICK_KEYS[i][0], STICK_KEYS[i][1], on, "stick");
    joystick.classList.toggle(STICK_CLASSES[i], on);
  }
}
function applyStick(clientX: number, clientY: number): void {
  const rect = joystick.getBoundingClientRect();
  const travel = rect.width * 0.32;
  let dx = clientX - (rect.left + rect.width / 2);
  let dy = clientY - (rect.top + rect.height / 2);
  const dist = Math.hypot(dx, dy);
  let mask = 0;
  if (dist > travel * 0.35) {
    // wide cardinal zones: a diagonal needs 30-60 degrees, so aiming straight stays purely horizontal or vertical
    const nx = dx / dist;
    const ny = dy / dist;
    // Sideways is easy to reach, up (jump) needs a clear upward push: a thumb drifting a little above the
    // horizontal must still just walk.
    if (nx < -0.45) mask |= 1;
    if (nx > 0.45) mask |= 2;
    if (ny > 0.55) mask |= 4;
    if (ny < -0.68) mask |= 8;
  }
  setStickDirection(mask);
  if (dist > travel) {
    dx = (dx / dist) * travel;
    dy = (dy / dist) * travel;
  }
  joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
}
/** Follow the most recently moved finger on the stick, or go neutral when none is left. */
function refreshStick(): void {
  let best: { x: number; y: number; t: number } | null = null;
  for (const p of stickPointers.values()) if (!best || p.t > best.t) best = p;
  if (best) {
    joystick.classList.add("stick-active");
    applyStick(best.x, best.y);
  } else {
    joystick.classList.remove("stick-active");
    setStickDirection(0);
    joystickKnob.style.transform = "";
  }
}
function clearTouch(): void {
  stickPointers.clear();
  stickOrigin.clear();
  refreshStick();
  for (const b of document.querySelectorAll<HTMLButtonElement>("button.on[data-row]")) releasers.get(b)?.();
  for (const p of pendingReleases.splice(0)) p.fn();
}
const addStickPointer = (ev: PointerEvent): void => {
  stickOrigin.add(ev.pointerId);
  stickPointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, t: ev.timeStamp });
  joystick.classList.add("stick-active");
  applyStick(ev.clientX, ev.clientY);
};
joystick.addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  beeper.unlock();
  addStickPointer(ev);
  joystick.setPointerCapture(ev.pointerId);
});
// A thumb that slid off the stick and was swapped for a new touch id is adopted again if it lands near the stick.
window.addEventListener("pointerdown", (ev) => {
  if (ev.pointerType !== "touch" || stickPointers.has(ev.pointerId) || touchControls.classList.contains("pads-hidden")) return;
  if (document.body.classList.contains("options-open")) return;
  const target = ev.target as Element | null;
  if (target && (joystick.contains(target) || target.closest(".key-cluster, .options-btn"))) return;
  const r = joystick.getBoundingClientRect();
  if (Math.hypot(ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2)) <= r.width) addStickPointer(ev);
});
window.addEventListener("pointermove", (ev) => {
  let p = stickPointers.get(ev.pointerId);
  if (!p) {
    if (!stickOrigin.has(ev.pointerId)) return;
    p = { x: ev.clientX, y: ev.clientY, t: ev.timeStamp }; // dropped by mistake but still moving: take it back
    stickPointers.set(ev.pointerId, p);
  }
  p.x = ev.clientX;
  p.y = ev.clientY;
  p.t = ev.timeStamp;
  applyStick(ev.clientX, ev.clientY);
});
const releaseStick = (ev: PointerEvent): void => {
  stickOrigin.delete(ev.pointerId);
  if (stickPointers.delete(ev.pointerId)) refreshStick();
};
window.addEventListener("pointerup", releaseStick);
window.addEventListener("pointercancel", releaseStick);
// The browser must not take over touches on the controls (scrolling or gestures would cancel the pointer mid-drag).
// (not on the MENU key: cancelling touchstart would also cancel its click)
for (const el of document.querySelectorAll<HTMLElement>("#joystick, .key-cluster button")) {
  for (const type of ["touchstart", "touchmove"] as const) el.addEventListener(type, (ev) => ev.preventDefault(), { passive: false });
}
if (coarse.matches) {
  window.addEventListener("contextmenu", (ev) => ev.preventDefault());
  document.addEventListener("selectstart", (ev) => ev.preventDefault());
}

// On-screen buttons use pointer events so several fingers can hold different buttons.
for (const b of document.querySelectorAll<HTMLButtonElement>("button[data-row]")) {
  // the key a button stands for is read when it is pressed (the JUMP key turns into LET GO on the rope)
  let held: { row: number; bit: number; src: string } | null = null;
  let downReads = 0;
  let deferred = false;
  const release = (): void => {
    deferred = false;
    if (held) press(held.row, held.bit, false, held.src);
    held = null;
    b.classList.remove("on");
  };
  releasers.set(b, release);
  b.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    if (held) release();
    held = { row: Number(b.dataset.row), bit: Number(b.dataset.bit), src: btnSrc(b) };
    press(held.row, held.bit, true, held.src);
    downReads = keyReads;
    b.classList.add("on");
  });
  const up = (e: Event): void => {
    e.preventDefault();
    if (!held || deferred) return;
    if (keyReads !== downReads) return release();
    // a tap shorter than one pass of the game's loop would never be seen: hold it until the game has read the keys
    deferred = true;
    const t0 = performance.now();
    pendingReleases.push({ due: () => keyReads !== downReads || performance.now() - t0 > 250, fn: release });
  };
  for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(t, up);
}

const game = new Game(
  {
    keyboard: (sel) => {
      keyReads++;
      return rows[sel] ?? 0xff;
    },
    kempston: () => 0,
    tone: (loops, cycles) => beeper.tone(loops, cycles),
  },
  true,
);

// The shell's lettering and artwork come from the game, so they are filled in once it exists.
installStrips();
setLogo(byId("panel-logo"));
for (const el of document.querySelectorAll<HTMLElement>("[data-gt]")) setGameText(el, game.m.b, el.textContent ?? "");
setCrt(crt);
placeToolbar();

// ---- ASSIST MODE: switches for an easier game, remembered; outside a game only. A drop-down panel on desktop, a page of
// the title menu's OPTIONS on touch devices ----
const ASSIST_KEYS = [["lives", "INFINITE LIVES"], ["gems", "INFINITE GEMS"], ["noEnemies", "NO ENEMIES"]] as const;
type AssistKey = keyof typeof assist;
function setAssist(k: AssistKey, on: boolean): void {
  assist[k] = on;
  localStorage.setItem("underwurlde-assist-" + k, on ? "1" : "0");
  byId("btn-assist-" + k).classList.toggle("active", on);
  setLabel("btn-assist-" + k + "-label", ASSIST_KEYS.find(([key]) => key === k)![1] + (on ? " ON" : " OFF"));
  const any = ASSIST_KEYS.some(([key]) => assist[key]);
  byId("btn-assist").classList.toggle("active", any);
  setLabel("btn-assist-label", any ? "ASSIST MODE ON" : "ASSIST MODE OFF");
}
for (const [k] of ASSIST_KEYS) {
  setAssist(k, localStorage.getItem("underwurlde-assist-" + k) === "1");
  byId("btn-assist-" + k).addEventListener("click", () => setAssist(k, !assist[k]));
}
byId("btn-assist").addEventListener("click", () => setAssistOpen(!assistOpen()));
// the panel also goes with a click elsewhere (and with Escape, see the key handler)
window.addEventListener("pointerdown", (ev) => {
  if (assistOpen() && !(ev.target instanceof Element && ev.target.closest(".assist-wrap"))) setAssistOpen(false);
});

// The selection menu is drawn on the Spectrum screen and operated by tapping, clicking or the keyboard (START GAME / OPTIONS / QUIT).
const titleMenu = createTitleMenu(game, {
      desktop: () => !coarse.matches,
      assist: (k) => assist[k],
      toggleAssist: (k) => setAssist(k, !assist[k]),
      standalone: isInstalledApp,
      soundOn: () => !beeper.isMuted(),
      toggleSound: toggleMute,
      crtOn: () => crt,
      toggleCrt: () => setCrt(!crt),
      canFullscreen: canUseFullscreen,
      fullscreenOn: () => Boolean(document.fullscreenElement),
      toggleFullscreen: () => (document.fullscreenElement ? void document.exitFullscreen() : void enterFullscreenLandscape()),
      quit: () => window.close(),
      unlock: () => beeper.unlock(),
    });
game.centredText = coarse.matches; // touch devices get the centred game over / victory texts
canvas.addEventListener("pointerdown", (ev) => {
  if (game.phase !== "title") return;
  const r = canvas.getBoundingClientRect();
  const x = ((ev.clientX - r.left - canvas.clientLeft) / canvas.clientWidth) * 320 - 32;
  const y = ((ev.clientY - r.top - canvas.clientTop) / canvas.clientHeight) * 256 - 32;
  titleMenu.tap(x, y);
});

function loop(now: number): void {
  if (paused || mapOpen || portrait.matches) acc = 0;
  else acc += Math.min(now - last, 100);
  last = now;
  while (acc >= 20) {
    game.runFrame();
    screen.tickFlash(); // the ULA's FLASH attribute: 16 frames normal, 16 inverted
    beeper.flush();
    acc -= 20;
  }
  for (let i = pendingReleases.length - 1; i >= 0; i--) {
    if (pendingReleases[i].due()) pendingReleases.splice(i, 1)[0].fn();
  }
  document.body.classList.toggle("play-phase", game.phase === "play");
  if (game.phase === "play" && assistOpen()) setAssistOpen(false);
  // the shell takes the colours of the part of the world the player is in: the caves are map rows 16 and below
  const depth = game.playerRoom[1];
  document.body.classList.toggle("cave", game.phase === "play" && depth >= 16 && depth !== 0xff);
  touchControls.classList.toggle("pads-hidden", game.phase !== "play" || paused || mapOpen);
  const onRope = game.onRope;
  if (stickPointers.size > 0) setStickDirection(stickRaw); // re-apply: stick-up depends on being on the rope
  joystick.classList.toggle("no-up", !onRope);
  if (autoFire && game.phase !== "play") setAutoFire(false);
  if (onRope !== jumpIsLetGo) {
    jumpIsLetGo = onRope;
    releasers.get(jumpBtn)?.(); // a thumb already on the key must lift and tap again, so it cannot let go by accident
    jumpBtn.dataset.row = onRope ? "254" : "251";
    jumpBtn.dataset.bit = onRope ? "0" : "3";
    jumpBtn.classList.toggle("letgo-mode", onRope);
    setLabel("touch-jump-label", onRope ? "LET GO" : "JUMP");
    jumpBtn.setAttribute("aria-label", onRope ? "Let go of the rope" : "Jump");
  }
  introPill.hidden = game.phase !== "loading";
  if (!introPill.hidden && !introDrawn) {
    layoutIntro();
    introDrawn = true;
  }
  screen.render(game.m.b);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// PWA offline support (production builds)
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register("./sw.js");
      const ready = await navigator.serviceWorker.ready;
      const urls = performance.getEntriesByType("resource").map((r) => r.name);
      (ready.active || reg.active)?.postMessage({ type: "CACHE_URLS", urls });
    } catch {
      // Service workers unavailable (e.g. non-HTTPS LAN dev): the game still runs.
    }
  });
}
