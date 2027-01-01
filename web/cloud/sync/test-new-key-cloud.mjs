// ci: web-sync.8 order=251
// A volume whose key changes, against the sync server itself (Miniflare, real Durable Objects, a key chain made as devices make
// it): the browser's sync adapter (test-new-key-entry.ts) on the pinned Wasm core, saving through the page's own client. The
// next key is taken for each epoch, also one begun while a save goes up; from the time CLOUD_KEY_NEEDED_FROM says, a page that
// goes on with the older key is refused, and what was changed waits in it, whole, until a page that knows the new key saves it.
//
// With OLD=<this repository's tree at an earlier commit, with its node_modules, and test-new-key-entry.ts as it was then or
// one that exports the same> also that page with this server, and this page with that server.
//
//   node web/cloud/sync/test-new-key-cloud.mjs
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as here from "./test-harness.mjs";
import { b64u, chainOf, e2eIdOf } from "./test-chain.mjs";
import { random } from "../../workspace/fleet/core/bytes.mjs";
import { cloudTokenMessage } from "../../workspace/e2e/cloud-token.mjs";
import { SEALED_VOLUME_KEY, volumeKeyPutMessage } from "../../workspace/e2e/volume-key.mjs";

const load = async (harness, wasm) => {
  const m = await import("data:text/javascript," + encodeURIComponent(harness.buildEntry("test-new-key-entry.ts")));
  m.useCoreModule(readFileSync(wasm));
  return m;
};
const OLD = process.env.OLD && resolve(process.env.OLD), WASM = new URL("../../../wasm/sagebrush-cloud-core.wasm", import.meta.url);
const now = await load(here, WASM);
const oldHarness = OLD ? await import(pathToFileURL(join(OLD, "web/cloud/sync/test-harness.mjs")).href) : null;
const old = OLD ? await load(oldHarness, process.env.OLD_CORE ?? WASM) : null;
let checks = 0, bad = 0;
const ok = (c, what, more) => { checks++; if (!c) { bad++; console.log("FAIL", what, more === undefined ? "" : JSON.stringify(more)?.slice(0, 900)); } };
const J = JSON.stringify, same = (a, b) => J(a) === J(b), enc = new TextEncoder(), dec = new TextDecoder();
const sha256 = async (b) => createHash("sha256").update(b).digest("hex");
const HOUR = 3600_000, time = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
const R2 = { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) };

function folder(o) {
  const m = new Map(Object.entries(o).map(([p, t]) => [p, enc.encode(t)])), trash = [];
  // (each text a path ever had: none may be a part of one, or empty)
  const seen = [];
  const put = (p, b) => { seen.push([p, dec.decode(b)]); m.set(p, new Uint8Array(b)); };
  const still = async (p, expect) => { const was = m.get(p), sha = was ? await sha256(was) : null; return expect === undefined || (m.get(p) === was && sha === expect); };
  return {
    trash, seen,
    async list() { const out = new Map(); for (const [p, b] of m) out.set(p, await sha256(b)); return out; },
    async sha(p) { return m.has(p) ? sha256(m.get(p)) : null; },
    async read(p) { if (!m.has(p)) throw new Error("no " + p); return m.get(p); },
    async write(p, b, expect) { if (!(await still(p, expect))) return false; put(p, b); return true; },
    async remove(p, expect) { if (!(await still(p, expect))) return false; trash.push(p); m.delete(p); return true; },
    async rename(a, b, expect) { if (!(await still(a, expect))) return "changed"; if (m.has(b)) return "taken"; m.set(b, m.get(a)); m.delete(a); return "done"; },
    watch() { return () => {}; },
    set(o) { for (const [p, t] of Object.entries(o)) if (t === null) m.delete(p); else m.set(p, enc.encode(t)); },
    now() { return Object.fromEntries([...m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, b]) => [p, dec.decode(b)])); },
  };
}
const memStore = (from) => { const m = new Map(from?.all()); return { all: () => m, get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v) }; };

