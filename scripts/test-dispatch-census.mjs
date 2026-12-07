// ci: checks.3 order=15
// The census of Miniflare#dispatchFetch: every call goes through web/miniflare-dispatch.mjs's
// dispatch(), which reads the answer's body at once (master 576f0bf6's S4d: undici's
// FinalizationRegistry cancels a body stream Miniflare shares, once the Response it dropped is
// collected).  The name anywhere else in the repository's tracked code fails here, named.  And
// dispatch() itself, on a fake Miniflare.
//
//   node scripts/test-dispatch-census.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { dispatch } from "../web/miniflare-dispatch.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const HELPER = "web/miniflare-dispatch.mjs";
const SELF = "scripts/test-dispatch-census.mjs"; // (its fixtures below name it, in strings)
// (the identifier itself, however it is reached: a call, `const { dispatchFetch } = mf`, `mf["dispatchFetch"]`; a
// mention in a comment or a string counts too, which errs on the side of naming it)
const NAME = /\bdispatchFetch\b/;
// (the call sites known when the census was made: each must be scanned, and import the helper, so a scan that misses
// them (a wrong file pattern, a dropped extension) fails rather than passing on nothing)
const KNOWN = ["web/share/serve-dev.mjs", "web/share/test-share.mjs", "web/sync/test-sync.mjs", "web/test-engines.mjs", "web/test-pwa-update.mjs"];
const IMPORTS = /^import \{ dispatch \} from "(?:\.\.?\/)+miniflare-dispatch\.mjs";$/m;

let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (cond) console.log("ok " + what);
  else {
    failures++;
    console.log("FAIL " + what);
  }
};

/** The [path, line] of each call in `files` (path → text) outside the helper (and this census). */
export function calls(files) {
  const out = [];
  for (const [path, text] of files) {
    if (path === HELPER || path === SELF) continue;
    text.split("\n").forEach((l, i) => NAME.test(l) && out.push(`${path}:${i + 1}`));
  }
  return out;
}

// ---- the rule itself, on fixed texts
ok(calls([["web/x.mjs", "const r = await mf.dispatchFetch(url);"]]).join() === "web/x.mjs:1", "a direct call is found");
ok(calls([["web/x.mjs", "a\nreturn h.mf .dispatchFetch (u, init);"]]).join() === "web/x.mjs:2", "…with spacing, on its line");
ok(calls([["web/x.mjs", "const r = await dispatch(mf, url);"]]).length === 0, "a call through dispatch() isn't");
ok(calls([[HELPER, "const r = await m.dispatchFetch(url, init);"]]).length === 0, "the helper's own call isn't");
ok(calls([["web/x.mjs", "const { dispatchFetch } = mf;\nawait dispatchFetch(url);"]]).join() === "web/x.mjs:1,web/x.mjs:2", "a destructured name is found, and its call");
ok(calls([["web/x.mjs", 'const r = await mf["dispatchFetch"](url);']]).join() === "web/x.mjs:1", "a bracketed name is found");
ok(calls([["web/x.mjs", "// see Miniflare#dispatchFetch"]]).join() === "web/x.mjs:1", "a mention in a comment is found");
ok(calls([["web/x.mjs", "const myDispatchFetcher = 1; dispatchFetches(); dispatch_fetch();"]]).length === 0, "other identifiers that contain it aren't");

