// ci: checks.3 order=15
// The census of Miniflare#dispatchFetch: every call goes through web/miniflare-dispatch.mjs's
// dispatch(), which reads the answer's body at once (master 576f0bf6's S4d: undici's
// FinalizationRegistry cancels a body stream Miniflare shares, once the Response it dropped is
// collected).  The name anywhere else in the repository's tracked code fails here, named.  And
// dispatch() itself, on a fake Miniflare, and the helper's cleanup of Miniflare's folder.
//
//   node scripts/test-dispatch-census.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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

// ---- the folder a Miniflare leaves: its deletion, started but not waited for (as dispose() does), is finished when the
// process ends, by process.exit() at once; nothing else is deleted
{
  const NAME32 = "miniflare-" + "a".repeat(32);
  const fill = (d) => {
    mkdirSync(join(d, "r2", "blobs"), { recursive: true });
    for (let i = 0; i < 300; i++) writeFileSync(join(d, "r2", "blobs", String(i)), "x");
  };
  /** `body`, run in a folder of its own with TMPDIR `at` there and `dir`, a Miniflare's folder in it, filled; then what
   * is left of each of `paths`: its files. (`remove(options)` deletes `dir` as Miniflare does, through fs.promises.) */
  const after = (at, body, paths) => {
    const cwd = mkdtempSync(join(tmpdir(), "sb-dispatch-"));
    try {
      for (const d of [NAME32, "miniflare-" + "b".repeat(32), "miniflare-notes", "else"]) fill(join(cwd, "tmp", d));
      mkdirSync(join(cwd, "other"));
      const run = `process.env.TMPDIR = ${JSON.stringify(at(cwd))};
        await import(${JSON.stringify(new URL("../" + HELPER, import.meta.url).href)});
        const require = (await import("node:module")).createRequire(import.meta.url), fs = require("fs"), path = require("path");
        const dir = path.join(require("os").tmpdir(), "${NAME32}");
        const remove = (options = { recursive: true, force: true }) => fs.promises.rm(dir, options);
        const mark = (d) => (fs.mkdirSync(path.join(d, "r2", "blobs"), { recursive: true }), fs.writeFileSync(path.join(d, "r2", "blobs", "marker"), "x"));
        ${body}`;
      const r = spawnSync(process.execPath, ["--input-type=module", "-e", run], { encoding: "utf8", cwd });
      const files = (d) => (existsSync(join(cwd, d)) ? readdirSync(join(cwd, d, "r2", "blobs")).length : 0);
      return { status: r.status, stderr: r.stderr, left: paths.map(files).join() };
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  };
  const MINE = "tmp/" + NAME32, NOW = "void remove().catch(() => {}); process.exit(3);";
  const said = (r) => ` (exit ${r.status}, left ${r.left}) ${r.stderr}`;
  for (const [what, at] of [["absolute", (d) => join(d, "tmp")], ["relative", () => "tmp"], ["relative, from ./", () => "./tmp"], ["with a . inside", (d) => d + "/./tmp"], ["ending in /", (d) => d + "/tmp/"]]) {
    const r = after(at, NOW, [MINE, "tmp/miniflare-" + "b".repeat(32), "tmp/miniflare-notes", "tmp/else"]);
    ok(r.status === 3 && r.left === "0,300,300,300", `TMPDIR ${what}: a Miniflare's folder is gone though the process ended at once with its own exit code, and no other folder is touched` + said(r));
  }
  let r = after((d) => join(d, "tmp"), `const e = await remove({}).then(() => null, (e) => e); process.exit(e?.code === "ERR_FS_EISDIR" ? 7 : 1);`, [MINE]);
  ok(r.status === 7 && r.left === "300", "a deletion that isn't recursive is refused, and not made at the end either" + said(r));
  r = after((d) => join(d, "tmp"), "void remove({}).catch(() => {}); process.exit(3);", [MINE]);
  ok(r.status === 3 && r.left === "300", "...nor when the process ends before the refusal" + said(r));
  r = after((d) => join(d, "tmp"), "await remove(); mark(dir); process.exit(0);", [MINE]);
  ok(r.status === 0 && r.left === "1", "a folder made anew after its deletion stays" + said(r));
  r = after(() => "tmp", `void remove().catch(() => {}); process.chdir("other"); mark(dir); process.exit(0);`, [MINE, "other/" + MINE]);
  ok(r.status === 0 && r.left === "0,1", "after a change of the working directory, the folder whose deletion ran is finished, not the one of the same relative name" + said(r));
  // (a path the file system looks up otherwise than resolve() writes it: refused there, or nothing is at it)
  for (const [what, path] of [["through a folder that isn't there", '"/missing/../"'], ["through a file", '"/file/../"'], ["through a link to elsewhere", '"/link/../"']]) {
    r = after((d) => join(d, "tmp"), `const t = require("os").tmpdir(); fs.writeFileSync(t + "/file", "x"); fs.mkdirSync("other/in"); fs.symlinkSync(path.resolve("other/in"), t + "/link");
      void fs.promises.rm(t + ${path} + "${NAME32}", { recursive: true, force: true }).catch(() => {}); process.exit(3);`, [MINE]);
    ok(r.status === 3 && r.left === "300", `a path ${what} doesn't have the folder of its tidied name deleted` + said(r));
  }
  r = after((d) => join(d, "tmp"), `fs.rmSync(dir, { recursive: true }); fs.writeFileSync(dir, "x"); process.on("exit", () => process.exitCode = fs.existsSync(dir) ? 3 : 4);
    void fs.promises.rm(dir + "/", { recursive: true, force: true }).catch(() => {}); process.exit();`, []);
  ok(r.status === 3, "a file isn't deleted for a path ending in /" + said(r));
  r = after((d) => join(d, "tmp"), "void remove({ recursive: true, maxRetries: -1 }).catch(() => {}); process.exit(7);", [MINE]);
  ok(r.status === 7 && r.left === "300", "a deletion with an option Node refuses isn't made at the end either" + said(r));
  r = after((d) => join(d, "tmp"), "fs.rmSync(dir, { recursive: true }); void remove({ recursive: true });", [MINE]);
  ok(r.status === 1 && /ENOENT/.test(r.stderr), "a failure nobody handles still ends the process with an error" + (r.status === 1 ? "" : said(r)));
  // (root may delete in any folder, so there the failure can't be made this way)
  if (process.getuid?.() !== 0) {
    r = after((d) => join(d, "tmp"), `fs.chmodSync(path.join(dir, "r2"), 0); const e = await remove().then(() => null, (e) => e); fs.chmodSync(path.join(dir, "r2"), 0o700); process.exitCode = e ? 5 : 1;`, [MINE]);
    ok(r.status === 5 && r.left === "300" && r.stderr.includes(`${NAME32} is left behind: `), "a deletion that failed says which folder it left" + said(r));
  }
}

// ---- dispatch() on a fake Miniflare (`m.dispatchFetch` answering what it is given)
setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc");
const fake = (r) => ({ dispatchFetch: async (url, init) => ((fake.last = { url, init }), r) });
// (a request the runtime never read, by the failure undici gives and the time since the call: sent once more, or not. This
// Miniflare reads each request as the real one does, `new Request(url, init)`, and notes what would arrive)
{
  const real = performance.now, say = console.error;
  const closed = (over = {}) => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(over.message ?? "other side closed"), { code: over.code ?? "UND_ERR_SOCKET", socket: { bytesRead: over.bytesRead ?? 0, bytesWritten: 1871 } }) });
  const POST = { method: "POST", redirect: "manual", headers: { "x-m": "ok" }, body: "b" };
  const run = async (ms, fails, url = "http://x/a", init = POST, meanwhile = () => {}) => {
    let now = 0;
    const said = [], sent = [];
    const m = { dispatchFetch: async (u, i) => {
      const r = new Request(u, i);
      sent.push([r.method, r.url, r.redirect, r.headers.get("x-m"), r.headers.get("content-type")?.split(";")[0], await r.text()].join(" "));
      meanwhile();
      now += ms;
      const e = fails[sent.length - 1];
      if (e) throw e;
      return new Response("ok");
    } };
    performance.now = () => now;
    console.error = (l) => said.push(l);
    try {
      return { got: await dispatch(m, url, init).then((r) => r.text(), (e) => e), sent, said };
    } finally {
      performance.now = real;
      console.error = say;
    }
  };
  const e = closed(), again = await run(15000, [e]);
  ok(again.got === "ok" && again.sent.length === 2 && again.said.length === 1 && /15 s after the call, 1871 bytes written/.test(again.said[0]), "a new connection closed unread after 15 s: the request is sent once more, and that is said, with the bytes written");
  const second = closed(), twice = await run(15000, [e, second]);
  ok(twice.got === second && twice.sent.length === 2, "…once: the second failure is thrown");
  const url = new URL("http://x/first"), headers = new Headers({ "x-m": "first" }), body = new URLSearchParams("a=first");
  for (const [what, u, i, change] of [
    ["an object of headers and a text", "http://x/a", POST],
    ["no method, headers or body", "http://x/a", { redirect: "error" }],
    ["a URL, Headers and a form, all reused by the caller meanwhile", url, { method: "PUT", redirect: "manual", headers, body }, () => { url.pathname = "/other"; headers.set("x-m", "other"); body.set("a", "other"); }],
  ]) {
    const { got, sent } = await run(15000, [e], u, i, change);
    ok(got === "ok" && sent.length === 2 && sent[0] === sent[1], `the second is the same request: ${what}: ${sent.join(" | ")}`);
  }
  const follow = { method: "POST", headers: { "x-m": "ok" }, body: "b" };
  for (const [what, ms, err, u, i] of [
    ["one before the 15 s are over", 14999, e],
    ["one on a connection that had answered before", 15000, closed({ bytesRead: 1 })],
    ["a refused connection", 15000, closed({ code: "ECONNREFUSED" })],
    ["a socket error of another kind", 15000, closed({ message: "bad" })],
    ["redirects followed (the default): the connection may be a redirect's, after a POST carried out", 15000, e, "http://x/a", follow],
    ["…said outright", 15000, e, "http://x/a", { ...follow, redirect: "follow" }],
    ["no init at all", 15000, e, "http://x/a", null],
    ["a Request, its body used", 15000, e, new Request("http://x/a", POST), null],
    ["a Request with a plain init", 15000, e, new Request("http://x/a"), { redirect: "manual" }],
    ["headers from an iterator, used up", 15000, e, "http://x/a", { ...POST, headers: new Headers({ "x-m": "ok" }).entries() }],
    ["headers in a list", 15000, e, "http://x/a", { ...POST, headers: [["x-m", "ok"]] }],
    ["bytes, which the caller may reuse", 15000, e, "http://x/a", { ...POST, body: Buffer.from("b") }],
    ["a streamed body, used", 15000, e, "http://x/a", { ...POST, body: new Response("b").body, duplex: "half" }],
    ["an option it doesn't know", 15000, e, "http://x/a", { ...POST, signal: new AbortController().signal }],
  ]) {
    const r = u === undefined ? await run(ms, [err]) : await run(ms, [err], u, i);
    ok(r.got === err && r.sent.length === 1 && r.said.length === 0, `not sent again, and thrown as it came: ${what}`);
  }
}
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
// ---- no cookie from a user-content host (the security review U1, C3): with redirects not followed, it throws; the app may set one
{
  const cookie = (status = 200) => new Response(status === 204 || status === 304 ? null : "x", { status, headers: { "set-cookie": "s=1; Path=/" } });
  const K = "abcdefghijklmnopqrstuvwxyz".slice(0, 20) + "234567";
  for (const url of ["https://files.test/c/x", "https://FILES.sagebrushusercontent.com/c/x", "https://run.sagebrushusercontent.dev/", "https://render.x.test/", `https://p-${K}.sagebrushusercontent.com/`, "https://tightfiles.test/p/x/t", new URL("https://files.test/u")]) {
    const got = await dispatch(fake(cookie()), url, { redirect: "manual" }).catch((e) => e);
    ok(got instanceof Error && /user-content host set a cookie/.test(got.message), `redirect manual: a Set-Cookie from ${String(url)} throws`);
  }
  ok((await dispatch(fake(cookie()), "https://files.test/e", { redirect: "error" }).catch((e) => e)) instanceof Error, "…redirect error too");
  ok((await dispatch(fake(cookie()), new Request("https://files.test/r", { redirect: "manual" })).catch((e) => e)) instanceof Error, "…a Request that asks manual too");
  ok((await dispatch(fake(cookie(302)), "https://files.test/a", { redirect: "manual" }).catch((e) => e)) instanceof Error, "…a files redirect that sets one");
  for (const status of [204, 304]) ok((await dispatch(fake(cookie(status)), "https://files.test/", { redirect: "manual" }).catch((e) => e)) instanceof Error, `…a bodiless ${status}`);
  ok((await dispatch(fake(new Response("x")), "https://files.test/", { redirect: "manual" })).status === 200, "a files answer without one passes");
  for (const url of ["https://sagebrush.test/auth/x", "https://dev.sagebrush.space/", "https://p-short.sagebrushusercontent.com/", "https://myfiles.test/"]) {
    const r = await dispatch(fake(cookie()), url, { redirect: "manual" }).catch((e) => e);
    ok(r instanceof Response && r.headers.get("set-cookie") === "s=1; Path=/", `${url}: not a user-content host; its cookie is kept`);
  }
  // (followed: Miniflare's answer may be another host's, so it isn't checked; one call, init as given)
  const calls = [];
  const m = { dispatchFetch: async (u, i) => (calls.push(i), cookie()) };
  const init = { method: "POST", body: "b" };
  const got = await dispatch(m, "https://files.test/a", init);
  ok(got.headers.get("set-cookie") === "s=1; Path=/" && calls.length === 1 && calls[0] === init, "redirects followed (the default): not checked, one call, its init as given");
  ok((await dispatch(m, "https://files.test/a", { redirect: "follow" })).status === 200 && calls.length === 2, "…redirect follow said outright: the same");
}

console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
