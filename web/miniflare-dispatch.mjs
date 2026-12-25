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
// the deletion off, so a passing run left up to 320 MB in /tmp.  Loading this module notes each such folder while its
// deletion runs (a recursive one only, by its absolute path), and finishes one that is still running, with the options it
// was given, when the process ends.  A path that resolve() would change (a "..", a last /) isn't noted: the file system
// may look it up otherwise, or refuse it (Codex, #23387).  Miniflare's own, from path.join(), never is one.  A deletion
// that is over is not repeated: what is at that path then is not this module's.  One that failed says which folder it left.

import fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, normalize, resolve } from "node:path";

const leaving = new Map(); // (each folder's absolute path, to the options of its deletions that are running)
const left = (dir, e) => console.error(`${dir} is left behind: ${e.message}`);
const rm = fs.promises.rm;
fs.promises.rm = function (path, options, ...rest) {
  const running = rm.call(this, path, options, ...rest);
  if (typeof path !== "string" || options?.recursive !== true || !/(?:^|[\\/])miniflare-[0-9a-f]{32}$/.test(path) || normalize(path) !== path) return running;
  const dir = resolve(path);
  if (dirname(dir) !== resolve(tmpdir())) return running;
  const mine = { ...options };
  leaving.set(dir, [...(leaving.get(dir) ?? []), mine]);
  const over = () => {
    const others = leaving.get(dir).filter((o) => o !== mine);
    if (others.length) leaving.set(dir, others);
    else leaving.delete(dir);
  };
  // (the promise returned is the one after the note is taken back, so a failure nobody handles stays unhandled)
  return running.then(over, (e) => {
    over();
    if (!leaving.has(dir) && fs.existsSync(dir)) left(dir, e);
    throw e;
  });
};
process.on("exit", () => {
  for (const [dir, [options]] of leaving) {
    try {
      fs.rmSync(dir, { maxRetries: 5, retryDelay: 100, ...options, force: true });
    } catch (e) {
      left(dir, e);
    }
  }
});

// A request the runtime never read is sent once more.  workerd closes a new connection on which no request has come 15 s
// after it was made, without a word.  When the machine stalls that long just between undici's connect and its send, the
// request goes to a closed connection, and the test died of "other side closed" (LTI's, job 160092831995).  To a request it
// has read workerd always answers, with a 500 if the Worker throws; if workerd itself is gone, the second send fails too.
// So nothing is done twice, and no crash is hidden.  (The bytes written don't tell: they went into the closed connection.)  Any other failure, and one before the 15 s are over, is thrown as it is.
const UNREAD_MS = 15000;
const sendable = (url, body) => (typeof url === "string" || url instanceof URL) && (body == null || typeof body === "string" || ArrayBuffer.isView(body) || body instanceof ArrayBuffer || body instanceof URLSearchParams);
async function send(m, url, init) {
  const from = performance.now();
  try {
    return await m.dispatchFetch(url, init);
  } catch (e) {
    const ms = performance.now() - from, c = e?.cause;
    if (c?.code !== "UND_ERR_SOCKET" || c.message !== "other side closed" || c.socket?.bytesRead !== 0 || ms < UNREAD_MS || !sendable(url, init?.body)) throw e;
    console.error(`dispatch: a new connection was closed before its request was read (${Math.round(ms / 1000)} s after the call, ${c.socket.bytesWritten} bytes written): sent once more`);
    return m.dispatchFetch(url, init);
  }
}

export const CONTENT_HOST = /^(?:files|tightfiles|openfiles|run|render|p-[a-z2-7]{26})\./i;

/** `m.dispatchFetch(url, init)`, its body already read into a new Response. */
export async function dispatch(m, url, init) {
  const r = await send(m, url, init);
  const host = new URL(typeof url === "string" || url instanceof URL ? url : url.url).hostname;
  const followed = (init?.redirect ?? (typeof url === "object" && !(url instanceof URL) ? url.redirect : undefined) ?? "follow") === "follow";
  if (!followed && CONTENT_HOST.test(host) && r.headers.has("set-cookie")) throw new Error(`a user-content host set a cookie: ${host} (sec2 U1)`);
  if (r.status < 200 || r.status === 204 || r.status === 205 || r.status === 304) return r;
  const body = await r.arrayBuffer();
  return new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers });
}
