// Which Linux origin this page's in-browser agents use (/linux/frame there: web/cloud/linux on master), or none.
// A fixed map from the page's own origin, built in, never from anything a page or a link says: DEV's app frames DEV's
// Linux origin, and PROD has none yet (no relay there). The origin must also be in the Agents page's frame-src
// (csp-policy.mts LINUX_FRAME_ORIGINS), and the frame's frame-ancestors must name this page's origin (its APP_ORIGIN).
// On a loopback page only (a developer's own server, the tests), a loopback Linux origin may be given in localStorage
// ("lp-linux-origin"): never on a hosted origin, and never anything but http://localhost:<port> or
// http://127.0.0.1:<port>.
import { LINUX_FRAME_ORIGINS } from "../csp-policy.mts";

export const LINUX_FRAME_ORIGIN: Readonly<Record<string, string>> = Object.freeze({ "https://dev.sagebrush.space": LINUX_FRAME_ORIGINS[0] });
const LOOPBACK = /^(localhost|127\.0\.0\.1)$/;
const LOOPBACK_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/;

/** The Linux origin for a page at `at` (its location), or null: none here. `stored`: what localStorage says, if read. */
export function linuxOriginFor(at: { origin: string; hostname: string }, stored: string | null): string | null {
  if (Object.hasOwn(LINUX_FRAME_ORIGIN, at.origin)) return LINUX_FRAME_ORIGIN[at.origin];
  if (LOOPBACK.test(at.hostname) && typeof stored === "string" && LOOPBACK_ORIGIN.test(stored) && stored !== at.origin) return stored;
  return null;
}
/** This page's Linux origin, or null. */
export function linuxOrigin(): string | null {
  let stored: string | null = null;
  try { stored = localStorage.getItem("lp-linux-origin"); } catch {}
  return linuxOriginFor(location, stored);
}
