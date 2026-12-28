// The Agents page's address before it was the site's first page: /agents/, sent on to /, its query kept. What comes after the
// # (a host's pairing link, /agents/#pair=…, which hosts go on giving) never reaches a server: the browser carries it over to
// the new address by itself, as long as Location has none of its own. The rest of /agents/ (the page's scripts,
// /agents/connect/, /agents/fleet/) stays where it is.
const WAS = /^\/agents(?:\/(?:index(?:\.html)?)?)?$/;
export function handleMoved(request: Request): Response | null {
  const url = new URL(request.url);
  if (!WAS.test(url.pathname) || !["GET", "HEAD"].includes(request.method)) return null;
  // (302, asked again each time, for as long as the move may still be taken back)
  return new Response(null, { status: 302, headers: { Location: "/" + url.search, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
