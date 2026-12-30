// A host's pairing link, as the page reads it (P1). The host makes it for its own terminal or panel only
// (host/src/transport.ts pairing(), host/src/link/pair-link.ts pairingUrl()): the Agents page's address with, in the
// URL's FRAGMENT, the one-time code (pair), the host's relay id (host), its Noise static key (key), and its ways in:
// the relay's base URL (relay: its origin and the path it answers under, host/src/relay/address.ts, so
// wss://dev.sagebrush.space/relay for the hosted relay on a site) and a loopback port (port).
//
// - The fragment, never the query: a fragment isn't sent to any server, so the code can't reach a server's, a CDN's
//   or a proxy's logs, nor a Referer. A link with any of these in its query is refused, and the page takes them out
//   of the address bar at once either way (scrubbed()).
// - The key is pinned from here: a relay, or anyone in the path, that isn't that host gets no channel.
// - The relay must be one this page allows (allowedRelay): its origin is exactly one the site's build names (its CSP
//   names the same origins), or the page's own origin where the build allows that (hosts.ts), or exactly the page's own
//   origin plus /relay where the site itself says it serves one (ownRelay, siteServesRelay: a self-hosted site), or it is
//   on this computer's loopback. The page dials the base's paths (host-client.ts socketUrl), so the base is checked as a whole.

import { relayBase } from "../../../host/src/relay/address.ts";
import { onThisDevice } from "./loopback";

export type Pairing = { code?: string; host: string; key: string; relay?: string; port?: number };

export const HOST_ID = /^[a-z2-7]{26}$/;
export const NOISE_KEY = /^[A-Za-z0-9_-]{43}$/;
export const CODE = /^[A-Z2-7]{26}$/;
const FIELDS = ["pair", "host", "key", "relay", "port"];
// (in a query, these mark a host's pairing link put where servers log it; ?pair=&port= alone is a sagebrush-agent's
//  loopback link, ../pair-link.ts's, not a host's)
const HOST_ONLY = ["host", "key", "relay"];

const LOOPBACK = ["127.0.0.1", "localhost", "[::1]"];
/** This computer, by a name a browser itself takes for loopback */
const isLocal = (hostname: string) => LOOPBACK.includes(hostname) || hostname.endsWith(".localhost");

/** A relay's base URL as the page uses it (host/src/relay/address.ts relayBase: the origin and a plain path, no
 *  trailing slash): wss: for a remote relay; ws: only on this computer (loopback, or the page's own host when that is a
 *  name under .localhost, loaded over http:). Null for anything else. */
export function relayAddress(s: string, loc: Loc | undefined = here()): string | null {
  let u: URL, base: string;
  try { u = new URL(s); base = relayBase(s); } catch { return null; }
  if (u.protocol === "wss:" || (u.protocol === "ws:" && (LOOPBACK.includes(u.hostname) || (isLocal(u.hostname) && loc?.protocol === "http:" && loc.host === u.host)))) return base;
  return null;
}

type Loc = { protocol: string; host: string; hostname: string };
const here = (): Loc | undefined => (typeof location === "undefined" ? undefined : location);

/** Whether this page may use `relay`: `allowed` has its base exactly (the site's own, ownRelay), or its origin (one this
 *  site's build names); or it is on loopback, and not on the page's own origin, where only the site's own relay is one. */
export function allowedRelay(relay: string, allowed: readonly string[], loc: Loc | undefined = here()): boolean {
  const b = relayAddress(relay, loc);
  if (!b) return false;
  if (allowed.includes(b)) return true;
  const u = new URL(b);
  if (u.protocol === "ws:") return LOOPBACK.includes(u.hostname) && u.host !== loc?.host;
  return allowed.includes(u.origin);
}

/** The one relay a site can say it serves itself: this page's own origin plus /relay. Over wss: for a page loaded over
 *  https:, over ws: for one loaded over http: from this computer (nothing leaves it); null for any other page. */
export function ownRelay(loc: Loc): string | null {
  const scheme = loc.protocol === "https:" ? "wss:" : loc.protocol === "http:" && isLocal(loc.hostname) ? "ws:" : null;
  return scheme && `${new URL(`${scheme}//${loc.host}`).origin}/relay`;
}

/** Does the site say it serves its own relay to this account? Its account answer has `relay: "self"` (only a self-hosted
 *  site's does, web/cloud/share/server.ts): exactly that, in JSON, from this origin and not to be stored, is a yes;
 *  anything else is a no. It says yes or no, never an address (ownRelay is the only one it can mean). Never kept. */
