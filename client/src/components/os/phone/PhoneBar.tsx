"use client";

const MARQUEE =
  "★ BETTER ON THE DESKTOP WEBSITE! ★ OPEN NOURIN-DRIVE: ON A COMPUTER FOR THE FULL THING ★";

/**
 * The phone shell's one piece of permanent chrome, standing in for the desktop's
 * TopMenubar: the site name, with a marquee under it saying the site is at its
 * best on a computer.
 *
 * There used to be a "Desktop" button here that reloaded with `?mode=desktop`.
 * It's gone on purpose: on a phone, people tapped it, landed on a desktop built
 * for a mouse and a wide screen, and reasonably concluded the site was broken.
 * The marquee says the same thing without offering the trap. `?mode=desktop`
 * still works by URL, and the launcher's long-press menu keeps a labelled way
 * across for anyone who really wants it.
 *
 * The marquee is decoration (aria-hidden, not a link), the same markup and
 * classes as the guestbook's, so it shares its reduced-motion handling.
 */
export function PhoneBar() {
  return (
    <>
      <header className="wb-phone-bar">
        <div className="wb-phone-name">NOURIN-DRIVE:</div>
      </header>
      <div className="wb-marquee wb-phone-marquee" aria-hidden>
        <div className="wb-marquee-track">
          <span>{MARQUEE}</span>
          <span>{MARQUEE}</span>
        </div>
      </div>
    </>
  );
}
