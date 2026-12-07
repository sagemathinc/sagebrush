// A Miniflare answer, its body read at once: every test and dev server in this
// repository calls Miniflare#dispatchFetch through this (scripts/test-dispatch-census.mjs
// checks that no other call exists).
//
// Why: Miniflare's fetch wraps undici's body stream in a new Response and drops
// undici's own Response, which undici registered in a FinalizationRegistry that
// cancels the stream when that Response is collected.  The stream is shared, so a
// body read only after some later await could find it "already read" (master
// 576f0bf6, run 41798910733: test-share's S4d; reproduced at S5a about one run in
// three, and every time with a forced gc() between the answer and the read).
// Reading the body into a fresh Response in the same microtask chain as the answer
// leaves no task boundary for the collection's cleanup to run in.
//
// An answer that has no body (1xx, 204, 205, 304) is returned as it came.
//
// And a user-content host never sets a cookie (sec2 U1, C3): an answer from files., run., render. or a project page
// p-<26 base32> (web/cocalc-entry-worker) that carries a Set-Cookie throws, so every Worker test that reads one of
// them checks it.  (tightfiles. and openfiles. are test-sync's other files Workers.)  Miniflare follows redirects as
// asked and says nothing of where its answer came from (no url, redirected false), so when a followed answer carries
// a cookie the request is asked once more with redirect "manual": a cookie-free redirect there means the cookie is
// the destination's, not the content host's.  That second request is made only then, so a passing test sends exactly
// what it did before.  A cookie on a redirect Miniflare follows isn't seen hop by hop.

export const CONTENT_HOST = /^(?:files|tightfiles|openfiles|run|render|p-[a-z2-7]{26})\./i;
const REDIRECT = new Set([301, 302, 303, 307, 308]);

/** `m.dispatchFetch(url, init)`, its body already read into a new Response. */
export async function dispatch(m, url, init) {
  const r = await m.dispatchFetch(url, init);
  const host = new URL(typeof url === "string" || url instanceof URL ? url : url.url).hostname;
  if (CONTENT_HOST.test(host) && r.headers.has("set-cookie")) {
    const follow = (init?.redirect ?? url?.redirect ?? "follow") === "follow";
    const own = follow ? await m.dispatchFetch(url, { ...init, redirect: "manual" }).catch(() => null) : null;
    if (!(own && REDIRECT.has(own.status) && !own.headers.has("set-cookie"))) throw new Error(`a user-content host set a cookie: ${host} (sec2 U1)`);
  }
  if (r.status < 200 || r.status === 204 || r.status === 205 || r.status === 304) return r;
  const body = await r.arrayBuffer();
  return new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers });
}