/** `f` with one server of `harness`'s tree; the accounts are apart, as each has its own chain. */
async function site(harness, n, f) {
  const names = Array.from({ length: n }, (_, i) => `c1c1c1c1-0021-4c1c-8c1c-c1c1c1c1d${String(i).padStart(3, "0")}`);
  const h = await harness.startCloud({ accounts: names, cloud: true, bindings: { SYNC_E2E: "1", ...R2 } });
  let clock = 1.7e12, used = 0;
  /** One account: its devices, its chain, and one volume with its keys. */
  const account = async () => {
    const id = names[used++], cookie = await h.signIn(id);
    const send = (url, init = {}) => {
      const { credentials: _, ...o } = init, body = o.body;
      return h.fetchAt(h.url, url.slice(h.url.length), { ...o, headers: { ...o.headers, cookie, origin: h.url, ...(body == null ? {} : { "content-length": String(typeof body === "string" ? Buffer.byteLength(body) : body.length) }) } });
    };
    const json = async (method, path, v) => { const r = await send(h.url + path, { method, ...(v === undefined ? {} : { body: J(v), headers: { "content-type": "application/json" } }) }); return { ...(await r.json().catch(() => ({}))), status: r.status }; };
    ok((await h.enable(cookie)).status === 200, "(sync on)");
    const { ctx, device, genesis, turn, state } = await chainOf(e2eIdOf(id), (v) => json("POST", "/api/sync/v1/e2e/chain", v), ok), lap = await device("laptop");
    await genesis(lap);
    const answers = [];
    const client = (m) => new m.CloudClient(h.url, {
      fetch: async (url, init) => { const r = await send(url, init); if (!r.ok) answers.push([r.status, (await r.clone().json().catch(() => ({}))).error?.code]); return r; },
      device: async () => ({ cloudProof: async (challenge) => ({ device: lap.id, sig: b64u(await lap.sign.sign(cloudTokenMessage({ ...ctx, challenge, signer: lap.id }))) }) }),
    });
    const first = await now.wasmCore.newVolume(), made = new Map([[1, first.key]]), print = async (k) => b64u(Buffer.from(await sha256(made.get(k)), "hex"));
    const { vid } = await client(now).createVolume({ sealed_meta: "m", config: Buffer.from(first.config).toString("base64"), key_commitment: "kc" });
    const put = async (number) => {
      const sealed = random(SEALED_VOLUME_KEY), row = { key_gen: number, recipient_kind: "account-epoch", recipient_id: String(state().epoch.n), alg: 1, commitment: await print(number), signer: lap.id };
      sealed[0] = 1;
      const sig = b64u(await lap.sign.sign(await volumeKeyPutMessage({ account: ctx.account, chainGeneration: state().generation, vid, keyGen: number, recipientKind: row.recipient_kind, recipientId: row.recipient_id, alg: 1, sealed, commitment: row.commitment, signer: lap.id })));
      const r = await json("PUT", `/api/sync/v1/e2e/volume-key/${vid}`, { ...row, sealed: b64u(sealed), sig });
      ok(r.status === 201, `(key ${number} stored)`, r);
    };
    await put(1);
    // (the objects of one server share their settings: each account begins without)
    { const ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync"); await ns.get(ns.idFromName("vol:" + vid)).testEnv?.({ CLOUD_KEY_NEEDED_FROM: undefined }); }
    const known = async (older) => { for (const k of older) if (k.print !== (await print(k.number))) throw new Error(`key ${k.number} isn't this volume's`); };
    const open = async (k) => now.wasmCore.openWithKey(await client(now).read(vid, "config"), made.get(k).slice(), { number: k, print: await print(k), known });
    const a = {
      vid, answers, turn: () => turn(lap),
      /** the epoch's own key, made by some browser */
      async make() { const k = state().epoch.n + 1; made.set(k, crypto.getRandomValues(new Uint8Array(64))); await put(k); },
      volume: async () => { const ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync"); return ns.get(ns.idFromName("vol:" + vid)); },
      /** from when on an older key is refused; undefined: never */
      async from(ms) { await (await a.volume()).testEnv({ CLOUD_KEY_NEEDED_FROM: ms === undefined ? undefined : time(ms) }); },
      head: () => client(now).head(vid),
      /** which key the files are under, as the page finds it (my-files-keys.ts), Cloud's HEAD saying `says` of its number */
      async inUse(says) {
        const c = client(now), head = c.head.bind(c);
        c.head = async (v) => ({ ...(await head(v)), ...(says === undefined ? {} : { key_gen: says }) });
        const VolumeKeys = class { async open(_, k) { return { mk: made.get(k).slice(), number: k, print: await print(k), current: true }; } known = (_, older) => known(older); };
        return new now.DriveKeys({ core: now.wasmCore, client: c }).inUse({ VolumeKeys }, null, vid).catch((e) => `${e}`);
      },
      /** this page; `turns`: it takes the keys of new epochs */
      async page(files, store, { turns = true, hooks } = {}) {
        const repo = now.following(await open(1), {
          turns, open, print, needed: async () => (turns ? state().epoch.n + 1 : null),
          key: async (k) => { if (!made.has(k)) throw new now.KeyWaits("sign_in"); return { number: k, print: await print(k), key: made.get(k).slice() }; },
        });
        return new now.VolumeSync(files, { vid, client: client(now), repo, device: lap.id, store, now: () => (clock += 1000), hooks });
      },
      /** the earlier page */
      async was(files, store) {
        const c = client(old);
        return new old.VolumeSync(files, { vid, client: c, repo: await old.wasmCore.openWithKey(await c.read(vid, "config"), made.get(1).slice()), device: lap.id, store, now: () => (clock += 1000) });
      },
    };
    return a;
  };
  try { await f(account); } finally { await h.stop(); }
}
const settle = async (...ps) => { let s; for (let i = 0; i < 3; i++) for (const p of ps) s = await p.sync(); return s; };
const long = "a new text, whole. ".repeat(4000), changes = { a: long, "d/b": null, mine: "mine" }, want = { a: long, "d/c": "c", mine: "mine" }, START = { a: "a", "d/b": "b", "d/c": "c" };
/** Nothing here was ever written with less than one of the texts it had. */
const whole = (...fs) => fs.every((f) => f.seen.every(([, t]) => t !== "") && !f.trash.includes("a"));

await site(here, 12, async (account) => {
  {
    const a = await account(), A = folder(START), B = folder({}), pa = await a.page(A, memStore()), pb = await a.page(B, memStore());
    const none = await a.inUse();
    await pa.sync(); await pb.sync();
    { const first = await a.inUse(); ok(typeof none === "string" && first.number === 1 && !first.before.length, "an empty volume says nothing of its key; the first save's snapshot does", [none, first]); }
    ok(same(B.now(), START) && !("key_gen" in (await a.head())), "two browsers under the first key", B.now());
    await a.turn();
    A.set(changes);
    const waits = await pa.sync();
    ok(waits.state === "error" && waits.waits && same(A.now(), want) && (await a.head()).generation === 1, "an epoch whose key nobody has made: the save waits", waits);
    await a.make();
    ok(typeof (await a.inUse(2)) === "string", "nor is a higher number believed, though that key is there");
    B.set({ theirs: "theirs" });
    const s = await settle(pa, pb), h = await a.head(), all = { ...want, theirs: "theirs" };
    ok(s.state === "idle" && h.key_gen === 2 && h.before && same(A.now(), all) && same(B.now(), all) && whole(A, B), "made: both save under it, and each has all", [s, h, A.now().theirs, Object.keys(B.now())]);
    await a.turn(); await a.turn(); await a.make();
    await a.from(Date.now() - HOUR);
    B.set({ theirs: long + "." });
    await settle(pb, pa);
    const C = folder({}), z = await (await a.page(C, memStore())).sync();
    ok((await a.head()).key_gen === 4 && z.state === "idle" && same(C.now(), { ...all, theirs: long + "." }) && same(A.now(), C.now()), "two epochs on, with the server asking for it: the fourth key, and a new browser reads what is under all three", [z, Object.keys(C.now())]);
    ok(!a.answers.length, "and the server refused nothing on the way", a.answers);
    const is = await a.inUse(), not = [await a.inUse(1), await a.inUse(2)];
    ok(is.number === 4 && is.before.map((k) => k.number).join() === "1,2" && not.every((x) => typeof x === "string"), "which key the files are under is taken from HEAD's snapshot, opened with it: a lower number that the server says is refused", [is, not]);
  }
  for (const at of ["before the commit", "in the commit"]) {
    // (a browser removed while a save goes up)
    const a = await account(), A = folder(START), vol = await a.volume();
    let go = null;
    const pa = await a.page(A, memStore(), { hooks: { beforeCommit: async () => { if (go === "before the commit") { go = null; await a.turn(); await a.make(); } } } });
    await pa.sync(); await a.from(Date.now() - HOUR);
    A.set(changes);
    let s;
    if (at === "before the commit") { go = at; s = await pa.sync(); }
    else {
      await vol.testHold({ name: "swap" });
      const running = pa.sync();
      await Promise.race([vol.testReached(), running.then((r) => { throw new Error("the commit wasn't held: " + J(r)); })]);
      await a.turn(); await a.make();
      await vol.testOpen({ name: "swap" });
      s = await running;
    }
    const h = await a.head(), C = folder({});
    await (await a.page(C, memStore())).sync();
    ok(s.state === "idle" && h.key_gen === 2 && h.generation === 2 && same(C.now(), want) && same(A.now(), want), `an epoch begun ${at}: saved once, under the new key, by that same sync`, [s, h]);
    ok(same(a.answers, at === "in the commit" ? [[403, "key_needed"]] : []), `an epoch begun ${at}: what the server refused`, a.answers);
  }
  const earlier = [["this page, its switch off", (a, f, s) => a.page(f, s, { turns: false })], ...(old ? [["the earlier page", (a, f, s) => a.was(f, s)]] : [])];
  for (const [who, page] of earlier) {
    {
      const a = await account(), A = folder(START), B = folder({}), pa = await page(a, A, memStore()), pb = await page(a, B, memStore());
      await pa.sync(); await a.turn();
      A.set(changes);
      const s = await settle(pa, pb);
      ok(s.state === "idle" && same(A.now(), want) && same(B.now(), want) && whole(A, B) && !("key_gen" in (await a.head())) && !a.answers.length, `${who}: the server's switch off: it saves as before, over a new epoch`, [s, a.answers]);
    }
    for (const turned of [false, true]) {
      const a = await account(), A = folder(START), sa = memStore(), N = folder({}), pa = await page(a, A, sa), pn = await a.page(N, memStore()), t = `${who}, asked for a newer key${turned ? " that the files have by then" : ""}`;
      await pa.sync(); await pn.sync();
      await a.turn(); await a.from(Date.now() - HOUR); await a.make();
      if (turned) { N.set({ theirs: "theirs" }); await pn.sync(); }
      a.answers.length = 0;
      A.set(changes);
      if (turned && page !== earlier[1]?.[1]) {
        // (it reads by the key that the files are under, and saves under that one; it only makes none)
        const s = await settle(pa, pn), h = await a.head(), all = { ...want, theirs: "theirs" };
        ok(s.state === "idle" && h.key_gen === 2 && same(A.now(), all) && same(N.now(), all) && !a.answers.length && whole(A, N), `${t}: it saves under that one`, [s, h, a.answers]);
        await a.turn(); await a.make();
        A.set({ mine: "mine again" });
        const kept = await pa.sync();
        ok(kept.state === "error" && (await a.head()).generation === h.generation && A.now().mine === "mine again", `${t}: and waits at the next, which it doesn't take by itself`, kept);
        const last = await settle(pn, pa);
        ok(last.state === "error" && A.now().mine === "mine again", `${t}: still, while nothing else is saved`, last);
        N.set({ more: "more" }); await pn.sync();
        const done = await settle(pa, pn);
        ok(done.state === "idle" && (await a.head()).key_gen === 3 && same(A.now(), { a: long, "d/c": "c", mine: "mine again", more: "more", theirs: "theirs" }) && same(A.now(), N.now()), `${t}: until another page saved under it`, [done, A.now().mine]);
        continue;
      }
      const h = await a.head(), s1 = await pa.sync(), r1 = a.answers.length, s2 = await pa.sync(), r2 = a.answers.length;
      ok(s1.state === "error" && s2.state === "error" && same(A.now(), want) && !A.trash.length && same(await a.head(), h), `${t}: the change waits, whole`, [s1, s2, Object.keys(A.now())]);
      ok(r1 <= 1 && r2 <= 2 && a.answers.every(([n, c]) => n === 403 && c === "key_needed"), `${t}: each sync asks once at most`, a.answers);
      ok(turned || /Reload this page/.test(s1.message), `${t}: it says what to do`, s1);
      const again = await (await page(a, A, memStore(sa))).sync();
      ok(again.state === "error" && same(A.now(), want) && !A.trash.length && same(await a.head(), h), `${t}: the same after a reload`, again);
      const p = await a.page(A, memStore(sa)), s = await settle(p, pn), all = { ...want, ...(turned ? { theirs: "theirs" } : {}) };
      ok(s.state === "idle" && (await a.head()).key_gen === 2 && same(A.now(), all) && same(N.now(), all) && !A.trash.length && whole(A, N), `${t}: this page then saves it all under the new key`, [s, Object.keys(A.now()), Object.keys(N.now())]);
    }
  }
});

// (this page, before the server knows of later keys: the page's switch stays off until it does)
if (OLD) await site(oldHarness, 2, async (account) => {
  const a = await account(), A = folder(START), B = folder({}), pa = await a.page(A, memStore(), { turns: false }), pb = await a.was(B, memStore());
  await pa.sync(); await pb.sync(); await a.turn();
  A.set(changes); await pa.sync(); await pb.sync();
  B.set({ "d/c": long + "." });
  const s = await settle(pb, pa), all = { ...want, "d/c": long + "." };
  ok(s.state === "idle" && same(A.now(), all) && same(B.now(), all) && whole(A, B) && !a.answers.length, "this page and the earlier one with the earlier server: each has the other's save whole", [s, a.answers]);
});
else console.log("(no OLD: without the earlier page and server)");
console.log(`${checks - bad} of ${checks} checks passed`);
process.exit(bad ? 1 : 0);
