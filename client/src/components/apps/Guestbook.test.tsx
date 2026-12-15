import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Guestbook } from "@/components/apps/Guestbook";
import { useShellMode } from "@/components/os/ShellModeProvider";

// useIsPhone sits on top of the mocked useShellMode; the real one would see null.
vi.mock("@/components/os/ShellModeProvider", () => {
  const useShellMode = vi.fn();
  return { useShellMode, useIsPhone: () => useShellMode() === "phone" };
});
// Nothing should leave the test: the book and its stats just stay loading.
vi.mock("@/lib/api", () => ({
  listGuestbook: vi.fn(() => new Promise(() => {})),
  getGuestbookStats: vi.fn(() => new Promise(() => {})),
  postGuestbook: vi.fn(() => new Promise(() => {})),
  apiErrorMessage: () => "",
}));
vi.mock("@/components/os/GuestbookStand", () => ({ markSigned: vi.fn() }));

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Guestbook />
    </QueryClientProvider>,
  );

const sign = () => screen.getByRole("button", { name: /Sign/ });
const mark = () => screen.getByRole("button", { name: "★" });
const message = () => screen.getByLabelText("Your message") as HTMLTextAreaElement;

describe("Guestbook", () => {
  afterEach(cleanup);

  it("keeps the desktop form as it was", () => {
    vi.mocked(useShellMode).mockReturnValue("desktop");
    const { container } = show();
    expect(container.querySelector(".wb-marquee")).not.toBeNull();
    // Sign shares the name's row; the marks wrap on a row of their own.
    expect(sign().parentElement).toBe(screen.getByLabelText("Your name").parentElement);
    expect(mark().parentElement?.style.flexWrap).toBe("wrap");
    expect(message().rows).toBe(3);
  });

  describe("on a phone", () => {
    it("drops the banner", () => {
      vi.mocked(useShellMode).mockReturnValue("phone");
      const { container } = show();
      expect(container.querySelector(".wb-marquee")).toBeNull();
    });

    it("fits the form into three rows", () => {
      vi.mocked(useShellMode).mockReturnValue("phone");
      show();
      expect(message().rows).toBe(2);

      // The marks scroll sideways in one strip instead of wrapping...
      const strip = screen.getByRole("group", { name: "Pick a mark" });
      expect(strip.style.overflowX).toBe("auto");
      expect(strip.style.flexWrap).not.toBe("wrap");
      expect(mark().parentElement).toBe(strip);

      // ...and Sign sits at the end of that row, not beside the name.
      const row = strip.parentElement!;
      expect(sign().parentElement).toBe(row);
      expect(row.lastElementChild).toBe(sign());
      expect(row.textContent).toContain("pick a mark:");
      expect(screen.getByLabelText("Your name").parentElement).not.toBe(row);
    });
  });
});
