// The second copy's program (../second-copy.ts) as it is started: from its settings' file, over real connections to a small S3 server of the
// test's own that gives each key only its rights, with real age encryption.  A folder that was put away is copied, its word is
// taken, its list opens with the offline key; what's wrong with the settings is said without a value of theirs.
//   bun web/cloud/portable/test/second-copy.ts <run dir>
import * as age from "age-encryption";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lookAt, ownFile, settingsOf, start } from "../second-copy.ts";
import { hearFolder, writeFolder } from "../../records/folder.ts";
import { siteBucket } from "../../records/doors.ts";
import { fingerprint } from "../../records/night.ts";
import { open } from "../../records/signed.ts";
import type { S3Config } from "../r2-s3.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: second-copy.ts <run dir>");
rmSync(dir, { recursive: true, force: true }); mkdirSync(join(dir, "state"), { recursive: true });
let bad = 0, count = 0;
const ok = (c: unknown, what: string, detail?: unknown) => { count++; if (!c) bad++; console.log(`${c ? "ok" : "FAIL"}  ${what}${c ? "" : `  ${JSON.stringify(detail)}`}`); };
const sha = (b: string | Uint8Array) => createHash("sha256").update(b).digest("hex"), md5 = (b: Uint8Array) => createHash("md5").update(b).digest("hex"), b64 = (b: ArrayBuffer) => Buffer.from(b).toString("base64");

// ---- the stores: by bucket, name -> bytes; each key's rights
const stores: Record<string, Map<string, Buffer>> = Object.fromEntries(["cloud", "share", "folders", "nights", "files", "records"].map((n) => [n, new Map()]));
const rights: Record<string, { buckets: string[]; may: string[] }> = { reader: { buckets: ["cloud", "share", "folders", "nights"], may: ["list", "get"] }, adder: { buckets: ["files", "records"], may: ["list", "put"] }, writer: { buckets: ["nights"], may: ["list", "get", "put"] } }, denied: string[] = [];
let hang: (() => Response | Promise<Response>) | null = null;
const server = Bun.serve({ idleTimeout: 0, port: 0, hostname: "127.0.0.1", async fetch(r) {
  const u = new URL(r.url), [, b, ...rest] = u.pathname.split("/").map(decodeURIComponent), name = rest.join("/"), key = rights[/Credential=([^/]+)/.exec(r.headers.get("authorization") ?? "")?.[1] ?? ""], need = u.searchParams.has("list-type") ? "list" : r.method.toLowerCase(), at = stores[b];
  if (!key?.buckets.includes(b) || !key.may.includes(need)) { denied.push(`${need} ${b}`); return new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 }); }
  if (need === "list") return new Response(`<R>${[...at.keys()].sort().filter((n) => n.startsWith(u.searchParams.get("prefix") ?? "")).map((n) => `<Contents><Key>${n}</Key><Size>${at.get(n)!.length}</Size><ETag>"${md5(at.get(n)!)}"</ETag><LastModified>2026-01-01T00:00:00.000Z</LastModified></Contents>`).join("")}<IsTruncated>false</IsTruncated></R>`);
  if (need === "put") { const body = Buffer.from(await r.arrayBuffer()); at.set(name, body); return new Response("", { headers: { etag: `"${md5(body)}"` } }); }
  if (hang && b === "nights") return hang();
  const f = at.get(name);
  return f ? new Response(new Uint8Array(f), { headers: { etag: `"${md5(f)}"`, "content-length": String(f.length) } }) : new Response("", { status: 404 });
} });
const s3 = (bucket: string, accessKeyId: string): S3Config => ({ endpoint: `http://127.0.0.1:${server.port}`, bucket, region: "here", accessKeyId, secretAccessKey: `secret of ${accessKeyId}` });