export async function siteServesRelay(loc: { origin: string }, ask: typeof fetch = fetch): Promise<boolean> {
  try {
    const r = await ask("/api/share/me", { credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (r.status !== 200 || r.redirected || new URL(r.url).origin !== loc.origin) return false;
    if (!/^application\/json\b/.test(r.headers.get("content-type") ?? "") || !/(^|,)\s*no-store\s*(,|$)/.test(r.headers.get("cache-control") ?? "")) return false;
    const a: unknown = await r.json();
    return typeof a === "object" && a !== null && Object.hasOwn(a, "relay") && (a as { relay: unknown }).relay === "self";
  } catch { return false; }
}

/** The relays this page allows: the origins its build names, and its own origin as wss: when the page is served over
 *  https: from one of `selfHosts` (the build's SAGEBRUSH_RELAY_SELF_HOSTS, csp-policy.mts: DEV's host and production's, where the site
 *  Worker serves the hosted relay under /relay). */
export function pageRelays(named: readonly string[], selfHosts: readonly string[], loc?: { protocol: string; host: string; hostname: string }): readonly string[] {
  if (!loc || loc.protocol !== "https:" || !selfHosts.includes(loc.hostname.toLowerCase())) return named;
  const own = new URL(`wss://${loc.host}`).origin;
  return named.includes(own) ? named : [...named, own];
}

/** The pairing in `href`'s fragment, or why there's none. Anything of a pairing in the query refuses the link. */
export function readPairing(href: string, loc: Loc | undefined = here()): { pairing: Pairing } | { none: true } | { refused: string } {
  let u: URL;
  try { u = new URL(href); } catch { return { none: true }; }
  if (HOST_ONLY.some((f) => u.searchParams.has(f))) return { refused: "This pairing link puts its code where servers can log it. Make a new link on your computer. Current versions of Sagebrush put the code after the #." };
  const h = new URLSearchParams(u.hash.replace(/^#/, ""));
  if (!h.has("host") && !h.has("pair")) return { none: true };
  const host = h.get("host") ?? "", key = h.get("key") ?? "", code = h.get("pair") ?? undefined, relay = h.get("relay") ?? undefined, port = h.get("port") ?? undefined;
  if (!HOST_ID.test(host) || !NOISE_KEY.test(key)) return { refused: "This pairing link isn't complete. Copy the whole link from your computer's terminal or panel." };
  if (code !== undefined && !CODE.test(code)) return { refused: "This pairing link's code isn't one Sagebrush makes." };
  // (this computer's 127.x.x.x written as IPv6, over ws:: no page dials it, but it's no reason to refuse the link's port)
  const mapped = (() => { try { const b = relayBase(relay!), v = new URL(b); return new URL(relay!).protocol === "ws:" && v.hostname.startsWith("[") && onThisDevice({ relay: b }) ? b : null; } catch { return null; } })();
  if (relay !== undefined && !relayAddress(relay, loc) && !mapped) return { refused: "This pairing link's relay isn't a secure (wss:) address." };
  let p: number | undefined;
  if (port !== undefined) { p = Number(port); if (!/^\d{1,5}$/.test(port) || p < 1 || p > 65535) return { refused: "This pairing link's port isn't one." }; }
  if (relay === undefined && p === undefined) return { refused: "This pairing link names no way to reach the computer." };
  // (a policy's source can't be an IPv6 address: Chrome drops one from connect-src, and only ws: whole, to every host, would
  //  let it through. So this page reaches such a relay on its own origin ('self') alone; another is left out, not dialed)
  // (the same origin: the scheme too, for a default port isn't in either's host)
  const fit = relay ? relayAddress(relay, loc) : null, base = fit ?? mapped ?? undefined, at = fit && new URL(fit);
  const there = !!at && (!at.hostname.startsWith("[") || (at.host === loc?.host && at.protocol === (loc.protocol === "https:" ? "wss:" : "ws:")));
  if (base && !there && p === undefined) return { refused: `This pairing link's relay (${base}) is at an IPv6 address, which this site's pages can't connect to. Give Sagebrush the relay by name and open the new pairing link. Use localhost only if Sagebrush, the relay and this browser all run on the same computer.` };
  return { pairing: { host, key, ...(code ? { code } : {}), ...(there ? { relay: base! } : {}), ...(p !== undefined ? { port: p } : {}) } };
}

/** `href` without a host pairing's fields, in its query or its fragment: for history.replaceState, at once. */
export function scrubbed(href: string): string {
  let u: URL;
  try { u = new URL(href); } catch { return href; }
  if (HOST_ONLY.some((f) => u.searchParams.has(f))) for (const f of FIELDS) u.searchParams.delete(f);
  const h = new URLSearchParams(u.hash.replace(/^#/, ""));
  for (const f of FIELDS) h.delete(f);
  const rest = h.toString();
  u.hash = rest ? `#${rest}` : "";
  return u.toString();
}
