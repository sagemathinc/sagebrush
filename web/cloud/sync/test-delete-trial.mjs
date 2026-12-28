// ci: web-sync.12 order=145 chrome
// The trial of deleting an account on DEV (delete-trial.mjs, dev-trial-session.mjs), rehearsed: the built page and the
// site's own code in Miniflare, with a stand-in for R2's S3 endpoint. Whole, with the workflow's own session commands; and
// again with a fault each that it must see: an object of A's that stays; one of B's that goes too (then nothing more is deleted).
//   node web/cloud/sync/test-delete-trial.mjs        ONLY=keep|other|none   LOG=1 prints the trial's own lines
import { execFile } from "node:child_process";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { device } from "../../workspace/cloud-devices.mjs";
import { checks } from "./my-files-rig.mjs";
import { startCloud } from "./test-harness.mjs";
import { forLog, run } from "./delete-trial.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), DIST = join(HERE, "../../dist"), { ok, done } = checks();
const TYPES = { html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", wasm: "application/wasm", svg: "image/svg+xml", png: "image/png" };
const R2 = { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) };
const dir = mkdtempSync(join(tmpdir(), "delete-trial-"));
/** dev-trial-session.mjs as the workflow runs it: {code, out} */
const session = (op, file, env) => new Promise((yes) => execFile(process.execPath, [join(HERE, "dev-trial-session.mjs"), op, file], { env: { PATH: process.env.PATH, ...env } }, (e, out, err) => yes({ code: e ? e.code : 0, out: out + err })));

