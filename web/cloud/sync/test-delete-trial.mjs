// ci: web-sync.12 order=145 chrome
// The trial of deleting an account on DEV (delete-trial.mjs, dev-trial-session.mjs), rehearsed: the built page and the
// site's own code in Miniflare, with a stand-in for R2's S3 endpoint. Whole, with the workflow's own session commands; and
// again with a fault each that it must see: an object of A's that stays, and C's share; one of B's that goes too, or a folder of
// B's set back a version while A's browser returns, or some of C's, a data object, a snapshot or its HEAD, that goes with A's
// (then nothing more is deleted); a list that isn't given (then nothing is).
//   node web/cloud/sync/test-delete-trial.mjs        ONLY=keep|other|data|snapshots|HEAD|back|keys|none   LOG=1 prints the trial's own lines
import { execFile } from "node:child_process";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checks } from "./my-files-rig.mjs";
import { buildEntry, startCloud } from "./test-harness.mjs";
import { forLog, run } from "./delete-trial.mjs";
import { device } from "./trial-browser.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), DIST = join(HERE, "../../dist"), { ok, done } = checks();
const TYPES = { html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", wasm: "application/wasm", svg: "image/svg+xml", png: "image/png" };
const R2 = { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) };
const { sharedFiles } = await import("data:text/javascript;base64," + Buffer.from(buildEntry("../files/src/shared.ts")).toString("base64"));
const dir = mkdtempSync(join(tmpdir(), "delete-trial-"));
/** dev-trial-session.mjs as the workflow runs it: {code, out} */
const session = (op, file, env) => new Promise((yes) => execFile(process.execPath, [join(HERE, "dev-trial-session.mjs"), op, ...(file ? [file] : [])], { env: { PATH: process.env.PATH, ...env } }, (e, out, err) => yes({ code: e ? e.code : 0, out: out + err })));

