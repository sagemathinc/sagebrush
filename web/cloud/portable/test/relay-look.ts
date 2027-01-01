// A change of an account's key chain reaches its computers at once: the whole self-hosted server (../sync-server.ts), with its
// real sync, relay and database, over real connections. A real chain is begun and a browser let into it through sync's own
// route; the account's hosts, registered at the relay, are told to look ("look"), each that said it takes the word, and no
// others. (What the relay does with it, how often at most and after a sleep: web/cloud/hostrelay/test-hostrelay.mjs. That a
// host that was off asks by itself when it's back: host/test/test-account-chain.mjs.)
//   bun web/cloud/portable/test/relay-look.ts <run dir>     (after the site build: web/cloud/site/src/build-id.ts exists)
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { portableEnv } from "../workers-shim";
import { PortableAssets } from "../assets";
import { buildAssetManifest } from "../asset-manifest";
import { insertAccount, issueSession, SESSION } from "../auth/store";
import { b64u, idOf, registerText, signer } from "../../../../host/src/relay/wire.ts";
import * as E from "../../../workspace/e2e/core/index.mjs";
import { hpkeDouble as hpke } from "../../../workspace/e2e/hpke-double.mjs";
import { b64, idOfBytes, newId, random } from "../../../workspace/fleet/core/bytes.mjs";
import { keyFromSeed } from "../../../workspace/fleet/core/ed25519.mjs";
import { e2eCore } from "../../../workspace/e2e/core-ready.ts";
import { freePort } from "./free-port.ts";

e2eCore();
const dir = process.argv[2];
if (!dir) throw new Error("usage: relay-look.ts <run dir>");
rmSync(dir, { recursive: true, force: true });
for (const d of ["assets", "data", "state"]) mkdirSync(join(dir, d), { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string, detail?: unknown) => { count++; if (!c) failures++; console.log(c ? "ok  " : "FAIL", what, c || detail === undefined ? "" : JSON.stringify(detail)); };
const until = async (f: () => unknown, ms = 5000) => { for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(20)) if (await f()) return true; return false; };
setTimeout(() => { console.log("FAIL the suite finished within 90 s"); process.exit(1); }, 90_000).unref();

writeFileSync(join(dir, "assets/index.html"), "<h1>home</h1>");
writeFileSync(join(dir, "assets/404.html"), "<p>404</p>");
const port = freePort(), origin = `http://site.localhost:${port}`, host = `site.localhost:${port}`;
// (who may have a key chain is listed by id, and an account has its id once it's made: the server starts a second time then,
// filling the Workers' one env anew, which it would freeze)
const freeze = Object.freeze;
Object.freeze = (<T>(o: T) => (o === portableEnv ? o : freeze(o))) as typeof Object.freeze;
const start = async (listed: string) => startSyncServer({
  port, dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket: new PortableDiskBucket(join(dir, "bucket")), auth: { mode: "builtin", origin },
  site: { origin, filesOrigin: "http://files.localhost:1", assets: new PortableAssets(join(dir, "assets"), await buildAssetManifest(join(dir, "assets"))), engines: new PortableDiskBucket(join(dir, "engines")), filesPort: 0, dailyHourUtc: 24 },
  vars: { SESSION_KEY: "look", SYNC_URL_KEY: "u", CLOUD_VOLUMES: "1", CLOUD_ACCOUNTS: listed, /* (a chain may begin where there are cloud volumes: this suite uses none, so any value stands for their binding) */ SYNC_VOLUME: "here", DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 2 ** 30, max_file_bytes: 2 ** 20 }) }, relay: { accounts: "*" },
});
let s = await start("");
const [annId, bobId] = ["ann@example.org", "bob@example.org"].map((email) => insertAccount(s.d1.db, { email, role: "user", actor: "host", v: null }));
for (const k of Object.keys(portableEnv)) delete portableEnv[k];
s.server.stop(true); s.filesServer?.stop(true); s.runtime.closeAll(); s.d1.db.close();
s = await start(annId);
const hashOf = (id: string) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
const at = (p: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${port}${p}`, { redirect: "manual", ...init, headers: { host, ...(init.headers as Record<string, string>) } });
function person(id: string) {
  const { credential_generation } = s.d1.db.query("SELECT credential_generation FROM selfhost_accounts WHERE account_id = ?").get(id) as { credential_generation: number };
  const cookie = `${SESSION}=${(issueSession(s.d1.db, { account_id: id, credential_generation }) as { token: string }).token}`;
  const post = async (p: string, body: unknown) => { const r = await at(p, { method: "POST", headers: { origin, cookie, "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) as Record<string, any> | null }; };
  return { id, post, token: async () => (await post("/api/relay/v1/tokens", { label: "box" })).body!.token as string };
}
/** a computer at the relay: what it's told, after "ok" */
async function computer(token: string, look: boolean, key = signer(crypto.getRandomValues(new Uint8Array(32)))) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/relay/v1/host?host=${idOf(key.pub)}`, { headers: { host } } as never), got: Record<string, any>[] = [];
  ws.onmessage = (e) => got.push(JSON.parse(String(e.data)));
  await until(() => got.length);
  const ch = got.shift();
  ws.send(JSON.stringify({ t: "register", pub: b64u(key.pub), sig: key.sign(registerText(ch?.origin, ch?.nonce)), token, ...(look ? { look: 1 } : {}) }));
  await until(() => got.length);
  if (got.shift()?.t !== "ok") throw new Error("not registered");
  return { key, looks: () => got.filter((m) => m.t === "look").length, got, gone: async () => { const over = new Promise((r) => ws.addEventListener("close", r)); ws.close(); await over; } };
}

