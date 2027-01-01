// ci: web-sync.1 order=26
// A folder that is put away (server.ts, ../store/held.ts), on the whole site in Miniflare with the store's own Worker: a
// computer has more folders than one, each with a volume of its own; it holds a copy with its own key before the folder leaves
// its disk; held, nobody writes or deletes it, and the second copy's word comes before "final"; only the person's signed
// press ends that, after its days.  An account that may save no more has all that is here, and puts nothing more away.  Steps cut off, and a database set back to before the hold, are made good from the store.
//   node web/cloud/hostdrive/test-drive-held.mjs
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrations } from "../share/migrations.mjs";
import { siteBundle } from "../share/signer-harness.mjs";
import { b64u, chainOf, e2eIdOf, hashOf } from "../sync/test-chain.mjs";
import { buildEntry } from "../sync/test-harness.mjs";
import { cloudTokenMessage } from "../../workspace/e2e/cloud-token.mjs";
import { SEALED_VOLUME_KEY, volumeKeyPutMessage } from "../../workspace/e2e/volume-key.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { signRequest } from "../store/test/store-sign.mjs";

const here = dirname(fileURLToPath(import.meta.url)), require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const wire = await import("data:text/javascript," + encodeURIComponent(buildEntry("../../../host/src/relay/wire.ts")));
const A = "c1c1c1c1-0031-4c1c-8c1c-c1c1c1c1c131", me = wire.signer(randomBytes(32)), H = wire.idOf(me.pub), F = "0a".repeat(16), F2 = "0b".repeat(16);
let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) failures++; console.log(c ? "ok  " : "FAIL", what, c || detail === undefined ? "" : JSON.stringify(detail).slice(0, 1200)); };
const sha = (x) => createHash("sha256").update(x).digest("hex"), sec = () => Math.floor(Date.now() / 1000), id = () => randomBytes(16).toString("hex");
const watchdog = setTimeout(() => { console.log("FAIL the suite finished within 120 s"); process.exit(1); }, 120_000);

const port = await new Promise((res) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => res(port)); }); });
const base = `http://127.0.0.1:${port}`, key = () => randomBytes(32).toString("base64url"), ADMIN = key(), dir = mkdtempSync(join(tmpdir(), "drive-held-"));
// (the store, and a way to have it fail: FAIL, an object, says before which of its steps it is cut off, and before which its answer is lost; "one look": it answers one, and no other)
const FRONT = `export default { fetch: (r, env) => (new URL(r.url).pathname.startsWith("/store/") ? env.STORE : env[r.headers.get("x-site") ?? "SITE"]).fetch(r) };`;
const GATE = `let looks = 0; export default { async fetch(r, env) {
  const f = await env.FAIL.get("f"), step = r.method === "POST" && new URL(r.url).pathname.endsWith("/v1/held") ? (await r.clone().json()).do : "";
  if (f === "before " + step) return new Response("", { status: 503 });
  if (f !== "one look") looks = 0; else if (step === "look" && looks++) return new Response("", { status: 503 });
  const a = await env.STORE.fetch(r);
  // (its answer waits till FAIL is taken away)
  if (f === "wait " + step) { await env.FAIL.put("f", "waits"); while (await env.FAIL.get("f")) await new Promise((r) => setTimeout(r, 20)); }
  return f === "after " + step ? (await a.body?.cancel(), new Response("", { status: 503 })) : a;
} };`;
// (the Worker that writes the second copy's records: what it was told, each with all that came with it, and what it says to that, by FAIL's "say")
const RECORDS = `import { WorkerEntrypoint } from "cloudflare:workers"; export default { fetch: () => new Response("", { status: 404 }) };
  export class Folders extends WorkerEntrypoint {
    async tell(what, all) { const F = this.env.FAIL, n = "told " + Date.now() + " " + Math.random(); await F.put(n, JSON.stringify([what, ...all])); const say = await F.get("say"); if (say === "broken") throw new Error("broken"); return say !== "no"; }
    folderSoon(...a) { return this.tell("soon", a); } folderHeld(...a) { return this.tell("held", a); }
  }`;
// (what the copier's word calls, which has no route here)
const entry = join(dir, "hear.ts"); writeFileSync(entry, `import { heldCopied, heldWaiting, turnOf } from ${JSON.stringify(join(here, "server.ts"))};
export default { async fetch(r: Request, env: any) { const b: any = await r.json(); if (b.rows) return Response.json((await env.SYNC_ACCOUNT.get(env.SYNC_ACCOUNT.idFromName(b.rows)).volumeKeyRows({ vid: b.vid })).map((x: any) => ({ ...x, sealed: btoa(String.fromCharCode(...new Uint8Array(x.sealed))) }))); return Response.json(b.turn ? turnOf(...(b.turn as [number[], number, number])) : b.volume ? await heldCopied(env, b.volume, b.head, b.read?.word ? { ...b.read, word: Uint8Array.from(atob(b.read.word), (c) => c.charCodeAt(0)) } : b.read) : await heldWaiting(env)); } };`);
const script = siteBundle(join(here, "../site/src/prod.ts")), NOBODY = "c2c2c2c2-0031-4c2c-8c2c-c2c2c2c2c231";
const site = (name) => ({ name, modules: true, script, compatibilityDate: "2026-10-01", d1Databases: { SHARE_DB: "share" }, r2Buckets: ["SHARE_BUCKET"],
      bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_E2E: "1", SYNC_ACCOUNTS: A, SYNC_URL_KEY: "url-key", DRIVE_STORE_URL: `${base}/store`, DRIVE_STORE_ADMIN: `site:${ADMIN}`, DRIVE_ACCOUNTS: "*", DRIVE_READS_STAY: "1", SITE_ORIGIN: base },
      serviceBindings: { ASSETS: "assets", DRIVE_STORE: "gate", RECORDS: { name: "records", entrypoint: "Folders" } }, ratelimits: Object.fromEntries(["DRIVE_LIMIT", "DRIVE_HOST_LIMIT", "SYNC_PREAUTH", "SYNC_INGRESS_IP", "SYNC_ACCOUNT_INGRESS"].map((n, i) => [n, { namespace_id: `812${i}`, simple: { limit: 100000, period: 60 } }])),
      durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true }, SYNC_VOLUME: { className: "SyncVolume", useSQLite: true } } });