const OF_C = ["data", "snapshots", "HEAD"];
async function rehearse(fault, set) {
  let bucket, kept = 0, bVid = null, cVid = null, cookieC = null, took = 0, busy = 0, share = null, inA = null, ended = [], last = ""; const seen = new Set(), closed = [], bVids = [];
  const s3 = async (req) => {
    const u = new URL(req.url);
    if (!u.hostname.endsWith("r2.cloudflarestorage.com") || req.method !== "POST" || u.search !== "?delete=") return new Response("no", { status: 599 });
    let names = [...(await req.text()).matchAll(/<Key>([^<]*)<\/Key>/g)].map((x) => x[1]);
    if (fault === "keep") names = names.filter((x) => !(x.includes("/data/") && !kept++));
    if (fault === "other" && bVid && !took++) names.push((await bucket.list({ prefix: `v/${bVid}/data/` })).objects[0].key);
    if (OF_C.includes(fault) && closed.length && !took++) names.push((await bucket.list({ prefix: `v/${cVid}/${fault}` })).objects[0].key);
    await bucket.delete(names);
    return new Response("<DeleteResult></DeleteResult>");
  };
  // (where shared files are served from: an origin of its own, as on DEV)
  let filesEnv;
  const shared = createServer(async (req, res) => { const r = await sharedFiles(new Request(`http://files.test${req.url}`, { method: req.method }), filesEnv); res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer())); });
  await new Promise((r) => shared.listen(0, "127.0.0.1", r));
  const h = await startCloud({ accounts: ["c1c1c1c1-0001-4c1c-8c1c-c1c1c1c1c999"], cloud: true, storage_bytes: 1 << 30, outbound: s3, bindings: { SYNC_E2E: "1", AUTH_PROVIDER: "workos", SYNC_ADMIT: "all", CLOUD_DELETES: "1", FILES_ORIGIN: `http://127.0.0.1:${shared.address().port}`, ...R2 } });
  bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const db = await h.mf.getD1Database("SHARE_DB", "sync"), plan = (await db.prepare("SELECT plan FROM test_plans").first()).plan, w = new URL(h.url);
  filesEnv = { SHARE_DB: db, SHARE_BUCKET: await h.mf.getR2Bucket("SHARE_BUCKET", "sync") };
  // (the site as DEV serves it: the built pages and the Worker behind one address)
  const site = createServer(async (req, res) => {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname), f = join(DIST, p.endsWith("/") ? p + "index.html" : p);
    if (req.method === "GET" && f.startsWith(DIST + "/") && existsSync(f) && statSync(f).isFile()) return res.writeHead(200, { "content-type": TYPES[f.split(".").pop()] ?? "application/octet-stream" }).end(readFileSync(f));
    const up = () => { const u = request({ host: w.hostname, port: w.port, method: req.method, path: req.url, headers: { ...req.headers, host: w.host, ...(req.headers.origin ? { origin: w.origin } : {}) } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); u.on("error", () => res.destroy()); res.on("close", () => { if (!res.writableFinished) u.destroy(); }); return u; };
    // (the trial's own requests only, not the page's. The keys' list busy once, or always; C's share still served once it is closed)
    const own = !/Mozilla/.test(req.headers["user-agent"] ?? "");
    if (own && /\/volumes\/[^/]+\/keys$/.test(p) && (fault === "keys" || !busy++)) return req.resume(), res.writeHead(503, { "content-type": "application/json" }).end('{"error":{"code":"unavailable"}}');
    // (B's right to its drive lapses, for its page too: as the trial asks for a list after A closed, and for links after C did)
    const right = req.headers.authorization, look = !own || !right || !closed.length ? "" : /\/head$/.test(p) ? "A" : closed.includes("C") && /\/read-urls$/.test(p) ? "C" : "";
    if (fault === "none" && look && !ended.some((x) => x.look === look)) ended.push({ look, right });
    if (right && ended.some((x) => x.right === right)) return req.resume(), res.writeHead(401, { "content-type": "application/json" }).end('{"error":{"code":"unauthorized"}}');
    if (own && cookieC && (req.headers.cookie ?? "").includes(cookieC)) cVid = /\/volumes\/([a-z2-7]{26})\/head$/.exec(p)?.[1] ?? cVid;
    const id = own && /^\/api\/share\/c\/([a-z2-7]{12})$/.exec(p)?.[1];
    if (id && !closed.includes("C")) last = seen.has(id) ? last : id, seen.add(id);
    if (fault === "keep" && /^\/api\/share\/c\/[a-z2-7]{12}$/.test(p) && share?.path === p && closed.includes("C")) return res.writeHead(200, { "content-type": "application/json" }).end(share.text);
    if (p !== "/auth/dev") return req.pipe(up());
    const b = [];
    for await (const x of req) b.push(x);
    await db.prepare("INSERT OR IGNORE INTO test_plans (account_id, plan) VALUES (?1, ?2)").bind(JSON.parse(Buffer.concat(b)).account_id, plan).run();
    up().end(Buffer.concat(b));
  });
  site.on("upgrade", (req, s, head) => { const up = connect(Number(w.port), w.hostname, () => { up.write([`${req.method} ${req.url} HTTP/1.1`, ...Object.entries({ ...req.headers, host: w.host, origin: w.origin }).map(([k, v]) => `${k}: ${v}`), "", ""].join("\r\n")); up.write(head); up.pipe(s); s.pipe(up); }); for (const x of [s, up]) { x.on("error", () => { s.destroy(); up.destroy(); }); x.on("close", () => { s.destroy(); up.destroy(); }); } });
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  // (a link lapses: those from before A closed say so once C has)
  const old = new Set();
  const store = async (url, init) => {
    if (!closed.length) old.add(url);
    else if (closed.includes("C") && old.has(url)) return new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 });
    const key = decodeURIComponent(new URL(url).pathname.split("/").slice(2).join("/")), o = await bucket.get(key);
    if (!o) return new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 });
    const b = Buffer.from(await o.arrayBuffer());
    return init.headers.range ? new Response(b.subarray(0, 1), { status: 206, headers: { "content-range": `bytes 0-0/${b.length}` } }) : new Response(b);
  };
  const file = join(dir, "sessions" + set + fault), env = { DEV_AUTH_TOKEN: "dev-token", SMOKE_SITE: `http://127.0.0.1:${site.address().port}` }, lines = [], ids = [];
  try {
    const open = await session("open", file, { ...env, TRIAL: String(set) });
    ok(open.code === 0 && (statSync(file).mode & 0o77) === 0, `${fault}: signed in by the workflow's command, and only its owner reads what it leaves`, open);
    const s = JSON.parse(readFileSync(file, "utf8"));
    cookieC = s.sessions.C;
    ids.push(...Object.values(s.ids), ...Object.values(s.sessions).map((c) => c.split("=")[1]));
    const r = await run({ site: s.site, page: "/agents/", ids: s.ids, sessions: s.sessions, device, store, large: 9 << 20, wait: { gone: fault === "keep" ? 8000 : 60_000, every: 500, back: 45_000 },
      say: (l) => {
        lines.push(l);
        // (the HEAD of B's second folder as if its last version had never been, once A's browser is back)
        if (fault === "back" && /A's offline browser came back/.test(l)) inA = (async () => { const k = `v/${bVids[0]}/HEAD`, was = JSON.parse(await (await bucket.get(k)).text()); await bucket.put(k, JSON.stringify({ ...was, generation: was.generation - 1 })); })();
        if (process.env.LOG) console.log("    " + l); },
      closed: async (name) => {
        closed.push(name);
        if (fault === "other" && name === "A") bVid = bVids[0];
        // (C's is the last one the trial looked at for the first time)
        if (fault === "keep" && name === "C") share = { path: `/api/share/c/${last}`, text: await (await fetch(`${s.site}/api/share/c/${last}`)).text() };
      },
      later: async ({ sa, sc }) => {
        const vids = [...new Set([...Object.keys(sa), ...Object.keys(sc)].map((k) => k.split("/")[0]))], l = (await Promise.all(vids.map((v) => bucket.list({ prefix: `v/${v}/` })))).flatMap((x) => x.objects.map((o) => o.key));
        ok(vids.length === 3 && l.length === (fault === "keep" ? 2 : 0), `${fault}: in the bucket itself ${fault === "keep" ? "that object and its folder's HEAD are" : "nothing is"} left of A's and C's folders`, l);
      },
      folder: (name, vid) => { if (name === "B") bVids.push(vid); } });
    await inA;
    const refused = await session("refused", undefined, { ...env, TRIAL: String(set), CLOSED: closed.join("") }), close = await session("close", file, {});
    const live = await Promise.all(Object.values(s.sessions).map((cookie) => fetch(s.site + "/api/share/me", { headers: { cookie } }).then(async (x) => (await x.body?.cancel(), x.status))));
    if (fault === "none") {
      ok(!r.bad.length && r.count > 15, "the whole trial is as expected", { ...r, last: lines.slice(-6) });
      ok(ended.length === 2, "…though B's right to its drive lapsed twice while it was looked at", ended.map((x) => x.look));
      ok(closed.join() === "A,C" && refused.code === 0 && refused.out.split("403").length === 3, "A and C were closed, and can't sign in again", refused);
    } else if (fault === "keep") ok(r.bad.some((x) => /stored objects of A/.test(x)) && r.bad.some((x) => /^C's share/.test(x)) && !r.bad.some((x) => /^A's share/.test(x)), "one object of A's that stays is seen, and a share of C's that does", r);
    else if (fault === "keys") ok(!closed.length && r.bad.some((x) => /^stopped: .*keys of a folder: 503/.test(x)), "a list that isn't given stops it before anything is deleted", { ...r, closed });
    else if (OF_C.includes(fault)) ok(took > 0 && r.bad.some((x) => (fault === "HEAD" ? /^stopped: C: head of a folder: 404/ : /^C is what it was/).test(x)) && !r.bad.some((x) => /^B/.test(x)) && closed.join() === "A", `C's ${fault} that goes as A closes is seen, and nothing more is deleted`, { ...r, took, closed });
    else ok((fault === "back" || took > 0) && r.bad.some((x) => (fault === "back" ? /^B is the same .*right before C/ : /^B is the same .*after A closed/).test(x)) && closed.join() === "A", fault === "back" ? "a folder of B's set back a version after the first look is seen, and nothing more is deleted" : "one object of B's that goes too is seen, and nothing more is deleted", { ...r, took, closed });
    ok(close.code === 0 && !existsSync(file) && live.every((x) => x === 401), `${fault}: every session has ended, and the file is gone`, { close, live });
    const all = lines.join("\n") + open.out + refused.out + close.out, l = (await bucket.list()).objects.flatMap((x) => x.key.split("/")).filter((x) => x.length > 11);
    ok(![...ids, ...l].some((x) => all.includes(x)) && !/https?:|[0-9a-f]{12}|[a-z2-7]{26}/.test(all), `${fault}: nothing printed is an id, a name, a link or a cookie`, all.split("\n").filter((x) => /https?:|[0-9a-f]{12}|[a-z2-7]{26}/.test(x)).slice(0, 4));
  } finally { for (const x of [site, shared]) { x.close(); x.closeAllConnections(); } await h.stop(); }
}

