// The drawing engine behind Paint, kept free of React and the DOM so the
// geometry can be tested on its own.
//
// A picture is a Uint8Array of colour *numbers*, one per pixel, not colours.
// Each number points at a Workbench palette token, and only turns into an RGB
// value when the picture is put on screen. That's what lets a painting follow
// the Prefs palette: switch to Amber CRT and every "red" pixel is repainted in
// Amber's red, the way an Amiga's colour registers recoloured the whole screen.
// It also keeps a full undo snapshot to 19 KB.

export const W = 160;
export const H = 120;

export type Colour = { token: string; label: string; fallback: string };

// The same 21 colours the icon art is drawn from (icon-grids.json), laid out
// as a swatch strip: greys dark to light, then warm to cool. `fallback` is the
// Workbench default, used when a token can't be read (tests, or a palette that
// leaves one unset and a stylesheet that hasn't loaded).
export const COLOURS: Colour[] = [
  { token: "--wb-black",    label: "Black",        fallback: "#000000" },
  { token: "--wb-gray-3",   label: "Dark grey",    fallback: "#555555" },
  { token: "--wb-gray-2",   label: "Grey",         fallback: "#888888" },
  { token: "--wb-gray",     label: "Light grey",   fallback: "#aaaaaa" },
  { token: "--wb-gray-0",   label: "Pale grey",    fallback: "#cfcfcf" },
  { token: "--wb-white",    label: "White",        fallback: "#ffffff" },
  { token: "--wb-red-d",    label: "Dark red",     fallback: "#882222" },
  { token: "--wb-red",      label: "Red",          fallback: "#cc3333" },
  { token: "--wb-orange-d", label: "Dark orange",  fallback: "#cc6611" },
  { token: "--wb-orange",   label: "Orange",       fallback: "#ff8800" },
  { token: "--wb-yellow",   label: "Yellow",       fallback: "#ffcc55" },
  { token: "--wb-tan-d",    label: "Brown",        fallback: "#8e6e45" },
  { token: "--wb-tan",      label: "Tan",          fallback: "#c9a06a" },
  { token: "--wb-teal-d",   label: "Dark teal",    fallback: "#117755" },
  { token: "--wb-teal",     label: "Teal",         fallback: "#22aa77" },
  { token: "--wb-blue-2",   label: "Navy",         fallback: "#114488" },
  { token: "--wb-blue",     label: "Blue",         fallback: "#0055aa" },
  { token: "--wb-blue-3",   label: "Light blue",   fallback: "#2266bb" },
  { token: "--wb-steel",    label: "Steel",        fallback: "#3b67a4" },
  { token: "--wb-purple-d", label: "Dark purple",  fallback: "#553388" },
  { token: "--wb-purple",   label: "Purple",       fallback: "#8866cc" },
];

/** The paper: what a fresh canvas is filled with and what the eraser paints. */
export const PAPER = COLOURS.findIndex((c) => c.token === "--wb-white");
/** What a fresh Paint window has picked. */
export const INK = COLOURS.findIndex((c) => c.token === "--wb-black");

export function blank(): Uint8Array {
  return new Uint8Array(W * H).fill(PAPER);
}

export function isBlank(buf: Uint8Array): boolean {
  for (let i = 0; i < buf.length; i++) if (buf[i] !== PAPER) return false;
  return true;
}

export function pixelAt(buf: Uint8Array, x: number, y: number): number | null {
  if (x < 0 || y < 0 || x >= W || y >= H) return null;
  return buf[y * W + x];
}

function set(buf: Uint8Array, x: number, y: number, c: number): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  buf[y * W + x] = c;
}

/**
 * A square nib, `size` pixels across. Even sizes lean up and left of the
 * pointer, so a size-2 dot under the cursor covers the pixel you're on.
 */
export function stamp(buf: Uint8Array, x: number, y: number, c: number, size = 1): void {
  const o = Math.floor((size - 1) / 2);
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) set(buf, x - o + dx, y - o + dy, c);
  }
}

