"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { setCloseGuard, useWindowStore } from "@/context/windowStore";
import { usePrefsStore } from "@/context/prefsStore";
import {
  COLOURS,
  H,
  History,
  INK,
  PAPER,
  W,
  blank,
  constrain,
  drawShape,
  isBlank,
  line,
  resolveColours,
  stamp,
  toRgba,
  type ShapeTool,
} from "@/components/apps/paint/raster";

type Tool = "pencil" | "eraser" | ShapeTool;
type Size = 1 | 2 | 3;

const TOOLS: { id: Tool; label: string }[] = [
  { id: "pencil", label: "Pencil" },
  { id: "eraser", label: "Eraser" },
  { id: "line", label: "Line" },
  { id: "rect", label: "Rect" },
  { id: "ellipse", label: "Circle" },
];
const SIZES: Size[] = [1, 2, 3];

// The PNG is the picture at 4x: big enough to look at or post, still exactly
// the same blocky pixels as on screen.
const EXPORT_SCALE = 4;
// Grey kept round the canvas when working out how far it can be scaled up.
const STAGE_PAD = 16;

type Stroke = {
  tool: Tool;
  x0: number;
  y0: number;
  lastX: number;
  lastY: number;
  // The picture as it was when the button went down: what undo goes back to,
  // and what a shape is redrawn over on every move while it's being dragged.
  before: Uint8Array;
};

/**
 * A small pixel paint program. The picture lives only in this component, so
 * like the sticky notes it's gone when the window closes or the page reloads;
 * Save PNG is the way to keep one, and both ways of losing a drawing (the close
 * button, leaving the page) say so first.
 */
