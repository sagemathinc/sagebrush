// A self-hosted site's place for its people's hosts' folders (../host-drives.ts, web/cloud/hostdrive) on the whole
// site's server, over real connections, with a host's own saving (host/src/drive): off unless asked for; who may have
// one; what a host's grant and its credentials can do, and when they end; what the person's browser reads; the limit;
// and removing a copy, by the person and with the account.
//   bun web/cloud/portable/test/host-drives.ts <run dir>
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startSyncServer, type SyncServerOptions } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { portableEnv } from "../workers-shim";
import { PortableAssets } from "../assets";
import { buildAssetManifest } from "../asset-manifest";
import { insertAccount, issueSession, SESSION } from "../auth/store";
import { idOf, signer } from "../../../../host/src/relay/wire.ts";
import { accessText, handleHostDrive, hostDriveScheduled, purgeHostDrives, READABLE, readingGoesOn, type HostDriveEnv } from "../../hostdrive/server.ts";
import { bindPurge, disableAccount, enableAccount, handleShare, scheduled } from "../../share/server.ts";
import { drivesProblem } from "../cli";
import { startHostDrives } from "../host-drives";
import { Drive } from "../../../../host/src/drive/drive.ts";
import { Pace, sign, VolumeStore, type Creds } from "../../../../host/src/drive/s3.ts";
import { openCopy } from "../../../workspace/copy-reader.ts";
import { freePort } from "./free-port.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: host-drives.ts <run dir>");
rmSync(dir, { recursive: true, force: true });
for (const d of ["assets", "data", "state", "host", "work"]) mkdirSync(join(dir, d), { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string, detail?: unknown) => {
  count++;
  if (!c) failures++;
  console.log(c ? "ok  " : "FAIL", what, c || detail === undefined ? "" : JSON.stringify(detail));
};
const until = async (f: () => unknown, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await f()) return true; return false; };
setTimeout(() => { console.log("FAIL the suite finished within 120 s"); process.exit(1); }, 120_000).unref();