// ---- the site: one folder that was put away
const SITE = "https://site.example", ANN = sha("ann"), F = `v_${"f".repeat(21)}a`, identity = await age.generateX25519Identity(), recipient = await age.identityToRecipient(identity);
const pair = async () => { const k = (await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"])) as CryptoKeyPair; return { key: b64(await crypto.subtle.exportKey("pkcs8", k.privateKey)), pub: b64(await crypto.subtle.exportKey("raw", k.publicKey)) }; };
const ours = await pair(), copier = await pair(), good = (publicKey: string) => [{ publicKey, from: "1970-01-01T00:00:00.000Z", ended: null }];
const put = (d: string, b: string) => { const h = sha(b); stores.folders.set(`vols/${F}/repo/${d}${d === "data/" ? `${h.slice(0, 2)}/` : ""}${h}`, Buffer.from(b)); return h; };
stores.folders.set(`vols/${F}/repo/config`, Buffer.from("config")); put("keys/", "key"); put("data/", "x".repeat(100_000));
const head = Buffer.from(JSON.stringify({ snapshot: put("snapshots/", "snapshot"), generation: 1, index: [put("index/", "index")] })); stores.folders.set(`vols/${F}/HEAD`, head); stores.folders.set(`_sb/places/${F}.json`, Buffer.from("{}"));
const sql = new Database(":memory:"); sql.exec("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
const encrypt = async (to: string, b: Uint8Array) => { const e = new age.Encrypter(); e.addRecipient(to); return e.encrypt(b); };
const wrote = await writeFolder({
  buckets: { cloud: siteBucket(s3("cloud", "reader")), share: siteBucket(s3("share", "reader")), folders: siteBucket(s3("folders", "reader")) }, volume: F, head: sha(head), rows: async () => ({ account: ANN, drive: { volume: F, account_id: ANN, host: "h", created: 1 }, wraps: [] }),
  store: { add: async (n, b) => void stores.nights.set(n, Buffer.from(b)), get: async (n) => stores.nights.get(n) ?? null, names: async (p) => [...stores.nights.keys()].filter((n) => n.startsWith(p)), uploaded: async () => new Date() },
  lock: { recipient, fingerprint: await fingerprint(recipient), encrypt }, db: { prepare: (q) => ({ first: async () => sql.query(q).get() }) }, signingKey: ours.key, site: SITE,
});
ok(wrote?.number === 1, "the site writes the folder down", wrote);
const held: string[] = [], asked: string[] = []; let no = 0;
const net = (async (url: string, init: RequestInit) => {
  asked.push(new URL(url).pathname);
  if (url === `${SITE}/api/share/me`) return new Response('{"error":{"code":"signed_out"}}', { status: 401 });
  if (url !== `${SITE}/api/copy/v1/here`) return new Response("", { status: 404 });
  if (no) return new Response("{}", { status: no });
  return Response.json({ here: await hearFolder({ keys: good(copier.pub), site: SITE, now: () => new Date(), shut: async () => false, here: async (f, h) => { held.push(`${f} ${h}`); return true; } }, new Uint8Array(await new Request(url, init).arrayBuffer())) });
}) as unknown as typeof fetch;

// ---- started
const settings = { site: SITE, fingerprint: await fingerprint(recipient), recipient, word_key: copier.key, from: Object.fromEntries(["cloud", "share", "folders", "nights"].map((n) => [n, s3(n, "reader")])), to: { files: s3("files", "adder"), records: s3("records", "adder") } }, file = join(dir, "settings.json"), state = join(dir, "state");
writeFileSync(file, JSON.stringify(settings), { mode: 0o600 });
let rounds = 0;
await start(file, state, { fetch: net, stop: () => rounds >= 3, sleep: async () => void rounds++ });
const of = [...stores.folders].filter(([n]) => n.startsWith("vols/") && !n.endsWith("/HEAD") && !n.endsWith("/config"));
ok(of.length === 4 && of.every(([n, b]) => stores.files.get(n)?.equals(b)), "every file of it is in the copy, byte for byte", [...stores.files.keys()]);
ok(held.length >= 1 && held.every((h) => h === `${F} ${sha(head)}`), "the site took the word for this very version", held);
const d = new age.Decrypter(); d.addIdentity(identity);
const list = await open(good(ours.pub), { kind: "folder", site: SITE }, await d.decrypt(new Uint8Array(stores.records.get("folder/000000000001/list.age")!)));
ok(JSON.parse(list.text).volume === F, "its list opens with the offline key, and is the site's own");
const small = [...stores.files].find(([n]) => n.startsWith(`_sb/places/`)), e = new age.Decrypter(); e.addIdentity(identity);
ok(small && Buffer.from(await e.decrypt(new Uint8Array(small[1]))).toString() === "{}", "what no browser had encrypted is encrypted there");
ok(denied.length === 0, "it asked for nothing that its keys don't give", denied);
const status = JSON.parse(readFileSync(join(state, "status.json"), "utf8"));
ok(status.v === 1 && status.folders.copied === 1 && status.site === "open" && (statSync(join(state, "status.json")).mode & 0o077) === 0, "its status is written, for nobody else to read", status);
ok(!existsSync(join(state, "alarm.txt")), "no alarm");
const said = readFileSync(join(state, "status.json"), "utf8");
ok(!said.includes("secret of") && !said.includes(copier.key) && !said.includes(ANN), "and it holds no key and no account");

// (a store that refuses: heard once it has lasted, and gone again after)
writeFileSync(join(state, "status.json"), JSON.stringify({ ...status, hours: { ...status.hours, newest: Date.now() - 4 * 3600_000 } })); rounds = 0;
await start(file, state, { fetch: net, stop: () => rounds >= 1, sleep: async () => void rounds++ });
ok(/^No hour's list has come from the site for 4 hours\.\n$/.test(readFileSync(join(state, "alarm.txt"), "utf8")), "what a person must hear is in alarm.txt");
stores.nights.set("standing/000000000001.age", Buffer.from("list")); rounds = 0;
await start(file, state, { fetch: net, stop: () => rounds >= 3, sleep: async () => void rounds++ });
ok(!existsSync(join(state, "alarm.txt")) && stores.records.has("standing/000000000001.age"), "and is gone once it's over");

// (one that takes the question and never answers, and one that stops in the middle: given up, and the program goes on)
for (const [how, q] of [["never answers", () => new Promise<Response>(() => {})], ["stops in the middle", () => new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(3)) }), { headers: { etag: '"x"', "content-length": "7" } })]] as [string, () => Response | Promise<Response>][]) {
  hang = q; rounds = 0; const t = Date.now(); stores.nights.set("standing/000000000002.age", Buffer.from("list 2")); stores.records.delete("standing/000000000002.age");
  await start(file, state, { fetch: net, quiet: 150, stop: () => rounds >= 1, sleep: async () => void rounds++ });
  const s = JSON.parse(readFileSync(join(state, "status.json"), "utf8")); ok(s.hours.failed && Date.now() - t < 30_000 && !stores.records.has("standing/000000000002.age"), `a store that ${how} is given up`, s);
}
hang = null; rounds = 0; await start(file, state, { fetch: net, quiet: 5000, stop: () => rounds >= 1, sleep: async () => void rounds++ });
ok(stores.records.get("standing/000000000002.age")?.toString() === "list 2", "and once it answers, all is copied");

