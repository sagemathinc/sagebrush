// The pairing link a host shows in its own terminal or panel (never anywhere else): the site's Agents page with the
// pairing's parameters (transport.ts pairing(): the one-time code, the host's id and Noise key, its ways in) in the
// URL's FRAGMENT, never its query. A fragment isn't sent to any server, so the code can't reach a server's, a CDN's or
// a proxy's logs, nor a Referer. The page (web/workspace/hostlink/pair-url.ts) refuses a link with them in the query.
import { relayBase } from "../relay/address.ts";

/** The link for `site` (https://sagebrush.space, or a self-hosted site's origin) and pairing()'s `query`. */
export function pairingUrl(site: string, query: string): string {
  const u = new URL(site);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "[::1]" || u.hostname === "localhost" || u.hostname.endsWith(".localhost")))) throw new Error("a pairing link's site is https: (or http: on this computer)");
  return `${u.origin}/agents/#${query}`;
}

/** A relay as a pairing link names it: its base URL (relay/address.ts relayBase), the WebSocket URL the host's relay
 *  link joins its paths onto, path and all (an http: or https: spelling, which the link accepts, becomes ws: or wss:).
 *  So the page dials exactly what the host does: wss://dev.sagebrush.space/relay, not the site's bare origin, for the
 *  hosted relay; the origin alone for a relay that answers at its root. */
export function relayForLink(url: string): string {
  return relayBase(url);
}

/** The pairing's parameters (the fragment of pairingUrl): the one-time code, the host's id and Noise key, its ways in. */
export function pairingQuery(p: { code: string; host: string; key: string; relay?: string; port?: number }): string {
  const q = new URLSearchParams({ pair: p.code, host: p.host, key: p.key });
  if (p.relay) q.set("relay", relayForLink(p.relay));
  if (p.port) q.set("port", String(p.port));
  return q.toString();
}