writeFileSync(join(dir, "assets/index.html"), "<h1>home</h1>");
writeFileSync(join(dir, "assets/404.html"), "<p>404</p>");
const assets = new PortableAssets(join(dir, "assets"), await buildAssetManifest(join(dir, "assets")));
const port = freePort();
const origin = `http://127.0.0.1:${port}`;
// (a server fills the Workers' one env and freezes it, once a process; here several start in turn, each filling it anew)
const freeze = Object.freeze;
Object.freeze = (<T>(o: T) => (o === portableEnv ? o : freeze(o))) as typeof Object.freeze;
type Server = Awaited<ReturnType<typeof startSyncServer>>;
const start = (drives: SyncServerOptions["drives"], more: Partial<SyncServerOptions> = {}): Promise<Server> => startSyncServer({
  port, dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket: new PortableDiskBucket(join(dir, "bucket")),
  auth: { mode: "builtin", origin },
  site: { origin, filesOrigin: "http://files.localhost:1", assets, engines: new PortableDiskBucket(join(dir, "engines")), filesPort: 0, dailyHourUtc: 24 },
  vars: { SESSION_KEY: "drives", SYNC_URL_KEY: "u", DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 5 * 2 ** 30, max_file_bytes: 50 * 2 ** 20 }) },
  drives, ...more,
});
const stop = async (s: Server) => { await s.drives?.stop(); for (const k of Object.keys(portableEnv)) delete portableEnv[k]; s.server.stop(true); s.filesServer?.stop(true); s.runtime.closeAll(); s.d1.db.close(); };
const files = (d: string): string[] => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)])) : []);
const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const at = (p: string, init: RequestInit = {}) => fetch(origin + p, { redirect: "manual", ...init });
const post = (p: string, body: unknown, cookie: string, headers: Record<string, string> = {}) => at("/api/drive/v1/" + p, { method: "POST", headers: { origin, cookie, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const get = (p: string, cookie: string, headers: Record<string, string> = {}) => at("/api/drive/v1/" + p, { headers: { cookie, ...headers } });
const asHost = (grant: string) => at("/api/drive/v1/token", { method: "POST", headers: { authorization: `Bearer ${grant}` }, body: "{}" });
/** "Delete the copy", the seven days over (the day it goes put into the past), and the daily job: whether it's gone. */
const gone = async (host: string, cookie: string, env: unknown = portableEnv, meanwhile = async () => {}): Promise<{ status: number; days: number; done: boolean }> => {
  const r = await post("hosts/delete", { host }, cookie), a = r.ok ? ((await r.json()) as { asked: number; goes: number }) : { asked: 0, goes: 0 };
  const v = (s.d1.db.query("SELECT volume FROM host_drives WHERE host = ? AND goes = ? AND deleting IS NULL").get(host, a.goes) as { volume: string } | null)?.volume ?? "";
  await meanwhile();
  s.d1.db.query("UPDATE host_drives SET goes = 1 WHERE volume = ?").run(v);
  await hostDriveScheduled(env as never).catch(() => {});
  return { status: r.status, days: (a.goes - a.asked) / 86400, done: v !== "" && !s.d1.db.query("SELECT 1 FROM host_drives WHERE volume = ?").get(v) };
};
const HOST = "a".repeat(26), OTHER = "b".repeat(26);

// ---- off unless asked for
let s = await start(undefined);
const person = (email: string) => {
  const id = insertAccount(s.d1.db, { email, role: "user", actor: "host", v: null });
  return { id, signIn: () => {
    const { credential_generation } = s.d1.db.query("SELECT credential_generation FROM selfhost_accounts WHERE account_id = ?").get(id) as { credential_generation: number };
    return `${SESSION}=${(issueSession(s.d1.db, { account_id: id, credential_generation }) as { token: string }).token}`;
  } };
};
const ann = person("ann@example.org"), bob = person("bob@example.org"), cat = person("cat@example.org"), dan = person("dan@example.org"), annC = ann.signIn(), bobC = bob.signIn();
ok((await get("hosts", annC)).status === 404 && (await post("hosts", { host: HOST }, annC)).status === (await at("/api/nothing/here", { method: "POST", headers: { origin, cookie: annC }, body: "{}" })).status && (await at("/sb-store/s3/sb/x")).status === 404, "off unless asked for: its routes and the store aren't there (as any path the site doesn't know)");
await stop(s);
ok(/own origin/.test(await start({ accounts: "*", store_key: key(), admin_key: key() }, { site: undefined }).then(() => "started", (e) => String(e.message))), "on without a site origin: refused at start");
ok(drivesProblem(undefined) === null && drivesProblem({ on: true, accounts: "*", store_key: key(), admin_key: key() }) === null
  && [{ on: true, accounts: [], store_key: key(), admin_key: key() }, { on: "yes", accounts: "*", store_key: key(), admin_key: key() }, { on: true, accounts: "*", store_key: "short", admin_key: key() }, { on: true, accounts: "*", admin_key: key() }, { on: true, accounts: "*", store_key: key(), admin_key: key(), bytes: -1 }, null].every((d) => drivesProblem(d)), "config.json's part is checked: no list, no key, a wrong size are refused, never taken as everyone");

// ---- on, for those named
const drives = { accounts: ["ann@example.org", "cat@example.org", "dan@example.org"], store_key: key(), admin_key: key(), bytes: 5_000_000, makes: [1000, 60] as [number, number] };
s = await start(drives);
ok((await get("hosts", bobC)).status === 403 && (await post("hosts", { host: HOST }, bobC)).status === 403, "an account that isn't named: refused");
ok((await get("hosts", "")).status === 401 && (await post("hosts", { host: HOST }, "")).status === 401, "nobody signed in: refused");
ok((await post("hosts", { host: HOST }, annC, { origin: "https://evil.example" })).status === 403 && (await post("hosts", { host: "../x" }, annC)).status === 400, "another site's page, a host that isn't one: refused");
const made = (await (await post("hosts", { host: HOST }, annC)).json()) as { volume: string; grant: string; limit: number };
ok(/^hd_[\w-]{43}$/.test(made.grant) && made.limit === 5_000_000, "the person's browser: a volume and a grant for the host", { ...made, grant: "…" });
const listed = (await (await get("hosts", annC)).json()) as { hosts: { host: string; on: boolean }[] };
ok(listed.hosts.length === 1 && listed.hosts[0].host === HOST && !listed.hosts[0].on && !JSON.stringify(listed).includes(made.grant), "listed, without the grant", listed);
ok(!JSON.stringify(s.d1.db.query("SELECT * FROM host_drives").all()).includes(made.grant), "the site keeps its hash only");
const two = await Promise.all([1, 2, 3].map(() => post("hosts", { host: OTHER }, annC).then((r) => r.json() as Promise<{ volume: string }>)));
ok(new Set(two.map((x) => x.volume)).size === 1, "asked three times at once: one volume", two.map((x) => x.volume));

// ---- made by whom, and ended only by the one that has the last grant
{
  const X = "f".repeat(26), of = async (r: Response) => (await r.json()) as { volume: string; grant: string; made: boolean };
  const a = await of(await post("hosts", { host: X }, annC)), b = await of(await post("hosts", { host: X }, annC));
  ok(a.made === true && b.made === false && a.volume === b.volume, "whether this request made the volume is said", [a.made, b.made]);
  const three = await Promise.all([1, 2, 3].map(async () => of(await post("hosts", { host: "g".repeat(26) }, annC))));
  ok(three.filter((x) => x.made).length === 1, "asked three times at once: one of them did", three.map((x) => x.made));
  const past = [await post("hosts/delete", { host: X, grant: a.grant }, annC), await post("hosts/off", { host: X, grant: a.grant }, annC)].map((r) => r.status);
  ok(past.join() === "409,409" && (await asHost(b.grant)).status === 200 && (await post("hosts/off", { host: X, grant: "x" }, annC)).status === 400, "ended or deleted with a grant that isn't the last: refused, and the last one goes on", past);
  ok((await post("hosts/delete", { host: X, grant: b.grant }, annC)).status === 200 && (await asHost(b.grant)).status === 401 && (await post("hosts/delete", { host: "g".repeat(26) }, annC)).status === 200, "with the last one, or without any: done");
  ok((await gone(X, annC)).done && (await gone("g".repeat(26), annC)).done, "…and both are gone when their days are over");
  // (a store that answers a listing with something else: nothing is taken as gone)
  const c = await of(await post("hosts", { host: X }, annC));
  const odd = { ...portableEnv, DRIVE_STORE: { fetch: async (r: Request) => (new URL(r.url).search.includes("list-type") ? new Response("<html>ok</html>") : (portableEnv as never as HostDriveEnv).DRIVE_STORE!.fetch(r)) } };
  const r = await gone(X, annC, odd);
  ok(r.status === 200 && !r.done && !!s.d1.db.query("SELECT 1 FROM host_drives WHERE volume = ? AND deleting IS NOT NULL").get(c.volume), "a listing that isn't one: the copy isn't taken as removed, and stays to be", r);
  s.d1.db.query("DELETE FROM host_drives WHERE volume = ?").run(c.volume);
}

// ---- its store somewhere else on the site
{
  const d2 = startHostDrives(join(dir, "elsewhere"), origin, { accounts: "*", store_key: "s".repeat(43), admin_key: "a".repeat(43), path: "/other-store" });
  const to = (p: string) => d2.fetch(new Request(origin + p));
  ok((await to("/sb-store/s3/x")) === null && (await to("/other-store/v1/volumes"))?.status === 404 && (await to("/other-store/s3/b/k"))?.status === 403, "the store at a path of the site's own choosing: there, its S3 side only");
  await d2.stop();
}

// ---- a host saves, the browser reads
const W = join(dir, "work");
writeFileSync(join(W, "notes.txt"), "from the host\n");
const saving = (grant: string, volume = made.volume, d = "host") => { const x = new Drive({ dir: join(dir, d), host: HOST, home: dir, log: () => {}, times: { quiet: 200, gap: 100, start: 200, retry: 300, retryMost: 600 } }); x.on({ folder: W, site: origin, volume, grant, git: false, skip: [], rate: 0 }); return x; };
let D = saving(made.grant);
ok(await until(() => D.status().saved?.files === 1), "a host with the grant saves its folder", D.status());
const reader = async (cookie: string, host = HOST, asked: string[] = []) => {
  const object = async (k: string) => { asked.push(k); const r = await get(`object?host=${host}&key=${encodeURIComponent(k)}`, cookie); if (!r.ok) throw Object.assign(new Error(`${k}: ${r.status}`), { status: r.status }); return new Uint8Array(await r.arrayBuffer()); };
  const head = JSON.parse(new TextDecoder().decode(await object("HEAD"))) as { snapshot: string; index: string[] };
  const copy = await openCopy({ password: D.access().password, object, keys: async () => ((await (await get(`keys?host=${host}`, cookie)).json()) as { keys: string[] }).keys });
  await copy.at(head);
  return { list: (p = "") => copy.list(p), read: async (p: string) => new TextDecoder().decode(await copy.read(p)) };
};
{
  const r = await reader(annC);
  ok((await r.read("notes.txt")) === "from the host\n", "the person's browser reads it through the site, with the host's password");
  const asked: string[] = [], twice = await reader(annC, HOST, asked);
  ok((await Promise.all([twice.read("notes.txt"), twice.read("notes.txt")])).every((t) => t === "from the host\n") && new Set(asked).size === asked.length, "a file asked for twice at once is fetched once", asked.map((k) => k.slice(0, 14)));
  const h = await get(`object?host=${HOST}&key=HEAD`, annC), e = h.headers.get("etag")!;
  ok(h.headers.get("content-disposition") === "attachment" && h.headers.get("x-content-type-options") === "nosniff" && /sandbox/.test(h.headers.get("content-security-policy") ?? "") && h.headers.get("cache-control") === "no-store" && !h.headers.has("set-cookie"), "as bytes to download, never shown as a page of the site", [...h.headers]);
  ok((await get(`object?host=${HOST}&key=HEAD`, annC, { "if-none-match": e })).status === 304, "an unchanged HEAD: 304");
  ok((await get(`object?host=${HOST}&key=HEAD`, "")).status === 401 && (await get(`object?host=${HOST}&key=HEAD`, bobC)).status === 403, "nobody else does");
  const bad = ["", "HEAD/../x", "bases/a.json", "TRASH", "repo/keys/", "repo/data/aa/" + "b".repeat(64), "../v_other/HEAD", "repo/config?x=1", "HEAD\n"];
  ok(bad.every((k) => !READABLE.test(k)) && (await Promise.all(bad.map((k) => get(`object?host=${HOST}&key=${encodeURIComponent(k)}`, annC)))).every((r2) => r2.status === 400) && (await get(`object?host=${"c".repeat(26)}&key=HEAD`, annC)).status === 404, "nor anything but the copy's own objects, or a host that has none");
}

// ---- what the host's access can do
const creds = async (grant: string) => (await (await asHost(grant)).json()) as Creds;
const storeOf = (c: Creds, volume: string) => new VolumeStore({ volume, creds: async () => c, pace: new Pace(0) });
const refused = (p: Promise<unknown>) => p.then(() => null, (e) => e.code as string);
const c1 = await creds(made.grant);
{
  ok(c1.expires - Date.now() / 1000 <= 3600 && c1.expires - Date.now() / 1000 > 3000, "its credentials last no longer than they should");
  ok((await refused(storeOf(c1, two[0].volume).get("HEAD"))) === "AccessDenied" && (await refused(storeOf(c1, two[0].volume).create("repo/x", new Uint8Array(1)))) === "AccessDenied", "they're for its own volume, no other of the account's");
  const del = await fetch(`${c1.endpoint}/${c1.bucket}/vols/${made.volume}/HEAD`, { method: "DELETE" });
  ok(del.status === 403 && (await storeOf(c1, made.volume).create("HEAD", new Uint8Array(1))) === false, "nothing is deleted or replaced with them");
  ok((await asHost("hd_" + "x".repeat(43))).status === 401 && (await asHost("")).status === 401 && (await at("/sb-store/v1/tokens", { method: "POST", body: "{}" })).status === 404, "no grant, no access; and the store's admin side isn't reachable from outside");
}
{
  // (the limit)
  const big = await refused(storeOf(c1, made.volume).create("repo/data/big", new Uint8Array(6_000_000)));
  ok(big === "QuotaExceeded" && (await (await reader(annC)).read("notes.txt")) === "from the host\n", "past its limit a write is refused, and what's saved is still read", big);
}
{
  // (a new grant ends the one before)
  const c0 = await creds(made.grant), wrote = await storeOf(c0, made.volume).create("repo/x1", new Uint8Array(1)).then(() => true, () => false);
  const g2 = ((await (await post("hosts", { host: HOST }, annC)).json()) as { volume: string; grant: string });
  const waits = await storeOf(c0, made.volume).create("repo/x2", new Uint8Array(1)).then(() => true, () => false), taken = (await asHost(g2.grant)).ok;
  ok(wrote && waits && taken && (await refused(storeOf(c0, made.volume).create("repo/x3", new Uint8Array(1)))) === "AccessDenied" && (s.d1.db.query("SELECT fence_owed AS f FROM host_drives WHERE volume = ?").get(made.volume) as { f: unknown }).f === null, "turned on again: once the host uses the new grant, what was given out under the one before writes nothing more");
  ok(g2.volume === made.volume && (await asHost(made.grant)).status === 401 && (await asHost(g2.grant)).ok, "turned on again: the same volume, a new grant, the old one over");
  D.close(); D = saving(g2.grant);
  writeFileSync(join(W, "more.txt"), "more\n");
  ok(await until(() => D.status().saved?.files === 2), "and saving goes on");
  // (a grant to put the copy back somewhere: it reads, and nothing else, and it isn't the host's)
  const again = async () => (await (await post("hosts/restore", { host: HOST }, annC)).json()) as { volume: string; grant: string; until: number };
  const r1 = await again(), rc = await creds(r1.grant), used = () => (s.d1.db.query("SELECT last_used AS t FROM host_drives WHERE volume = ?").get(made.volume) as { t: number }).t;
  ok(/^hr_[\w-]{43}$/.test(r1.grant) && r1.volume === made.volume && r1.until > Date.now() / 1000 && !!(await storeOf(rc, made.volume).get("HEAD")) && (await refused(storeOf(rc, made.volume).create("repo/z", new Uint8Array(1)))) === "AccessDenied" && (await refused(storeOf(rc, two[0].volume).get("HEAD"))) === "AccessDenied" && (await asHost(g2.grant)).ok, "a grant to restore: it reads this copy, writes nothing, and the host's own goes on");
  ok((await post("hosts/restore", { host: HOST }, bobC)).status === 403 && (await post("hosts/restore", { host: HOST }, "")).status === 401 && (await post("hosts/restore", { host: HOST }, annC, { origin: "https://evil.example" })).status === 403 && (await post("hosts/restore", { host: HOST }, cat.signIn())).status === 404 && (await post("hosts/restore", { host: "c".repeat(26) }, annC)).status === 404 && (await post("hosts/off", { host: HOST, grant: r1.grant }, annC)).status === 400 && !JSON.stringify(s.d1.db.query("SELECT * FROM host_drives").all()).includes(r1.grant), "nobody else gets one, nor one for a host with no copy; it turns nothing off; the site keeps its hash only");
  // (the host that saves here goes on meanwhile, and a save of its own may come between: then it's looked at again)
  let saves = 0;
  for (let n = 0; n < 5 && saves !== 5; n++) { s.d1.db.query("UPDATE host_drives SET last_used = 5 WHERE volume = ?").run(made.volume); await asHost(r1.grant); saves = used(); }
  s.d1.db.query("UPDATE accounts SET disabled = 1 WHERE account_id = ?").run(ann.id); const shut = (await asHost(r1.grant)).status; s.d1.db.query("UPDATE accounts SET disabled = NULL WHERE account_id = ?").run(ann.id);
  s.d1.db.query("UPDATE host_drives SET restore_until = ? WHERE volume = ?").run(Math.floor(Date.now() / 1000) - 1, made.volume);
  const late = (await asHost(r1.grant)).status, r2 = await again(), r3 = await again();
  ok(saves === 5 && shut === 503 && late === 401 && (await asHost(r2.grant)).status === 401 && (await asHost(r3.grant)).ok, "it ends by itself, with the next one, and with its account; reading isn't counted as a save", [saves, shut, late]);
  const rc3 = await creds(r3.grant);
  // (turned off: at once, for what was minted before too)
  const c2 = await creds(g2.grant);
  const off = await post("hosts/off", { host: HOST }, annC);
  ok(off.ok && (await asHost(g2.grant)).status === 401 && (await asHost(r3.grant)).status === 401 && (await refused(storeOf(c2, made.volume).create("repo/y", new Uint8Array(1)))) === "AccessDenied", "turned off: no more access, and none with what the host has");
  ok(await until(async () => (await refused(storeOf(c2, made.volume).get("HEAD"))) === "AccessDenied" && (await refused(storeOf(rc3, made.volume).get("HEAD"))) === "AccessDenied", 7000), "and soon not to read either");
  const r4 = await again();
  ok(!!(await storeOf(await creds(r4.grant), made.volume).get("HEAD")) && (await asHost(g2.grant)).status === 401, "turned off, it can still be put back somewhere, when the person asks for that");
  ok((await (await reader(annC)).read("more.txt")) === "more\n" && ((await (await get("hosts", annC)).json()) as typeof listed).hosts.find((h) => h.host === HOST)?.on === false, "the person still reads the copy");
  writeFileSync(join(W, "late.txt"), "late\n");
  ok(await until(() => D.status().why === "ended"), "and the host says its access has ended", D.status());
}
{
  // (turned off just while the host's access is being minted: what was minted isn't given)
  const g = ((await (await post("hosts", { host: OTHER }, annC)).json()) as { grant: string; volume: string });
  const real = (portableEnv as unknown as HostDriveEnv).DRIVE_STORE!;
  let ended = false;
  const env = { ...portableEnv, DRIVE_STORE: { fetch: async (r: Request) => { const a = await real.fetch(r); if (r.url.endsWith("/v1/tokens")) { s.d1.db.query("UPDATE host_drives SET grant_hash = NULL WHERE volume = ?").run(g.volume); ended = true; } return a; } } } as unknown as HostDriveEnv;
  const r = await handleHostDrive(new Request(origin + "/api/drive/v1/token", { method: "POST", headers: { authorization: `Bearer ${g.grant}` }, body: "{}" }), env, { waitUntil() {} } as never);
  ok(ended && r?.status === 401, "turned off just as it's minted: not given", r?.status);
  // (a hosted site's list)
  // (ann has a folder saved here: not in the list any more, she has what she has and saves nothing new; bob has none)
  const site = (accounts: string | undefined, what: string, headers: Record<string, string>, body?: object, more: object = {}) => handleHostDrive(new Request(origin + "/api/drive/v1/" + what, { headers: { origin, "content-type": "application/json", ...headers }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }), { ...portableEnv, DRIVE_SELF: undefined, DRIVE_ACCOUNTS: accounts, ...more } as never, { waitUntil() {} } as never);
  const volumes = () => (s.d1.db.query("SELECT count(*) AS n FROM host_drives WHERE account_id = ?").get(ann.id) as { n: number }).n, NEW = "c".repeat(26), D26 = "d".repeat(26), on = `x, ${ann.id}`;
  ok((await site(undefined, "hosts", { cookie: annC })) === null && (await site("", "hosts", { cookie: annC })) === null, "a hosted site: inert with no list");
  const lists = [await site(on, "hosts", { cookie: annC }), await site("*", "hosts", { cookie: annC }), await site("*", "hosts", { cookie: bobC }), await site(`x, ${bob.id}`, "hosts", { cookie: bobC })].map((r) => r?.status);
  const first = await site(on, "hosts", { cookie: annC }, { host: NEW }), { grant, volume } = (await first!.json()) as { grant: string; volume: string }, again = await site("*", "hosts", { cookie: annC }, { host: NEW }), last = ((await again!.json()) as { grant: string }).grant;
  const may = [await site(on, "token", { authorization: `Bearer ${last}` }, {}), await site("*", "token", { authorization: `Bearer ${last}` }, {})].map((r) => r?.status);
  ok(lists.join() === "200,200,200,200" && first!.status === 200 && again!.status === 200 && /^hd_/.test(grant) && may.join() === "200,200", "…on its list, by the account's id or by *: it lists, a computer gets a place, and may save there", [lists, first!.status, again!.status, may]);
  const had = volumes(), sees = await site("someone", "hosts", { cookie: annC }), saves = await site("someone", "hosts", { cookie: annC }, { host: D26 }), no = (await saves?.json()) as { room?: { reading_only?: boolean } } | undefined;
  const its = await site("someone", "token", { authorization: `Bearer ${last}` }, {}), said = (await its?.json()) as { room?: { reading_only?: boolean } } | undefined;
  ok(had > 0 && sees?.status === 200 && ((await sees.json()) as { hosts: unknown[] }).hosts.length > 0, "…not on it, with a saved folder: it lists what it has", [had, sees?.status]);
  ok(saves?.status === 403 && no?.room?.reading_only === true && volumes() === had, "…and saves nothing new", [saves?.status, no, volumes()]);
  ok(its?.status === 503 && said?.room?.reading_only === true && ((await site("*", "token", { authorization: `Bearer ${last}` }, {}))?.status === 200), "…its computer is told that it can't save now, and keeps its place for later", [its?.status, said]);
  const plan = await Promise.all([on, "*"].map(async (l) => { const r = await site(l, "token", { authorization: `Bearer ${last}` }, {}, { MY_FILES_PLANS: "1" }); return [r?.status, ((await r?.json()) as { room?: { reading_only?: boolean } } | undefined)?.room?.reading_only ?? false]; }));
  ok(JSON.stringify(plan) === JSON.stringify([[200, false], [503, true]]), "…where saving takes a plan, and she has none: on the list by her id she may save, by * she may not", plan);
  const none = [await site("someone", "hosts", { cookie: bobC }), await site("someone", "hosts", { cookie: bobC }, { host: D26 })].map((r) => r?.status);
  ok(none.join() === "403,403", "…not on it and with none: refused", none);
  s.d1.db.query("DELETE FROM host_drives WHERE volume = ?").run(volume);
  const down = await handleHostDrive(new Request(origin + "/api/drive/v1/hosts", { method: "POST", headers: { cookie: annC, origin }, body: JSON.stringify({ host: "d".repeat(26) }) }), { ...portableEnv, DRIVE_STORE: { fetch: async () => { throw new Error("down"); } } } as never, { waitUntil() {} } as never);
  ok(down?.status === 502 && !JSON.stringify(await down.json()).includes("v_"), "the store down: said, nothing kept");
}

// ---- ended while the store can't be told
type Row = { volume: string; account_id: string; host: string; deleting: number | null; grant_hash: string | null; fence_owed: string | null };
const rowOf = (volume: string) => s.d1.db.query("SELECT * FROM host_drives WHERE volume = ?").get(volume) as Row | null;
const kept = (v: string) => files(join(dir, "data/host-drives/buckets/sb/vols", v)).length;
const makes = async (host: string, cookie: string) => (await (await post("hosts", { host }, cookie)).json()) as { volume: string; grant: string };
/** The site with a store that answers everything but what ends access. */
const cutOff = () => {
  const real = (portableEnv as unknown as HostDriveEnv).DRIVE_STORE!;
  return { ...portableEnv, DRIVE_STORE: { fetch: async (r: Request) => { if (r.url.endsWith("/v1/epoch")) throw new Error("down"); return real.fetch(r); } } } as unknown as HostDriveEnv;
};
const cut = async (p: string, body: unknown) => {
  const env = cutOff();
  return (await handleHostDrive(new Request(origin + "/api/drive/v1/" + p, { method: "POST", headers: { cookie: annC, origin }, body: JSON.stringify(body) }), env, { waitUntil() {} } as never))!.status;
};
const writes = async (c: Creds, volume: string) => (await refused(storeOf(c, volume).create(`repo/${crypto.randomUUID()}`, new Uint8Array(1)))) ?? "written";
{
  // (every session of the account ended: what was given to read a copy ends with them, a host's own grant doesn't)
  const H = "k".repeat(26), none = { waitUntil() {} } as never, reads = async (grant: string) => (await asHost(grant)).status;
  const everywhere = async (env: object) => {
    const cookie = cat.signIn();
    s.d1.db.query("UPDATE sessions SET kind = 'workos' WHERE account_id = ?").run(cat.id);
    const r = await handleShare(new Request(origin + "/auth/logout-everywhere", { method: "POST", headers: { cookie, origin } }), { ...env, AUTH_PROVIDER: "workos" } as never, none);
    if (r?.status !== 200) throw new Error(`signed out everywhere: ${r?.status}`);
  };
  const ends: [string, (env: object) => Promise<unknown>][] = [["signed out everywhere", everywhere], ["disabled", (env) => disableAccount(env as never, cat.id)], ["all its sessions ended on this site", () => s.revoke.account!(cat.id, false)]];
  const ann1 = (await (await post("hosts/restore", { host: HOST }, annC)).json()) as { grant: string };
  let g = { volume: "", grant: "" };
  for (const [what, end] of ends) {
    const c = cat.signIn(); g = await makes(H, c);
    await storeOf(await creds(g.grant), g.volume).create("HEAD", new Uint8Array(1));
    const r = (await (await post("hosts/restore", { host: H }, c)).json()) as { grant: string }, rc = await creds(r.grant), before = await reads(r.grant), got = await refused(storeOf(rc, g.volume).get("HEAD"));
    await end(portableEnv);
    s.d1.db.query("UPDATE accounts SET disabled = NULL WHERE account_id = ?").run(cat.id);
    const after = [await reads(r.grant), await reads(g.grant)], w = await writes(await creds(g.grant), g.volume), over = await until(async () => (await refused(storeOf(rc, g.volume).get("HEAD"))) === "AccessDenied", 7000);
    ok(before === 200 && got === null && after.join() === "401,200" && w === "written" && over && !rowOf(g.volume)!.fence_owed, `${what}: what was given to read a copy is over, the host saves on`, [before, got, after, w, over, rowOf(g.volume)!.fence_owed]);
  }
  ok((await reads(ann1.grant)) === 200, "…and nothing of another account's");
  {
    // (one browser signed out, another of the same person's still in)
    const c = cat.signIn(), other = cat.signIn(), H3 = "n".repeat(26);
    await makes(H3, other);
    const theirs = (await (await post("hosts/restore", { host: H3 }, other)).json()) as { grant: string };
    const r = (await (await post("hosts/restore", { host: H }, c)).json()) as { grant: string }, rc = await creds(r.grant), before = await reads(r.grant), got = await refused(storeOf(rc, g.volume).get("HEAD"));
    const out = (await at("/auth/logout", { method: "POST", headers: { origin, cookie: c } })).status;
    const asks = [await get("hosts", c), await get(`object?host=${H}&key=HEAD`, c), await post("hosts", { host: H }, c), await post("hosts/restore", { host: H }, c), await post("hosts/delete", { host: H }, c), await get(`object?host=${H}&key=HEAD`, other)].map((x) => x.status).join();
    const over = await until(async () => (await refused(storeOf(rc, g.volume).get("HEAD"))) === "AccessDenied", 7000), after = [await reads(r.grant), await reads(g.grant), await reads(ann1.grant), await reads(theirs.grant)].join();
    ok(before === 200 && got === null && out < 400 && over && after === "401,200,200,200" && asks === "401,401,401,401,401,200", "one browser signed out: it gets nothing, what was given to read a copy is over; the host saves on, the other browser reads, and what it was given goes on", [before, got, out, over, after, asks]);
    // (…or its session is gone in any other way; and one that is replaced by the same browser's next one hands it on)
    const c4 = cat.signIn(), hashed = (x: string) => new Bun.CryptoHasher("sha256").update(x.split("=")[1]).digest("hex"), r4 = (await (await post("hosts/restore", { host: H }, c4)).json()) as { grant: string }, on = await reads(r4.grant), next = cat.signIn();
    await readingGoesOn(portableEnv as never, cat.id, hashed(c4), hashed(next));
    s.d1.db.query("DELETE FROM sessions WHERE token_hash = ?").run(hashed(c4));
    const handed = await reads(r4.grant);
    s.d1.db.query("DELETE FROM sessions WHERE token_hash = ?").run(hashed(next));
    ok([on, handed, await reads(r4.grant), await reads(theirs.grant)].join() === "200,200,401,200", "a session replaced by the browser's next one hands on what it was given; gone, it takes it along", [on, handed]);
    await gone(H3, other);
    // (an account's object that has a key chain, or doesn't answer: one place decides, for every request but "off")
    const every = async (say: () => Promise<string>) => {
      const env = { ...portableEnv, SYNC_ACCOUNT: { idFromName: (n: string) => n, get: () => ({ cloudDevice: say, volumeGone: async () => {} }) } } as unknown as HostDriveEnv, none = { waitUntil() {} } as never;
      const one = async (method: string, what: string, body?: unknown) => (await handleHostDrive(new Request(origin + "/api/drive/v1/" + what, { method, headers: { origin, cookie: other, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, none))!.status;
      return [await one("GET", `keys?host=${H}`), await one("GET", `object?host=${H}&key=HEAD`), await one("POST", "hosts", { host: H }), await one("POST", "hosts/restore", { host: H }), await one("POST", "hosts/delete", { host: H })].join();
    };
    const said = [await every(async () => "none"), await every(async () => { throw new Error("away"); })];
    ok(said.join(" ") === "401,401,401,401,401 503,503,503,503,503" && (await reads(g.grant)) === 200 && !!rowOf(g.volume), "the account has a key chain, or can't be asked: refused, and nothing is done", said);
  }
  for (const [what, end] of ends.slice(0, 2)) {
    const c = cat.signIn(), r = (await (await post("hosts/restore", { host: H }, c)).json()) as { grant: string }, rc = await creds(r.grant);
    await end(cutOff());
    s.d1.db.query("UPDATE accounts SET disabled = NULL WHERE account_id = ?").run(cat.id);
    const owed = rowOf(g.volume)!.fence_owed, left = s.d1.db.query("SELECT 1 FROM sessions WHERE account_id = ?").get(cat.id);
    await hostDriveScheduled(portableEnv as never);
    ok(owed && !left && !rowOf(g.volume)!.fence_owed && (await reads(r.grant)) === 401 && (await until(async () => (await refused(storeOf(rc, g.volume).get("HEAD"))) === "AccessDenied", 7000)), `${what} while the store can't be told: done all the same, and the daily job tells it`, [owed, left, rowOf(g.volume)!.fence_owed]);
  }
  // (what's given out for it never lasts longer than it does)
  const r = (await (await post("hosts/restore", { host: H }, cat.signIn())).json()) as { grant: string }, now = () => Math.floor(Date.now() / 1000), lasts = async (left: number) => { s.d1.db.query("UPDATE host_drives SET restore_until = ? WHERE volume = ?").run(now() + left, g.volume); const a = await asHost(r.grant); return a.ok ? ((await a.json()) as Creds).expires - now() : a.status; };
  const [long, short, last] = [await lasts(50_000), await lasts(600), await lasts(30)];
  ok(long > 3000 && long <= 3600 && short > 500 && short <= 600 && last === 401, "access to read lasts no longer than the grant it's given for", [long, short, last]);
  await gone(H, cat.signIn());
}
{
  // (an account blocked, and the block undone: its host gets nothing meanwhile, and then goes on by itself; and one that is
  //  deleted while it is blocked: the host is told that it's over)
  const H = "m".repeat(26), folder = join(dir, "blocked"), c = cat.signIn(), old = await makes(H, c), g = await makes(H, c), other = await makes("t".repeat(26), annC), log: string[] = [];
  const back = (await (await post("hosts/restore", { host: H }, c)).json()) as { grant: string }, says = () => Promise.all([g, old, back, { grant: "hd_" + "x".repeat(43) }, { grant: "hr_" + "x".repeat(43) }, other].map(async (x) => (await asHost(x.grant)).status)).then((l) => l.join());
  mkdirSync(folder); writeFileSync(join(folder, "before.txt"), "before\n");
  const E = new Drive({ dir: join(dir, "host-blocked"), host: H, home: dir, log: (l) => log.push(l), times: { quiet: 200, gap: 100, start: 200, retry: 300, retryMost: 600 } });
  E.on({ folder, site: origin, volume: g.volume, grant: g.grant, git: false, skip: [], rate: 0 });
  ok(await until(() => E.status().saved?.files === 1), "(a host saves its folder)", E.status());
  const real = (portableEnv as unknown as HostDriveEnv).DRIVE_STORE!, asked: string[] = [];
  const token = async (store: (r: Request) => Promise<Response>) => (await handleHostDrive(new Request(origin + "/api/drive/v1/token", { method: "POST", headers: { authorization: `Bearer ${g.grant}` }, body: "{}" }), { ...portableEnv, DRIVE_STORE: { fetch: store } } as never, { waitUntil() {} } as never))!;
  ok((await says()) === "200,401,200,401,401,200", "before: its host's grant and one to read the copy work; an older one, and any that was never given, don't", await says());
  // (blocked just while access is being minted: it isn't given)
  const during = await token(async (r) => { const a = await real.fetch(r); if (r.url.endsWith("/v1/tokens")) await disableAccount(portableEnv as never, cat.id); return a; });
  // (a limit that would be told to the store, and written here, at the next access)
  s.d1.db.query("UPDATE host_drives SET budget = 1, last_used = 5 WHERE volume = ?").run(g.volume);
  const row = JSON.stringify(rowOf(g.volume)), none = await token(async (r) => { asked.push(r.url); return real.fetch(r); }), text = await none.text();
  ok(during.status === 503 && none.status === 503 && !/accessKey|secret/i.test(text + await during.text()) && asked.length === 0, "blocked: no access for its host, not what was being made for it either, and the store isn't asked for any", [during.status, none.status, asked]);
  log.length = 0;
  writeFileSync(join(folder, "during.txt"), "during\n");
  ok(await until(() => log.some((l) => /not saved: .*503; again in/.test(l))) && E.status().saved?.files === 1 && E.status().why !== "ended", "blocked: the host asks, saves nothing, and will ask again", [E.status(), log]);
  ok(JSON.stringify(rowOf(g.volume)) === row, "blocked: nothing about its copy is changed by asking");
  ok((await says()) === "503,401,401,401,401,200", "blocked: only its host's own grant is told to ask again; one to read the copy is over, and another account's host goes on", await says());
  await enableAccount(portableEnv as never, cat.id);
  ok(await until(() => E.status().saved?.files === 2), "the block undone: the host saves again by itself, with what was written meanwhile", [E.status(), log]);
  ok((await says()) === "200,401,401,401,401,200", "…and what was given to read the copy stays over", await says());
  await disableAccount(portableEnv as never, cat.id);
  await purgeHostDrives(portableEnv as never, cat.id, Math.floor(Date.now() / 1000));
  ok((await asHost(g.grant)).status === 401, "an account deleted while it is blocked: its host has no grant any more");
  writeFileSync(join(folder, "after.txt"), "after\n");
  ok(await until(() => E.status().why === "ended"), "…and says that its access has ended", E.status());
  E.close();
  await gone("t".repeat(26), annC);
  s.d1.db.query("UPDATE accounts SET disabled = NULL WHERE account_id = ?").run(cat.id);
}
{
  const H = "h".repeat(26);
  for (const [what, p] of [["turned off", "hosts/off"], ["deleted", "hosts/delete"]]) {
    const g = await makes(H, annC), c = await creds(g.grant), first = await cut(p, { host: H, grant: g.grant }), between = await writes(c, g.volume), again = await cut(p, { host: H, grant: g.grant });
    const r = await post(p, { host: H, grant: g.grant }, annC);
    ok(first === 502 && between === "written" && again === 502 && r.status === 200 && (await writes(c, g.volume)) === "AccessDenied" && !rowOf(g.volume)?.fence_owed, `${what} while the store can't be told: said, and the same asked again ends the access given out before`, [first, between, again, r.status]);
    if (p === "hosts/delete") {
      const d = (await r.json()) as { done: boolean }, there = kept(g.volume), end = await gone(H, annC);
      ok(!d.done && there > 0 && end.done && end.days === 7 && !rowOf(g.volume) && kept(g.volume) === 0, "…and the copy is there for its seven days, then removed", [d, there, end]);
    }
  }
  const g = await makes(H, annC), c = await creds(g.grant);
  const first = await cut("hosts/off", { host: H }), on = await cut("hosts", { host: H }), g2 = await makes(H, annC);
  ok(first === 502 && on === 502 && g2.volume === g.volume && (await writes(c, g.volume)) === "AccessDenied" && (await writes(await creds(g2.grant), g.volume)) === "written", "turned on again: not before what the host had is over", [first, on]);
  const c2 = await creds(g2.grant), off = await cut("hosts/off", { host: H, grant: g2.grant });
  s.d1.db.query("UPDATE host_drives SET grant_hash = ? WHERE volume = ?").run(Bun.SHA256.hash(g2.grant, "hex"), g.volume);
  const c3 = await creds(g2.grant);
  ok(off === 502 && (await writes(c2, g.volume)) === "AccessDenied" && (await writes(c3, g.volume)) === "written", "a host given access again at that very moment: what it had is over first");
  const off2 = await cut("hosts/off", { host: H, grant: g2.grant });
  await hostDriveScheduled(portableEnv as never);
  ok(off2 === 502 && (await writes(c3, g.volume)) === "AccessDenied" && !rowOf(g.volume)!.fence_owed && rowOf(g.volume)!.deleting === null, "nobody asks again: the daily job tells the store, and the copy stays");
  ok((await post("hosts/off", { host: H, grant: g2.grant }, annC)).status === 200 && (await post("hosts/off", { host: H, grant: g.grant }, annC)).status === 409, "asked again when it's done: it is; with an older grant: refused");
}

// ---- a copy is removed whole
{
  const H = "i".repeat(26), g = await makes(H, annC), c = await creds(g.grant);
  for (const n of ["notes&plans", "it's <here> \"now\"", "&amp;"]) await storeOf(c, g.volume).create(`repo/${encodeURIComponent(n).replace(/'/g, "%27")}`, new Uint8Array(3));
  const n = kept(g.volume), d = await gone(H, annC);
  ok(n === 3 && d.done && kept(g.volume) === 0, "objects with any name are removed", [n, d, kept(g.volume)]);
}
{
  // (a write let in before the copy is deleted, and stored after)
  const H = "i".repeat(26), g = await makes(H, annC), c = await creds(g.grant), url = `${c.endpoint}/${c.bucket}/vols/${g.volume}/repo/late`;
  let more!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(x) { more = x; x.enqueue(new Uint8Array(500)); } });
  const put = (portableEnv as unknown as HostDriveEnv).DRIVE_STORE!.fetch(new Request(url, { method: "PUT", body, duplex: "half", headers: { ...sign(c, "PUT", url, { headers: { "if-none-match": "*" }, payload: new Bun.CryptoHasher("sha256").update(new Uint8Array(1000)).digest("hex") }), "content-length": "1000" } } as RequestInit));
  await Bun.sleep(300);
  const d = await gone(H, annC);
  more.enqueue(new Uint8Array(500)); more.close();
  const stored = (await put).status, left = kept(g.volume), row = !!rowOf(g.volume);
  await hostDriveScheduled(portableEnv as never);
  ok(d.done === false && stored === 200 && left === 1 && row && kept(g.volume) === 0 && !rowOf(g.volume), "a write that was on its way when the copy was deleted: not done yet, and the daily job removes it", [d, stored, left, row, kept(g.volume)]);
}

// ---- a host that signs, and sites that take no other
{
  const me = signer(crypto.getRandomValues(new Uint8Array(32))), H = idOf(me.pub), b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url"), hex = (x: string) => new Bun.CryptoHasher("sha256").update(x).digest("hex");
  const whole = portableEnv as unknown as HostDriveEnv, hk = (g: string) => g.replace(/^hd_/, "hk_");
  const say = async (o: Partial<HostDriveEnv>, grant: string, body: unknown = {}) => {
    const r = (await handleHostDrive(new Request(origin + "/api/drive/v1/token", { method: "POST", headers: { authorization: `Bearer ${grant}` }, body: JSON.stringify(body) }), { ...whole, ...o } as never, { waitUntil() {} } as never))!;
    const v = (await r.json()) as { code?: string; challenge?: string; error?: string; site?: string };
    return { ...v, said: `${r.status}${v.code ? " " + v.code : ""}`, after: r.headers.get("retry-after") };
  };
  const signed = async (o: Partial<HostDriveEnv>, g: { grant: string; volume: string }) => {
    const c = await say(o, hk(g.grant));
    return c.challenge ? say(o, hk(g.grant), { pub: b64(me.pub), challenge: c.challenge, sig: me.sign(accessText(origin, H, g.volume, hex(hk(g.grant)), c.challenge)) }) : c;
  };
  const turnOn = async () => (await (await post("hosts", { host: H }, annC)).json()) as { grant: string; volume: string }, STRICT = { DRIVE_OLD_HOSTS: undefined };
  const g = await turnOn(), alone = await say(STRICT, g.grant), kept = s.d1.db.query("SELECT grant_hash AS g FROM host_drives WHERE volume = ?").get(g.volume) as { g: string };
  ok(alone.said === "403 program" && kept.g.startsWith("n:") && (await say(STRICT, "hd_" + "x".repeat(43))).said === "401", "a site that doesn't say it takes older programs: the grant alone gives nothing, from the first folder on, and isn't used by that", [alone, kept.g.slice(0, 2)]);
  ok((await say({ CLOUD_TRIM: "1" }, g.grant)).said === "403 program", "…nor on a site that takes older programs, where old versions can be removed");
  const no = await say({ SITE_ORIGIN: undefined, AUTH_ORIGIN: undefined }, hk(g.grant)), other = await signed({ SITE_ORIGIN: "https://elsewhere.example" }, g);
  ok(no.said === "503 unset" && /own address/.test(no.error ?? "") && !no.challenge && other.said === "403 key" && other.site === "https://elsewhere.example", "what's signed names the address in the site's settings, not the one asked, and a refusal says which that is; without one no signature is taken", [no, other]);
  // (the grant alone, looked at just before the host signs for the first time, and its access made just after)
  await say({}, g.grant);
  let go = () => {}, held = () => {};
  const wait = new Promise<void>((r) => (go = r)), there = new Promise<void>((r) => (held = r));
  const late = say({ DRIVE_STORE: { fetch: async (r: Request) => { if (r.url.endsWith("/v1/tokens")) { held(); await wait; } return whole.DRIVE_STORE!.fetch(r); } } }, g.grant);
  await there;
  const first = await signed({}, g);
  go();
  ok(first.said === "200" && (await late).said === "403 program", "the grant alone, overtaken by the host's first signature: nothing is given", [first.said, (await late).said]);
  ok((await signed(STRICT, g)).said === "200", "…and one that signs is served by either site");
  const asked: string[] = [], full = await say({ DRIVE_HOST_LIMIT: { limit: async (o) => { asked.push(o.key); return { success: false }; } } }, hk(g.grant)), stranger = await say({ DRIVE_HOST_LIMIT: { limit: async (o) => { asked.push(o.key); return { success: false }; } } }, "hk_" + "y".repeat(43));
  ok(full.said === "429" && full.after === "60" && stranger.said === "401" && asked.length === 1 && !asked[0].includes(g.grant.slice(3)), "too many requests with one grant: 429, counted by the grant's hash", [full, stranger.said, asked]);
  const without = await handleHostDrive(new Request(origin + "/api/drive/v1/hosts", { headers: { cookie: annC } }), { ...whole, DRIVE_HOST_LIMIT: undefined } as never, { waitUntil() {} } as never);
  ok(without === null, "without that limit bound, none of it is there", without?.status);
  await post("hosts/delete", { host: H }, annC);
}

// ---- a new grant that waits, written without a device
{
  const X = "h".repeat(26), of = async () => (await (await post("hosts", { host: X }, annC)).json()) as { volume: string; grant: string };
  const short = (v: string) => s.d1.db.query("UPDATE host_drives SET grant_hash = substr(grant_hash, 1, 78) || substr(grant_hash, 106) WHERE volume = ?").run(v), len = (v: string) => (s.d1.db.query("SELECT length(grant_hash) AS n FROM host_drives WHERE volume = ?").get(v) as { n: number }).n;
  const a = await of(); short(a.volume);
  const n1 = len(a.volume), on = (await asHost(a.grant)).status, b = await of(); short(b.volume);
  const n2 = len(b.volume), before = (await asHost(a.grant)).status, next = (await asHost(b.grant)).status, over = (await asHost(a.grant)).status, c = await of(); short(c.volume);
  s.d1.db.query("UPDATE host_drives SET grant_hash = substr(grant_hash, 1, 67) || '1000000000' || substr(grant_hash, 78) WHERE volume = ?").run(c.volume);
  await hostDriveScheduled(portableEnv as never);
  ok([n1, on, n2, before, next, over, len(c.volume), (await asHost(b.grant)).status].join() === "78,200,142,200,200,401,64,200", "such a row is read as it was meant: the first one is used, the one before goes on till the new one is used, and one that lapsed is tidied away", [n1, on, n2, before, next, over, len(c.volume)]);
  await post("hosts/delete", { host: X }, annC);
}

// ---- the last place, asked for twice at once
{
  const has = (s.d1.db.query("SELECT COUNT(*) AS n FROM host_drives WHERE account_id = ? AND deleting IS NULL").get(ann.id) as { n: number }).n;
  const fill = s.d1.db.query("INSERT INTO host_drives (volume, account_id, host, created) VALUES (?, ?, ?, 1)");
  for (let i = has; i < 19; i++) fill.run(`v_fill${i}`, ann.id, `fill${i}`);
  const both = await Promise.all(["j", "k"].map((x) => post("hosts", { host: x.repeat(26) }, annC))), at409 = both.find((r) => r.status === 409);
  ok(both.map((r) => r.status).sort().join() === "200,409" && /at most 20 computers/.test((await at409?.text()) ?? ""), "the last place asked for twice at once: one gets it, the other is told there's none", both.map((r) => r.status));
  s.d1.db.query("DELETE FROM host_drives WHERE volume LIKE 'v_fill%' OR host IN (?, ?)").run("j".repeat(26), "k".repeat(26));
}

// ---- new copies an account may make in a minute
{
  await stop(s); s = await start({ ...drives, accounts: "*", makes: undefined });
  const X = [..."nopqrs"].map((x) => x.repeat(26)), at1 = [];
  for (const h of X) at1.push(await post("hosts", { host: h }, bobC));
  const said = await at1[5].text(), again = await post("hosts", { host: X[0] }, bobC), other = await post("hosts", { host: X[0] }, annC);
  ok(at1.map((r) => r.status).join() === "200,200,200,200,200,429" && /set up several computers.*wait a minute/.test(said) && at1[5].headers.get("retry-after") === "60" && !s.d1.db.query("SELECT 1 FROM host_drives WHERE host = ?").get(X[5]), "five new copies a minute for an account: the next is refused in words, and nothing is made", [at1.map((r) => r.status), said]);
  ok(again.status === 200 && other.status === 200, "…a host that has one is still turned on again, and so is another account's new one", [again.status, other.status]);
  const none = await handleHostDrive(new Request(origin + "/api/drive/v1/hosts", { headers: { cookie: bobC } }), { ...portableEnv, DRIVE_LIMIT: undefined } as never, { waitUntil() {} } as never);
  ok(none === null, "without that limit bound, none of it is there", none?.status);
  for (const h of X.slice(0, 5)) await gone(h, bobC);
  await gone(X[0], annC);
  await stop(s); s = await start(drives);
}

// ---- the daily job: who was tried last comes last
{
  const real = (portableEnv as unknown as HostDriveEnv).DRIVE_STORE!, db = s.d1.db;
  /** The daily job with a store that does `f` for each of its calls about a volume, or answers as it does. */
  const daily = async (f: (volume: string, r: Request) => unknown, t?: Parameters<typeof hostDriveScheduled>[1]) => {
    const asked: string[] = [];
    const env = { ...portableEnv, DRIVE_STORE: { fetch: async (r: Request) => {
      const v = /v_[a-z0-9]+/.exec(r.url + (r.method === "POST" ? await r.clone().text() : ""))?.[0] ?? "";
      // (which volumes are held is asked of all of them at once)
      if (!v) return real.fetch(r);
      if (asked.at(-1) !== v) asked.push(v);
      await f(v, r);
      return real.fetch(r);
    } } } as unknown as HostDriveEnv;
    const err = await hostDriveScheduled(env, t).then(() => null, (e) => e);
    return { asked, err };
  };
  const put = (volume: string, o: { owed?: string; deleting?: number }) => db.query("INSERT INTO host_drives (volume, account_id, host, created, fence_owed, deleting, put_back) VALUES (?, 'day', ?, 1, ?, ?, '1')").run(volume, volume, o.owed ?? null, o.deleting ?? null);
  const left = () => (db.query("SELECT volume FROM host_drives WHERE volume LIKE 'v_day%' AND (fence_owed IS NOT NULL OR deleting IS NOT NULL) ORDER BY volume").all() as { volume: string }[]).map((r) => r.volume);
  const clear = () => db.query("DELETE FROM host_drives WHERE volume LIKE 'v_day%'").run();
  const down = (which: RegExp) => (v: string) => { if (which.test(v)) throw new Error("down"); };

  // (more that never work than the job takes in one go, all from before the one that would)
  for (let i = 0; i < 200; i++) put(`v_dayx${i}`, { owed: `t${String(i).padStart(15, "0")}.x` });
  put("v_dayz", { owed: `t${String(999).padStart(15, "0")}.z` });
  const one = await daily(down(/^v_dayx/)), after1 = left().includes("v_dayz"), two = await daily(down(/^v_dayx/));
  ok(after1 && !one.asked.includes("v_dayz") && two.asked[0] === "v_dayz" && !left().includes("v_dayz") && left().length === 200, "ends the store must be told of, 200 of which never work: the next day begins with the one that had no turn", [one.asked.length, two.asked.slice(0, 2), left().length]);
  clear();
  for (let i = 0; i < 50; i++) put(`v_dayx${i}`, { deleting: 1 + i });
  put("v_dayz", { deleting: 999 });
  const three = await daily(down(/^v_dayx/)), after3 = left().includes("v_dayz"), four = await daily(down(/^v_dayx/));
  ok(after3 && !three.asked.includes("v_dayz") && four.asked[0] === "v_dayz" && !left().includes("v_dayz") && left().length === 50, "copies to be removed, 50 of which can't be: the next day begins with the one that had no turn", [three.asked.length, four.asked.slice(0, 2), left().length]);
  clear();

  // (one that is never answered, in either list)
  put("v_daya", { owed: "t1" }); put("v_dayb", { owed: "t2" }); put("v_dayc", { deleting: 1 }); put("v_dayd", { deleting: 2 });
  const hung = await Promise.race([daily((v) => (/^v_day[ac]$/.test(v) ? new Promise(() => {}) : null), { all: 20_000, owed: 300, going: 1500 }), Bun.sleep(10_000).then(() => null)]);
  ok(hung && hung.err === null && left().join() === "v_daya,v_dayc", "one that the store never answers for: the others have their turn all the same", [hung, left()]);
  clear();
  // (all of the first list take their whole time: the second has its half)
  for (let i = 0; i < 8; i++) put(`v_dayx${i}`, { owed: `t${i}` });
  put("v_dayz", { deleting: 1 });
  await daily((v) => (/^v_dayx/.test(v) ? new Promise(() => {}) : null), { all: 2000, owed: 400, going: 1500 });
  ok(!left().includes("v_dayz"), "ends that take all the time they're given: copies are still removed", left());
  clear();
  // (something wrong with one row, which isn't the store's being away)
  put("v_daya", { deleting: 1 }); put("v_dayb", { deleting: 2 });
  db.exec("CREATE TRIGGER day_stuck BEFORE DELETE ON host_drives WHEN OLD.volume = 'v_daya' BEGIN SELECT RAISE(ABORT, 'stuck'); END");
  const wrong = await daily(() => {});
  db.exec("DROP TRIGGER day_stuck");
  ok(left().join() === "v_daya" && wrong.err instanceof AggregateError && /stuck/.test(String(wrong.err.errors[0]?.message)), "one that fails some other way: the others are done first, and then the job says so", [left(), String(wrong.err)]);
  clear();
  // (an end that's made while the job is at work keeps its own mark)
  put("v_daya", { owed: "t1" });
  let during = false;
  await daily(() => { if (!during) { during = true; db.query("UPDATE host_drives SET fence_owed = 'new' WHERE volume = 'v_daya'").run(); } });
  ok(during && (db.query("SELECT fence_owed FROM host_drives WHERE volume = 'v_daya'").get() as { fence_owed: string }).fence_owed === "new", "access ended once more while the job is at it: still owed");
  clear();
}

// ---- another limit, for the hosts there are too
{
  const H = "l".repeat(26), g = await makes(H, annC), take = async (grant: string) => (await refused(storeOf(await creds(grant), g.volume).create(`repo/${crypto.randomUUID()}`, new Uint8Array(200_000)))) ?? "written";
  const was = await take(g.grant);
  await stop(s); s = await start({ ...drives, bytes: 100_000 });
  const less = await take(g.grant);
  await stop(s); s = await start(drives);
  const g2 = await makes(H, annC), more = await take(g2.grant);
  ok([was, less, more].join() === "written,QuotaExceeded,written", "the site's limit changed: it holds for a host from its next access on, and for one turned on again", [was, less, more]);
  await gone(H, annC);
}

// ---- someone deletes what they shared, and an account goes
{
  const H = "m".repeat(26), c1 = cat.signIn(), g = await makes(H, c1);
  await storeOf(await creds(g.grant), g.volume).create("repo/x", new Uint8Array(9));
  s.d1.db.query("UPDATE accounts SET deleting = 1 WHERE account_id = ?").run(cat.id);
  const during = (await asHost(g.grant)).status;
  s.d1.db.query("UPDATE accounts SET deleting = NULL WHERE account_id = ?").run(cat.id);
  const r = await at("/api/share/delete-everything", { method: "POST", headers: { origin, cookie: c1, "content-type": "application/json" }, body: JSON.stringify({ confirm: "delete" }) });
  const over = await until(async () => { await scheduled(portableEnv as never); return !s.d1.db.query("SELECT 1 FROM purges WHERE status <> 'done'").get(); });
  s.d1.db.query("INSERT OR IGNORE INTO accounts (account_id, created) VALUES (?, 1)").run(cat.id);
  const l = (await (await get("hosts", cat.signIn())).json()) as typeof listed;
  ok(r.status === 200 && over && kept(g.volume) === 1 && l.hosts?.[0]?.host === H && l.hosts[0].on && (await asHost(g.grant)).status === 200, "everything someone shared deleted: their hosts' copies stay, and the hosts go on", [r.status, over, kept(g.volume), l]);
  ok(during === 503, "…and a host that asks in the middle of it is told to ask again, not that its access is over", during);
  // (turned off for the site: an account's deletion still takes its copies)
  await stop(s); s = await start({ ...drives, off: true });
  ok((await get("hosts", cat.signIn())).status === 404 && (await asHost(g.grant)).status === (await at("/api/nothing/here", { method: "POST", body: "{}" })).status && (await at("/sb-store/s3/sb/x")).status === 404, "turned off for the site: its routes and the store aren't there");
  await bindPurge(portableEnv as never, cat.id, crypto.randomUUID(), "admin");
  const gone = await until(async () => { await scheduled(portableEnv as never); return !rowOf(g.volume); }, 5000);
  const lasting = s.d1.db.query("SELECT * FROM host_drives_gone WHERE volume = ?").get(g.volume) as { gone: number; press: string | null } | null;
  ok(gone && kept(g.volume) === 0 && !!lasting?.gone && lasting.press === null, "…and an account deleted meanwhile takes its copies with it, and a lasting record says so", [gone, kept(g.volume), rowOf(g.volume), lasting]);
  await stop(s); s = await start(drives);
}

// ---- an account deleted by the site's own command (auth/delete.ts): it counts them, and isn't done while one is there
{
  const g = await makes("n".repeat(26), dan.signIn()), c = await creds(g.grant);
  await storeOf(c, g.volume).create("repo/x", new Uint8Array(9));
  // (one with a write on its way that ends nowhere: the store doesn't know yet, so the copy can't be taken as gone)
  const url = `${c.endpoint}/${c.bucket}/vols/${g.volume}/repo/late`;
  let more!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(x) { more = x; x.enqueue(new Uint8Array(500)); } });
  const put = (portableEnv as unknown as HostDriveEnv).DRIVE_STORE!.fetch(new Request(url, { method: "PUT", body, duplex: "half", headers: { ...sign(c, "PUT", url, { headers: { "if-none-match": "*" }, payload: new Bun.CryptoHasher("sha256").update(new Uint8Array(1000)).digest("hex") }), "content-length": "1000" } } as RequestInit));
  await Bun.sleep(300);
  const holds = await s.del.plan(dan.id), none = await s.del.plan(bob.id);
  ok(holds.host_folders === 1 && holds.host_bytes === 9 && none.host_folders === 0 && none.host_bytes === 0, "what an account holds, before it's deleted: its hosts' folders and their bytes", [holds, none]);
  const first = await s.del.run(dan.id), there = !!s.d1.db.query("SELECT 1 FROM selfhost_accounts WHERE account_id = ?").get(dan.id);
  ok(!first.done && first.left.join() === "folders that hosts saved here, still being removed (1)" && there && (await asHost(g.grant)).status === 401, "one that can't be removed yet: named, the deletion isn't over, and the host's access is", [first, there]);
  more.enqueue(new Uint8Array(500)); more.close();
  await put;
  const second = await s.del.run(dan.id);
  ok(second.done && !rowOf(g.volume) && kept(g.volume) === 0 && !s.d1.db.query("SELECT 1 FROM selfhost_accounts WHERE account_id = ?").get(dan.id), "asked again when it can: all of it is gone", [second, rowOf(g.volume), kept(g.volume)]);
}

// ---- restarted, and removed
await stop(s); s = await start(drives);
ok((await (await reader(annC)).read("notes.txt")) === "from the host\n", "after the server's restart the copy is there");
{
  ok(kept(made.volume) > 5 && !files(join(dir, "data/host-drives")).some((f) => { const b = readFileSync(f); return b.includes("from the host") || b.includes("notes.txt"); }), "on the server's disk: no name, no text", kept(made.volume));
  let whileIt = 0;
  const d = await gone(HOST, annC, portableEnv, async () => { whileIt = (await get(`object?host=${HOST}&key=HEAD`, annC)).status; });
  ok(whileIt === 200, "asked to go: for its days it's read as before", whileIt);
  ok(d.done && kept(made.volume) === 0 && (await get(`object?host=${HOST}&key=HEAD`, annC)).status === 404, "deleted: every object is gone", [d, kept(made.volume)]);
  const n = ((await (await post("hosts", { host: HOST }, annC)).json()) as { volume: string; grant: string });
  ok(n.volume !== made.volume, "and saved again it's a new volume");
  D.close(); D = saving(n.grant, n.volume, "host2");
  ok(await until(() => D.status().saved?.files === 3), "which fills");
  const row = () => s.d1.db.query("SELECT * FROM host_drives WHERE volume = ?").get(n.volume) as { account_id: string; host: string; deleting: number; grant_hash: string | null } | null;
  const rg = ((await (await post("hosts/restore", { host: HOST }, annC)).json()) as { grant: string }).grant, before = (await asHost(rg)).status;
  // (asked for before the site's database was set back: cut off too, and every object stays until one of us has looked)
  const were = kept(n.volume), t1 = Math.floor(Date.now() / 1000), life2 = { SYNC_VOLUME: { idFromName: () => 0, get: () => ({ siteLife: async () => "2", siteLifeSince: async () => ({ life: "2", at: t1 }) }) } }, asWas = row() as unknown as Record<string, unknown>;
  await purgeHostDrives({ ...portableEnv, ...life2 } as never, ann.id, t1 - 1);
  const cut = row() as unknown as Record<string, unknown>; await hostDriveScheduled({ ...portableEnv, ...life2 } as never);
  ok(were > 0 && cut.account_id === "" && cut.grant_hash === null && cut.put_back === null && kept(n.volume) === were && !!row(), "an account's deletion from before the database was set back: cut off, and nothing of its copy goes", [were, kept(n.volume), cut]);
  s.d1.db.query(`UPDATE host_drives SET ${Object.keys(asWas).map((k) => `${k} = ?`).join(", ")} WHERE volume = ?`).run(...(Object.values(asWas) as never[]), n.volume);
  // (the account deleted while the store can't be reached: cut off at once, and emptied by the daily job)
  await purgeHostDrives({ ...portableEnv, DRIVE_STORE: { fetch: async () => { throw new Error("down"); } } } as never, ann.id, Math.floor(Date.now() / 1000));
  const r = row();
  ok(r && r.grant_hash === null && r.account_id === "" && r.host === "" && r.deleting && (await asHost(n.grant)).status === 401 && before === 200 && (await asHost(rg)).status === 401 && ((await (await get("hosts", annC)).json()) as typeof listed).hosts.length === 0, "the account's data deleted while the store is down: cut off from it at once, nothing of it in what's left", r);
  await hostDriveScheduled(portableEnv as never);
  ok(!row() && kept(n.volume) === 0, "and the daily job removes the objects", [row(), kept(n.volume)]);
}
{
  const g = ((await (await post("hosts", { host: HOST }, annC)).json()) as { grant: string });
  // (copies still being removed count too, to a larger number)
  const going = s.d1.db.query("INSERT INTO host_drives (volume, account_id, host, created, deleting) VALUES (?, ?, ?, 1, 1)");
  for (let i = 0; i < 39; i++) going.run(`v_going${i}`, ann.id, `gone${i}`);
  const full = await post("hosts", { host: "e".repeat(26) }, annC);
  ok(full.status === 409 && /still being removed/.test(await full.text()) && (await post("hosts", { host: HOST }, annC)).status === 200, "many copies still being removed: no new one till they are; the one there goes on", full.status);
  s.d1.db.query("DELETE FROM host_drives WHERE volume = 'v_going0'").run();
  ok((await post("hosts", { host: "e".repeat(26) }, annC)).status === 200, "one of them gone: a new one may be made");
  s.d1.db.query("DELETE FROM host_drives WHERE volume LIKE 'v_going%'").run();
  const last = await makes(HOST, annC);
  s.d1.db.query("UPDATE accounts SET disabled = 1 WHERE account_id = ?").run(ann.id);
  ok((await asHost(last.grant)).status === 503 && (await asHost(g.grant)).status === 401, "a disabled account's host: given nothing for now, and with an older grant nothing for good");
}
D.close();
await stop(s);
console.log(failures ? `host-drives: ${failures} of ${count} failed` : `host-drives: all ${count} passed`);
process.exit(failures ? 1 : 0);
