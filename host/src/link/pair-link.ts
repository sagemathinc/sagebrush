// The pairing link a host shows in its own terminal or panel (never anywhere else): the site's Agents page with the
// pairing's parameters (transport.ts pairing(): the one-time code, the host's id and Noise key, its ways in) in the
// URL's FRAGMENT, never its query. A fragment isn't sent to any server, so the code can't reach a server's, a CDN's or
// a proxy's logs, nor a Referer. The page (web/workspace/hostlink/pair-url.ts) refuses a link with them in the query.

/** The link for `site` (https://sagebrush.space, or a self-hosted site's origin) and pairing()'s `query`. */
export function pairingUrl(site: string, query: string): string {
  const u = new URL(site);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost"))) throw new Error("a pairing link's site is https: (or http: on this computer)");
  return `${u.origin}/agents/#${query}`;
}
