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
// And a user-content host never sets a cookie (the security review U1, C3): an answer from files., run., render. or a project page
// p-<26 base32> (web/cocalc-entry-worker) that carries a Set-Cookie throws, when redirects aren't followed (redirect
// "manual" or "error"), so that the answer is surely the host's own; the share suites read files that way.  When
// Miniflare follows a redirect its answer says nothing of where it came from (no url, redirected false), so a followed
// answer isn't checked: every way of looking past it here changed what a request does (Codex, #5695).
//
// And no folder is left behind.  Miniflare#dispose() starts deleting its folder, <tmp>/miniflare-<32 hex>, without
// waiting for it, and takes back its own hook for the process's end; the tests here then call process.exit(), which cuts
// the deletion off, so a passing run left up to 320 MB in /tmp.  Loading this module notes each such folder as its
// deletion starts, and finishes the deletion when the process ends.

import fs from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname } from "node:path";

const leaving = new Set();
const rm = fs.promises.rm;
fs.promises.rm = function (path, ...rest) {
  if (typeof path === "string" && /^miniflare-[0-9a-f]{32}$/.test(basename(path)) && dirname(path) === tmpdir()) leaving.add(path);
  return rm.call(this, path, ...rest);
};
process.on("exit", () => {
  for (const path of leaving) {
    try {
      fs.rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch (e) {
      console.error(`${path} is left behind: ${e.message}`);
    }
  }
});

export const CONTENT_HOST = /^(?:files|tightfiles|openfiles|run|render|p-[a-z2-7]{26})\./i;

/** `m.dispatchFetch(url, init)`, its body already read into a new Response. */
export async function dispatch(m, url, init) {
  const r = await m.dispatchFetch(url, init);
  const host = new URL(typeof url === "string" || url instanceof URL ? url : url.url).hostname;
  const followed = (init?.redirect ?? (typeof url === "object" && !(url instanceof URL) ? url.redirect : undefined) ?? "follow") === "follow";
  if (!followed && CONTENT_HOST.test(host) && r.headers.has("set-cookie")) throw new Error(`a user-content host set a cookie: ${host} (sec2 U1)`);
  if (r.status < 200 || r.status === 204 || r.status === 205 || r.status === 304) return r;
  const body = await r.arrayBuffer();
  return new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers });
}
