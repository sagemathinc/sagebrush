// In front of a relay in a container: what may reach it from outside, and nothing else.  It belongs in the Worker that starts the
// containers, which sends every request from outside through it.  Nothing here is logged.
//
// The relay gets a request made here, with an address and headers from the lists below, so no other spelling of a path, no other method
// and no other header reaches it.  The relay itself decides who gets in.

const no = (status) => new Response(null, { status, headers: { "cache-control": "no-store" } });
const LOOKS = ["/health", "/ready"];
/** a WebSocket's: its page, and the protocols, with the token in them */
const HEADERS = ["origin", "sec-websocket-protocol"];

/** The answer to somebody outside.  relay(request): the container's answer */
export async function front(req, relay) {
  // (the address as it was sent, but for "." and "..", which URL takes out)
  const { pathname, search } = new URL(req.url), upgrade = req.headers.get("upgrade");
  let pass = null;
  if (req.method === "GET" && !search && !req.url.includes("?")) {
    if (upgrade === null) { if (LOOKS.includes(pathname)) pass = new Request("http://relay" + pathname); }
    else if (pathname === "/" && upgrade.toLowerCase() === "websocket") {
      const headers = new Headers({ upgrade: "websocket" });
      for (const h of HEADERS) if (req.headers.has(h)) headers.set(h, req.headers.get(h));
      pass = new Request("http://relay/", { headers });
    }
  }
  if (!pass) return no(404);
  // (its error isn't passed on)
  try { return await relay(pass); } catch { return no(503); }
}
