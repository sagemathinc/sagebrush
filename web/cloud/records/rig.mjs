// What the tests of the nightly records and of the second copy share: a made-up site, whose volumes and keys are the site's own
// code over SQLite, and a store.  The encryption here is the tests' own; the site's isn't chosen by these files.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { migrations } from "../share/migrations.mjs";

export const here = dirname(fileURLToPath(import.meta.url));
export const load = async (f, target = "browser") => import(`data:text/javascript;base64,${Buffer.from(execFileSync("bun", ["build", join(here, f), "--format", "esm", "--target", target, "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 }).replace(/import \{([^}]*)\} from "cloudflare:workers";/g, (_, n) => `const {${n.replaceAll(" as ", ": ")}} = globalThis.WORKERS;`)).toString("base64")}`);
const { forgetUntil } = await load("read.ts");
export const { ACCOUNT, DOCUMENT, FLEET, SHARE, VOLUME, lines } = await load("marks.ts");
// (a table of a release to come: its own commit marks it in marks.ts, where a mark without a table is refused)
ACCOUNT.e2e_volume_before ??= true; SHARE.files_gone ??= true;
export const { LIST_MOST, fingerprint, nightLines, nightList, nightsIn, raiseNumber, writeNight } = await load("night.ts");
export const { nextNumber, open, sign } = await load("signed.ts");
// (Cloudflare's crypto has MD5, which R2 asks for with a delete; Node's hasn't)
export const digest = crypto.subtle.digest.bind(crypto.subtle); crypto.subtle.digest = async (how, b) => (how === "MD5" ? new Uint8Array(createHash("md5").update(b).digest()).buffer : digest(how, b));
// (the site's own volumes and their keys' store, not copies of what they do; only what is Cloudflare's stands in)
globalThis.WORKERS = { DurableObject: class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } }; globalThis.__SAGEBRUSH_SYNC_TEST__ = true;
export const { SyncVolume } = await load("../sync/volume.ts"), { E2EStore, E2E_SCHEMA, GONE_MS } = await load("../../sync/e2e-chain.ts");

export const pair = async () => { const k = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]); return { key: Buffer.from(await crypto.subtle.exportKey("pkcs8", k.privateKey)).toString("base64"), pub: Buffer.from(await crypto.subtle.exportKey("raw", k.publicKey)).toString("base64") }; };
export const OURS = await pair(), OTHER = await pair(), SITE = "https://records.example";
export const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
export const encrypt = async (_, b) => { const iv = crypto.getRandomValues(new Uint8Array(12)); return Buffer.concat([iv, Buffer.from(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, b))]); };
export const decrypt = async (b) => new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12) }, aes, b.subarray(12)));

