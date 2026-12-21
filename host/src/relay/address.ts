// A relay's address, as a host, its pairing link and the page all name it: the relay's BASE URL, its origin and the path
// it answers under. The self-hosted relay program (relay.ts) answers at its root, so its base is its origin
// (wss://relay.example); the hosted relay is mounted on a site, under /relay (wss://dev.sagebrush.space/relay). Each
// side joins the protocol's paths (/v1/host, /v1/accept, /v1/connect) onto the base (relayUrl), so what a pairing link
// names is exactly what the host and the page dial. (Signatures stay bound to the origin alone: wire.ts relayOrigin.)
// No imports: the page loads this at its start.

/** A relay's base URL: ws: or wss: (http: and https: are taken as ws: and wss:), the host in lower case, no default
 *  port, and its path without a trailing slash (none for a relay at the root). Throws for anything else: another
 *  scheme, credentials, a query or a fragment, or a path that isn't plain segments. */
export function relayBase(url: string): string {
  const u = new URL(url);
  const scheme = ({ "ws:": "ws:", "http:": "ws:", "wss:": "wss:", "https:": "wss:" } as Record<string, string>)[u.protocol];
  if (!scheme) throw new Error(`a relay URL is ws:, wss:, http: or https:, not ${u.protocol}`);
  if (u.username || u.password || u.search || u.hash) throw new Error("a relay URL has no credentials, query or fragment");
  const path = u.pathname.replace(/\/+$/, "");
  if (path && !/^(\/[A-Za-z0-9._~-]+)+$/.test(path)) throw new Error(`a relay URL's path is plain segments, not ${u.pathname}`);
  const port = u.port && !((scheme === "ws:" && u.port === "80") || (scheme === "wss:" && u.port === "443")) ? `:${u.port}` : "";
  return `${scheme}//${u.hostname.toLowerCase()}${port}${path}`;
}

/** A relay route's URL: `path` (/v1/host?host=..., /v1/accept?..., /v1/connect?...) joined onto the relay's `base`,
 *  keeping the base's own path (wss://dev.sagebrush.space/relay + /v1/connect = wss://dev.sagebrush.space/relay/v1/connect). */
export function relayUrl(base: string, path: string): string {
  if (!path.startsWith("/")) throw new Error(`a relay route starts with /, not ${path}`);
  return base.replace(/\/+$/, "") + path;
}
