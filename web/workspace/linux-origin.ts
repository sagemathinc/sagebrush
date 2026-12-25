// Which Linux origin this page's in-browser agents use (/linux/frame there: web/cloud/linux on master), or none.
// A fixed map from the page's own origin, built in, never from anything a page or a link says: DEV's app frames DEV's
// Linux origin, PROD's app PROD's (../linux-origins.mts). The origin must also be in the Agents page's frame-src
// (csp-policy.mts LINUX_FRAME_ORIGINS), and the frame's frame-ancestors must name this page's origin (its APP_ORIGIN).
// Whether the person is offered it is ./linux-may.ts's.
// On a loopback page only (a developer's own server, the tests), a loopback Linux origin may be given in localStorage
// ("lp-linux-origin"): never on a hosted origin, and never anything but http://localhost:<port> or
// http://127.0.0.1:<port>.
import { LINUX_ORIGINS } from "../linux-origins.mts";

export const LINUX_FRAME_ORIGIN: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries(Object.values(LINUX_ORIGINS).map((o) => [o.app, o.linux])));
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
