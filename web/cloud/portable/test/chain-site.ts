// The name that key chains are signed for, on a self-hosted site (../chain-site.ts, SYNC_CHAIN_SITE): the whole packaged server
// with a real chain begun through sync's own route. A site whose chains have another name than it is set to doesn't start,
// and nothing in its folder is changed; with the name set, the chain goes on: it's read, and lets a browser in.
//   bun web/cloud/portable/test/chain-site.ts <run dir>
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { chainSites } from "../chain-site.ts";
import { gate, setGate } from "../disk-gate.ts";
import { insertAccount, issueSession, SESSION } from "../auth/store";
import { e2eAud } from "../../../sync/e2e-chain.ts";
import * as E from "../../../workspace/e2e/core/index.mjs";
import { hpkeDouble as hpke } from "../../../workspace/e2e/hpke-double.mjs";
import { b64, idOfBytes, newId, random } from "../../../workspace/fleet/core/bytes.mjs";
import { keyFromSeed } from "../../../workspace/fleet/core/ed25519.mjs";
import { e2eCore } from "../../../workspace/e2e/core-ready.ts";
import { freePort } from "./free-port.ts";

e2eCore();
const dir = process.argv[2];
if (!dir) throw new Error("usage: chain-site.ts <run dir>");
rmSync(dir, { recursive: true, force: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string, detail?: unknown) => { count++; if (!c) failures++; console.log(c ? "ok  " : "FAIL", what, c || detail === undefined ? "" : JSON.stringify(detail)); };
setTimeout(() => { console.log("FAIL the suite finished within 60 s"); process.exit(1); }, 60_000).unref();
const [USUAL, OTHER] = E.AUDIENCES, KEYS = "/api/sync/v1/e2e/chain";

type Site = Awaited<ReturnType<typeof startSyncServer>>;
async function start(at: string, listed: string, vars: Record<string, string> = {}) {
  const port = freePort(), origin = `http://site.localhost:${port}`;
  for (const d of ["data", "state"]) mkdirSync(join(at, d), { recursive: true });
  const s: Site = await startSyncServer({ port, dataDir: join(at, "data"), stateDir: join(at, "state"), bucket: new PortableDiskBucket(join(at, "bucket")), auth: { mode: "builtin", origin },
    // (a chain may begin where there are cloud volumes: this suite uses none, so any value stands for their binding)
    vars: { SESSION_KEY: "k", SYNC_URL_KEY: "u", SITE_ORIGIN: origin, SYNC_SITE_ORIGIN: origin, CLOUD_VOLUMES: "1", CLOUD_ACCOUNTS: listed, SYNC_VOLUME: "here", DEFAULT_LIMITS: "{}", SYNC_PLAN: JSON.stringify({ plan: "t", storage_bytes: 1e9, sync: { enabled: true, version_bytes: 1e7, read_bytes_per_day: 1e9 } }), ...vars } });
  const ask = async (method: string, p: string, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { host: new URL(origin).host, origin, cookie, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: (await r.json().catch(() => null)) as Record<string, any> | null };
  };
  // (the next one in this process has its own gate, for its own folder)
  const stop = () => { s.server.stop(true); s.runtime.closeAll(); s.d1.db.close(); gate()?.closeAll(); setGate(null); };
  return { s, ask, stop };
}
const why = async (f: () => Promise<{ stop(): void }>) => { try { (await f()).stop(); return "it started"; } catch (e) { gate()?.closeAll(); setGate(null); return (e as Error).message; } };
const files = (d: string): string[] => readdirSync(d, { recursive: true }).map(String).filter((f) => statSync(join(d, f)).isFile()).sort().map((f) => `${f} ${createHash("sha256").update(readFileSync(join(d, f))).digest("hex")}`);

ok(e2eAud({}) === USUAL && e2eAud({ SHARE_DEV: "1" }) === OTHER && e2eAud({ SYNC_CHAIN_SITE: OTHER }) === OTHER && e2eAud({ SHARE_DEV: "1", SYNC_CHAIN_SITE: USUAL }) === USUAL, "the name: the deployment's own, or the one that is set");

// ---- an account, and a chain of its own under the other name
const A = join(dir, "a");
let cookie = "", x = await start(A, "");
const ann = insertAccount(x.s.d1.db, { email: "ann@example.org", role: "user", actor: "host", v: null });
const { g } = x.s.d1.db.query("SELECT credential_generation AS g FROM selfhost_accounts WHERE account_id = ?").get(ann) as { g: number };
cookie = `${SESSION}=${(issueSession(x.s.d1.db, { account_id: ann, credential_generation: g }) as { token: string }).token}`;
x.stop();
const ctx = { aud: OTHER, account: idOfBytes(Uint8Array.from(Buffer.from(createHash("sha256").update("sagebrush-account\n" + ann).digest("hex").slice(0, 32), "hex"))) }, text = (b: Uint8Array) => new TextDecoder().decode(b);
const device = async (name: string) => { const id = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem(); return { id, sign, kem, rec: { id, name, kind: "browser", sign: b64(sign.raw), kem: b64(kem.publicRaw) }, signer: E.deviceSigner(id, sign) }; };
const S = E.newEpochSecret(), d = await device("laptop"), rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
const pack = async (state: any, entry: any, who: { kind: string; id: string }[]) => {
  const next = (await E.applyChainEntry(state, entry, ctx)).state, wrappers: string[] = [];
  for (const recipient of who) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: d, recipient, n: 0, S })));
  return { next, body: { entry: text(entry), keyring: null, wrappers } };
};
const first = await pack(null, await E.sealEntry(d.signer, E.nextBody(null, ctx, "genesis", { device: d.rec, recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch: { n: 0, suite: 1, commit: await E.epochCommit(S, ctx.account, 0), keyring: null } }), d.sign, { recovery: rk.sign }), [{ kind: "device", id: d.id }, { kind: "recovery", id: ctx.account }]);
const phone = await device("phone"), draft = E.nextBody(first.next, ctx, "add", { device: phone.rec, pop: null }), pre = await E.preEntryHash(draft), ch = await E.challenge(hpke, phone.kem.publicRaw, pre), mac = await E.respond(hpke, phone.kem, ch.enc, pre);
const second = await pack(first.next, await E.sealEntry(d.signer, { ...draft, pop: { enc: b64(ch.enc), mac: b64(mac) } }, d.sign, { device: phone.sign }), [{ kind: "device", id: phone.id }]);

