import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Paint } from "@/components/apps/paint/Paint";
import { closeGuarded, useWindowStore } from "@/context/windowStore";
import type { WindowInstance } from "@/types/window";

const WIN: WindowInstance = {
  id: "paint-1", appId: "paint", title: "Paint",
  x: 0, y: 0, width: 560, height: 500, z: 2, minimized: false, maximized: false,
};

// jsdom has no 2D canvas. Paint only needs somewhere to put pixels, so a stub
// context is enough; the drawing itself is covered in raster.test.ts.
function stubCanvas() {
  const ctx = {
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: () => {},
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ctx as unknown as CanvasRenderingContext2D,
  );
}

const canvas = () => screen.getByLabelText("Drawing canvas");
const isOpen = () => useWindowStore.getState().windows.some((w) => w.id === WIN.id);

// The canvas has no layout in jsdom, so Paint maps clientX/Y straight to pixels.
function draw(x = 5, y = 5) {
  fireEvent.pointerDown(canvas(), { button: 0, clientX: x, clientY: y, pointerId: 1 });
  fireEvent.pointerUp(canvas(), { pointerId: 1 });
}

function leaving(): boolean {
  const ev = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(ev);
  return ev.defaultPrevented;
}

describe("Paint", () => {
  beforeEach(() => {
    stubCanvas();
    useWindowStore.setState({ windows: [WIN], focusedId: WIN.id, zCounter: 2 });
    render(<Paint winId={WIN.id} />);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("closes straight away when there's nothing drawn", () => {
    act(() => closeGuarded(WIN.id));
    expect(isOpen()).toBe(false);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("asks before closing a drawing, and Keep drawing keeps it", () => {
    draw();
    act(() => closeGuarded(WIN.id));
    expect(isOpen()).toBe(true);
    expect(screen.getByRole("alertdialog").textContent).toMatch(/disappears when you close Paint/);

    fireEvent.click(screen.getByRole("button", { name: "Keep drawing" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(isOpen()).toBe(true);
  });

  it("closes from the warning with Close anyway", () => {
    draw();
    act(() => closeGuarded(WIN.id));
    fireEvent.click(screen.getByRole("button", { name: "Close anyway" }));
    expect(isOpen()).toBe(false);
  });

  it("only holds the tab open while there's a drawing", () => {
    expect(leaving()).toBe(false);
    draw();
    expect(leaving()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(leaving()).toBe(false);
  });

  it("undoes and redoes from the toolbar and the keyboard", () => {
    const undo = screen.getByRole("button", { name: "Undo" });
    const redo = screen.getByRole("button", { name: "Redo" });
    const clear = screen.getByRole("button", { name: "Clear" });
    expect(undo).toHaveProperty("disabled", true);

    draw();
    expect(clear).toHaveProperty("disabled", false);
    fireEvent.click(undo);
    expect(clear).toHaveProperty("disabled", true);
    expect(redo).toHaveProperty("disabled", false);

    fireEvent.keyDown(window, { key: "y", ctrlKey: true });
    expect(clear).toHaveProperty("disabled", false);
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(clear).toHaveProperty("disabled", true);
  });

  it("leaves Ctrl+Z alone when another window is in front", () => {
    draw();
    act(() => useWindowStore.setState({ focusedId: "explorer-9" }));
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(screen.getByRole("button", { name: "Clear" })).toHaveProperty("disabled", false);
  });
});