/** the same site, set otherwise */
const like = (name, more) => ({ ...site(name), bindings: { ...site(name).bindings, ...more }, durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", scriptName: "site" }, SYNC_DOC: { className: "SyncDoc", scriptName: "site" }, SYNC_VOLUME: { className: "SyncVolume", scriptName: "site" } } });
const mf = new Miniflare(convertV4MiniflareOptions({
  host: "127.0.0.1", port,
  workers: [
    { name: "front", modules: true, script: FRONT, compatibilityDate: "2026-10-01", serviceBindings: { SITE: "site", BACK: "back", UNREADY: "unready", PLANS: "plans", OFF: "off", STORE: "store" } },
    site("site"),
    // (told that its database was put back from an earlier time; not ready for folders to be put away; for whoever pays; and for another account only)
    like("back", { DATABASE_PUT_BACK: "1" }), like("unready", { DRIVE_READS_STAY: "0" }), like("plans", { MY_FILES_PLANS: "1" }), like("off", { DRIVE_ACCOUNTS: NOBODY }),
    { name: "gate", modules: true, script: GATE, compatibilityDate: "2026-10-01", kvNamespaces: ["FAIL"], serviceBindings: { STORE: "store" } },
    { name: "records", modules: true, script: RECORDS, compatibilityDate: "2026-10-01", kvNamespaces: ["FAIL"] },
    { name: "store", modules: true, script: siteBundle(join(here, "../store/worker.ts")), compatibilityDate: "2026-10-01", r2Buckets: ["BUCKET"], durableObjects: { LEDGER: { className: "VolumeLedger", useSQLite: true } },
      bindings: { STORE_KEY: key(), ADMIN_KEYS: `site:${ADMIN}`, BASE_PATH: "/store", PUBLIC_URL: `${base}/store`, BUCKET_JURISDICTIONS: { sb: "none" } } },
    { name: "hear", modules: true, script: siteBundle(entry), compatibilityDate: "2026-10-01", d1Databases: { SHARE_DB: "share" }, durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", scriptName: "site" } } },
    { name: "assets", modules: true, script: `export default { fetch: () => new Response("no such page", { status: 404 }) };`, compatibilityDate: "2026-10-01" },
  ],
}));
try {
  await mf.ready;
  const db = await mf.getD1Database("SHARE_DB", "site"), bucket = await mf.getR2Bucket("BUCKET", "store"), FAIL = await mf.getKVNamespace("FAIL", "gate");
  for (const { path: m } of migrations())
    for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
  let at = "SITE"; const send = (path, init = {}) => dispatch(mf, base + path, { redirect: "manual", ...init, headers: { "x-site": at, ...init.headers } }), hear = async (b) => (await (await mf.getWorker("hear")).fetch("http://hear/", { method: "POST", body: JSON.stringify(b) })).json();
  const cookie = (await send("/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ token: "dev-token", account_id: A }) })).headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
  let token = null;
  const ask = async (method, path, json) => {
    const r = await send(path.startsWith("/") ? path : "/api/drive/v1/" + path, { method, headers: { cookie, origin: base, ...(token ? { authorization: "Bearer " + token } : {}), ...(json === undefined ? {} : { "content-type": "application/json" }) }, ...(json === undefined ? {} : { body: JSON.stringify(json) }) });
    const text = await r.text(); let v = {}; try { v = JSON.parse(text); } catch {}
    return { ...(v && typeof v === "object" ? v : {}), status: r.status, text };
  };
  await send("/api/sync/v1/enable", { method: "POST", headers: { cookie, origin: base, "content-type": "application/json" }, body: "{}" });
  const { ctx, device, genesis, add, remove } = await chainOf(e2eIdOf(A), async (json) => ask("POST", "/api/sync/v1/e2e/chain", json), (c, what) => { if (!c) ok(c, what); });
  const lap = await device("laptop"); await genesis(lap);
  const ch = (await ask("GET", "device")).challenge; token = (await ask("POST", "device", { device: lap.id, challenge: ch, sig: b64u(await lap.sign.sign(cloudTokenMessage({ ...ctx, challenge: ch, signer: lap.id }))) })).token;
  const pressOf = async (volume, more) => { const at = sec(); return { host: H, ...more, at, signer: lap.id, sig: b64u(await lap.sign.sign(new TextEncoder().encode(["sagebrush-folder-delete-v1", e2eIdOf(A), volume, at, lap.id].join("\n")))) }; };
  /** the computer's: a signed request with its grant, by `who` */
  const host = async (path, g, body, text, who = me, more = {}) => {
    const hk = g.grant.replace(/^hd_/, "hk_"), say = async (b) => { const r = await send("/api/drive/v1/" + path, { method: "POST", headers: { authorization: `Bearer ${hk}`, ...more }, body: JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; };
    const c = (await say(body)).challenge; return say({ ...body, pub: b64u(who.pub), challenge: c, sig: who.sign(text(base, H, g.volume, sha(hk), c)) });
  };
  const access = (g) => host("token", g, {}, (o, h, v, s, c) => `sb-drive/1 access ${o} ${h} ${v} ${s} ${c}`);
  const held = async (g, step, hold, head, who, more, key = opened.get(g.volume)) => { const last = step === "final"; if (last) head ??= JSON.parse((await row(g))?.held_read ?? "null")?.sum; return host("held", g, { do: step, hold, ...(head ? { [last ? "read" : "head"]: head } : {}), ...(last ? { sealed: key } : {}) }, (o, h, v, s, c) => `sb-drive/1 held-${step} ${o} ${h} ${v} ${s} ${c} ${hold} ${head ?? "-"}${last ? ` ${key?.epoch}:${key?.sum}` : ""}`, who, more); };
  /** a browser seals what opens it for the account's keys as they are now, and what its computer knows of that by "look" */
  const opened = new Map(), gen = (await ask("GET", "/api/sync/v1/e2e/chain?from=0")).head, sealTo = async (g, to) => {
    const sealed = randomBytes(SEALED_VOLUME_KEY).fill(1, 0, 1), of = { alg: 1, commitment: "E".repeat(42) + "A", signer: lap.id };
    const msg = await volumeKeyPutMessage({ account: ctx.account, chainGeneration: gen.generation ?? gen.hash, vid: g.volume, keyGen: 1, recipientKind: "account-epoch", recipientId: to, sealed, ...of });
    const r = await ask("PUT", `/api/sync/v1/e2e/volume-key/${g.volume}`, { key_gen: 1, recipient_kind: "account-epoch", recipient_id: to, ...of, sealed: b64u(sealed), sig: b64u(await lap.sign.sign(msg)) }); if (r.status >= 300) throw new Error(r.text);
  }, seal = async (g) => {
    await sealTo(g, String((await held(g, "look", id())).sealed.epoch));
    const now = (await held(g, "look", id())).sealed; opened.set(g.volume, now); return now;
  };
  // (a write that is refused before its body is read may find its connection cut: asked once more)
  const s3 = async (c, method, g, name, o = {}) => { const [url, init] = signRequest(c, method, `${c.endpoint}/${c.bucket}/vols/${g.volume}/${name}`, o); const r = await fetch(url, init).catch(() => fetch(url, init)); return { status: r.status, etag: (r.headers.get("etag") ?? "").replaceAll('"', ""), text: await r.text() }; };
  const row = (g) => db.prepare("SELECT * FROM host_drives WHERE volume = ?1").bind(g.volume).first(), mark = async (g) => (await bucket.get(`_sb/held/${g.volume}`))?.json() ?? null, daily = async () => { await (await mf.getWorker("site")).scheduled({ cron: "23 4 * * *" }); };
  /** the second copy's word: what it read of that hold's copy */
  const readOf = (hold, number = 1, sum = sha("list")) => ({ hold, sum, files: 2, bytes: 60, from: "2026-12-31T10:00:00.000Z", number }), word = async (g, n = 7, more = {}) => hear({ volume: g.volume, head: sha(HEAD(n)), read: { ...readOf((await mark(g))?.hold ?? id()), ...more } });
  const HEAD = (n) => JSON.stringify({ generation: n, snapshot: sha(String(n)) });
  /** a folder of the computer's with a file and a HEAD in it, and the access it was saved with */
  const saved = async (folder, keyed = true) => { const g = await ask("POST", "hosts", { host: H, ...(folder ? { folder } : {}) }), rw = await access(g); await s3(rw, "PUT", g, "repo/data/ab/" + "ab".repeat(32), { body: "pack", headers: { "if-none-match": "*" } }); if (keyed) await seal(g); return { ...g, folder, rw, head: (await s3(rw, "PUT", g, "HEAD", { body: HEAD(7), headers: { "if-none-match": "*" } })).etag }; };

  // ---- more folders than one
  const main = await saved(), f = await saved(F, false), l1 = await ask("GET", "hosts");
  ok(main.volume !== f.volume && l1.hosts.length === 1 && l1.hosts[0].volume === main.volume && l1.folders?.length === 1 && l1.folders[0].volume === f.volume && l1.folders[0].folder === F && l1.folders[0].host === H, "another folder of the same computer has a volume of its own, and is listed beside the hosts", l1);
  ok((await ask("GET", `object?host=${H}&key=HEAD`)).text === HEAD(7) && (await ask("GET", `keys?host=${H}&folder=${F2}`)).status === 404 && (await ask("POST", "hosts", { host: H, folder: "Photos" })).status === 400, "each is asked for by its id: one that isn't there is a 404, and a name isn't an id");
  await ask("POST", "hosts/off", { host: H, folder: F2 });
  ok((await ask("POST", "hosts/off", { host: H })).ok && (await access(f)).status === 200 && !(await ask("GET", "hosts")).hosts[0].on, "turning one off leaves the other on");

  for (let i = 0; i < 20; i++) await db.prepare("INSERT INTO host_drives (volume, account_id, host, created) VALUES (?1, ?2, ?3, 1)").bind(`v_many${i}`, A, "a".repeat(25) + "abcdefghijklmnopqrst"[i]).run();
  const many = [await ask("POST", "hosts", { host: "b".repeat(26) }), await ask("POST", "hosts", { host: H, folder: "0c".repeat(16) })]; await db.prepare("DELETE FROM host_drives WHERE volume LIKE 'v_many%' OR volume = ?1").bind(many[1].volume ?? "").run();
  ok(many[0].status === 409 && many[1].status === 200, "as many computers as an account may have: another folder of one of them has a place all the same", many);

  // ---- held
  const h = id(), strange = wire.signer(randomBytes(32));
  {
    const no = await held(f, "hold", h, f.head), of = async () => { const l = await ask("GET", "hosts"); return [l.hosts[0].opens, l.folders[0].opens]; }, l0 = await of(), none = (await held(f, "look", h)).sealed, one = await seal(f);
    ok(no.status === 409 && no.code === "unsealed" && (await mark(f)) === null && (await row(f)).held === null, "a copy that no key of the account's opens isn't held: its folder stays on the disk", no);
    ok(JSON.stringify([l0, await of()]) === "[[true,false],[true,true]]", "the list says of each copy whether one does", [l0, await of()]);
    ok(none?.epoch === 0 && none.sum === null && one.epoch === 0 && one.sum === sha((await ask("GET", `/api/sync/v1/e2e/volume-key/${f.volume}`)).keys[0].sealed), "its computer is told by its sum which sealed key lies there for the account's epoch, or that there is none", [none, one]);
  }
  ok((await held(f, "hold", h, f.head, strange)).code === "key" && (await mark(f)) === null, "a hold that another key signed: nothing is held");
  { const hk = f.grant.replace(/^hd_/, "hk_"), say = async (b) => { const r = await send("/api/drive/v1/held", { method: "POST", headers: { authorization: `Bearer ${hk}` }, body: JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; }, c = (await say({})).challenge;
    ok((await say({ do: "final", hold: h, sealed: opened.get(f.volume), pub: b64u(me.pub), challenge: c, sig: me.sign(`sb-drive/1 held-look ${base} ${H} ${f.volume} ${sha(hk)} ${c} ${h} -`) })).code === "key", "what was signed for one step isn't good for another"); }
  const wrong = await held(f, "hold", id(), "0".repeat(32));
  ok(wrong.status === 409 && wrong.code === "head" && (await row(f)).held === null && (await access(f)).held === undefined, "something was saved since the version it names: not held, and it saves on", wrong);
  const one = await held(f, "hold", h, f.head), m1 = await mark(f), r1 = await row(f);
  ok(one.status === 200 && one.held?.state === "begun" && one.held.copied === null && m1.host === H && m1.folder === F && m1.account === hashOf(A) && r1.held === h && r1.held_n === 1 && r1.held_head === sha(HEAD(7)), "held: in the store, and in the row", { one, m1, r1 });
  ok(!JSON.stringify(m1).includes(A), "what the store has names no account", m1);
  const put = (c) => s3(c, "PUT", f, "HEAD", { body: HEAD(8), headers: { "if-match": `"${f.head}"` } }), a1 = await access(f);
  ok((await put(f.rw)).status === 403 && a1.held === "begun" && (await put(a1)).status === 403 && (await s3(a1, "GET", f, "HEAD")).text === HEAD(7), "neither the access from before nor a new one writes; it reads", a1.held);
  ok((await held(f, "hold", h, f.head)).held?.state === "begun" && (await row(f)).held_n === 1, "sent again: the same");
  const other = await held(f, "hold", id(), f.head); ok(other.status === 409 && other.code === "held" && other.held.hold === h, "another hold: refused, and told which one is there", other);

  // ---- the second copy
  const early = await held(f, "final", h);
  ok(early.status === 409 && early.code === "copy" && (await mark(f)).state === "begun", "not final before the second copy has it", early);
  ok(JSON.stringify(await hear({})) === JSON.stringify([{ volume: f.volume, head: sha(HEAD(7)), hold: h }]), "it's among those that wait for that");
  ok((await word(f, 6)) === false && (await word(main)) === false && (await word(f, 7, { hold: id() })) === false && (await word(f, 7, { sum: "" })) === false && (await hear({ volume: f.volume, head: sha(HEAD(7)) })) === false && (await held(f, "final", h)).code === "copy", "a word for another version or another hold, for a folder that isn't held, or that doesn't say what was read, counts for nothing");
  ok((await word(f)) === true && (await word(f)) === true && (await hear({})).length === 0, "the word for this one is written down, twice the same");
  const l2 = (await held(f, "look", h)).held.read; await word(f, 7, { number: 3, sum: sha("list 3") }); await word(f, 7, { number: 2 }); const l3 = (await held(f, "look", h)).held.read;
  const not = [await held(f, "final", h, sha("list")), await host("held", f, { do: "final", hold: h, sealed: opened.get(f.volume) }, (o, hh, v, x, c) => `sb-drive/1 held-final ${o} ${hh} ${v} ${x} ${c} ${h} - ${opened.get(f.volume).epoch}:${opened.get(f.volume).sum}`)];
  ok(not.every((r) => r.status === 409 && r.code === "copy") && (await mark(f)).state === "begun", "\"final\" by an earlier reading, or that names none: refused, as its computer compared another", not);
  ok(l2?.sum === sha("list") && l2.files === 2 && l2.bytes === 60 && l2.from === "2026-12-31T10:00:00.000Z" && l3.sum === sha("list 3") && l3.number === 3, "the computer is told what was read, by the latest reading", [l2, l3]);
  {
    // (the signed word itself goes through the site to the computer, byte for byte)
    const signed = await import("data:text/javascript," + encodeURIComponent(buildEntry("../records/signed.ts"))), k = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]), b64 = async (how, key) => Buffer.from(await crypto.subtle.exportKey(how, key)).toString("base64");
    const bytes = Buffer.from(await signed.sign(await b64("pkcs8", k.privateKey), { v: 1, kind: "here", site: "https://site.example", at: "2026-12-31T10:01:00.000Z", number: 4 }, JSON.stringify({ folder: f.volume, more: "é".repeat(900) })));
    await word(f, 7, { number: 4, word: bytes.toString("base64") });
    const l4 = (await held(f, "look", h)).held.read, got = Buffer.from(l4.word ?? "", "base64"), it = await signed.open([{ publicKey: await b64("raw", k.publicKey), from: "", ended: null }], { kind: "here", site: "https://site.example" }, new Uint8Array(got)).catch(() => null);
    ok(got.equals(bytes) && it?.number === 4 && JSON.parse(it.text).folder === f.volume, "and the signed word itself is handed to the computer, as it came", l4);
  }
  // ---- taken back, and anew
  const back = await held(f, "take", h); ok(back.status === 200 && back.held === null && (await mark(f)).state === "ended" && (await access(f)).held === undefined, "taken back by its computer while it isn't final: it saves on", back);
  ok((await held(f, "hold", h, f.head)).code === "ended" && (await row(f)).held === null, "the same hold sent late begins nothing");
  const h2 = id(); await held(f, "hold", h2, f.head); ok((await row(f)).held_copied === null && (await row(f)).held_n === 3, "a new hold waits for a word of its own", await row(f));
  await word(f);

  // ---- what opens it, by its sum; and a site that was put back
  {
    const sums = async () => (await held(f, "look", h2)).sealed, was = opened.get(f.volume), cut = async () => { const tab = await device("old tab"); await add(lap, tab); await remove(lap, tab); };
    await cut(); const next = await sums(), l = (await ask("GET", "hosts")).folders[0].opens;
    ok(next.epoch === 1 && next.sum === null && l === false, "a browser removed, and nobody has sealed it for the new epoch yet: none, not the older one", [next, l]);
    const back1 = await held(f, "final", h2, undefined, undefined, { "x-site": "BACK" });
    ok(back1.status === 409 && back1.code === "back" && (await mark(f)).state === "begun" && (await held(f, "look", h2, undefined, undefined, { "x-site": "BACK" })).held.state === "begun", "the site was put back from an earlier time: nothing is final until that is over", back1);
    // (what its computer had opened was the key of before)
    const at = async () => (await mark(f)).state, gone = await held(f, "final", h2), s1 = await at(), one = await seal(f), old = await held(f, "final", h2, undefined, undefined, undefined, was), s2 = await at(), odd = await held(f, "final", h2, undefined, undefined, undefined, { epoch: 1, sum: "x" });
    ok(gone.status === 409 && gone.code === "unsealed" && s1 === "begun" && old.status === 409 && old.code === "sealed" && s2 === "begun" && odd.status === 400 && one.epoch === 1, "a browser removed between the look and \"final\": not final, nor when it's sealed anew, until its computer has had that opened", [gone, s1, old, s2, odd]);
    // (…and removed in the very moment)
    const g = await saved("0d".repeat(16)), h0 = id(); await held(g, "hold", h0, g.head); await word(g); await FAIL.put("f", "wait final"); const going = held(g, "final", h0);
    for (let i = 0; i < 500 && (await FAIL.get("f")) !== "waits"; i++) await new Promise((r) => setTimeout(r, 20)); await cut(); await FAIL.delete("f"); const then = await going; await seal(g); const anew = await held(g, "final", h0);
    ok(then.status === 409 && then.code === "unsealed" && anew.held?.state === "final", "removed while it becomes final: its computer isn't told to go on, and is once it has had the new one opened", [then, anew]);
    // (and the Worker that writes the records gets those rows themselves, still sealed, and no other volume's)
    const rowsOf = (vid) => hear({ rows: "acct:" + sha("sagebrush-account\n" + A), vid }), its = await rowsOf(f.volume), others = await rowsOf(main.volume), lie = (await ask("GET", `/api/sync/v1/e2e/volume-key/${f.volume}`)).keys;
    ok(its.length === 2 && its.every((x) => x.vid === f.volume) && lie.every((k) => its.some((x) => x.sealed.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === k.sealed.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""))) && others.every((x) => x.vid === main.volume), "the records get the rows that open one volume, as they lie there", [its, others]);
    await bucket.delete(`_sb/held/${g.volume}`); await db.prepare("DELETE FROM host_drives WHERE volume = ?1").bind(g.volume).run(); await seal(f);
  }

  // ---- cut off
  await FAIL.put("f", "after final"); const lost = await held(f, "final", h2), then = (await row(f)).held_state; await FAIL.delete("f");
  ok(lost.status === 502 && then === "begun" && (await mark(f)).state === "final", "the answer to \"final\" is lost: the store has it, the row doesn't yet", lost);
  ok((await held(f, "take", h2)).code === "final" && (await row(f)).held_state === "final", "…so it isn't taken back any more, and the row knows it from then on");
  ok((await held(f, "final", h2)).held?.state === "final", "…and sent again it's final");
  const again = await ask("POST", "hosts", { host: H, folder: F });
  ok(again.status === 409 && again.code === "held" && (await access(f)).held === "final", "it can't be turned on anew to save over it, and the grant it has stays, to read", again);
  {
    // (whatever runs on that computer: its grant, and every access it can get with it, from before and new)
    const all = async () => { const o = {}; for (const x of (await bucket.list({ prefix: `vols/${f.volume}/` })).objects) o[x.key] = sha(await (await bucket.get(x.key)).text()); return JSON.stringify(o); }, was = await all();
    const D = "repo/data/ab/" + "ab".repeat(32), N = "repo/data/cd/" + "cd".repeat(32), H1 = (await s3(f.rw, "GET", f, "HEAD")).etag, tries = [];
    for (const [who, c] of [["before", f.rw], ["now", await access(f)]]) for (const [what, method, name, o] of [
      ["delete a file", "DELETE", D], ["delete the index", "DELETE", "repo/index/" + "1".repeat(64)], ["delete the key", "DELETE", "repo/keys/" + "2".repeat(64)], ["delete HEAD", "DELETE", "HEAD"], ["write over a file", "PUT", D, { body: "other" }],
      ["a new file", "PUT", N, { body: "more", headers: { "if-none-match": "*" } }], ["move HEAD", "PUT", "HEAD", { body: HEAD(9), headers: { "if-match": `"${H1}"` } }], ["HEAD, whatever is there", "PUT", "HEAD", { body: HEAD(9) }],
      ["begin parts", "POST", N + "?uploads="], ["copy over it", "PUT", D, { headers: { "x-amz-copy-source": `/${c.bucket}/vols/${f.volume}/HEAD` } }], ["delete many", "POST", "?delete=", { body: `<Delete><Object><Key>vols/${f.volume}/HEAD</Key></Object></Delete>` }],
    ]) tries.push([who, what, (await s3(c, method, f, name, o)).status]);
    const site = [(await host("held", f, { do: "take", hold: h2 }, (o, x, v, s, c) => `sb-drive/1 held-take ${o} ${x} ${v} ${s} ${c} ${h2} -`)).code, (await ask("POST", "hosts/delete", { host: H, folder: F, grant: f.grant })).status];
    ok(tries.every(([, , s]) => (s >= 400 && s < 500) || s === 501) && (await all()) === was && site[0] === "final" && site[1] >= 400 && (await row(f)).goes === null, "held: with every access its computer has, nothing is deleted, written over, added or moved, and its grant neither ends the hold nor deletes the copy", [tries, site, await all() === was]);
  }
  const g2 = await saved(F2), h3 = id();
  await FAIL.put("f", "before hold"); const cut = await held(g2, "hold", h3, g2.head); await FAIL.delete("f");
  ok(cut.status === 502 && (await row(g2)).held === h3 && (await mark(g2)) === null && (await access(g2)).held === "begun", "cut off before the store: the row says so already, and no access to write is given out", cut);
  ok((await held(g2, "take", h3)).held === null && (await access(g2)).held === undefined, "…taken back, it saves on");
  await FAIL.put("f", "after hold"); const h4 = id(); await held(g2, "hold", h4, g2.head); await FAIL.delete("f"); const at4 = (await row(g2)).held_n; await daily();
  ok(at4 !== (await row(g2)).held_n && (await row(g2)).held_head === sha(HEAD(7)), "a hold whose answer was lost: the daily job writes it down", await row(g2));

  await db.prepare("UPDATE host_drives SET held_n = 0, held_head = ?2, held_copied = 1 WHERE volume = ?1").bind(g2.volume, sha("another")).run(); await daily();
  ok((await row(g2)).held_copied === null && (await row(g2)).held_head === sha(HEAD(7)), "an older note, of another version that the second copy had: its word isn't taken for this one");

  // ---- not ended by anything but the person's press
  const drop = async (g) => { await db.prepare("UPDATE host_drives SET goes = 1 WHERE volume = ?1").bind(g.volume).run(); await daily(); }, there = async (g) => (await bucket.list({ prefix: `vols/${g.volume}/` })).objects.length;
  await ask("POST", "hosts/off", { host: H, folder: F }); ok((await mark(f)).state === "final" && (await row(f)).held === h2, "turned off: it stays held");
  const pr = await ask("POST", "hosts/delete", await pressOf(f.volume, { folder: F }));
  ok(pr.goes > sec() + 6 * 86400 && (await mark(f)).state === "final" && (await row(f)).held === h2 && (await ask("GET", "hosts")).folders.find((x) => x.folder === F).held?.state === "final", "\"Delete the copy\": in seven days, and held until then", pr);
  await ask("POST", "hosts/keep", { host: H, folder: F }); ok((await row(f)).goes === null && (await row(f)).held === h2 && (await mark(f)).state === "final", "\"Keep it\": as it was");
  const bare = await ask("POST", "hosts/delete", { host: H, folder: F }); ok(bare.status === 403 && (await row(f)).goes === null, "without a signature nothing is asked for", bare);

  // ---- pressed while the computer is at it
  await word(g2); await ask("POST", "hosts/delete", await pressOf(g2.volume, { folder: F2 }));
  const late = await held(g2, "final", h4); ok(late.status === 401 || late.code === "going", "a copy that is to be deleted is never final: the folder stays on the disk", late);

  await ask("POST", "hosts/keep", { host: H, folder: F2 }); const g3 = { ...g2, ...(await ask("POST", "hosts", { host: H, folder: F2 })) }, a3 = await access(g3);
  ok(a3.held === "begun" && (await held(g3, "take", h4)).held === null && (await access(g3)).held === undefined, "kept after all, and turned on anew: its computer takes back what it had begun, and saves on", a3.held);

  // ---- the database set back to before
  const was = await row(f); await ask("POST", "hosts/delete", await pressOf(main.volume)); const life = (await row(main)).put_back; await ask("POST", "hosts/keep", { host: H });
  await db.prepare("UPDATE host_drives SET held = NULL, held_state = NULL, held_n = NULL, held_since = NULL, held_head = NULL, held_copied = NULL, held_read = NULL WHERE volume = ?1").bind(f.volume).run();
  await db.prepare("UPDATE host_drives SET deleting = 1, goes = 1, put_back = ?2 WHERE volume = ?1").bind(f.volume, life).run();
  await FAIL.put("f", "before list"); await daily(); await FAIL.delete("f");
  ok((await there(f)) === 2 && (await mark(f)).state === "final", "a row that knows nothing of the hold and says that it's being deleted: the store deletes nothing", await there(f));
  await db.prepare("DELETE FROM host_drives WHERE volume = ?1").bind(f.volume).run(); await daily();
  const made = await row(f); ok(made && made.account_id === A && made.host === H && made.folder === F && made.held === h2 && made.held_state === "final" && made.grant_hash === null && made.created === was.created, "without its row: it has one again, of the same account, computer and folder, held", made);
  const waits2 = await hear({}), told = await word(f, 7, { hold: h2, sum: sha("anew") }), note2 = (await row(f)).held_read;
  ok(waits2.some((x) => x.volume === f.volume && x.hold === h2) && told === true && JSON.parse(note2).sum === sha("anew") && !(await hear({})).some((x) => x.volume === f.volume) && (await word(f, 7, { number: 9, sum: sha("later") })) === true && (await row(f)).held_read === note2, "final, and its note lost: the second copy's next word is written down once, and it waits no more", [waits2, told, note2]);
  const rest = await ask("POST", "hosts/restore", { host: H, folder: F }), rd = await (await send("/api/drive/v1/token", { method: "POST", headers: { authorization: `Bearer ${rest.grant}` } })).json();
  ok((await s3(rd, "GET", f, "HEAD")).text === HEAD(7), "…and it can be brought back");
  await db.prepare("UPDATE host_drives SET volume = 'v_nobody' WHERE volume = ?1").bind(f.volume).run(); await bucket.put(`_sb/held/${f.volume}`, JSON.stringify({ ...(await mark(f)), account: "0".repeat(64) })); await daily();
  ok((await row(f)) === null && (await there(f)) === 2, "one of an account that isn't there: no row, and it stays held");
  await bucket.put(`_sb/held/${f.volume}`, JSON.stringify({ ...(await mark(f)), account: made && (await mark(g2)).account })); await db.prepare("DELETE FROM host_drives WHERE volume = 'v_nobody'").run(); await daily();

  // ---- a browser without a device's token: which folders there are, and "off" and "keep"
  {
    const t = token; await ask("POST", "hosts/delete", await pressOf(f.volume, { folder: F })); token = null;
    const l = await ask("GET", "hosts"), x = l.folders?.find((r) => r.folder === F), y = l.folders?.find((r) => r.folder === F2);
    ok(x && y && x.host === H && x.goes > sec() && x.volume === undefined && x.held === undefined && y.on === true && l.days === 7 && (await ask("GET", `object?host=${H}&folder=${F}&key=HEAD`)).status === 401, "without a device's token the other folders are listed: which, whether each is on, and the day one goes, no more", l);
    const k = await ask("POST", "hosts/keep", { host: H, folder: F }), o = await ask("POST", "hosts/off", { host: H, folder: F2 }), w = await ask("POST", "hosts/whole", { host: H, folder: F, doubt: 1 }); token = t;
    const after = (await ask("GET", "hosts")).folders;
    ok(k.ok && o.ok && w.status === 401 && after.find((r) => r.folder === F).goes === undefined && !after.find((r) => r.folder === F2).on && (await mark(f)).state === "final", "it keeps one and turns another off, and can't say that it read one", [k, o, w, after]);
    await db.prepare("UPDATE host_drives SET doubt = 5 WHERE volume = ?1").bind(f.volume).run();
    const d = async () => (await ask("GET", "hosts")).folders.find((r) => r.folder === F), a = await d(), other = await ask("POST", "hosts/whole", { host: H, doubt: 5 }), b = await d(), yes = await ask("POST", "hosts/whole", { host: H, folder: F, doubt: 5 }), c = await d();
    ok(a.whole === false && a.doubt === 5 && other.status === 409 && b.doubt === 5 && yes.ok && c.whole === undefined, "a folder that may not be whole: read whole, it's said of that folder, not of the computer's other one", [a, other, b, yes, c]);
  }
  // ---- more holds than a run has the time for
  {
    const gone = async () => { await db.prepare("DELETE FROM host_drives WHERE volume = ?1").bind(f.volume).run(); };
    const m = await mark(f); for (let i = 0; i < 30; i++) { const v = `v_a${String(i).padStart(3, "0")}`; await bucket.put(`_sb/held/${v}`, JSON.stringify({ ...m, volume: v, account: "0".repeat(64) })); await db.prepare("INSERT INTO host_drives (volume, account_id, host, folder, created) VALUES (?1, ?2, ?3, ?4, 1)").bind(v, A, "c".repeat(26), sha(v).slice(0, 32)).run(); }
    await gone(); await FAIL.put("f", "one look"); await daily(); await FAIL.delete("f");
    ok((await row(f))?.held === h2, "more holds than a run looks at: the one that has no row is the first", await row(f));
    const all = [...Array(23).keys()], days = []; for (let d = 20817; d < 20820; d++) days.push(await hear({ turn: [all, d, 10] }));
    ok(days.every((x) => x.length === 10) && new Set(days.flat()).size === 23 && (await hear({ turn: [[1, 2], 5, 10] })).join() === "1,2", "as many each day, and each has had its turn after as many days as that takes", days);
    for (let i = 0; i < 30; i++) await bucket.delete(`_sb/held/v_a${String(i).padStart(3, "0")}`); await db.prepare("DELETE FROM host_drives WHERE volume LIKE 'v_a0%'").run(); await daily();
  }

  // ---- the Worker that writes the second copy's records
  {
    const told = async (v) => { const l = []; for (const { name } of (await FAIL.list({ prefix: "told " })).keys) l.push(JSON.parse(await FAIL.get(name))); return JSON.stringify(l.filter((x) => x[1] === v).map(([what, ...a]) => (a.length === 1 ? what : a))); }, soon = async (v, n) => { for (let i = 0; i < 100 && JSON.parse(await told(v)).length < n; i++) await new Promise((r) => setTimeout(r, 20)); return told(v); }, at = async (g) => (await row(g)).held_told;
    await FAIL.put("say", "no"); const g = await saved("0f".repeat(16)), a = id(), s0 = await soon(g.volume, 1), m0 = await told(main.volume);
    ok(s0 === '["soon"]' && m0 === "[]", "a folder of a computer's gets access to be saved: the second copy's writer hears of it, by the volume's id and nothing else; not of the one that's saved all the time", [s0, m0]);
    const h1 = await held(g, "hold", a, g.head), s1 = await soon(g.volume, 2), n1 = await at(g); await held(g, "look", a); const s2 = await soon(g.volume, 3); await FAIL.put("say", "broken"); const l2 = await held(g, "look", a), s3 = await soon(g.volume, 4), n3 = await at(g);
    ok(h1.held?.state === "begun" && s1 === '["soon","held"]' && s2 === '["soon","held","held"]' && l2.held?.state === "begun" && s3 === '["soon","held","held","held"]' && n1 === null && n3 === null, "held: it's told; as long as it doesn't say that it's written down, or can't be reached, each look says it again, and nothing fails by it", [h1, s1, s2, l2, s3, n1, n3]);
    await FAIL.delete("say"); await held(g, "look", a); for (let i = 0; i < 100 && (await at(g)) === null; i++) await new Promise((r) => setTimeout(r, 20)); const n4 = await at(g); await held(g, "look", a); await new Promise((r) => setTimeout(r, 150)); const s4 = await told(g.volume);
    await db.prepare("UPDATE host_drives SET held_told = held_told - 700 WHERE volume = ?1").bind(g.volume).run(); await held(g, "look", a); const s5 = await soon(g.volume, 6); await word(g); await db.prepare("UPDATE host_drives SET held_told = 1 WHERE volume = ?1").bind(g.volume).run(); await held(g, "look", a); await new Promise((r) => setTimeout(r, 150)); const s6 = await told(g.volume);
    ok(n4 > 0 && JSON.parse(s4).length === 5 && JSON.parse(s5).length === 6 && s6 === s5, "written down: not told again for ten minutes, then once more while its word is waited for, and not after that", [n4, s4, s5, s6]);
    await held(g, "take", a); await bucket.delete(`_sb/held/${g.volume}`); await db.prepare("DELETE FROM host_drives WHERE volume = ?1").bind(g.volume).run();
  }

  // ---- an account that may save no more
  {
    const g = await saved("0d".repeat(16)), g5 = await saved("0e".repeat(16)), only = (x, status) => x.status === status && x.room?.reading_only === true && x.room.max > 0 && x.error !== "no such grant", on = async (site, f) => { at = site; try { return await f(); } finally { at = "SITE"; } };
    let a = id(), nth = 0;
    const pays = () => db.prepare("INSERT INTO grants (id, account_id, storage_bytes, valid_from, valid_until, source, created_at, created_by) VALUES (?1, ?2, 1000000000, ?3, ?4, 'admin', 1, 'test')").bind("abcdefgh"[nth++].repeat(26), A, sec() - 10, sec() + 86400).run(), ends = () => db.prepare("UPDATE grants SET valid_until = ?1 WHERE valid_until > ?1").bind(sec() - 1).run();
    const reads = async (state) => {
      const c = await access(g), l = await ask("GET", "hosts"), rest = await ask("POST", "hosts/restore", { host: H, folder: g.folder }), rd = await (await send("/api/drive/v1/token", { method: "POST", headers: { authorization: `Bearer ${rest.grant}` } })).json(), look = await held(g, "look", a);
      return { ok: c.held === state && (await s3(c, "GET", g, "HEAD")).text === HEAD(7) && (await s3(c, "PUT", g, "HEAD", { body: HEAD(8), headers: { "if-match": `"${g.head}"` } })).status === 403 && (await s3(rd, "GET", g, "HEAD")).text === HEAD(7) && (await ask("GET", `object?host=${H}&folder=${g.folder}&key=HEAD`)).text === HEAD(7) && look.held?.state === state && l.room?.reading_only === true && l.folders.some((x) => x.folder === g.folder), c: c.status, l: l.text, rest: rest.status, look };
    };
    await held(g, "hold", a, g.head); await word(g);
    const un = await on("UNREADY", () => held(g, "final", a)); ok(un.status === 409 && un.code === "later" && (await mark(g)).state === "begun", "a site that doesn't say it keeps what an account can only read: no folder leaves its computer", un);
    for (const [name, what] of [["PLANS", "no plan where that takes one"], ["OFF", "taken off the list"]]) await on(name, async () => {
      const no = [await held(g, "final", a), await held(g5, "hold", id(), g5.head), await access(g5)], on1 = await ask("POST", "hosts", { host: H, folder: g5.folder });
      ok(no.every((x) => only(x, 503)) && only(on1, 403) && (await mark(g)).state === "begun" && (await row(g5)).held === null, `${what}: nothing is final, held or saved, and it's told that it only reads, never that its grant is gone`, [no, on1]);
      const r = await reads("begun"); ok(r.ok, "…what is held can be looked at, read by its computer, opened, and restored", r);
      const t = await held(g, "take", a), k = await ask("POST", "hosts/keep", { host: H, folder: g5.folder }); ok(t.status === 200 && t.held === null && k.ok, "…its computer takes back what isn't final, and the person's presses are taken", [t, k]);
      a = id(); await on("SITE", async () => { ok(!("room" in (await ask("GET", "hosts"))) && (await access(g)).held === undefined && (await access(g5)).status === 200 && (await held(g, "hold", a, g.head)).held?.state === "begun", "…once it may again, the same grants save and hold as before"); await word(g); });
    });
    await on("PLANS", async () => {
      await pays(); const rw = await access(g5), up = await s3(rw, "PUT", g5, "HEAD", { body: HEAD(8), headers: { "if-match": `"${g5.head}"` } }), fin = await held(g, "final", a);
      ok(up.status === 200 && fin.held?.state === "final", "with a plan it saves, and a folder is put away", [rw, up, fin]);
      await ends(); const r1 = await reads("final"), again = await held(g, "final", a);
      ok(r1.ok && only(await access(g5), 503) && only(again, 503) && (await mark(g)).state === "final", "the plan over: what was put away is brought back, by its computer and by the person, and stays held", [r1, again]);
      await daily(); ok((await reads("final")).ok && (await row(g)).goes === null, "…also after the daily job");
      await pays(); ok((await access(g5)).status === 200 && (await held(g, "final", a)).held?.state === "final" && !("room" in (await ask("GET", "hosts"))), "bought again: as before");
      await ends(); await db.prepare("ALTER TABLE grants RENAME TO grants_away").run(); const unread = [await access(g5), await held(g5, "hold", id(), g5.head), await access(g)]; await db.prepare("ALTER TABLE grants_away RENAME TO grants").run();
      ok(unread.slice(0, 2).every((x) => x.status === 503 && x.room === undefined) && unread[2].held === "final", "it can't be asked who pays: neither a yes nor a no, and what is held is read all the same", unread);
    });
    for (const column of ["disabled", "deleting"]) {
      const said = [];
      for (const s of ["SITE", "PLANS", "OFF"]) await on(s, async () => {
        await db.prepare(`UPDATE accounts SET ${column} = 1 WHERE account_id = ?1`).bind(A).run(); said.push(await access(g), await access(g5), await held(g, "look", a), await ask("GET", `object?host=${H}&folder=${g.folder}&key=HEAD`), await ask("POST", "hosts/restore", { host: H, folder: g.folder }));
        await db.prepare(`UPDATE accounts SET ${column} = NULL WHERE account_id = ?1`).bind(A).run();
      });
      ok(said.every((x) => x.status >= 400 && x.accessKeyId === undefined && x.grant === undefined && x.room === undefined && x.text !== HEAD(7)), `an account that is ${column === "disabled" ? "blocked" : "being deleted"} gets nothing, with a plan or without`, said.map((x) => x.status));
    }
    { const jar = (await send("/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ token: "dev-token", account_id: "c3c3c3c3-0031-4c3c-8c3c-c3c3c3c3c331" }) })).headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session=")), get = async () => (await send("/api/drive/v1/hosts", { headers: { cookie: jar } })).status;
      const l = [await get(), await on("OFF", get)]; ok(l.join() === "200,403", "one that isn't on the list and has nothing here: refused, as ever", l); }
  }

  // ---- its days are over
  await ask("POST", "hosts/delete", await pressOf(f.volume, { folder: F }));
  {
    // (while the site is held after a put-back, by the same rows: neither a press whose day has come nor a deletion that had begun)
    const held1 = async () => { await (await mf.getWorker("back")).scheduled({ cron: "23 4 * * *" }); return [await there(f), (await row(f))?.deleting ?? null]; }, n = await there(f);
    await db.prepare("UPDATE host_drives SET goes = 1 WHERE volume = ?1").bind(f.volume).run(); const press1 = await held1();
    await db.prepare("UPDATE host_drives SET deleting = 7 WHERE volume = ?1").bind(f.volume).run(); const begun = await held1();
    ok(n > 0 && JSON.stringify([press1, begun]) === JSON.stringify([[n, null], [n, 7]]), "the site is held after a put-back: no copy goes, pressed or begun", [n, press1, begun]);
    // (nor by a computer's own word that ends a copy it never used, nor as an account is deleted)
    const e1 = { ...(await ask("POST", "hosts", { host: "e".repeat(26) })) }; await bucket.put(`vols/${e1.volume}/x`, "x");
    await sealTo(e1, String(opened.get(f.volume).epoch)); const keys = async () => (await ask("GET", `/api/sync/v1/e2e/volume-key/${e1.volume}`)).keys?.length ?? 0, k0 = await keys();
    const by = await send("/api/drive/v1/hosts/delete", { method: "POST", headers: { "x-site": "BACK", cookie, origin: base, authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ host: "e".repeat(26), grant: e1.grant }) }), said = await by.text(); const n1 = await there(e1), k1 = await keys();
    ok(by.status === 200 && JSON.parse(said).done === false && n1 === 1 && (await row(e1))?.deleting > 0, "nor one that was made and never used", [by.status, said, n1]);
    ok(k0 === 1 && k1 === 1, "…and what opens it stays with the account", [k0, k1]);
    await db.prepare("UPDATE host_drives SET deleting = NULL WHERE volume = ?1").bind(f.volume).run(); await bucket.delete(`vols/${e1.volume}/x`); await db.prepare("DELETE FROM host_drives WHERE volume = ?1").bind(e1.volume).run();
  }
  await drop(f); await drop(f);
  ok((await there(f)) === 0 && (await row(f)) === null && (await mark(f)) === null, "pressed, and seven days later: the hold ends, the copy goes, and what was written of it goes with it", [await there(f), await row(f), await mark(f)]);
  ok((await there(main)) === 2 && (await row(main)) !== null, "the computer's other folder is as it was");
  // …or with its account
  const g4 = { ...g3, ...(await ask("POST", "hosts", { host: H, folder: F2 })) }, h5 = id(); await access(g4); const last = await held(g4, "hold", h5, g2.head); await word(g2); await held(g4, "final", h5);
  const fin = (await mark(g2)).state; await db.prepare("UPDATE host_drives SET account_id = '', host = '', grant_hash = NULL, deleting = 1, put_back = ?2 WHERE volume = ?1").bind(g2.volume, life).run(); await daily(); await daily();
  ok(fin === "final" && (await there(g2)) === 0 && (await row(g2)) === null && (await mark(g2)) === null, "the whole account deleted: so does it end", [last, fin, await there(g2)]);
} catch (e) { failures++; console.log("FAIL", e); }
clearTimeout(watchdog);
await mf.dispose();
rmSync(dir, { recursive: true, force: true });
console.log(failures ? `drive-held: ${failures} of ${count} failed` : `drive-held: all ${count} passed`);
process.exit(failures ? 1 : 0);