async function rehearse(fault, set) {
  let bucket, kept = 0, bVid = null, took = 0;
  const s3 = async (req) => {
    const u = new URL(req.url);
    if (!u.hostname.endsWith("r2.cloudflarestorage.com") || req.method !== "POST" || u.search !== "?delete=") return new Response("no", { status: 599 });
    let names = [...(await req.text()).matchAll(/<Key>([^<]*)<\/Key>/g)].map((x) => x[1]);
    if (fault === "keep") names = names.filter((x) => !(x.includes("/data/") && !kept++));
    if (fault === "other" && bVid && !took++) names.push((await bucket.list({ prefix: `v/${bVid}/data/` })).objects[0].key);
    await bucket.delete(names);
    return new Response("<DeleteResult></DeleteResult>");
  };
  const h = await startCloud({ accounts: ["c1c1c1c1-0001-4c1c-8c1c-c1c1c1c1c999"], cloud: true, storage_bytes: 1 << 30, outbound: s3, bindings: { SYNC_E2E: "1", AUTH_PROVIDER: "workos", SYNC_ADMIT: "all", CLOUD_DELETES: "1", ...R2 } });
  bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const db = await h.mf.getD1Database("SHARE_DB", "sync"), plan = (await db.prepare("SELECT plan FROM test_plans").first()).plan, w = new URL(h.url);
  // (the site as DEV serves it: the built pages and the Worker behind one address)
  const site = createServer(async (req, res) => {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname), f = join(DIST, p.endsWith("/") ? p + "index.html" : p);
    if (req.method === "GET" && f.startsWith(DIST + "/") && existsSync(f) && statSync(f).isFile()) return res.writeHead(200, { "content-type": TYPES[f.split(".").pop()] ?? "application/octet-stream" }).end(readFileSync(f));
    const up = () => { const u = request({ host: w.hostname, port: w.port, method: req.method, path: req.url, headers: { ...req.headers, host: w.host, ...(req.headers.origin ? { origin: w.origin } : {}) } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); u.on("error", () => res.destroy()); res.on("close", () => { if (!res.writableFinished) u.destroy(); }); return u; };
    if (p !== "/auth/dev") return req.pipe(up());
    const b = [];
    for await (const x of req) b.push(x);
    await db.prepare("INSERT OR IGNORE INTO test_plans (account_id, plan) VALUES (?1, ?2)").bind(JSON.parse(Buffer.concat(b)).account_id, plan).run();
    up().end(Buffer.concat(b));
  });
  site.on("upgrade", (req, s, head) => { const up = connect(Number(w.port), w.hostname, () => { up.write([`${req.method} ${req.url} HTTP/1.1`, ...Object.entries({ ...req.headers, host: w.host, origin: w.origin }).map(([k, v]) => `${k}: ${v}`), "", ""].join("\r\n")); up.write(head); up.pipe(s); s.pipe(up); }); for (const x of [s, up]) { x.on("error", () => { s.destroy(); up.destroy(); }); x.on("close", () => { s.destroy(); up.destroy(); }); } });
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  const store = async (url, init) => {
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
    ids.push(...Object.values(s.ids), ...Object.values(s.sessions).map((c) => c.split("=")[1]));
    const r = await run({ site: s.site, page: "/agents/", ids: s.ids, sessions: s.sessions, device, store, large: 9 << 20, wait: { gone: fault === "keep" ? 8000 : 60_000, every: 500, back: 45_000 },
      say: (l) => { lines.push(l); if (process.env.LOG) console.log("    " + l); },
      closed: async (name) => {
        s.closed.push(name); writeFileSync(file, JSON.stringify(s), { mode: 0o600 });
        if (fault === "other" && name === "A") { const l = (await bucket.list({ prefix: "v/" })).objects, hash = (x) => x.key.split("/")[1]; bVid = [...new Set(l.map(hash))].find((v) => s.bVids?.includes(v)) ?? null; }
      },
      folder: (name, vid) => { if (name === "B") (s.bVids ??= []).push(vid); } });
    const refused = await session("refused", file, env), close = await session("close", file, {});
    const live = await Promise.all(Object.values(s.sessions).map((cookie) => fetch(s.site + "/api/share/me", { headers: { cookie } }).then(async (x) => (await x.body?.cancel(), x.status))));
    if (fault === "none") {
      ok(!r.bad.length && r.count > 15, "the whole trial is as expected", { ...r, last: lines.slice(-6) });
      ok(s.closed.join() === "A,C" && refused.code === 0 && refused.out.split("403").length === 3, "A and C were closed, and can't sign in again", refused);
    } else if (fault === "keep") ok(r.bad.some((x) => /stored objects of A/.test(x)), "one object of A's that stays is seen", r);
    else ok(took > 0 && r.bad.some((x) => /^B is the same/.test(x)) && s.closed.join() === "A", "one object of B's that goes too is seen, and nothing more is deleted", { ...r, took, closed: s.closed });
    ok(close.code === 0 && !existsSync(file) && live.every((x) => x === 401), `${fault}: every session has ended, and the file is gone`, { close, live });
    const all = lines.join("\n") + open.out + refused.out + close.out, l = (await bucket.list()).objects.flatMap((x) => x.key.split("/")).filter((x) => x.length > 11);
    ok(![...ids, ...l].some((x) => all.includes(x)) && !/https?:|[0-9a-f]{12}|[a-z2-7]{26}/.test(all), `${fault}: nothing printed is an id, a name, a link or a cookie`, all.split("\n").filter((x) => /https?:|[0-9a-f]{12}|[a-z2-7]{26}/.test(x)).slice(0, 4));
  } finally { site.close(); site.closeAllConnections(); await h.stop(); }
}

ok(forLog(`v 0f8f907d-dcb3-42c2-bee3-540c8eaa0304 https://x.y/z?q=1 a@b.cc ${"a2".repeat(13)} ${"0b".repeat(32)} __Host-sb_session=q; Welcome.ipynb 12:31:07 41943040`) === "v [id] [link] [address] [id] [id] [cookie] Welcome.ipynb 12:31:07 41943040", "what is taken out of a line", forLog("x"));
{
  const bad = await session("open", join(dir, "x"), { DEV_AUTH_TOKEN: "t", SMOKE_SITE: "https://example.com", TRIAL: "1" }), which = await session("open", join(dir, "x"), { DEV_AUTH_TOKEN: "t", SMOKE_SITE: "http://127.0.0.1:9", TRIAL: "3" }), none = await session("close", join(dir, "x"), {});
  ok(bad.code === 2 && which.code === 2 && none.code === 0 && !existsSync(join(dir, "x")), "another site, or accounts that aren't the trial's: refused; nothing to end is no failure", [bad, which, none]);
}
// (whole first, by itself; then the two faults at once)
for (const l of [[["none", 1]], [["keep", 2], ["other", 1]]]) await Promise.all(l.filter(([f]) => !process.env.ONLY || f === process.env.ONLY).map(([f, n]) => rehearse(f, n)));
rmSync(dir, { recursive: true, force: true });
done();