export function Paint({ winId }: { winId: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<ImageData | null>(null);
  const bufRef = useRef<Uint8Array>(blank());
  const historyRef = useRef(new History());
  const strokeRef = useRef<Stroke | null>(null);
  const rgbRef = useRef(resolveColours(() => ""));

  const [tool, setTool] = useState<Tool>("pencil");
  const [size, setSize] = useState<Size>(1);
  const [colour, setColour] = useState(INK);
  const [scale, setScale] = useState(2);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [askClose, setAskClose] = useState(false);

  const palette = usePrefsStore((s) => s.palette);
  const hydrated = usePrefsStore((s) => s.hydrated);
  const closeWin = useWindowStore((s) => s.closeWin);

  const redraw = useCallback(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    imageRef.current ??= ctx.createImageData(W, H);
    toRgba(bufRef.current, rgbRef.current, imageRef.current.data);
    ctx.putImageData(imageRef.current, 0, 0);
  }, []);

  // After anything that changes the picture for good (not mid-drag): refresh
  // what the toolbar and the close guard know about it.
  const settle = useCallback(() => {
    setDirty(!isBlank(bufRef.current));
    setCanUndo(historyRef.current.canUndo);
    setCanRedo(historyRef.current.canRedo);
  }, []);

  // Follow the Prefs palette. PrefsEngine writes the new tokens in its own
  // effect, which may run after this one, so wait a frame before reading them.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const css = getComputedStyle(document.documentElement);
      rgbRef.current = resolveColours((token) => css.getPropertyValue(token));
      redraw();
    });
    return () => cancelAnimationFrame(id);
  }, [palette, hydrated, redraw]);

  // Biggest whole-number zoom that fits: pixel art never scales by fractions.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      const fx = Math.floor((stage.clientWidth - STAGE_PAD) / W);
      const fy = Math.floor((stage.clientHeight - STAGE_PAD) / H);
      setScale(Math.max(1, Math.min(fx, fy)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  // The close button asks first while there's a drawing to lose. Registered
  // once; it reads the picture through the ref, so it's never stale.
  useEffect(() => {
    setCloseGuard(winId, () => {
      if (isBlank(bufRef.current)) return false;
      setAskClose(true);
      return true;
    });
    return () => setCloseGuard(winId, null);
  }, [winId]);

  // Closing the tab or reloading: the browser's own "Leave site?" prompt. It
  // won't show custom text, but it stops a drawing vanishing without warning.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const undo = useCallback(() => {
    const prev = historyRef.current.undo(bufRef.current);
    if (!prev) return;
    bufRef.current = prev;
    redraw();
    settle();
  }, [redraw, settle]);

  const redo = useCallback(() => {
    const next = historyRef.current.redo(bufRef.current);
    if (!next) return;
    bufRef.current = next;
    redraw();
    settle();
  }, [redraw, settle]);

  // Ctrl+Z / Ctrl+Y only while Paint is the window in front, and never while
  // the keyboard is in a text field (a sticky note, the Shell).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (useWindowStore.getState().focusedId !== winId) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [winId, undo, redo]);

  function pixelOf(e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.floor(((e.clientX - r.left) / (r.width || W)) * W),
      y: Math.floor(((e.clientY - r.top) / (r.height || H)) * H),
    };
  }

  const ink = () => (tool === "eraser" ? PAPER : colour);

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 || askClose) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const { x, y } = pixelOf(e);
    strokeRef.current = { tool, x0: x, y0: y, lastX: x, lastY: y, before: bufRef.current.slice() };
    if (tool === "pencil" || tool === "eraser") {
      stamp(bufRef.current, x, y, ink(), size);
      redraw();
    }
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const p = pixelOf(e);
    setCursor(p.x >= 0 && p.y >= 0 && p.x < W && p.y < H ? p : null);
    const s = strokeRef.current;
    if (!s) return;
    if (s.tool === "pencil" || s.tool === "eraser") {
      line(bufRef.current, s.lastX, s.lastY, p.x, p.y, ink(), size);
    } else {
      const end = e.shiftKey ? constrain(s.tool, s.x0, s.y0, p.x, p.y) : p;
      bufRef.current = s.before.slice();
      drawShape(bufRef.current, s.tool, s.x0, s.y0, end.x, end.y, ink(), size);
    }
    s.lastX = p.x;
    s.lastY = p.y;
    redraw();
  }

  function onPointerUp() {
    const s = strokeRef.current;
    if (!s) return;
    strokeRef.current = null;
    // A click that changed nothing (black on black) shouldn't cost an undo step.
    const changed = bufRef.current.some((v, i) => v !== s.before[i]);
    if (changed) historyRef.current.record(s.before);
    settle();
  }

  function clearAll() {
    if (isBlank(bufRef.current)) return;
    historyRef.current.record(bufRef.current);
    bufRef.current = blank();
    redraw();
    settle();
  }

  function savePng() {
    const out = document.createElement("canvas");
    out.width = W * EXPORT_SCALE;
    out.height = H * EXPORT_SCALE;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(out.width, out.height);
    toRgba(bufRef.current, rgbRef.current, img.data, EXPORT_SCALE);
    ctx.putImageData(img, 0, 0);
    out.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "paint.png";
      a.click();
      // Give the download a moment to start before the URL goes away.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }

  const toolLabel = TOOLS.find((t) => t.id === tool)?.label ?? "";

  return (
    <div style={root}>
      <div style={toolbar} role="toolbar" aria-label="Paint tools">
        {TOOLS.map((t) => (
          <ToolButton key={t.id} active={tool === t.id} onClick={() => setTool(t.id)}>
            {t.label}
          </ToolButton>
        ))}
        <span style={divider} />
        <span style={groupLabel}>Size</span>
        {SIZES.map((n) => (
          <ToolButton key={n} active={size === n} onClick={() => setSize(n)} label={`Size ${n}`}>
            {n}
          </ToolButton>
        ))}
        <span style={divider} />
        <ToolButton onClick={undo} disabled={!canUndo}>Undo</ToolButton>
        <ToolButton onClick={redo} disabled={!canRedo}>Redo</ToolButton>
        <ToolButton onClick={clearAll} disabled={!dirty}>Clear</ToolButton>
        <span style={divider} />
        <ToolButton onClick={savePng}>Save PNG</ToolButton>
      </div>

      <div style={swatchRow} role="radiogroup" aria-label="Colour">
        {COLOURS.map((c, i) => (
          <button
            key={c.token}
            type="button"
            role="radio"
            aria-checked={colour === i}
            aria-label={c.label}
            title={c.label}
            onClick={() => {
              setColour(i);
              if (tool === "eraser") setTool("pencil");
            }}
            style={{
              ...swatch,
              background: `var(${c.token})`,
              ...(colour === i ? swatchActive : null),
            }}
          />
        ))}
      </div>

      <div ref={stageRef} style={stage}>
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          aria-label="Drawing canvas"
          style={{ ...canvasStyle, width: W * scale, height: H * scale }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => setCursor(null)}
        />
      </div>

      <div style={statusBar}>
        {cursor ? `${cursor.x},${cursor.y}` : "–"} · {toolLabel} · Nothing is kept. Save PNG to keep a picture.
      </div>

      {askClose && (
        <CloseDialog
          onSave={savePng}
          onClose={() => closeWin(winId)}
          onKeep={() => setAskClose(false)}
        />
      )}
    </div>
  );
}

/**
 * Workbench-style requester for closing with a drawing on the canvas, scoped
 * to the Paint window like ShareDialog. Saving leaves it open, so the next
 * click can be Close anyway.
 */
