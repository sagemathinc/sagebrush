// My files beside a site with a sign-in of its own (../my-files.ts): its settings, the copy before the database's steps, what it
// answers and what not, and a real key chain with a real folder's record, over its own port. The accounts' database is one
// that had only the first half of the steps, as an older site's.
//   bun web/cloud/portable/test/my-files.ts <run dir>
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { copyBefore, serve, settingsOf, type Settings } from "../my-files.ts";
import { migrate, migrationsOf } from "../migrate.ts";
import { readRecord, writeRecord } from "../disk-gate.ts";
import { insertAccount, issueSession, SESSION } from "../auth/store";
import * as E from "../../../workspace/e2e/core/index.mjs";
import { hpkeDouble as hpke } from "../../../workspace/e2e/hpke-double.mjs";
import { b64, idOfBytes, newId, random } from "../../../workspace/fleet/core/bytes.mjs";
import { keyFromSeed } from "../../../workspace/fleet/core/ed25519.mjs";
import { e2eCore } from "../../../workspace/e2e/core-ready.ts";
import { freePort } from "./free-port.ts";

e2eCore();
const dir = process.argv[2];
if (!dir) throw new Error("usage: my-files.ts <run dir>");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string, detail?: unknown) => { count++; if (!c) failures++; console.log(c ? "ok  " : "FAIL", what, c || detail === undefined ? "" : JSON.stringify(detail)); };
setTimeout(() => { console.log("FAIL the suite finished within 90 s"); process.exit(1); }, 90_000).unref();
const why = (f: () => unknown) => { try { f(); return "no error"; } catch (e) { return (e as Error).message; } }, whyNot = async (f: () => Promise<{ stop(): void }>) => { try { (await f()).stop(); return "it started"; } catch (e) { return (e as Error).message; } };
const sum = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");

// ---- an accounts' database with the steps up to 0025, and one account
const SITE = "https://site.example.test", port = freePort(), local = "http://localhost:4444", db = join(dir, "accounts.sqlite"), data = join(dir, "kept"), file = join(dir, "settings.json");
const share = await migrationsOf("share"), selfhost = await migrationsOf("selfhost"), LAST = share.findIndex((m) => m.name.startsWith("0027_"));
const d0 = new Database(db, { create: true });
d0.exec("PRAGMA journal_mode = WAL");
migrate(d0, [{ prefix: "share", files: share.slice(0, LAST) }, { prefix: "selfhost", files: selfhost }]);
const person = (d: Database, email: string) => {
  const id = insertAccount(d, { email, role: "user", actor: "host", v: null }), { g } = d.query("SELECT credential_generation AS g FROM selfhost_accounts WHERE account_id = ?").get(id) as { g: number };
  return { id, cookie: `${SESSION}=${(issueSession(d, { account_id: id, credential_generation: g }) as { token: string }).token}` };
};
const ann = person(d0, "ann@example.org");
d0.close();

// ---- the settings
const good: Settings = { site: SITE, local, port, accounts: db, data }, put = (v: unknown, mode = 0o600) => { rmSync(file, { force: true }); writeFileSync(file, typeof v === "string" ? v : JSON.stringify(v), { mode }); chmodSync(file, mode); return file; };
ok(why(() => settingsOf(join(dir, "none"))).includes("isn't there") && why(() => settingsOf(put(good, 0o644))).includes("0600") && why(() => settingsOf(put("{"))).includes("JSON"), "settings that are missing, that others can read, or that aren't JSON: refused");
const odd: [string, unknown][] = [["a word", { ...good, sitee: 1 }], ["site", { ...good, site: "http://site.example.test" }], ["site", { ...good, site: SITE + "/" }], ["site", { ...good, site: "https://localhost" }], ["local", { ...good, local: "localhost:4444" }], ["port", { ...good, port: "1" }], ["accounts", { ...good, accounts: join(dir, "no.sqlite") }], ["data", { ...good, data: "kept" }], ["key_box", { ...good, key_box: "on" }]];
ok(odd.every(([k, v]) => { const m = why(() => settingsOf(put(v))); return m.includes(k) && !m.includes("site.example"); }), "each that isn't right is named, and the site's address isn't said", odd.map(([, v]) => why(() => settingsOf(put(v)))));
ok(JSON.stringify(settingsOf(put(good))) === JSON.stringify(good), "right ones are taken");

// ---- check
const was = sum(db), run = (...a: string[]) => { const r = Bun.spawnSync(["bun", join(import.meta.dir, "../my-files.ts"), file, ...a]); return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() }; }, look = run("check");
ok(look.code === 0 && look.out.includes("share/0027_") && sum(db) === was && !existsSync(data), "check says which steps are to come, and changes nothing", look);