// (a word that the site refuses: by its number, so that whoever looks knows more)
for (const at of [stores.files, stores.records]) for (const n of [...at.keys()]) if (n.startsWith("here/")) at.delete(n);
no = 403; rounds = 0; await start(file, state, { fetch: net, stop: () => rounds >= 1, sleep: async () => void rounds++ }); no = 0;
ok(JSON.parse(readFileSync(join(state, "status.json"), "utf8")).folders.waits[0]?.why === "the site answered 403 to the copier's word", "a refused word is said by the answer's number", readFileSync(join(state, "status.json"), "utf8"));

// ---- the settings
const refused = (f: () => unknown): string => { try { f(); return ""; } catch (x) { return (x as Error).message; } }, but = (o: object) => refused(() => settingsOf(JSON.stringify({ ...settings, ...o })));
ok(settingsOf(JSON.stringify(settings)).site === SITE, "good settings are taken");
for (const [o, says] of [[{ site: "http://site.example" }, /^site isn't/], [{ site: `${SITE}/` }, /^site isn't/], [{ fingerprint: "x" }, /^fingerprint/], [{ recipient: identity }, /^recipient/], [{ word_key: "-" }, /^word_key/], [{ more: 1 }, /isn't known/], [{ to: { files: settings.to.files } }, /^to has no records/],
  [{ to: { ...settings.to, files: { ...settings.to.files, endpoint: "http://other.example" } } }, /^to\.files: endpoint/], [{ to: { ...settings.to, files: { ...settings.to.files, secretAccessKey: "" } } }, /^to\.files has an empty/],
  [{ to: { ...settings.to, files: s3("files", "reader") } }, /is one of the site's too/], [{ to: { ...settings.to, files: s3("cloud", "adder") } }, /is one of the site's too/], [{ to: { files: s3("files", "adder"), records: s3("files", "adder") } }, /same one/]] as [object, RegExp][]) {
  const m = but(o); ok(says.test(m) && !m.includes("secret of") && !m.includes(identity), `refused: ${says.source}`, m);
}
ok(refused(() => settingsOf("{")) === "the settings aren't JSON", "refused: no JSON");
chmodSync(file, 0o640); ok(/chmod 600/.test(refused(() => ownFile(file))), "refused: a file that others can read"); chmodSync(file, 0o600);
symlinkSync("/etc/passwd", join(dir, "theirs")); ok(/chmod 600/.test(refused(() => ownFile(join(dir, "theirs")))), "refused: somebody else's file");
for (const [r, says] of [[() => new Response('{"error":{"code":"shut"}}', { status: 503 }), "shut"], [() => new Response("", { status: 503 }), "it answers 503"], [() => new Response("<html>", { status: 200 }), "it answers 200"], [() => new Response("{}", { status: 200 }), "open"], [() => { throw new Error("x"); }, "no answer"]] as [() => Response, string][]) ok((await lookAt(SITE, (async () => r()) as unknown as typeof fetch)()) === says, `how the site stands: ${says}`);

server.stop(true);
console.log(`${count - bad} of ${count}`);
process.exit(bad ? 1 : 0);
