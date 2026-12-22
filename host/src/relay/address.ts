// A relay's address, as a host, its pairing link and the page all name it: the relay's BASE URL, its origin and the path
// it answers under. The self-hosted relay program (relay.ts) answers at its root, so its base is its origin
// (wss://relay.example); the hosted relay is mounted on a site, under /relay (wss://dev.sagebrush.space/relay). Each
// side joins the protocol's paths (/v1/host, /v1/accept, /v1/connect) onto the base (relayUrl), so what a pairing link
// names is exactly what the host and the page dial. (Signatures stay bound to the origin alone: wire.ts relayOrigin.)
// No imports: the page loads this at its start.

/** A relay's base URL: ws: or wss: (http: and https: are taken as ws: and wss:), the host in lower case, no default
 *  port, and its path without a trailing slash (none for a relay at the root). Throws for anything else: another
 *  scheme, credentials, a query or a fragment (any `?` or `#` at all, even with nothing after it), or a path that isn't
 *  plain segments. The path is checked as written, before the URL parser sees it, and refused rather than normalised:
 *  no `.` or `..` segment, no percent-encoding (so no `%2e`), no backslash, no empty segment, no whitespace or control
 *  character anywhere. So the base a pairing link carries is exactly the one the host dials, and no spelling of it can
 *  resolve to another path on the relay's origin. */
export function relayBase(url: string): string {
  if (/[?#\\\x00-\x20\x7f]/.test(url)) throw new Error("a relay URL has no query, fragment, backslash, space or control character");
  const raw = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/]*(\/.*)?$/s.exec(url);
  if (!raw) throw new Error("a relay URL is scheme://host[:port][/path]");
  const written = (raw[1] ?? "").replace(/\/+$/, "");
  if (written && !written.slice(1).split("/").every((seg) => /^[A-Za-z0-9._~-]+$/.test(seg) && seg !== "." && seg !== ".."))
    throw new Error(`a relay URL's path is plain segments (no ".", "..", empty or percent-encoded segment), not ${raw[1]}`);
  const u = new URL(url);
  const scheme = ({ "ws:": "ws:", "http:": "ws:", "wss:": "wss:", "https:": "wss:" } as Record<string, string>)[u.protocol];
  if (!scheme) throw new Error(`a relay URL is ws:, wss:, http: or https:, not ${u.protocol}`);
  if (u.username || u.password || u.search || u.hash) throw new Error("a relay URL has no credentials, query or fragment");
  // (the parser kept the path exactly as written: nothing was resolved or re-encoded)
  const path = u.pathname.replace(/\/+$/, "");
  if (path !== written) throw new Error(`a relay URL's path is plain segments, not ${u.pathname}`);
  const port = u.port && !((scheme === "ws:" && u.port === "80") || (scheme === "wss:" && u.port === "443")) ? `:${u.port}` : "";
  return `${scheme}//${u.hostname.toLowerCase()}${port}${path}`;
}

/** A relay route's URL: `path` (/v1/host?host=..., /v1/accept?..., /v1/connect?...) joined onto the relay's `base`,
 *  keeping the base's own path (wss://dev.sagebrush.space/relay + /v1/connect = wss://dev.sagebrush.space/relay/v1/connect). */
export function relayUrl(base: string, path: string): string {
  if (!path.startsWith("/")) throw new Error(`a relay route starts with /, not ${path}`);
  return base.replace(/\/+$/, "") + path;
}
