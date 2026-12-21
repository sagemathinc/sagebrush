// A host's pairing link, as the page reads it (P1). The host makes it for its own terminal or panel only
// (host/src/transport.ts pairing(), host/src/link/pair-link.ts pairingUrl()): the Agents page's address with, in the
// URL's FRAGMENT, the one-time code (pair), the host's relay id (host), its Noise static key (key), and its ways in:
// the relay's origin (relay) and a loopback port (port).
//
// - The fragment, never the query: a fragment isn't sent to any server, so the code can't reach a server's, a CDN's
//   or a proxy's logs, nor a Referer. A link with any of these in its query is refused, and the page takes them out
//   of the address bar at once either way (scrubbed()).
// - The key is pinned from here: a relay, or anyone in the path, that isn't that host gets no channel.
// - The relay must be one this page allows (allowedRelay): an exact origin the site's build names (its CSP names the
//   same origins), or a relay on this computer's loopback.

export type Pairing = { code?: string; host: string; key: string; relay?: string; port?: number };

export const HOST_ID = /^[a-z2-7]{26}$/;
export const NOISE_KEY = /^[A-Za-z0-9_-]{43}$/;
export const CODE = /^[A-Z2-7]{26}$/;
const FIELDS = ["pair", "host", "key", "relay", "port"];
// (in a query, these mark a host's pairing link put where servers log it; ?pair=&port= alone is a sagebrush-agent's
//  loopback link, ../pair-link.ts's, not a host's)
const HOST_ONLY = ["host", "key", "relay"];

/** A relay origin as the page uses it: wss://name[:port] for a remote relay; ws:// only on this computer's loopback. */
export function relayOrigin(s: string): string | null {
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) return null;
  const loop = u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "[::1]";
  if (u.protocol === "wss:" || (u.protocol === "ws:" && loop)) return u.origin;
  return null;
}

/** Whether this page may use `relay`: one of the origins this site's build names, exactly, or one on loopback. */
export function allowedRelay(relay: string, allowed: readonly string[]): boolean {
  const o = relayOrigin(relay);
  if (!o) return false;
  if (o.startsWith("ws://")) return true;
  return allowed.includes(o);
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
  if (relay !== undefined && !relayOrigin(relay)) return { refused: "This pairing link's relay isn't a secure (wss:) address." };
  let p: number | undefined;
  if (port !== undefined) { p = Number(port); if (!/^\d{1,5}$/.test(port) || p < 1 || p > 65535) return { refused: "This pairing link's port isn't one." }; }
  if (relay === undefined && p === undefined) return { refused: "This pairing link names no way to reach the host." };
  return { pairing: { host, key, ...(code ? { code } : {}), ...(relay ? { relay: relayOrigin(relay)! } : {}), ...(p !== undefined ? { port: p } : {}) } };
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
