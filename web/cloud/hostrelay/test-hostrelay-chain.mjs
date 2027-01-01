// ci: web-sync.1 order=20 runner=bun
// A host asks the site which of its account's browsers were removed (POST /api/relay/v1/chain, server.ts), with nothing but its
// relay token: against the sync service's real account objects in Miniflare, by the host's own code (host/src/link/
// account-chain.ts askSite) and by hand. The chain it gets is that token's account's and no other's; a token that isn't good, a
// site without key chains and an account's object that fails give no chain, and never "nobody was removed".
//   bun web/cloud/hostrelay/test-hostrelay-chain.mjs
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { idOfBytes } from "../../workspace/fleet/core/bytes.mjs";
import { migrate } from "../sync/test-harness.mjs";
import { account } from "../../../host/test/account-kit.mjs";
import { askSite, chainUrl } from "../../../host/src/link/account-chain.ts";

const here = dirname(fileURLToPath(import.meta.url)), { Miniflare, convertV4MiniflareOptions } = createRequire(join(here, "../../site/package.json"))("miniflare");
let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) failures++; console.log(c ? "ok  " : "FAIL", what, c || detail === undefined ? "" : JSON.stringify(detail)); };
setTimeout(() => { console.log("FAIL the suite finished within 120 s"); process.exit(1); }, 120_000).unref();