/** Bresenham, stamping the nib at every step so thick lines have no gaps. */
export function line(
  buf: Uint8Array, x0: number, y0: number, x1: number, y1: number, c: number, size = 1,
): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    stamp(buf, x, y, c, size);
    if (x === x1 && y === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

/** Outline only: Paint's shapes are drawn, not filled. */
export function rect(
  buf: Uint8Array, x0: number, y0: number, x1: number, y1: number, c: number, size = 1,
): void {
  line(buf, x0, y0, x1, y0, c, size);
  line(buf, x1, y0, x1, y1, c, size);
  line(buf, x1, y1, x0, y1, c, size);
  line(buf, x0, y1, x0, y0, c, size);
}

/**
 * The ellipse that fits the box from (x0, y0) to (x1, y1), outline only.
 * Alois Zingl's integer rasteriser: it works from the bounding box rather
 * than a centre and radii, so even-sized boxes come out symmetric instead of
 * a pixel lopsided, which matters when every pixel is the size of a fingernail.
 */
export function ellipse(
  buf: Uint8Array, x0: number, y0: number, x1: number, y1: number, c: number, size = 1,
): void {
  const dot = (x: number, y: number) => stamp(buf, x, y, c, size);
  let a = Math.abs(x1 - x0);
  const b = Math.abs(y1 - y0);
  let b1 = b & 1;
  let dx = 4 * (1 - a) * b * b;
  let dy = 4 * (b1 + 1) * a * a;
  let err = dx + dy + b1 * a * a;

  if (x0 > x1) { x0 = x1; x1 += a; }
  if (y0 > y1) y0 = y1;
  y0 += (b + 1) >> 1;
  y1 = y0 - b1;
  a *= 8 * a;
  b1 = 8 * b * b;

  do {
    dot(x1, y0); dot(x0, y0); dot(x0, y1); dot(x1, y1);
    const e2 = 2 * err;
    if (e2 <= dy) { y0++; y1--; err += dy += a; }
    if (e2 >= dx || 2 * err > dy) { x0++; x1--; err += dx += b1; }
  } while (x0 <= x1);

  // Very thin ellipses stop early; finish the pointed ends. `<=` rather than
  // the published `<`, which leaves the end rows of a 2px-wide ellipse unset
  // (raster.test.ts pins that case).
  while (y0 - y1 <= b) {
    dot(x0 - 1, y0); dot(x1 + 1, y0++);
    dot(x0 - 1, y1); dot(x1 + 1, y1--);
  }
}

export type ShapeTool = "line" | "rect" | "ellipse";

/**
 * Shift's constraint for a shape dragged from (x0, y0) to (x1, y1): lines
 * snap to the nearest 45 degrees, boxes and ellipses go square. Returns the
 * end point to use in place of (x1, y1).
 */
export function constrain(
  tool: ShapeTool, x0: number, y0: number, x1: number, y1: number,
): { x: number; y: number } {
  const dx = x1 - x0;
  const dy = y1 - y0;
  if (tool === "line") {
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    // Within half of 45 degrees of an axis, flatten onto it; otherwise diagonal.
    if (ay * 2 < ax) return { x: x1, y: y0 };
    if (ax * 2 < ay) return { x: x0, y: y1 };
  }
  const d = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: x0 + Math.sign(dx || 1) * d, y: y0 + Math.sign(dy || 1) * d };
}

export function drawShape(
  buf: Uint8Array, tool: ShapeTool,
  x0: number, y0: number, x1: number, y1: number, c: number, size = 1,
): void {
  if (tool === "line") line(buf, x0, y0, x1, y1, c, size);
  else if (tool === "rect") rect(buf, x0, y0, x1, y1, c, size);
  else ellipse(buf, x0, y0, x1, y1, c, size);
}

/**
 * Undo and redo as whole-picture snapshots. Diffs would be smaller, but at
 * 19 KB a picture, 50 steps is under a megabyte and snapshots can't drift.
 * `record` takes the picture as it was *before* a change; undo and redo take
 * the picture as it is now and hand back the one to show instead.
 */
export class History {
  private past: Uint8Array[] = [];
  private future: Uint8Array[] = [];

  constructor(private readonly cap = 50) {}

  record(before: Uint8Array): void {
    this.past.push(before.slice());
    if (this.past.length > this.cap) this.past.shift();
    this.future = [];
  }

  undo(current: Uint8Array): Uint8Array | null {
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push(current.slice());
    return prev;
  }

  redo(current: Uint8Array): Uint8Array | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(current.slice());
    return next;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }
}

/** "#rgb" or "#rrggbb" to [r, g, b]; null for anything else. */
export function parseHex(value: string): [number, number, number] | null {
  const v = value.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
  if (short) return [1, 2, 3].map((i) => parseInt(short[i] + short[i], 16)) as [number, number, number];
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(v);
  if (long) return [1, 2, 3].map((i) => parseInt(long[i], 16)) as [number, number, number];
  return null;
}

/**
 * The live RGB for every colour number, read from the tokens as they stand
 * (so after a palette change, from the new palette). `read` is the token
 * lookup, normally getComputedStyle on <html>; anything it can't give as hex
 * falls back to the Workbench default.
 */
export function resolveColours(read: (token: string) => string): [number, number, number][] {
  return COLOURS.map((c) => parseHex(read(c.token)) ?? parseHex(c.fallback)!);
}

/** Paints a picture into RGBA pixels (an ImageData's `data`), `scale` times over. */
export function toRgba(
  buf: Uint8Array, rgb: [number, number, number][], out: Uint8ClampedArray, scale = 1,
): void {
  const ow = W * scale;
  for (let y = 0; y < H * scale; y++) {
    const sy = Math.floor(y / scale);
    for (let x = 0; x < ow; x++) {
      const [r, g, b] = rgb[buf[sy * W + Math.floor(x / scale)]];
      const i = (y * ow + x) * 4;
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = 255;
    }
  }
}