// ---- the repository: tracked code only (node_modules are never tracked)
const tracked = execFileSync("git", ["ls-files", "-z", "--", "*.mjs", "*.js", "*.cjs", "*.ts", "*.mts", "*.tsx"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter((p) => p && !p.endsWith(".d.ts"));
const texts = new Map(tracked.map((p) => [p, readFileSync(join(root, p), "utf8")]));
for (const k of KNOWN) ok(texts.has(k) && IMPORTS.test(texts.get(k)), `${k}: scanned, and it imports dispatch() from ${HELPER}`);
const found = calls(texts);
ok(found.length === 0, `dispatchFetch is named only in ${HELPER} (${tracked.length} files): ` + (found.join(", ") || "none other"));
ok(/\.dispatchFetch\(/.test(texts.get(HELPER) ?? ""), `${HELPER} itself calls dispatchFetch`);

// ---- dispatch() on a fake Miniflare (`m.dispatchFetch` answering what it is given)
setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc");
const fake = (r) => ({ dispatchFetch: async (url, init) => ((fake.last = { url, init }), r) });
for (const status of [204, 205, 304]) {
  const r = new Response(null, { status });
  const got = await dispatch(fake(r), "http://x/a", { method: "GET" }).catch((e) => e);
  ok(got === r, `a ${status} (no body) is returned as it came: ` + (got === r ? "the same" : String(got)));
}
{
  const headers = new Headers([["content-type", "text/plain"], ["set-cookie", "a=1; Path=/"], ["set-cookie", "b=2; Path=/"]]);
  const given = new Response("the body", { status: 201, statusText: "Made", headers });
  const m = fake(given);
  const r = await dispatch(m, "http://x/b", { method: "POST" });
  ok(r !== given && given.bodyUsed, "a body is read at once, into a new Response");
  ok(m.dispatchFetch && fake.last.url === "http://x/b" && fake.last.init.method === "POST", "the url and init are passed on as given");
  gc();
  await new Promise((resolve) => setImmediate(resolve));
  gc();
  ok((await r.text()) === "the body", "a body is readable after a forced gc and a task boundary");
  ok(r.status === 201 && r.statusText === "Made" && r.headers.get("content-type") === "text/plain", "status, statusText and headers are kept");
  ok(JSON.stringify(r.headers.getSetCookie()) === JSON.stringify(["a=1; Path=/", "b=2; Path=/"]), "each set-cookie is kept, separately");
}
// ---- no cookie from a user-content host (sec2 U1, C3): it throws; the app's own host may set one
{
  const cookie = () => new Response("x", { headers: { "set-cookie": "s=1; Path=/" } });
  const K = "abcdefghijklmnopqrstuvwxyz".slice(0, 20) + "234567";
  for (const url of ["https://files.test/c/x", "https://files.sagebrushusercontent.com/c/x", "https://run.sagebrushusercontent.dev/", "https://render.x.test/", `https://p-${K}.sagebrushusercontent.com/`, "https://tightfiles.test/p/x/t", new Request("https://files.test/r"), new URL("https://files.test/u")]) {
    const got = await dispatch(fake(cookie()), url).catch((e) => e);
    ok(got instanceof Error && /user-content host set a cookie/.test(got.message), `a Set-Cookie from ${String(url.url ?? url)} throws`);
  }
  for (const status of [204, 304]) {
    const got = await dispatch(fake(new Response(null, { status, headers: { "set-cookie": "s=1" } })), "https://files.test/").catch((e) => e);
    ok(got instanceof Error, `…a bodiless ${status} too`);
  }
  ok((await dispatch(fake(new Response("x")), "https://files.test/")).status === 200, "a files answer without one passes");
  for (const url of ["https://sagebrush.test/auth/x", "https://dev.sagebrush.space/", "https://p-short.sagebrushusercontent.com/", "https://myfiles.test/"]) {
    const r = await dispatch(fake(cookie()), url).catch((e) => e);
    ok(r instanceof Response && r.headers.get("set-cookie") === "s=1; Path=/", `${url}: not a user-content host; its cookie is kept`);
  }
}

// ---- redirects: followed here one hop at a time, so a cookie on any hop of a user-content host is seen
{
  const routed = (table) => {
    const m = { calls: [], dispatchFetch: async (url, init) => { const u = String(url instanceof Request ? url.url : url); m.calls.push({ url: u, method: init?.method ?? "GET", body: init?.body, redirect: init?.redirect }); const f = table[u]; return f ? f() : new Response("none", { status: 404 }); } };
    return m;
  };
  const to = (location, status = 302, cookie) => () => new Response(null, { status, headers: { location, ...(cookie ? { "set-cookie": "s=1" } : {}) } });
  const fine = () => new Response("dest");
  let m = routed({ "https://files.test/a": to("https://files.test/b", 302, true), "https://files.test/b": fine });
  let got = await dispatch(m, "https://files.test/a").catch((e) => e);
  ok(got instanceof Error && /files\.test/.test(got.message), "a files 302 that sets a cookie before a clean destination: throws");
  m = routed({ "https://sagebrush.test/x": to("https://files.test/b", 303), "https://files.test/b": () => new Response("x", { headers: { "set-cookie": "s=1" } }) });
  got = await dispatch(m, "https://sagebrush.test/x").catch((e) => e);
  ok(got instanceof Error, "the site redirecting to a files answer that sets one: throws");
  m = routed({ "https://sagebrush.test/x": to("/y", 303), "https://sagebrush.test/y": fine });
  got = await dispatch(m, "https://sagebrush.test/x", { method: "POST", body: "b", headers: { "content-type": "text/plain", cookie: "c=1" } });
  ok((await got.text()) === "dest" && m.calls.length === 2 && m.calls[1].method === "GET" && m.calls[1].body === undefined && m.calls.every((c) => c.redirect === "manual"), "a 303 after a POST: followed as a GET with no body, a relative location resolved", m.calls);
  m = routed({ "https://sagebrush.test/x": to("https://sagebrush.test/y", 307), "https://sagebrush.test/y": fine });
  await dispatch(m, "https://sagebrush.test/x", { method: "POST", body: "b" });
  ok(m.calls[1].method === "POST" && m.calls[1].body === "b", "a 307: the method and body kept", m.calls);
  m = routed({ "https://sagebrush.test/x": to("https://sagebrush.test/y", 302), "https://sagebrush.test/y": fine });
  got = await dispatch(m, "https://sagebrush.test/x", { redirect: "manual" });
  ok(got.status === 302 && m.calls.length === 1, "redirect: manual is passed on as given: the 302 itself");
  m = routed({ "https://files.test/a": to("https://files.test/b", 302, true) });
  ok((await dispatch(m, "https://files.test/a", { redirect: "manual" }).catch((e) => e)) instanceof Error, "…and a files 302 that sets a cookie still throws");
  m = routed({ "https://sagebrush.test/loop": to("https://sagebrush.test/loop") });
  got = await dispatch(m, "https://sagebrush.test/loop").catch((e) => e);
  ok(got instanceof Error && /more than 20 redirects/.test(got.message) && m.calls.length === 21, "a redirect loop: refused after 20", m.calls.length);
  m = routed({ "https://files.test/a": to("https://files.test/b", 302, true), "https://files.test/b": fine });
  ok((await dispatch(m, new Request("https://files.test/a")).catch((e) => e)) instanceof Error, "a Request argument: its hops checked too");
}

console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