const A = "c4a10000-0001-4e2e-8e2e-e2e2e2e2e201", B = "c4a10000-0002-4e2e-8e2e-e2e2e2e2e202", NEVER = "c4a10000-0003-4e2e-8e2e-e2e2e2e2e203", UNLISTED = "c4a10000-0004-4e2e-8e2e-e2e2e2e2e204";
const AUD = "https://dev.sagebrush.space", idOf = (a) => idOfBytes(Uint8Array.from(Buffer.from(createHash("sha256").update("sagebrush-account\n" + a).digest("hex").slice(0, 32), "hex")));
const script = execFileSync("bun", ["build", join(here, "test-chain-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const limiter = (id) => ({ namespace_id: id, simple: { limit: 1_000_000, period: 60 } });
const start = async (more = {}) => {
  const mf = new Miniflare(convertV4MiniflareOptions({ host: "127.0.0.1", port: 0, workers: [{
    name: "site", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET", "CLOUD_BUCKET"],
    bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_ACCOUNTS: [A, B, NEVER].join(), HOST_RELAY_ACCOUNTS: [A, B, NEVER, UNLISTED].join(), CLOUD_VOLUMES: "1", SYNC_URL_KEY: "k", SYNC_E2E: "1", ...more },
    durableObjects: Object.fromEntries([["SYNC_ACCOUNT", "SyncAccount"], ["SYNC_DOC", "SyncDoc"], ["SYNC_VOLUME", "SyncVolume"], ["HOST_RELAY", "HostRelay"]].map(([b, className]) => [b, { className, useSQLite: true }])),
    ratelimits: { SYNC_PREAUTH: limiter("1101"), SYNC_INGRESS_IP: limiter("1102"), SYNC_ACCOUNT_INGRESS: limiter("1103") },
  }] }));
  const url = (await mf.ready).origin, db = await mf.getD1Database("SHARE_DB", "site");
  await migrate(db);
  const post = async (path, body, headers = {}) => { const r = await dispatch(mf, url + path, { method: "POST", redirect: "manual", headers: { "content-type": "application/json", origin: url, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }); return { status: r.status, headers: r.headers, ...(await r.json().catch(() => ({}))) }; };
  const signIn = async (a) => (await post("/auth/dev", { token: "dev-token", account_id: a })).headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
  const token = async (cookie) => (await post("/api/relay/v1/tokens", { label: "a computer" }, { cookie })).token;
  return { mf, db, url, post, signIn, token, chain: chainUrl(url.replace("http", "ws") + "/relay"), asks: (t, body, headers = {}) => post("/api/relay/v1/chain", body, { ...(t ? { authorization: `Bearer ${t}` } : {}), ...headers }) };
};

const S = await start();
let off;
try {
  const a = await S.signIn(A), t = await S.token(a), tb = await S.token(await S.signIn(B));
  ok(!!t && !!tb, "two accounts, a relay token each");
  ok(S.chain === S.url + "/api/relay/v1/chain", "the host asks the site whose relay it is");
  const ask = (token, head) => askSite(S.chain, token, head, 10_000);

  const none = await ask(t);
  ok(none.none === true && none.site === AUD && none.account === idOf(A), "an account that never began a key chain: it has none, by its name", none);

  // its browsers, as they make it
  const x = await account(idOf(A), AUD), laptop = await x.dev("laptop"), phone = await x.dev("phone");
  const put = async (by) => { const r = await S.post("/api/sync/v1/e2e/chain", await x.sent(by), { cookie: a }); if (r.status !== 201) throw new Error(`the site took no entry: ${JSON.stringify(r)}`); };
  await x.start(laptop); await put(laptop);
  await x.add(laptop, phone); await put(laptop);
  const two = await ask(t);
  ok(two.list?.site === AUD && two.list.account === idOf(A) && two.list.entries.join("\n") === x.chain.join("\n"), "with nothing but its relay token a host gets the account's chain, whole and byte for byte", two);
  const before = x.state.head;
  ok((await ask(t, before)).same === true, "asked with its last entry, and nothing is newer: the same");
  await x.remove(laptop, phone); await put(laptop);
  const three = await ask(t, before);
  ok(three.list?.entries.length === 3 && three.list.entries.join("\n") === x.chain.join("\n") && JSON.parse(three.list.entries[2]).body.op === "remove", "the phone is removed: the same question brings the chain that says so", three);

  const paged = [await S.asks(t, { from: 1 }), await S.asks(t, { from: 3 })];
  ok(paged[0].entries?.length === 2 && paged[0].from === 1 && paged[0].head.seq === 2 && paged[0].base === 0 && paged[1].entries?.length === 0 && paged[1].head.hash === x.state.head, "from an entry on, and past the end, with the last one's hash", paged);
  ok(Object.keys(paged[0]).filter((k) => !["status", "headers"].includes(k)).sort().join() === "account,aud,base,chain,entries,from,head" && paged[0].headers.get("cache-control") === "no-store", "it says no more than that, and nobody keeps it on the way");

  const other = await ask(tb, x.state.head);
  ok(other.none === true && other.account === idOf(B), "another account's token: that one's own answer, whatever it names", other);

  const wrong = [await S.asks(undefined, { from: 0 }), await S.asks("rt" + "x".repeat(40), { from: 0 }), await S.asks(undefined, { from: 0 }, { cookie: a })];
  ok(wrong.every((r) => r.status === 401 && r.entries === undefined && r.chain === undefined), "no token, a made-up one, or a browser's sign-in instead: nothing", wrong.map((r) => r.status));
  const bad = [];
  for (const b of ["{", "null", {}, { from: -1 }, { from: 1.5 }, { from: "0" }, { from: 0, head: 5 }]) bad.push((await S.asks(t, b)).status);
  ok(bad.every((s) => s === 400), "a question that isn't one: refused", bad);
  ok((await dispatch(S.mf, S.chain, { headers: { authorization: `Bearer ${t}` } })).status === 405, "it's only asked by POST");

  const ip = { "cf-connecting-ip": "203.0.113.7" };
  const used = { ...ip, "x-test-reg": "chain 203.0.113.7" }, own = { ...ip, "x-test-reg": `chain token ${createHash("sha256").update(t).digest("hex")}` };
  const limits = [await S.asks("rt" + "x".repeat(40), { from: 0 }, used), await S.asks(t, { from: 0 }, used), await S.asks(t, { from: 0 }, own), await S.asks(tb, { from: 0 }, own), await S.asks(t, { from: 0 }, { ...ip, "x-test-reg": "203.0.113.7" })].map((r) => r.status);
  ok(limits.join() === "429,200,429,200,200", "bad tokens used up their address's count: they're refused, and a good token from there still gets its answer; a good one is counted by itself, apart from the registrations", limits);
  const failed = await S.asks(t, { from: 0 }, { "x-test-account-fails": "1" });
  ok(failed.status === 503 && failed.chain === undefined, "the account's object fails: no answer, never an empty chain", failed.status);

  const tokens = await dispatch(S.mf, S.url + "/api/relay/v1/tokens", { headers: { cookie: a } }).then((r) => r.json());
  await S.post("/api/relay/v1/tokens/revoke", { id: tokens.tokens[0].id }, { cookie: a });
  ok((await S.asks(t, { from: 0 })).status === 401 && "silent" in (await ask(t)), "a revoked token gets nothing: to the host it's as no answer");
  const never = await S.signIn(UNLISTED), tn = await S.token(never);
  ok((await ask(tn)).unknown === true, "an account that can have no key chain here: the host goes on as at a site without them");

  off = await start({ SYNC_E2E: "", CLOUD_VOLUMES: "" });
  const t2 = await off.token(await off.signIn(A));
  ok(!!t2 && (await askSite(off.chain, t2, undefined, 10_000)).unknown === true, "a site without key chains: it doesn't know the question");
} catch (e) { ok(false, String(e?.stack ?? e)); }
await S.mf.dispose(); await off?.mf.dispose();
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