ok(chainSites(join(A, "data")).size === 0, "a site without a chain has no name to hold to");
ok((await why(() => start(A, ann, { SYNC_CHAIN_SITE: "https://site.example.test" }))).includes("isn't a name"), "a name that browsers don't know: it doesn't start");
x = await start(A, ann, { SYNC_CHAIN_SITE: OTHER });
const begun = await x.ask("POST", KEYS, first.body);
ok(begun.status === 201, "a chain begins under the name that is set", begun);
x.stop();
ok(JSON.stringify([...chainSites(join(A, "data"))]) === JSON.stringify([[OTHER, 1]]), "the name is read from what is kept", [...chainSites(join(A, "data"))]);

// ---- the same folder, the site set to another name
const was = files(join(A, "data")), said = await why(() => start(A, ann));
ok(said.includes(OTHER) && said.includes(USUAL) && said.includes(`Set SYNC_CHAIN_SITE to ${OTHER}`), "set to the usual name, it doesn't start, and says which name to set", said);
ok(JSON.stringify(files(join(A, "data"))) === JSON.stringify(was), "…and every file in its folder is as it was");
ok((await why(() => start(A, ann, { SHARE_DEV: "1" }))).includes(OTHER), "…nor by SHARE_DEV, which built-in sign-in leaves out");
// (a site where nobody has My files: the chains aren't asked for, and nothing is in its way)
ok((await why(() => start(A, ann, { CLOUD_VOLUMES: "" }))) === "it started", "…where My files are off, it starts as ever");

// ---- set to the chain's own name
x = await start(A, ann, { SYNC_CHAIN_SITE: OTHER });
const read = await x.ask("GET", `${KEYS}?from=0`), state = await E.replayFrom((read.body!.entries as string[]).map((e) => new TextEncoder().encode(e)), { aud: read.body!.aud, account: read.body!.account }, { anchor: null }).catch((e: Error) => e);
ok(read.body?.aud === OTHER && !(state instanceof Error), "with its own name: a browser reads the chain", [read.status, String(state)]);
const added = await x.ask("POST", KEYS, second.body);
ok(added.status === 201, "…and lets another browser in", added);
x.stop();

// ---- an account's file that can't be read: not known, so it doesn't start
const B = join(dir, "b");
cpSync(A, B, { recursive: true });
const objects = join(B, "data/objects/SyncAccount");
for (const f of readdirSync(objects)) if (f.endsWith(".sqlite")) writeFileSync(join(objects, f), "not a database, but longer than an empty file is");
ok((await why(() => start(B, ann, { SYNC_CHAIN_SITE: OTHER }))).includes("can't be read"), "a chain that can't be read: it doesn't start, and says so");

// ---- …and one whose database is gone or empty, with its log still there: the log may hold the chain
for (const [k, what] of [["c", "empty"], ["d", "gone"]]) {
  const C = join(dir, k), its = join(C, "data/objects/SyncAccount");
  cpSync(A, C, { recursive: true });
  const f = join(its, readdirSync(its).find((x) => x.endsWith(".sqlite"))!), log = Buffer.alloc(12_392, 7);
  if (what === "gone") rmSync(f); else writeFileSync(f, "");
  writeFileSync(`${f}-wal`, log);
  const no = await why(() => start(C, ann, { SYNC_CHAIN_SITE: OTHER }));
  ok(no.includes("can't be read") && existsSync(`${f}-wal`) && readFileSync(`${f}-wal`).equals(log), `an account's database is ${what}, and its log is there: it doesn't start, and the log is as it was`, no);
}

console.log(failures ? `chain-site: ${failures} of ${count} failed` : `chain-site: all ${count} passed`);
process.exit(failures ? 1 : 0);
