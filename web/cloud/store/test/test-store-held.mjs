// ci: web-sync.13 order=63 runner=bun
// A volume that is held (web/cloud/store/held.ts), through the store's handler on the disk backend: from then on no access that
// writes or deletes is given out, none from before does either, for the admin's cleaning up neither; reading goes on.  Each
// step can be sent again; one cut off between the object and the epoch is finished by the next; what can't be read is held.
//   bun web/cloud/store/test/test-store-held.mjs
import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handle } from "../handler.ts";
import { DiskBackend } from "../backend-disk.ts";
import { MemLedgers } from "../ledger.ts";
import { sha, signRequest } from "./store-sign.mjs";

let failures = 0, count = 0;
const ok = (c, m, d) => { count++; if (!c) failures++; console.log((c ? "ok   " : "FAIL ") + m + (!c && d !== undefined ? "  " + JSON.stringify(d).slice(0, 500) : "")); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const T = mkdtempSync(join(tmpdir(), "sbstore-held-")), B = "http://store.test", ADMIN = randomBytes(32);
let clock = Date.UTC(2026, 11, 31, 12);

/** A store, and what the rows do with it.  `fail(op, key)`: throws where a row wants the bucket to fail, "none" for nothing there */
function store(o = {}) {
  const disk = new DiskBackend(join(T, "d" + Math.random().toString(36).slice(2))), mem = new MemLedgers(() => clock), t = { fail: null, fence: null };
  const backend = new Proxy(disk, { get: (x, k) => (["get", "put", "delete", "head"].includes(k) ? async (b, key, ...r) => ((await t.fail?.(k, key)) === "none" ? null : x[k](b, key, ...r)) : typeof x[k] === "function" ? x[k].bind(x) : x[k]) });
  const ledger = (b, v) => { const l = mem.for(b, v); return new Proxy(l, { get: (x, k) => (k === "fence" ? async () => { await t.fence?.(); return x.fence(); } : typeof x[k] === "function" ? x[k].bind(x) : x[k]) }); };
  const env = { STORE_KEY: Buffer.alloc(32, 7).toString("base64url"), ADMIN_KEY: ADMIN.toString("base64url"), backend, ledger, pruneGraceMs: 0, now: () => clock, ...o };
  const admin = async (path, body, msg) => { const text = JSON.stringify(body), at = String(Math.floor(clock / 1000)), r = await handle(new Request(B + path, { method: "POST", body: text, headers: { "x-sb-time": at, authorization: "SBAdmin " + createHmac("sha256", ADMIN).update(msg(at, text)).digest("base64url") } }), env); return { status: r.status, json: await r.json().catch(() => null) }; };
  t.held = (body) => admin("/v1/held", body, (at, text) => `sb-admin-held\n${at}\n${sha(text)}`);
  t.make = async () => (await admin("/v1/volumes", {}, (at, text) => `sb-admin-volume\n${at}\n${sha(text)}`)).json.volume;
  t.mint = (volume, mode) => admin("/v1/tokens", { volume, mode, host: "h", role: "host" }, (at, text) => `sb-admin\n${at}\n${text}`);
  t.s3 = async (cred, method, path, q = {}) => { const [url, init] = signRequest(cred, method, `${B}/s3/sb/${path}`, { at: clock, ...q }), r = await handle(new Request(url, init), env); return { status: r.status, text: await r.text(), etag: (r.headers.get("etag") ?? "").replaceAll('"', "") }; };
  t.disk = disk; t.mem = mem; t.env = env;
  return t;
}
const id = () => randomBytes(16).toString("hex"), of = { host: "abcdefghijklmnopqrstuvwxyz", folder: "0f".repeat(16), account: "a".repeat(64), created: 1767000000, signs: true };
const HEAD1 = JSON.stringify({ generation: 7, snapshot: "c".repeat(64) }), HEAD2 = JSON.stringify({ generation: 8, snapshot: "d".repeat(64) });
/** A volume with a pack and a HEAD, and access of each kind given out before */
async function folder(t) {
  const v = await t.make(), p = `vols/${v}/`, rw = (await t.mint(v, "rw")).json, ro = (await t.mint(v, "ro")).json, pr = (await t.mint(v, "prune")).json, cl = (await t.mint(v, "cleanup")).json;
  await t.s3(rw, "PUT", p + "repo/data/ab/" + "ab".repeat(32), { body: "pack", headers: { "if-none-match": "*" } });
  const head = (await t.s3(rw, "PUT", p + "HEAD", { body: HEAD1, headers: { "if-none-match": "*" } })).etag;
  return { v, p, rw, ro, pr, cl, head, pack: p + "repo/data/ab/" + "ab".repeat(32) };
}
const written = async (t, v) => { const g = await t.disk.get("sb", `_sb/held/${v}`); return g && JSON.parse(await new Response(g.body).text()); };
const all = async (t, f) => ({
  rw: (await t.mint(f.v, "rw")).status, prune: (await t.mint(f.v, "prune")).status, cleanup: (await t.mint(f.v, "cleanup")).status, ro: (await t.mint(f.v, "ro")).status,
});
const SHUT = { rw: 409, prune: 409, cleanup: 409, ro: 200 }, OPEN = { rw: 200, prune: 200, cleanup: 200, ro: 200 };

try {
  {
    const t = store(), f = await folder(t), h = id();
    ok(same(await t.held({ volume: f.v, do: "look" }), { status: 200, json: { volume: f.v, bucket: "sb", held: null } }), "a volume that isn't held says so");
    let r = await t.held({ volume: f.v, do: "hold", hold: h, head: "0".repeat(32), of });
    ok(r.status === 409 && r.json.error === "Head" && (await written(t, f.v)) === null, "another HEAD than the one there: nothing is held", r);
    r = await t.held({ volume: f.v, do: "hold", hold: h, head: f.head, of });
    const m = await written(t, f.v);
    ok(r.status === 200 && same(r.json.held, m) && same(m, { v: 1, volume: f.v, ...of, hold: h, state: "begun", n: 1, at: clock, since: clock, head: f.head, sum: sha(HEAD1), generation: 7 }), "held: written in the volume's bucket with its HEAD, and nothing but what a row can be made from", m);
    ok(same((await t.held({ do: "list" })).json, { bucket: "sb", volumes: [f.v] }), "it's in the list of those something is written of");
    ok(same(await all(t, f), SHUT), "no access that writes, prunes or cleans up is given out; to read it is", await all(t, f));
    const was = [await t.s3(f.rw, "PUT", f.p + "HEAD", { body: HEAD2, headers: { "if-match": `"${f.head}"` } }), await t.s3(f.rw, "PUT", f.p + "repo/index/" + "cd".repeat(32), { body: "x", headers: { "if-none-match": "*" } }), await t.s3(f.pr, "DELETE", f.pack), await t.s3(f.cl, "DELETE", f.pack), await t.s3(f.cl, "POST", "?delete=", { body: `<Delete><Object><Key>${f.pack}</Key></Object></Delete>` })];
    ok(was.every((x) => x.status === 403), "and what was given out before writes and deletes nothing", was.map((x) => x.status));
    const ro = (await t.mint(f.v, "ro")).json;
    ok((await t.s3(ro, "GET", f.p + "HEAD")).text === HEAD1 && (await t.s3(ro, "GET", f.pack)).text === "pack", "its files are there and can be read");
    ok((await t.s3(ro, "GET", `_sb/held/${f.v}`)).status === 403, "what is written of it can't be reached by a token");
    clock += 5000;
    ok(same((await t.held({ volume: f.v, do: "hold", hold: h, head: f.head, of })).json.held, m), "sent again: the same answer, nothing written anew");
    r = await t.held({ volume: f.v, do: "hold", hold: id(), head: f.head, of });
    ok(r.status === 409 && r.json.error === "Held" && r.json.held.hold === h, "another hold while it's held is refused and told which one is there", r);
    r = await t.held({ volume: f.v, do: "final", hold: id() });
    ok(r.status === 409 && (await written(t, f.v)).state === "begun", "…and can't make this one final");
    r = await t.held({ volume: f.v, do: "final", hold: h });
    ok(r.status === 200 && r.json.held.state === "final" && r.json.held.n === 2 && r.json.held.at === m.at && r.json.held.since === clock, "final: the count rises, when it began stays", r);
    ok(same((await t.held({ volume: f.v, do: "final", hold: h })).json.held, r.json.held) && same((await t.held({ volume: f.v, do: "hold", hold: h, head: f.head, of })).json.held, r.json.held), "sent again, and a hold that comes late: the same answer");
    ok(same(await all(t, f), SHUT), "final: nothing that writes or deletes is given out");
    r = await t.held({ volume: f.v, do: "take", hold: h, from: "begun" });
    ok(r.status === 409 && r.json.error === "State" && (await written(t, f.v)).state === "final", "taking back one that is only begun doesn't take back a final one", r);
    ok((await t.held({ volume: f.v, do: "drop" })).status === 409 && (await written(t, f.v)).state === "final", "what is written doesn't go while it's held");
    r = await t.held({ volume: f.v, do: "take", hold: h, from: "final" });
    ok(r.status === 200 && r.json.held.state === "ended" && r.json.held.n === 3 && same(await all(t, f), OPEN), "ended: access is given out again", r);
    ok((await t.held({ volume: f.v, do: "take", hold: h, from: "final" })).json.held.n === 3, "sent again: the same");
    r = await t.held({ volume: f.v, do: "hold", hold: h, head: f.head, of });
    ok(r.status === 409 && r.json.error === "Ended" && (await written(t, f.v)).state === "ended", "a hold that ended isn't begun again by a request that comes late", r);
    r = await t.held({ volume: f.v, do: "hold", hold: id(), head: f.head, of });
    ok(r.status === 200 && r.json.held.n === 4, "a new hold counts on", r);
    await t.held({ volume: f.v, do: "take", hold: r.json.held.hold, from: "begun" });
    ok((await t.held({ volume: f.v, do: "drop" })).status === 200 && (await written(t, f.v)) === null && (await t.held({ volume: f.v, do: "drop" })).status === 200, "dropped once it has ended; sent again: the same");
  }
  {
    // (the object is written and the epoch isn't begun: cut off there)
    const t = store(), f = await folder(t), h = id();
    t.fence = () => { throw new Error("cut off"); };
    const r = await t.held({ volume: f.v, do: "hold", hold: h, head: f.head, of }), old = { rw: (await t.s3(f.rw, "PUT", f.p + "HEAD", { body: HEAD2, headers: { "if-match": `"${f.head}"` } })).status, del: (await t.s3(f.pr, "DELETE", f.pack)).status, many: (await t.s3(f.cl, "POST", "?delete=", { body: `<Delete><Object><Key>${f.pack}</Key></Object></Delete>` })).status };
    ok(r.status === 500 && same(await all(t, f), SHUT) && same(old, { rw: 403, del: 403, many: 403 }), "cut off before the epoch: held already, and access from before replaces and deletes nothing", { r, old });
    t.fence = null;
    const a = await t.held({ volume: f.v, do: "hold", hold: h, head: f.head, of });
    ok(a.status === 200 && (await t.mem.for("sb", f.v).epoch()) === 1 && (await t.s3(f.rw, "PUT", f.p + "repo/index/" + "cd".repeat(32), { body: "x", headers: { "if-none-match": "*" } })).status === 403, "sent again: the epoch is begun too");
  }
  {
    // (cut off in the same place, and "final" comes next, without the hold sent again)
    const t = store(), f = await folder(t), h = id();
    t.fence = () => { throw new Error("cut off"); };
    const r = await t.held({ volume: f.v, do: "hold", hold: h, head: f.head, of });
    t.fence = null;
    const a = await t.held({ volume: f.v, do: "final", hold: h });
    let led; try { led = await t.mem.for("sb", f.v).reserve({ key: f.p + "HEAD", bytes: HEAD2.length, epoch: 0, limits: { bytes: 1e9, objects: 1e6 } }); } catch (e) { led = String(e); }
    ok(r.status === 500 && a.status === 200 && a.json.held.state === "final" && (await t.mem.for("sb", f.v).epoch()) === 1 && !led?.id, "cut off before the epoch, then final: it begins the epoch itself, and a write of HEAD from before isn't let in", { a, led });
  }
  {
    // (access asked for before, whose answer comes after: the epoch was read, then the object looked for)
    const t = store(), f = await folder(t), h = id();
    let go, here;
    const at = new Promise((r) => { go = r; }), seen = new Promise((r) => { here = r; });
    // (looked for, not there; and the answer takes a while)
    t.fail = async (op, key) => { if (op !== "get" || key !== `_sb/held/${f.v}`) return; t.fail = null; here(); await at; return "none"; };
    const late = t.mint(f.v, "cleanup"); await seen;
    const r = await t.held({ volume: f.v, do: "hold", hold: h, head: f.head, of }); go();
    const c = await late;
    await t.disk.delete("sb", `_sb/held/${f.v}`);
    ok(r.status === 200 && c.status === 200 && (await t.s3(c.json, "DELETE", f.pack)).status === 403, "access that was being given out as the hold began is of the epoch before: it deletes nothing, by the ledger alone", { r: r.status, c: c.status });
  }
  {
    const t = store(), f = await folder(t), h = id();
    await t.held({ volume: f.v, do: "hold", hold: h, head: f.head, of });
    t.fail = (op, key) => { if (key.startsWith("_sb/held/")) throw new Error("away"); };
    ok((await t.mint(f.v, "rw")).status === 500 && (await t.mint(f.v, "cleanup")).status === 500 && (await t.mint(f.v, "ro")).status === 200, "it can't be looked at: no access that writes or deletes is given out");
    t.fail = null;
    for (const [what, b] of [["cut short", '{"v":1'], ["empty", ""], ["another volume's", JSON.stringify({ ...(await written(t, f.v)), volume: "v_other", state: "ended" })], ["of a kind to come", JSON.stringify({ ...(await written(t, f.v)), v: 2, state: "ended" })], ["too large", " ".repeat(5000)]]) {
      const keep = JSON.stringify(await written(t, f.v)), raw = Buffer.from(b); await t.disk.delete("sb", `_sb/held/${f.v}`); await t.disk.put("sb", `_sb/held/${f.v}`, raw, { size: raw.length });
      const r = [await t.held({ volume: f.v, do: "take", hold: h, from: "begun" }), await t.held({ volume: f.v, do: "drop" }), await t.held({ volume: f.v, do: "look" })];
      ok(same(await all(t, f), SHUT) && r.every((x) => x.status === 409 && x.json.error === "Unclear"), `what is written is ${what}: it stays held, and nothing ends it`, r);
      const back = Buffer.from(keep); await t.disk.delete("sb", `_sb/held/${f.v}`); await t.disk.put("sb", `_sb/held/${f.v}`, back, { size: back.length });
    }
    // (a ledger that began anew: it knows no epoch, so access from before is as good as new to it)
    const fresh = new MemLedgers(() => clock); t.env.ledger = (b, v) => fresh.for(b, v); const u = { ...t.env }, del = await (async () => { const [url, init] = signRequest(f.cl, "DELETE", `${B}/s3/sb/${f.pack}`, { at: clock }); return handle(new Request(url, init), u); })();
    ok(del.status === 403 && (await t.disk.head("sb", f.pack)) !== null, "a ledger that began anew: access from before deletes nothing all the same", del.status);
  }
  {
    // (a write of a HEAD that was let in before, and lands after)
    const t = store(), f = await folder(t), h = id(), led = t.mem.for("sb", f.v), res = await led.reserve({ key: f.p + "HEAD", bytes: HEAD2.length, epoch: 0, limits: { bytes: 1e9, objects: 1e6 } });
    await t.held({ volume: f.v, do: "hold", hold: h, head: f.head, of });
    let r = await t.held({ volume: f.v, do: "final", hold: h });
    ok(r.status === 409 && r.json.error === "Unsettled" && r.json.held.state === "begun", "a write let in before is still on its way: not final yet", r);
    const raw = Buffer.from(HEAD2), put = await t.disk.put("sb", f.p + "HEAD", raw, { size: raw.length, ifMatch: f.head }); await led.commit({ id: res.id, etag: put.etag, size: put.size });
    r = await t.held({ volume: f.v, do: "final", hold: h });
    ok(r.status === 409 && r.json.error === "Head" && r.json.held.state === "begun", "it landed and moved the HEAD: this hold is never final", r);
    ok((await t.held({ volume: f.v, do: "take", hold: h, from: "begun" })).status === 200 && (await t.held({ volume: f.v, do: "hold", hold: id(), head: put.etag, of })).status === 200, "taken back, and held anew with the HEAD there is");
  }
  {
    const t = store(), f = await folder(t), h = id(), r = [];
    const two = await Promise.all([t.held({ volume: f.v, do: "hold", hold: h, head: f.head, of }), t.held({ volume: f.v, do: "hold", hold: id(), head: f.head, of })]);
    ok(two.filter((x) => x.status === 200).length === 1 && two.filter((x) => x.status === 409).length === 1, "two holds at once: one is there, the other is refused", two);
    for (const b of [{ do: "end" }, { do: "hold", hold: h, head: f.head }, { do: "hold", hold: "x", head: f.head, of }, { do: "hold", hold: h, head: f.head, of: { ...of, account: "ann@example.org" } }, { do: "take", hold: h }, { do: "take", hold: h, from: "ended" }]) r.push((await t.held({ volume: f.v, ...b })).status);
    ok(r.every((x) => x === 400), "what isn't a request of this is a 400", r);
    const text = JSON.stringify({ volume: f.v, do: "look" }), no = await handle(new Request(B + "/v1/held", { method: "POST", body: text, headers: { "x-sb-time": String(Math.floor(clock / 1000)), authorization: "SBAdmin " + "A".repeat(43) } }), t.env);
    ok(no.status === 403, "only the admin");
  }
} finally { rmSync(T, { recursive: true, force: true }); }
console.log(failures ? `store-held: ${failures} of ${count} failed` : `store-held: all ${count} passed`);
process.exit(failures ? 1 : 0);
