import { describe, expect, it } from "vitest";
import {
  COLOURS,
  H,
  History,
  INK,
  PAPER,
  W,
  blank,
  constrain,
  ellipse,
  isBlank,
  line,
  parseHex,
  pixelAt,
  rect,
  resolveColours,
  stamp,
  toRgba,
} from "@/components/apps/paint/raster";

/** Every inked pixel as "x,y", for comparing shapes. */
function inked(buf: Uint8Array): Set<string> {
  const out = new Set<string>();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) if (buf[y * W + x] !== PAPER) out.add(`${x},${y}`);
  }
  return out;
}

describe("paint raster", () => {
  it("starts blank and knows when it isn't", () => {
    const buf = blank();
    expect(isBlank(buf)).toBe(true);
    stamp(buf, 3, 4, INK);
    expect(isBlank(buf)).toBe(false);
    expect(pixelAt(buf, 3, 4)).toBe(INK);
  });

  it("ignores anything drawn off the edge", () => {
    const buf = blank();
    stamp(buf, -1, -1, INK, 3);
    expect(inked(buf)).toEqual(new Set(["0,0"]));
    line(buf, W - 2, 5, W + 20, 5, INK);
    expect(pixelAt(buf, W - 1, 5)).toBe(INK);
  });

  it("stamps a square nib that covers the pixel under the pointer", () => {
    for (const size of [1, 2, 3]) {
      const buf = blank();
      stamp(buf, 10, 10, INK, size);
      expect(inked(buf).size).toBe(size * size);
      expect(pixelAt(buf, 10, 10)).toBe(INK);
    }
  });

  it("draws gap-free lines from end to end", () => {
    const buf = blank();
    line(buf, 2, 3, 12, 3, INK);
    expect(inked(buf).size).toBe(11);

    const diag = blank();
    line(diag, 0, 0, 7, 7, INK);
    for (let i = 0; i <= 7; i++) expect(pixelAt(diag, i, i)).toBe(INK);
    expect(inked(diag).size).toBe(8);

    const steep = blank();
    line(steep, 4, 20, 6, 2, INK);
    expect(pixelAt(steep, 4, 20)).toBe(INK);
    expect(pixelAt(steep, 6, 2)).toBe(INK);
    // One pixel per row on a steep line: nothing skipped.
    for (let y = 2; y <= 20; y++) {
      expect([4, 5, 6].some((x) => pixelAt(steep, x, y) === INK)).toBe(true);
    }
  });

  it("draws a rectangle outline whichever way it was dragged", () => {
    const a = blank();
    const b = blank();
    rect(a, 5, 5, 14, 10, INK);
    rect(b, 14, 10, 5, 5, INK);
    expect(inked(a)).toEqual(inked(b));
    expect(inked(a).size).toBe(2 * 10 + 2 * 4);
    expect(pixelAt(a, 9, 7)).toBe(PAPER);
  });

  it("fits an ellipse to its box, mirrored both ways", () => {
    for (const [x0, y0, x1, y1] of [
      [10, 10, 30, 20], [10, 10, 31, 21], [40, 40, 41, 60], [5, 5, 5, 5],
      [0, 0, 1, 1], [0, 0, 2, 30], [0, 0, 30, 1], [0, 0, 30, 2], [3, 3, 4, 3], [0, 0, 159, 119],
    ]) {
      const buf = blank();
      ellipse(buf, x0, y0, x1, y1, INK);
      const px = inked(buf);
      expect(px.size).toBeGreaterThan(0);
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of px) {
        const [x, y] = p.split(",").map(Number);
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        expect(px.has(`${x0 + x1 - x},${y}`)).toBe(true);
        expect(px.has(`${x},${y0 + y1 - y}`)).toBe(true);
      }
      expect([minX, maxX, minY, maxY]).toEqual([x0, x1, y0, y1]);
    }
  });

  it("constrains with Shift: lines snap to 45 degrees, shapes go square", () => {
    expect(constrain("line", 0, 0, 10, 2)).toEqual({ x: 10, y: 0 });
    expect(constrain("line", 0, 0, 1, 9)).toEqual({ x: 0, y: 9 });
    expect(constrain("line", 0, 0, 8, 6)).toEqual({ x: 8, y: 8 });
    expect(constrain("rect", 10, 10, 4, 13)).toEqual({ x: 4, y: 16 });
    expect(constrain("ellipse", 0, 0, 3, -7)).toEqual({ x: 7, y: -7 });
  });

  it("undoes and redoes in order, and a new change drops the redo trail", () => {
    const h = new History();
    let cur = blank();
    const states: Uint8Array[] = [cur.slice()];
    for (let i = 0; i < 3; i++) {
      h.record(cur);
      cur = cur.slice();
      stamp(cur, i, 0, INK);
      states.push(cur.slice());
    }
    cur = h.undo(cur)!;
    expect(cur).toEqual(states[2]);
    cur = h.undo(cur)!;
    expect(cur).toEqual(states[1]);
    cur = h.redo(cur)!;
    expect(cur).toEqual(states[2]);
    expect(h.canRedo).toBe(true);

    h.record(cur);
    expect(h.canRedo).toBe(false);
    expect(h.redo(cur)).toBeNull();
  });

  it("keeps only the most recent steps", () => {
    const h = new History(3);
    const cur = blank();
    for (let i = 0; i < 5; i++) h.record(cur);
    let n = 0;
    while (h.undo(cur)) n++;
    expect(n).toBe(3);
  });

  it("reads palette colours, falling back to the Workbench defaults", () => {
    expect(parseHex("#fa0")).toEqual([255, 170, 0]);
    expect(parseHex(" #1A2b3C ")).toEqual([26, 43, 60]);
    expect(parseHex("rebeccapurple")).toBeNull();

    const rgb = resolveColours((t) => (t === "--wb-red" ? "#123456" : ""));
    expect(rgb).toHaveLength(COLOURS.length);
    expect(rgb[COLOURS.findIndex((c) => c.token === "--wb-red")]).toEqual([0x12, 0x34, 0x56]);
    expect(rgb[PAPER]).toEqual([255, 255, 255]);
  });

  it("scales a picture up into RGBA blocks", () => {
    const buf = blank();
    stamp(buf, 1, 0, INK);
    const rgb = resolveColours(() => "");
    const out = new Uint8ClampedArray(W * 2 * H * 2 * 4);
    toRgba(buf, rgb, out, 2);
    const at = (x: number, y: number) => Array.from(out.slice((y * W * 2 + x) * 4, (y * W * 2 + x) * 4 + 4));
    expect(at(0, 0)).toEqual([255, 255, 255, 255]);
    expect(at(2, 0)).toEqual([0, 0, 0, 255]);
    expect(at(3, 1)).toEqual([0, 0, 0, 255]);
    expect(at(4, 0)).toEqual([255, 255, 255, 255]);
  });
});
