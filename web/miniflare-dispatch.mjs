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
// them checks it.  (tightfiles. and openfiles. are test-sync's other files Workers.)  Redirects are followed here, one
// hop at a time, as fetch's "follow" would (303, and 301/302 after a POST, become a GET without a body), so a cookie
// on any hop is seen; a caller's "manual" or "error" is passed on as given.

export const CONTENT_HOST = /^(?:files|tightfiles|openfiles|run|render|p-[a-z2-7]{26})\./i;
const REDIRECT = new Set([301, 302, 303, 307, 308]);

const noCookie = (url, r) => {
  const host = new URL(url).hostname;
  if (CONTENT_HOST.test(host) && r.headers.has("set-cookie")) throw new Error(`a user-content host set a cookie: ${host} (sec2 U1)`);
};

/** `m.dispatchFetch(url, init)`, its body already read into a new Response. */
export async function dispatch(m, url, init) {
  const mode = init?.redirect ?? (url instanceof Request ? url.redirect : "follow");
  let r;
  if (mode !== "follow") {
    r = await m.dispatchFetch(url, init);
    noCookie(url instanceof Request ? url.url : url, r);
  } else {
    let at = url instanceof Request ? url.url : String(url), next = { ...init, redirect: "manual" }, req = url instanceof Request ? url : null;
    for (let hop = 0; ; hop++) {
      r = await m.dispatchFetch(req ?? at, next);
      noCookie(at, r);
      const location = r.headers.get("location");
      if (!REDIRECT.has(r.status) || location === null) break;
      if (hop === 20) throw new Error(`more than 20 redirects from ${url instanceof Request ? url.url : url}`);
      const method = (next.method ?? req?.method ?? "GET").toUpperCase();
      const body = next.body ?? null;
      if ((r.status === 307 || r.status === 308) && req && req.body !== null) throw new Error("dispatch: can't re-send a Request's body on a 307/308");
      if ((r.status === 307 || r.status === 308) && body !== null && !(typeof body === "string" || body instanceof ArrayBuffer || ArrayBuffer.isView(body) || body instanceof URLSearchParams)) throw new Error("dispatch: can't re-send a stream body on a 307/308");
      const toGet = r.status === 303 ? method !== "HEAD" : (r.status === 301 || r.status === 302) && method === "POST";
      const headers = new Headers(next.headers ?? req?.headers);
      if (toGet) for (const h of ["content-type", "content-length", "content-encoding", "content-language", "content-location"]) headers.delete(h);
      next = { ...next, method: toGet ? "GET" : method, body: toGet ? undefined : body, headers, redirect: "manual" };
      if (req && !toGet) next.body = undefined;
      req = null;
      await r.arrayBuffer().catch(() => {});
      at = new URL(location, at).href;
    }
  }
  if (r.status < 200 || r.status === 204 || r.status === 205 || r.status === 304) return r;
  const body = await r.arrayBuffer();
  return new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers });
}
