// The Worker that writes a put-away folder's list (../../records-writer/src/index.ts) by its own entrypoint, with real encryption: what it
// answers with everything bound, and with any one thing missing.  Its stores are maps of the test's own.
//   bun web/cloud/portable/test/records-writer.ts
import * as age from "age-encryption";
import { plugin } from "bun";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { fingerprint } from "../../records/night.ts";
import { open } from "../../records/signed.ts";
import { registerWorkersShim } from "../workers-shim.ts";

registerWorkersShim();
// (the Worker has its own packages, the same version: here it takes this folder's)
plugin({ name: "age", setup(b) { b.module("age-encryption", () => ({ exports: { ...age }, loader: "object" })); } });
const { default: main, Folders } = await import("../../records-writer/src/index.ts");
let bad = 0, count = 0;
const ok = (c: unknown, what: string, detail?: unknown) => { count++; if (!c) bad++; console.log(`${c ? "ok" : "FAIL"}  ${what}${c ? "" : `  ${JSON.stringify(detail)}`}`); };
const sha = (b: string | Uint8Array) => createHash("sha256").update(b).digest("hex"), md5 = (b: Uint8Array) => createHash("md5").update(b).digest("hex");

const SITE = "https://site.example", ANN = "c1c1c1c1-0031-4c1c-8c1c-c1c1c1c1c131", F = `v_${"f".repeat(21)}a`, HOLD = "ab".repeat(16), folders = new Map<string, Buffer>(), nights = new Map<string, Buffer>();
const bucket = (m: Map<string, Buffer>, writes: boolean) => {
  const found = (key: string) => ({ key, size: m.get(key)!.length, etag: md5(m.get(key)!), uploaded: new Date(1000) });
  return { list: async (o: { prefix?: string }) => ({ objects: [...m.keys()].filter((k) => k.startsWith(o.prefix ?? "")).sort().map(found), truncated: false }), get: async (k: string) => (m.has(k) ? { ...found(k), arrayBuffer: async () => new Uint8Array(m.get(k)!).buffer } : null), head: async (k: string) => (m.has(k) ? found(k) : null),
    put: async (k: string, v: Uint8Array) => { if (!writes) throw new Error("a write among people's folders"); if (m.has(k)) return null; m.set(k, Buffer.from(v)); return found(k); } };
};
const put = (d: string, b: string) => { const h = sha(b); folders.set(`vols/${F}/repo/${d}${d === "data/" ? `${h.slice(0, 2)}/` : ""}${h}`, Buffer.from(b)); return h; };
folders.set(`vols/${F}/repo/config`, Buffer.from("config")); put("keys/", "key"); put("data/", "x".repeat(1000));
const head = Buffer.from(JSON.stringify({ snapshot: put("snapshots/", "s"), generation: 4, index: [put("index/", "i")] })); folders.set(`vols/${F}/HEAD`, head);
folders.set(`_sb/held/${F}`, Buffer.from(JSON.stringify({ v: 1, volume: F, host: "h", folder: "0a".repeat(16), account: sha("a"), created: 1, signs: true, hold: HOLD, state: "begun", n: 1, at: 1, since: 1, head: md5(head), sum: sha(head), generation: 4 })));
const sql = new Database(":memory:"); sql.exec("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL); CREATE TABLE accounts (account_id TEXT, deleting INTEGER); CREATE TABLE host_drives (volume TEXT, account_id TEXT, host TEXT, folder TEXT, created INTEGER, held TEXT, held_head TEXT, deleting INTEGER, goes INTEGER)");
sql.query("INSERT INTO accounts VALUES (?, NULL)").run(ANN); sql.query("INSERT INTO host_drives VALUES (?, ?, 'h', 'f', 1, NULL, NULL, NULL, NULL)").run(F, ANN);
const identity = await age.generateX25519Identity(), recipient = await age.identityToRecipient(identity), k = (await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"])) as CryptoKeyPair, b64 = (b: ArrayBuffer) => Buffer.from(b).toString("base64"), asked: string[] = [], limited: string[] = [];
const env = {
  FOLDERS: bucket(folders, false), NIGHTS: bucket(nights, true), SHARE_DB: { prepare: (q: string) => ({ first: async () => sql.query(q).get() }) }, LIMIT: { limit: async (o: { key: string }) => { limited.push(o.key); return { success: true }; } },
  SYNC_ACCOUNT: { idFromName: (n: string) => n, get: (n: string) => ({ volumeKeyRows: async ({ vid }: { vid: string }) => { asked.push(`${n} ${vid}`); return [{ vid, key_gen: 1, sealed: new Uint8Array([1, 2]).buffer }]; } }) },
  FOLDER_KEY: b64(await crypto.subtle.exportKey("pkcs8", k.privateKey)), RECIPIENT: recipient, FINGERPRINT: await fingerprint(recipient), SITE_ORIGIN: `${SITE}/`,
};
const at = (e: object) => new (Folders as unknown as new (ctx: unknown, env: unknown) => { folderSoon(v: unknown): Promise<boolean>; folderHeld(v: unknown): Promise<boolean> })({}, e), log = console.log;
const quiet = async <T>(f: () => Promise<T>) => { console.log = () => {}; try { return await f(); } finally { console.log = log; } };

for (const n of Object.keys(env)) { const less = { ...env, [n]: undefined }; ok(!(await at(less).folderHeld(F)) && !(await at(less).folderSoon(F)) && nights.size === 0, `without ${n}: no, and nothing written`); }
for (const [n, v] of [["SITE_SHUT", "1"], ["DATABASE_PUT_BACK", "1"], ["DATABASE_PUT_BACK", ""]]) ok(!(await at({ ...env, [n]: v }).folderHeld(F)) && !(await at({ ...env, [n]: v }).folderSoon(F)) && nights.size === 0, `while ${n} is "${v}": no`);
ok(!(await quiet(() => at({ ...env, FINGERPRINT: sha("another") }).folderHeld(F))) && !nights.size, "a public key that isn't the one it knows: no");
ok((await at({ ...env, SITE_SHUT: "0", DATABASE_PUT_BACK: "0" }).folderSoon(F)) && [...nights.keys()].join().startsWith(`soon/${F}/`), "about to be put away: its name is there", [...nights.keys()]);
ok(!(await at(env).folderHeld(F)) && ![...nights.keys()].some((n) => n.startsWith("folder/")), "held in the store, and the row doesn't know it yet: no"); sql.query("UPDATE host_drives SET held = ?, held_head = ?").run(HOLD, sha(head));
ok((await at(env).folderHeld(F)) && (await at(env).folderHeld(F)) && [...nights.keys()].filter((n) => n.endsWith("list.age")).length === 1, "held: one list, said twice", [...nights.keys()]);
const d = new age.Decrypter(); d.addIdentity(identity);
const it = await open([{ publicKey: b64(await crypto.subtle.exportKey("raw", k.publicKey)), kinds: ["folder"], from: "", ended: null }], { kind: "folder", site: SITE }, await d.decrypt(new Uint8Array(nights.get("folder/000000000001/list.age")!))), list = JSON.parse(it.text);
ok(list.volume === F && list.rows.wraps.length === 1 && asked.every((x) => x === `acct:${list.account} ${F}`) && !list.account.includes(ANN), "its list opens with the offline key, signed by this Worker's, with what opens the folder", [list, asked]);
ok(limited.length > 0 && limited.every((x) => x === `records:${ANN}`), "each call counts for its account", limited);
const r = await (main as { fetch(): Promise<Response> | Response }).fetch(); ok(r.status === 404 && (await r.text()) === "", "its fetch answers nothing");
console.log(`${count - bad} of ${count}`); process.exit(bad ? 1 : 0);