// ---- the first start: a copy, then the steps
const said: string[] = [], start = () => serve(settingsOf(file), (l) => said.push(l));
let s = await start();
const copies = () => readdirSync(join(data, "before-steps")), copy = new Database(join(data, "before-steps", copies()[0]), { readonly: true });
ok(copies().length === 1 && (statSync(join(data, "before-steps", copies()[0])).mode & 0o777) === 0o600 && !copy.query("SELECT 1 FROM portable_migrations WHERE name LIKE 'share/0027_%'").get() && !!copy.query("SELECT 1 FROM accounts WHERE account_id = ?").get(ann.id), "a start with steps to come keeps the database as it was before them, for its owner alone", copies());
copy.close();
ok(s.ran.length === share.length - LAST && s.ran[0].startsWith("share/0027_"), "…and runs just those steps", s.ran);
ok(!said.join("\n").includes("site.example"), "what it says doesn't name the site", said);

// ---- what it answers
const ask = async (method: string, p: string, body?: unknown, h: Record<string, string> = {}) => {
  const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { host: "localhost:4444", origin: local, cookie: ann.cookie, "content-type": "application/json", ...h }, body: body ? JSON.stringify(body) : undefined }), t = await r.text();
  let b: any = null; try { b = JSON.parse(t); } catch {}
  return { status: r.status, body: b as Record<string, any> | null };
};
const KEYS = "/api/sync/v1/e2e/chain";
const others = await Promise.all(["/", "/api/sync/v1/status", "/api/share/me", "/auth/login", "/api/relay/v1/chain", "/api/drive/v1/token"].map((p) => ask("GET", p)));
ok(others.every((r) => r.status === 404), "the rest of the sync service, sign-in and the relay's chain aren't here: 404", others);
ok((await ask("GET", KEYS + "?from=0", undefined, { host: "other.example.test" })).status === 421 && (await ask("GET", KEYS + "?from=0", undefined, { cookie: "" })).status === 401, "another Host is refused, and somebody not signed in");
ok((await ask("POST", KEYS, { entry: "x" }, { origin: "https://other.example.test" })).status === 403, "a change from another site's page is refused");
// (as a page does: a token for its session first)
const ownOf = async (cookie: string) => { const t = await ask("GET", "/api/cloud/v1/token", undefined, { cookie }); return t.status === 200 ? ask("GET", "/api/cloud/v1/own", undefined, { cookie, authorization: `Bearer ${t.body!.token}` }) : t; };
const own = await ownOf(ann.cookie);
ok(own.status === 200 && own.body?.vid === null, "an active account has My files, with nobody listing it", own);

// ---- a chain as a browser makes it
const ctx = { aud: E.AUDIENCES[0], account: idOfBytes(Uint8Array.from(Buffer.from(createHash("sha256").update("sagebrush-account\n" + ann.id).digest("hex").slice(0, 32), "hex"))) }, text = (b: Uint8Array) => new TextDecoder().decode(b);
const id = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem(), S = E.newEpochSecret(), rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud), signer = E.deviceSigner(id, sign);
const entry = await E.sealEntry(signer, E.nextBody(null, ctx, "genesis", { device: { id, name: "laptop", kind: "browser", sign: b64(sign.raw), kem: b64(kem.publicRaw) }, recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch: { n: 0, suite: 1, commit: await E.epochCommit(S, ctx.account, 0), keyring: null } }), sign, { recovery: rk.sign });
const next = (await E.applyChainEntry(null, entry, ctx)).state, wrappers: string[] = [];
for (const recipient of [{ kind: "device", id }, { kind: "recovery", id: ctx.account }]) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: { id, sign }, recipient, n: 0, S })));
const begun = await ask("POST", KEYS, { entry: text(entry), keyring: null, wrappers });
ok(begun.status === 201, "a browser begins the account's key chain", begun);

// ---- accounts that come and go while it runs, by the site's own sign-in
const beside = new Database(db), bob = person(beside, "bob@example.org"), bobs = () => ownOf(bob.cookie);
const in1 = await bobs();
beside.query("UPDATE accounts SET disabled = 1 WHERE account_id = ?").run(bob.id);
const in2 = await bobs();
beside.close();
ok(in1.status === 200 && (in2.status === 401 || in2.status === 403), "an account made meanwhile has it at once, and one that is disabled has it no more", [in1, in2]);
s.stop();

// ---- once more
s = await start();
const read = await ask("GET", KEYS + "?from=0");
ok(s.ran.length === 0 && copies().length === 1, "the next start runs no step, and makes no copy");
ok(read.status === 200 && read.body?.aud === ctx.aud && read.body?.entries?.length === 1, "…and the chain is there", read);
s.stop();