export const V1 = "v".repeat(25) + "a", V2 = "v".repeat(25) + "b", V9 = "v".repeat(25) + "c", PAST = 48 * 3600_000;
/** What an object of the site's gets of Cloudflare's, over `db` */
export const sqlOf = (db) => ({ exec: (q, ...b) => { const s = db.prepare(q), l = s.columns().length ? s.all(...b) : (s.run(...b), []); return { toArray: () => l, one: () => l[0] }; } });
const md5 = (b) => createHash("md5").update(b).digest("hex");
// (when each was stored: another time for each that was, though its bytes be the same)
const stored = new WeakMap(); let last = Date.parse("2025-12-01T00:00:00.000Z"); const when = (b) => new Date(stored.get(b) ?? (stored.set(b, (last += 1000)), last));
/** A bucket over a map, as much of R2's as is asked for here; three names to a page */
export function bucketOf(files) {
  const found = (key) => ({ key, size: files.get(key).length, etag: md5(files.get(key)), uploaded: when(files.get(key)) });
  return {
    head: async (k) => (files.has(k) ? found(k) : null), put: async (k, v) => (files.set(k, Buffer.from(v)), found(k)), delete: async (ks) => { for (const k of [ks].flat()) files.delete(k); },
    get: async (k) => { const b = files.get(k); return b ? { ...found(k), json: async () => JSON.parse(b.toString()), text: async () => b.toString(), arrayBuffer: async () => new Uint8Array(b).buffer } : null; },
    list: async ({ prefix = "", cursor, limit = 3 }) => { const all = [...files.keys()].filter((k) => k.startsWith(prefix) && (!cursor || k > cursor)).sort(), page = all.slice(0, limit); return { objects: page.map(found), truncated: all.length > limit, ...(all.length > limit ? { cursor: page.at(-1) } : {}) }; },
  };
}
/** A database of the site's by its migrations: "share", or the one of people's computers, "fleet" */
export function database(which) {
  const db = new DatabaseSync(":memory:"), dir = join(here, "../fleet/migrations");
  for (const f of which === "fleet" ? readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => join(dir, f)) : migrations().map((m) => m.path)) db.exec(readFileSync(f, "utf8"));
  // (tables of releases to come, as they will be)
  if (which !== "fleet") for (const t of ["files_gone (name TEXT PRIMARY KEY, prefix INTEGER NOT NULL DEFAULT 0, at INTEGER)", "host_drives_gone (volume TEXT PRIMARY KEY, asked INTEGER, gone INTEGER NOT NULL, press TEXT)"]) db.exec(`CREATE TABLE IF NOT EXISTS ${t}`);
  if (which !== "fleet") for (const c of ["asked INTEGER", "goes INTEGER", "press TEXT", "put_back TEXT"]) if (!db.prepare("SELECT 1 FROM pragma_table_info('host_drives') WHERE name = ?").get(c.split(" ")[0])) db.exec(`ALTER TABLE host_drives ADD COLUMN ${c}`);
  return db;
}
/** A made-up site: its databases and objects in SQLite, its volumes' objects the site's own code.  `during` runs after each read */
export function site(during = () => {}) {
  const share = database("share");
  const objects = new Map(), running = new Map(), files = new Map(), log = [];
  const object = (name, sql) => { const db = new DatabaseSync(":memory:"); if (sql) db.exec(sql); objects.set(name, db); return db; };
  const bucket = bucketOf(files), shared = new Map();
  // (what the volume sends R2 to delete)
  // (a test's own server on this computer is still reached)
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o) => { if (String(u).startsWith("http://127.0.0.1:")) return real(u, o); const { body } = o; for (const [, k] of new TextDecoder().decode(body).matchAll(/<Key>(.*?)<\/Key>/g)) files.delete(k); return new Response(""); };
  const env = {
    CLOUD_BUCKET: bucket, CLOUD_BUCKET_NAME: "sagebrush-cloud", SYNC_TEST_PIN_MS: "1", R2_ACCOUNT_ID: "0".repeat(32), R2_PARENT_ACCESS_KEY_ID: "0".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "0".repeat(64),
    SYNC_VOLUME: { idFromName: (n) => n, get: (n) => volume(n) },
    SYNC_ACCOUNT: { idFromName: (n) => n, get: (n) => ({ volumeGone: async ({ vid }) => { const until = await forgetUntil(s.db, s.now(), GONE_MS); E2EStore.volumeGone(sqlOf(objects.get(n)), vid, s.now(), until); } }) },
  };
  function volume(name) {
    if (!running.has(name)) {
      let alarm = null;
      running.set(name, new SyncVolume({ id: name, getWebSockets: () => [], storage: { sql: sqlOf(object(name)), getAlarm: async () => alarm, setAlarm: async (t) => { alarm = t; }, deleteAlarm: async () => { alarm = null; } } }, env));
    }
    return running.get(name);
  }
  const ok = (r) => { if (!r || "error" in r) throw new Error("the test's site: " + JSON.stringify(r)); return r.ok; };
  const s = {
    share, objects, files, shared, log, buckets: { cloud: bucket, share: bucketOf(shared) },
    async account(a, vols = []) {
      share.prepare("INSERT INTO accounts (account_id, email, name, created, last_login) VALUES (?, ?, ?, 1, 1)").run(a, `${a}@example.org`, a);
      await volume(`own:${a}`).volumeRows({ owner: a });
      object(`acct:${a}`, ["CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT)", "CREATE TABLE docs (doc TEXT PRIMARY KEY, deleted INTEGER)", ...E2E_SCHEMA].join(";"));
      for (const v of vols) await s.volume(a, v);
    },
    // (cloud-route.ts and server.ts, in their order: its row, the volume, its row again, and then its key)
    begin: async (a, v) => ok(await volume(`own:${a}`).volumeIntent({ owner: a, vid: v })),
    create: async (a, v) => { ok(await volume(`vol:${v}`).create({ owner: a, vid: v, device: "d", sealed_meta: "", config: "AAAA", key_commitment: "c" })); await volume(`own:${a}`).volumeLive({ owner: a, vid: v }); },
    key: async (a, v) => { ok(await volume(`vol:${v}`).owned({ owner: a })); objects.get(`acct:${a}`).prepare("INSERT INTO e2e_volume_wraps VALUES (?, 1, 'account-epoch', '1', 1, 'c', ?, 'd', 's', 'g', 1)").run(v, new Uint8Array([1, 2, 3])); },
    async volume(a, v) { await s.begin(a, v); await s.create(a, v); await s.key(a, v); },
    // (a volume says "deleted" only when no upload can land any more: until then, "deleting")
    removing: async (a, v) => assert.equal(ok(await volume(`vol:${v}`).purge({ vid: v, owner: a })).state, "deleting"),
    async removed(a, v) { await volume(`vol:${v}`).testAhead({ ms: PAST }); assert.equal(ok(await volume(`vol:${v}`).purge({ vid: v, owner: a })).state, "deleted"); },
    async remove(a, v) { await s.removing(a, v); await s.removed(a, v); },
    look: (v) => volume(`vol:${v}`),
    gone: (a, vid) => env.SYNC_ACCOUNT.get(`acct:${a}`).volumeGone({ vid }),
    document(a, d) { objects.get(`acct:${a}`).prepare("INSERT INTO docs VALUES (?, NULL)").run(d); object(`doc:${a}:${d}`, `CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO meta VALUES ('epoch', '1')`); },
    close(a) { share.prepare("DELETE FROM accounts WHERE account_id = ?").run(a); },
    source: {
      accounts: async () => share.prepare("SELECT account_id FROM accounts ORDER BY 1").all().map((r) => r.account_id),
      hash: async (id) => id,
      documents: async (a) => { const d = objects.get(`acct:${a}`).prepare("SELECT doc FROM docs WHERE deleted IS NULL ORDER BY 1").all().map((r) => r.doc); await during(`documents:${a}`, s); return d; },
      async *read(what) {
        if (what.startsWith("vol:") && !objects.has(what)) volume(what);
        const db = what === "db:share" ? share : objects.get(what), marks = what === "db:share" ? SHARE : what === "db:fleet" ? FLEET : what.startsWith("acct:") ? ACCOUNT : what.startsWith("doc:") ? DOCUMENT : VOLUME;
        yield* lines((q) => db.prepare(q).all(), marks);
        log.push(what); await during(what, s);
      },
    },
    now: () => Date.now(),
    db: { prepare: (q) => ({ first: async () => share.prepare(q).get() ?? null }) },
  };
  return s;
}
export function store(fail = () => false) {
  const at = new Map(), took = new Map();
  const st = { at, took, now: () => new Date(), uploaded: async (n) => took.get(n) ?? st.now(), async add(n, b) { if (fail(n)) throw new Error("the store said no"); if (at.has(n)) throw new Error("there already"); at.set(n, Buffer.from(b)); took.set(n, st.now()); }, async get(n, most) { const b = at.get(n) ?? null; if (b && b.length > most) throw new Error("too large"); return b; }, async names(p) { return [...at.keys()].filter((n) => n.startsWith(p)); } };
  return st;
}
/** a key that is good, and always was */
export const good = (pub, ended = null, from = "1970-01-01T00:00:00.000Z") => ({ publicKey: pub, from, ended });
export const lock = { recipient: "public-1", fingerprint: await fingerprint("public-1"), encrypt };
export const night = (s, st, more = {}) => (st.now = more.now ?? st.now, writeNight({ source: s.source, store: st, lock, db: s.db, signingKey: OURS.key, site: SITE, databases: ["share"], files: null, ...more }));
export const reader = (st, more = {}) => ({ store: st, decrypt, keys: [good(OURS.pub)], site: SITE, hash: async (id) => id, ...more });
