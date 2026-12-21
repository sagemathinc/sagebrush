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
//   names the same origins), or the page's own origin where the build allows that (hosts.ts), or it is on this
//   computer's loopback. The page dials the base's paths (host-client.ts socketUrl), so the base is checked as a whole.

import { relayBase } from "../../../host/src/relay/address.ts";

export type Pairing = { code?: string; host: string; key: string; relay?: string; port?: number };

export const HOST_ID = /^[a-z2-7]{26}$/;
export const NOISE_KEY = /^[A-Za-z0-9_-]{43}$/;
export const CODE = /^[A-Z2-7]{26}$/;
const FIELDS = ["pair", "host", "key", "relay", "port"];
// (in a query, these mark a host's pairing link put where servers log it; ?pair=&port= alone is a sagebrush-agent's
//  loopback link, ../pair-link.ts's, not a host's)
const HOST_ONLY = ["host", "key", "relay"];

/** A relay's base URL as the page uses it (host/src/relay/address.ts relayBase: the origin and a plain path, no
 *  trailing slash): wss: for a remote relay; ws: only on this computer's loopback. Null for anything else. */
export function relayAddress(s: string): string | null {
  let u: URL, base: string;
  try { u = new URL(s); base = relayBase(s); } catch { return null; }
  const loop = u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "[::1]";
  if (u.protocol === "wss:" || (u.protocol === "ws:" && loop)) return base;
  return null;
}

/** Whether this page may use `relay`: its origin is one of the origins this site's build names, exactly, or it is on
 *  loopback. */
export function allowedRelay(relay: string, allowed: readonly string[]): boolean {
  const b = relayAddress(relay);
  if (!b) return false;
  if (b.startsWith("ws://")) return true;
  return allowed.includes(new URL(b).origin);
}

/** The relays this page allows: the origins its build names, and its own origin as wss: when the page is served over
 *  https: from one of `selfHosts` (the build's SAGEBRUSH_RELAY_SELF_HOSTS, csp-policy.mts: DEV's host, where the site
 *  Worker serves the hosted relay under /relay). */
export function pageRelays(named: readonly string[], selfHosts: readonly string[], loc?: { protocol: string; host: string; hostname: string }): readonly string[] {
  if (!loc || loc.protocol !== "https:" || !selfHosts.includes(loc.hostname.toLowerCase())) return named;
  const own = new URL(`wss://${loc.host}`).origin;
  return named.includes(own) ? named : [...named, own];
}

/** The pairing in `href`'s fragment, or why there's none. Anything of a pairing in the query refuses the link. */
export function readPairing(href: string): { pairing: Pairing } | { none: true } | { refused: string } {
  let u: URL;
  try { u = new URL(href); } catch { return { none: true }; }
  if (HOST_ONLY.some((f) => u.searchParams.has(f))) return { refused: "This pairing link puts its code where servers can log it. Make a new link on the host: a current host puts it after the #." };
  const h = new URLSearchParams(u.hash.replace(/^#/, ""));
  if (!h.has("host") && !h.has("pair")) return { none: true };
  const host = h.get("host") ?? "", key = h.get("key") ?? "", code = h.get("pair") ?? undefined, relay = h.get("relay") ?? undefined, port = h.get("port") ?? undefined;
  if (!HOST_ID.test(host) || !NOISE_KEY.test(key)) return { refused: "This pairing link isn't complete. Copy the whole link from the host's terminal or panel." };
  if (code !== undefined && !CODE.test(code)) return { refused: "This pairing link's code isn't one a host makes." };
  if (relay !== undefined && !relayAddress(relay)) return { refused: "This pairing link's relay isn't a secure (wss:) address." };
  let p: number | undefined;
  if (port !== undefined) { p = Number(port); if (!/^\d{1,5}$/.test(port) || p < 1 || p > 65535) return { refused: "This pairing link's port isn't one." }; }
  if (relay === undefined && p === undefined) return { refused: "This pairing link names no way to reach the host." };
  return { pairing: { host, key, ...(code ? { code } : {}), ...(relay ? { relay: relayAddress(relay)! } : {}), ...(p !== undefined ? { port: p } : {}) } };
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