// ---- what stops a start
const same = sum(db), kept = copies().length;
put({ ...good, chains: E.AUDIENCES[1] });
ok((await whyNot(start)).includes("signed for") && run("check").code === 3 && sum(db) === same && copies().length === kept, "chains under another name than the settings': it doesn't start, nor is check content, and nothing is changed");
put(good);
renameSync(join(data, "url.key"), join(dir, "url.key"));
ok((await whyNot(start)).includes("url.key") && !existsSync(join(data, "url.key")), "the key of its addresses gone, and files there: it doesn't start, and makes no new one");
renameSync(join(dir, "url.key"), join(data, "url.key"));
const none = new Database(join(dir, "other.sqlite"), { create: true });
none.exec("CREATE TABLE accounts (account_id TEXT)");
none.close();
put({ ...good, accounts: join(dir, "other.sqlite") });
ok((await whyNot(start)).includes("no record of its steps"), "a database that keeps no record of its steps: it doesn't start");

for (const [what, text] of [["empty", ""], ["cut short", "0123abcd"]]) {
  renameSync(join(data, "url.key"), join(dir, "url.key"));
  writeFileSync(join(data, "url.key"), text, { mode: 0o600 });
  put(good);
  ok((await whyNot(start)).includes("whole key") && run("check").code === 3 && readFileSync(join(data, "url.key"), "utf8") === text, `that key ${what}: it doesn't start, and check says so`);
  renameSync(join(dir, "url.key"), join(data, "url.key"));
}

// ---- one program for a folder, and what a start does after one that was killed or a disk error: a folder of its own, by the program
const K = join(dir, "k"), D = join(K, "kept"), port2 = freePort(), every = () => readdirSync(D, { recursive: true }).map(String).filter((f) => statSync(join(D, f)).isFile()).sort().map((f) => `${f} ${sum(join(D, f))}`).join("\n");
mkdirSync(K);
cpSync(db, join(K, "accounts.sqlite"));
put({ site: SITE, local, port: port2, accounts: join(K, "accounts.sqlite"), data: D });
const program = async () => {
  const p = Bun.spawn(["bun", join(import.meta.dir, "../my-files.ts"), file], { stdout: "pipe", stderr: "pipe" });
  let out = "";
  for await (const x of p.stdout) { out += new TextDecoder().decode(x); if (out.includes("My files: on")) break; }
  return { p, out };
};
const one = await program(), put1 = await fetch(`http://127.0.0.1:${port2}${KEYS}`, { method: "POST", headers: { host: "localhost:4444", origin: local, cookie: ann.cookie, "content-type": "application/json" }, body: JSON.stringify({ entry: text(entry), keyring: null, wrappers }) });
const before = every(), two = run();
ok(put1.status === 201 && two.code === 3 && two.out.includes("serves this data folder already") && every() === before, "a second start while one serves: it says so, and no file of the folder is changed", [put1.status, two]);
one.p.kill("SIGKILL");
await one.p.exited;
const left = readRecord(join(D, "state"))?.state, again = await program(), chain = await (await fetch(`http://127.0.0.1:${port2}${KEYS}?from=0`, { headers: { host: "localhost:4444", origin: local, cookie: ann.cookie } })).json() as { entries?: unknown[] };
ok(left === "armed" && again.out.includes("are on the disk as written") && chain.entries?.length === 1, "one that was killed as it had written: the next start compares the folder with the disk, checks it, and serves", [left, again.out, chain]);
again.p.kill("SIGTERM");
ok((await again.p.exited) === 0 && readRecord(join(D, "state"))?.state === "clean", "one that is asked to stop leaves nothing to look into");
writeRecord(join(D, "state"), { ...readRecord(join(D, "state"))!, state: "poisoned", at: new Date().toISOString(), reason: "a made-up disk error" });
const bad = every(), no = run();
ok(no.code === 3 && no.out.includes("a made-up disk error") && readRecord(join(D, "state"))?.state === "poisoned" && every() === bad, "after a disk error it doesn't start before the computer did, and the record stays", no);

// ---- a copy takes the log in
const w = new Database(join(dir, "log.sqlite"), { create: true });
w.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE t (a, b BLOB); INSERT INTO t VALUES (1, x'00ff'), ('two', NULL)");
const logged = statSync(join(dir, "log.sqlite-wal")).size, c = new Database(copyBefore(join(dir, "log.sqlite"), join(dir, "copies")), { readonly: true });
ok(logged > 0 && (c.query("SELECT count(*) AS n FROM t").get() as { n: number }).n === 2, "what is only in the database's log is in the copy too");
c.close(); w.close();

console.log(failures ? `my-files: ${failures} of ${count} failed` : `my-files: all ${count} passed`);
process.exit(failures ? 1 : 0);