const ann = person(annId), bob = person(bobId), annT = await ann.token(), bobT = await bob.token();
const one = await computer(annT, true);
let two = await computer(annT, true);
const old = await computer(annT, false), bobs = await computer(bobT, true), told = () => [one, two, old, bobs].map((c) => c.looks()).join();

// ---- a real chain, as a browser makes it (the core's own functions; as web/cloud/sync/test-e2e-chain.mjs)
const ctx = { aud: "https://sagebrush.space", account: idOfBytes(Uint8Array.from(Buffer.from(hashOf(ann.id).slice(0, 32), "hex"))) }, text = (b: Uint8Array) => new TextDecoder().decode(b);
const device = async (name: string) => { const id = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem(); return { id, sign, kem, rec: { id, name, kind: "browser", sign: b64(sign.raw), kem: b64(kem.publicRaw) }, signer: E.deviceSigner(id, sign) }; };
const S = E.newEpochSecret(), d = await device("laptop"), rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
const pack = async (state: any, entry: any, who: { kind: string; id: string }[]) => {
  const next = (await E.applyChainEntry(state, entry, ctx)).state, wrappers: string[] = [];
  for (const recipient of who) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: d, recipient, n: 0, S })));
  return { next, body: { entry: text(entry), keyring: null, wrappers } };
};
const chain = (body: unknown) => ann.post("/api/sync/v1/e2e/chain", body);
const first = await pack(null, await E.sealEntry(d.signer, E.nextBody(null, ctx, "genesis", { device: d.rec, recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch: { n: 0, suite: 1, commit: await E.epochCommit(S, ctx.account, 0), keyring: null } }), d.sign, { recovery: rk.sign }), [{ kind: "device", id: d.id }, { kind: "recovery", id: ctx.account }]);

const refused = await chain({ ...first.body, wrappers: [] });
await Bun.sleep(300);
ok(refused.status === 400 && told() === "0,0,0,0", "an entry that the server refuses: no computer is told anything", [refused, told()]);
const begun = await chain(first.body);
ok(begun.status === 201 && (await until(() => told() === "1,1,0,0")), "the account's chain begun: both its computers that take the word are told to look, at once; not one that didn't say so, nor another account's", [begun, told()]);

// ---- one of them away as the chain changes
await two.gone();
const nd = await device("phone"), draft = E.nextBody(first.next, ctx, "add", { device: nd.rec, pop: null }), pre = await E.preEntryHash(draft), ch = await E.challenge(hpke, nd.kem.publicRaw, pre), mac = await E.respond(hpke, nd.kem, ch.enc, pre);
const second = await pack(first.next, await E.sealEntry(d.signer, { ...draft, pop: { enc: b64(ch.enc), mac: b64(mac) } }, d.sign, { device: nd.sign }), [{ kind: "device", id: nd.id }]);
const added = await chain(second.body), t0 = Date.now(), again = await until(() => one.looks() === 2, 15_000), took = Date.now() - t0;
ok(added.status === 201 && again, "a browser let in while one is away: the other is told once more, within the ten seconds that lie between two", [added, told(), took]);
two = await computer(annT, true, two.key);
await Bun.sleep(1000);
ok(two.looks() === 0 && one.looks() === 2 && old.got.length === 0 && bobs.got.length === 0, "…the one that comes back isn't told of what it missed: it has to ask by itself as it registers", [told(), two.got]);

console.log(failures ? `relay-look: ${failures} of ${count} failed` : `relay-look: all ${count} passed`);
process.exit(failures ? 1 : 0);
