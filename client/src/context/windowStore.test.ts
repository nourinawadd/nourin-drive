import { beforeEach, describe, expect, it } from "vitest";
import { closeGuarded, setCloseGuard, useWindowStore } from "@/context/windowStore";

describe("close guards", () => {
  let id: string;

  beforeEach(() => {
    useWindowStore.setState({ windows: [], focusedId: null, zCounter: 1 });
    id = useWindowStore.getState().openApp("explorer");
  });

  const open = () => useWindowStore.getState().windows.some((w) => w.id === id);

  it("closes a window that never set a guard, exactly like closeWin", () => {
    closeGuarded(id);
    expect(open()).toBe(false);
    expect(useWindowStore.getState().focusedId).toBeNull();
  });

  it("lets a guard keep its window open, and closes once it's removed", () => {
    setCloseGuard(id, () => true);
    closeGuarded(id);
    expect(open()).toBe(true);

    setCloseGuard(id, null);
    closeGuarded(id);
    expect(open()).toBe(false);
  });

  it("closes when the guard has nothing to protect", () => {
    setCloseGuard(id, () => false);
    closeGuarded(id);
    expect(open()).toBe(false);
    setCloseGuard(id, null);
  });
});