function CloseDialog({
  onSave, onClose, onKeep,
}: {
  onSave: () => void;
  onClose: () => void;
  onKeep: () => void;
}) {
  return (
    <div
      style={dialogBackdrop}
      onClick={onKeep}
      onKeyDown={(e) => e.key === "Escape" && onKeep()}
    >
      <div
        style={dialogPanel}
        role="alertdialog"
        aria-labelledby="paint-close-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div id="paint-close-title" style={dialogTitle}>Close Paint?</div>
        <div style={{ fontSize: 12, marginBottom: 10, lineHeight: 1.5 }}>
          Your drawing disappears when you close Paint. Save it as a PNG first if you want to keep it.
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
          <button type="button" onClick={onSave} style={dialogButton}>Save PNG</button>
          <button type="button" onClick={onClose} style={dialogButton}>Close anyway</button>
          <button type="button" onClick={onKeep} style={dialogButton} autoFocus>Keep drawing</button>
        </div>
      </div>
    </div>
  );
}

function ToolButton({
  children, onClick, active, disabled, label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      aria-label={label}
      style={{
        ...toolButton,
        ...(active ? toolButtonActive : null),
        ...(disabled ? toolButtonDisabled : null),
      }}
    >
      {children}
    </button>
  );
}

const root: React.CSSProperties = {
  position: "relative",
  display: "flex",
  flexDirection: "column",
  height: "100%",
  userSelect: "none",
};
const toolbar: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 4,
  padding: "3px 4px",
  background: "var(--wb-gray)",
  borderBottom: "1px solid var(--wb-black)",
  flexShrink: 0,
};
const toolButton: React.CSSProperties = {
  padding: "2px 8px",
  background: "var(--wb-gray)",
  border: "1px solid var(--wb-black)",
  boxShadow: "inset 1px 1px 0 var(--wb-white), inset -1px -1px 0 var(--wb-gray-3)",
  fontFamily: "var(--wb-font)",
  fontSize: 12,
  color: "var(--wb-black)",
  cursor: "pointer",
};
const toolButtonActive: React.CSSProperties = {
  background: "var(--wb-gray-0)",
  boxShadow: "inset 1px 1px 0 var(--wb-gray-3), inset -1px -1px 0 var(--wb-white)",
};
const toolButtonDisabled: React.CSSProperties = {
  color: "var(--wb-gray-2)",
  cursor: "default",
};
const divider: React.CSSProperties = {
  width: 1,
  alignSelf: "stretch",
  margin: "0 2px",
  background: "var(--wb-gray-3)",
  boxShadow: "1px 0 0 var(--wb-white)",
};
const groupLabel: React.CSSProperties = {
  fontSize: 12,
  marginLeft: 2,
};
const swatchRow: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 2,
  padding: "3px 4px",
  background: "var(--wb-gray)",
  borderBottom: "1px solid var(--wb-black)",
  flexShrink: 0,
};
const swatch: React.CSSProperties = {
  width: 18,
  height: 16,
  padding: 0,
  border: "1px solid var(--wb-black)",
  cursor: "pointer",
};
const swatchActive: React.CSSProperties = {
  outline: "2px solid var(--wb-orange)",
  outlineOffset: 1,
};
const stage: React.CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: "grid",
  placeItems: "center",
  overflow: "hidden",
  background: "var(--wb-gray-2)",
};
const canvasStyle: React.CSSProperties = {
  display: "block",
  imageRendering: "pixelated",
  border: "1px solid var(--wb-black)",
  boxShadow: "3px 3px 0 rgba(0,0,0,0.4)",
  cursor: "crosshair",
  touchAction: "none",
};
const statusBar: React.CSSProperties = {
  fontSize: 12,
  padding: "2px 6px",
  background: "var(--wb-gray)",
  borderTop: "1px solid var(--wb-black)",
  flexShrink: 0,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};
const dialogBackdrop: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  zIndex: 60,
  display: "grid",
  placeItems: "center",
  background: "rgba(0,0,0,0.28)",
};
const dialogPanel: React.CSSProperties = {
  width: 360,
  maxWidth: "90%",
  padding: 10,
  background: "var(--wb-gray)",
  border: "1px solid var(--wb-black)",
  boxShadow: "inset 1px 1px 0 var(--wb-white), inset -1px -1px 0 var(--wb-gray-3), 3px 3px 0 rgba(0,0,0,0.4)",
};
const dialogTitle: React.CSSProperties = {
  marginBottom: 6,
  fontSize: 14,
  fontWeight: "bold",
};
const dialogButton: React.CSSProperties = {
  padding: "2px 12px",
  background: "var(--wb-gray)",
  border: "1px solid var(--wb-black)",
  boxShadow: "inset 1px 1px 0 var(--wb-white), inset -1px -1px 0 var(--wb-gray-3)",
  fontFamily: "var(--wb-font)",
  fontSize: 13,
  color: "var(--wb-black)",
  cursor: "pointer",
};
