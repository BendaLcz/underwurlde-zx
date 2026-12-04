import { REAL, WALLS } from "./assets/mapdata.ts";

/** World units: one room tile. The view is drawn straight onto a viewport-sized canvas, so zooming stays crisp. */
const TW = 32;
const TH = 22;
const COLS = 16;
const ROWS = 52;
const MAX_ZOOM = 8; // device pixels... in CSS px per world unit

/** The guardian marker, one character per pixel. */
export const SKULL = [
  "..#####..",
  ".#######.",
  "##.###.##",
  "##.###.##",
  ".#######.",
  "..#####..",
  "..#.#.#..",
];

export interface MapState {
  visited(rx: number, ry: number): boolean;
  /** Rooms holding a cavern guardian: `done` once it has been killed. */
  guardians: { rx: number; ry: number; done: boolean }[];
  player: [number, number];
}

const isReal = (i: number): boolean => ((parseInt(REAL[i >> 2], 16) >> (3 - (i & 3))) & 1) === 1;
const walls = (i: number): number => parseInt(WALLS.substr(i * 2, 2), 16);

export function createMapView(canvas: HTMLCanvasElement, getState: () => MapState) {
  const ctx = canvas.getContext("2d")!;
  let zoom = 3; // CSS px per world unit
  let ox = 0; // world position of the viewport's top-left
  let oy = 0;
  let w = 0;
  let h = 0;
  let blink = 0;

  const minZoom = (): number => Math.max(0.5, Math.min(w / (COLS * TW), 1.5));
  const clamp = (): void => {
    zoom = Math.min(MAX_ZOOM, Math.max(minZoom(), zoom));
    const vw = w / zoom;
    const vh = h / zoom;
    // keep the map covering the viewport, or centred when it is smaller than it
    ox = vw >= COLS * TW ? (COLS * TW - vw) / 2 : Math.min(COLS * TW - vw, Math.max(0, ox));
    oy = vh >= ROWS * TH ? (ROWS * TH - vh) / 2 : Math.min(ROWS * TH - vh, Math.max(0, oy));
  };

  function resize(): void {
    const dpr = window.devicePixelRatio || 1;
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
  }

  function draw(): void {
    if (!w || !h) return;
    const st = getState();
    const dpr = canvas.width / w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, -ox * zoom * dpr, -oy * zoom * dpr);
    const x0 = Math.max(0, Math.floor(ox / TW));
    const x1 = Math.min(COLS - 1, Math.floor((ox + w / zoom) / TW));
    const y0 = Math.max(0, Math.floor(oy / TH));
    const y1 = Math.min(ROWS - 1, Math.floor((oy + h / zoom) / TH));
    ctx.lineCap = "butt";
    for (let ry = y0; ry <= y1; ry++) {
      for (let rx = x0; rx <= x1; rx++) {
        const i = ry * COLS + rx;
        if (!isReal(i) || !st.visited(rx, ry)) continue;
        drawRoom(rx * TW, ry * TH, walls(i), ry < 16 ? "#00d7d7" : "#d7d700");
      }
    }
    for (const g of st.guardians) if (st.visited(g.rx, g.ry)) drawGuardian(g.rx * TW, g.ry * TH, g.done);
    const [px, py] = st.player;
    const lit = Math.floor(blink / 400) % 2 === 0;
    ctx.strokeStyle = lit ? "#fff" : "#d70000";
    ctx.lineWidth = 2;
    ctx.strokeRect(px * TW + 1, py * TH + 1, TW - 2, TH - 2);
  }

  function drawRoom(x: number, y: number, mk: number, colour: string): void {
    const t = 2; // wall thickness in world units
    const m = 1; // margin so neighbouring walls stay apart
    const iw = TW - 2 * m;
    const ih = TH - 2 * m;
    const cw = iw * 0.1; // corner pieces
    const ch = ih * 0.18;
        ctx.fillStyle = colour;
    const has = (b: number): boolean => ((mk >> b) & 1) === 1;
    if (has(0)) ctx.fillRect(x + m + cw, y + m, iw - 2 * cw, t);
    if (has(4)) ctx.fillRect(x + m + cw, y + m + ih - t, iw - 2 * cw, t);
    if (has(6)) ctx.fillRect(x + m, y + m + ch, t, ih - 2 * ch);
    if (has(2)) ctx.fillRect(x + m + iw - t, y + m + ch, t, ih - 2 * ch);
    if (has(7)) { ctx.fillRect(x + m, y + m, cw, t); ctx.fillRect(x + m, y + m, t, ch); }
    if (has(1)) { ctx.fillRect(x + m + iw - cw, y + m, cw, t); ctx.fillRect(x + m + iw - t, y + m, t, ch); }
    if (has(5)) { ctx.fillRect(x + m, y + m + ih - t, cw, t); ctx.fillRect(x + m, y + m + ih - ch, t, ch); }
    if (has(3)) { ctx.fillRect(x + m + iw - cw, y + m + ih - t, cw, t); ctx.fillRect(x + m + iw - t, y + m + ih - ch, t, ch); }
  }

  /** A guardian marker: a pixel skull, grey with a cross once the guardian is dead. */
  function drawGuardian(x: number, y: number, done: boolean): void {
    const u = 1.25; // world units per skull pixel
    const x0 = x + (TW - SKULL[0].length * u) / 2;
    const y0 = y + (TH - SKULL.length * u) / 2;
    ctx.fillStyle = done ? "#8a8a8a" : "#ff2a2a";
    SKULL.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) if (row[c] === "#") ctx.fillRect(x0 + c * u, y0 + r * u, u, u);
    });
    if (done) {
      ctx.fillStyle = "#000";
      for (let i = 0; i < SKULL.length; i++) ctx.fillRect(x0 + (i + 0.5) * u, y0 + i * u, u, u);
    }
  }

  const zoomAt = (factor: number, sx: number, sy: number): void => {
    const wx = ox + sx / zoom;
    const wy = oy + sy / zoom;
    zoom *= factor;
    clamp();
    // clamp() may have limited the zoom; keep the point under the finger fixed
    ox = wx - sx / zoom;
    oy = wy - sy / zoom;
    clamp();
    draw();
  };

  function centreOnPlayer(): void {
    const [px, py] = getState().player;
    ox = (px + 0.5) * TW - w / zoom / 2;
    oy = (py + 0.5) * TH - h / zoom / 2;
    clamp();
    draw();
  }

  // ---- pointer input: drag to pan, two fingers to pinch, wheel to zoom ----
  const pts = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  const rectOf = (): DOMRect => canvas.getBoundingClientRect();
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    if (pts.size === 1) {
      ox -= (e.clientX - p.x) / zoom;
      oy -= (e.clientY - p.y) / zoom;
      p.x = e.clientX;
      p.y = e.clientY;
      clamp();
      draw();
    } else if (pts.size === 2) {
      p.x = e.clientX;
      p.y = e.clientY;
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const r = rectOf();
      if (pinch > 0 && d > 0) zoomAt(d / pinch, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      pinch = d;
    }
  });
  const up = (e: PointerEvent): void => {
    pts.delete(e.pointerId);
    pinch = 0;
    if (pts.size === 1) { /* the remaining finger keeps panning from where it is */ }
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = rectOf();
    zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  new ResizeObserver(() => { resize(); clamp(); draw(); }).observe(canvas);
  setInterval(() => { blink += 200; if (canvas.offsetParent) draw(); }, 200);

  return {
    open(): void {
      resize();
      zoom = Math.max(minZoom(), Math.min(w / (8 * TW), 3));
      centreOnPlayer();
    },
    zoomIn: (): void => zoomAt(1.5, w / 2, h / 2),
    zoomOut: (): void => zoomAt(1 / 1.5, w / 2, h / 2),
    reset: centreOnPlayer,
    redraw: draw,
  };
}