ok(forLog(`v 0f8f907d-dcb3-42c2-bee3-540c8eaa0304 https://x.y/z?q=1 a@b.cc ${"a2".repeat(13)} ${"0b".repeat(32)} __Host-sb_session=q; Welcome.ipynb 12:31:07 41943040`) === "v [id] [link] [address] [id] [id] [cookie] Welcome.ipynb 12:31:07 41943040", "what is taken out of a line", forLog("x"));
{
  const bad = await session("open", join(dir, "x"), { DEV_AUTH_TOKEN: "t", SMOKE_SITE: "https://example.com", TRIAL: "1" }), which = await session("open", join(dir, "x"), { DEV_AUTH_TOKEN: "t", SMOKE_SITE: "http://127.0.0.1:9", TRIAL: "3" }),
    asked = await Promise.all([{ CLOSED: "B" }, { CLOSED: "AC", SMOKE_SITE: "https://example.com" }, { CLOSED: "" }].map((e) => session("refused", undefined, { DEV_AUTH_TOKEN: "t", SMOKE_SITE: "http://127.0.0.1:9", TRIAL: "1", ...e }))), file = await session("refused", join(dir, "x"), { DEV_AUTH_TOKEN: "t", TRIAL: "1", CLOSED: "A" }), none = await session("close", join(dir, "x"), {});
  ok(bad.code === 2 && which.code === 2 && none.code === 0 && !existsSync(join(dir, "x")), "another site, or accounts that aren't the trial's: refused; nothing to end is no failure", [bad, which, none]);
  ok(asked.map((x) => x.code).join() === "1,2,0" && file.code === 2, "asked after another account than A and C, or at another site, or with a file: refused; none closed: nothing asked", [asked, file]);
}
// (whole first, by itself; then the faults, all at once)
for (const l of [[["none", 1]], [["keep", 2], ["other", 1], ["data", 2], ["snapshots", 2], ["HEAD", 1], ["back", 1], ["keys", 2]]]) await Promise.all(l.filter(([f]) => !process.env.ONLY || f === process.env.ONLY).map(([f, n]) => rehearse(f, n)));
rmSync(dir, { recursive: true, force: true });
done();
