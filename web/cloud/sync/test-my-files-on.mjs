// ci: web-sync.13 order=48
// Who has My files (web/cloud/sync/my-files-on.ts), on a site that lists them as production does (CLOUD_ACCOUNTS; every
// signed-in account may ask to sync, and SYNC_E2E isn't set), in Miniflare with real Durable Objects:
//   - the list's forms: ids only, and nobody while it is unset, empty or has anything else in it;
//   - an account that isn't listed gets a 404 on every route of volumes and of the key chain, and syncs as before;
//   - a listed one begins its key chain, then makes its volume and claims it, in that order only;
//   - the notebook page's own sync takes nothing new from it;
//   - a listed one that has something in that sync begins no key chain, and is told why: all of it is served, and goes on;
//   - off the list, its key chain is read and changed as before, its files aren't served; listed again, all is there;
//   - DEV as it is: whoever may sync, and a key chain that outlives that.
//
//   node web/cloud/sync/test-my-files-on.mjs
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { useCrypto, webCrypto } from "../../workspace/fleet/core/index.mjs";
import { keyFromSeed } from "../../workspace/fleet/core/ed25519.mjs";
import { b64, idOfBytes, newId, random } from "../../workspace/fleet/core/bytes.mjs";
import * as E from "../../workspace/e2e/core/index.mjs";
import { cloudTokenMessage } from "../../workspace/e2e/cloud-token.mjs";
import { SEALED_VOLUME_KEY, volumeKeyPutMessage } from "../../workspace/e2e/volume-key.mjs";
import { hpkeDouble as hpke } from "../../workspace/e2e/hpke-double.mjs";

const { chainFor, chainsOn, driveFor, listed } = await import("data:text/javascript;base64," + execFileSync("bun", ["build", join(dirname(fileURLToPath(import.meta.url)), "my-files-on.ts"), "--format", "esm"]).toString("base64"));
useCrypto(webCrypto());
let failures = 0, count = 0;
function ok(cond, what, detail) {
  count++;
  console.log((cond ? "ok   " : "FAIL ") + what + (cond || detail === undefined ? "" : " " + JSON.stringify(detail).slice(0, 700)));
  if (!cond) failures++;
}
const J = JSON.stringify;
const sha = (b) => createHash("sha256").update(b).digest("hex"), hashOf = (id) => sha("sagebrush-account\n" + id);
const id = (n) => `a11f1e50-00${n}-4a11-8a11-a11f1e5000${n}`;
const A = id("01"), B = id("02"), C = id("03"), D = id("04"), E5 = id("05"), F = id("06"), G = id("07"), H = id("08");
const CHAIN = "/api/sync/v1/e2e/chain", KEYS = "/api/sync/v1/e2e/volume-key", CLOUD = "/api/cloud/v1/";

// ---- the list
{
  const site = (CLOUD_ACCOUNTS, more = {}) => ({ CLOUD_VOLUMES: "1", CLOUD_ACCOUNTS, SYNC_ADMIT: "all", ...more });
  for (const [list, may] of [[A, true], [`${B},${A}`, true], [` ${B} ,, ${A}\n`, true], [B, false], [undefined, false], ["", false], [",", false], ["*", false], ["all", false], [`${A},*`, false], [`${A},all`, false], [`${A} ${B}`, false], [`${A};${B}`, false], [J([A]), false], [A.toUpperCase(), false], [A.slice(0, -1), false], [`${A},${B}0`, false]])
    ok(driveFor(site(list), A) === may && chainFor(site(list), A) === may, `the list ${J(list)}: ${may ? "it has them" : "it hasn't"}`);
  ok(!listed(site("*"), "*") && !listed(site(""), "") && !listed(site(undefined), undefined) && !listed(site("undefined"), undefined), "no account at all is never listed");
  ok(!driveFor(site(A, { CLOUD_VOLUMES: "0" }), A) && !chainFor(site(A, { CLOUD_VOLUMES: undefined }), A), "the list alone, with volumes off: nobody");
  ok(!driveFor(site(undefined, { SYNC_E2E: "1", SYNC_ACCOUNTS: A, SYNC_TEST_ACCOUNTS: A }), A) && !chainFor(site(undefined, { SYNC_E2E: "1", SYNC_ACCOUNTS: A }), A), "off DEV, who may sync has no part in it");
  ok(driveFor({ SHARE_DEV: "1", SYNC_ACCOUNTS: A }, A) && !driveFor({ SHARE_DEV: "1", SYNC_ACCOUNTS: A }, B) && chainFor({ SHARE_DEV: "1", SYNC_E2E: "1", SYNC_ACCOUNTS: A }, A) && !chainFor({ SHARE_DEV: "1", SYNC_ACCOUNTS: A }, A), "on DEV: whoever may sync, the key chain with SYNC_E2E");
  ok(!chainsOn(site(undefined)) && !chainsOn(site("")) && chainsOn(site(",")) && !chainsOn(site(A, { CLOUD_VOLUMES: "" })), "a site has key chains once its list is set");
}

/** An account's first device and its genesis, made as a browser of `aud`'s makes them. */
async function genesis(account, aud) {
  const ctx = { aud, account: idOfBytes(Uint8Array.from(Buffer.from(hashOf(account).slice(0, 32), "hex"))) };
  const did = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem(), signer = E.deviceSigner(did, sign), text = (b) => new TextDecoder().decode(b);
  const rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud), S = E.newEpochSecret();
  const body = E.nextBody(null, ctx, "genesis", {
    device: { id: did, name: "Chrome on Linux", kind: "browser", sign: b64(sign.raw), kem: b64(kem.publicRaw) },
    recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch: { n: 0, suite: 1, commit: await E.epochCommit(S, ctx.account, 0), keyring: null },
  });
  const entry = await E.sealEntry(signer, body, sign, { recovery: rk.sign }), { state } = await E.applyChainEntry(null, entry, ctx), wrappers = [];
  for (const recipient of [{ kind: "device", id: did }, { kind: "recovery", id: ctx.account }]) wrappers.push(text(await E.wrapEpoch({ hpke, state, ctx, sender: { id: did, sign }, recipient, n: 0, S })));
  return { ctx, id: did, sign, append: { entry: text(entry), keyring: null, wrappers } };
}
const caller = (h) => (cookie) => async (method, path, body, headers = {}) => {
  const r = await h.fetchAt(h.url, path, { method, headers: { ...(cookie ? { cookie } : {}), origin: h.url, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, ...(body === undefined ? {} : { body: J(body) }) });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
/** A device's cloud token, by its signature. */
async function tokenOf(call, g) {
  const asked = await call("GET", CLOUD + "token");
  return { asked, ...(await call("POST", CLOUD + "token", { device: g.id, challenge: asked.challenge, sig: b64(await g.sign.sign(cloudTokenMessage({ ...g.ctx, challenge: asked.challenge, signer: g.id }))) })) };
}
const x = newId(), vid0 = "a".repeat(26);
const CHAINS = [["GET", "chain"], ["GET", "chain?from=x"], ["GET", "wrapper?kind=recovery"], ["GET", "keyring/1"], ["GET", "volume-key"], ["GET", "volume-key/" + vid0], ["PUT", "volume-key/" + vid0, {}], ["GET", "record"], ["PUT", "record", {}], ["GET", "enroll"], ["GET", `enroll/${x}/1`], ["POST", `enroll/${x}/1`, { msg: "AAAA" }], ["POST", "chain", {}], ["GET", "no-such-route"]];
const DRIVE = [["GET", "token"], ["POST", "token", {}], ["GET", "own"], ["POST", "own", { vid: vid0 }], ["POST", "volumes", { sealed_meta: "", config: "Yw==", key_commitment: "none" }], ["GET", `volumes/${vid0}/head`], ["GET", "no-such-route"]];
const each = async (call, prefix, routes) => { const out = []; for (const [m, p, b] of routes) { const r = await call(m, prefix + p, b); out.push([m, p, r.status, J(r.error)]); } return out; };
const all404 = (got) => got.every(([, , status, error]) => status === 404 && error === got[0][3]);

// ---- a site off DEV, with a list
{
  const ISSUER = "https://auth.example.test", mail = (a) => a.slice(9, 13) + "@example.test";
  const h = await startCloud({ accounts: [A, B, C, D, E5, F, G, H], cloud: true, bindings: {
    SHARE_DEV: "", DEV_AUTH_TOKEN: "", SITE_ORIGIN: "https://sagebrush.space", FILES_ORIGIN: "https://files.test", SYNC_ACCOUNTS: "", SYNC_ADMIT: "all", SYNC_EMAILS: [A, B, C, D, E5, F, G, H].map(mail).join(","), CLOUD_ACCOUNTS: `${C},${D}`,
    AUTH_PROVIDER: "workos", AUTH_ENV: "prod", AUTH_ORIGIN: "https://sagebrush.space", WORKOS_CLIENT_ID: "client_01TEST", WORKOS_ISSUER: ISSUER, WORKOS_API_KEY: "sk_test_x", REFRESH_KEYS: "v1:" + Buffer.alloc(32, 7).toString("base64"),
  } });
  try {
    const db = () => h.mf.getD1Database("SHARE_DB", "sync"), as = caller(h);
    /** Signed in, as the site's own sign-in leaves it, a moment ago. */
    const signIn = async (account) => {
      const d = await db(), token = randomBytes(32).toString("base64url"), t = Math.floor(Date.now() / 1000);
      await d.prepare("INSERT INTO accounts (account_id, email, name, created, last_login) VALUES (?1, ?2, 'n', ?3, ?3) ON CONFLICT DO NOTHING").bind(account, mail(account), t).run();
      await d.prepare("INSERT INTO identities (identity_id, issuer, subject, account_id, created, email, email_at, email_obs) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?5, 1) ON CONFLICT DO NOTHING").bind("ident-" + account, ISSUER, "user_" + account, account, t, mail(account)).run();
      await d.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, identity_id, provider_sid, abs_expires, validated, reauth_ms) VALUES (?1, ?2, ?3, ?4, 'workos', ?5, ?6, ?4, ?3, ?7)").bind(sha(token), account, t, t + 3000, "ident-" + account, "session_" + token.slice(0, 8), t * 1000).run();
      return "__Host-sb_session=" + token;
    };
    const stored = async (account) => { const ns = await h.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"), n = await ns.get(ns.idFromName("acct:" + hashOf(account))).testE2E({}); return Object.entries(n).filter(([k, v]) => k.startsWith("e2e_") && v !== -1); };
    const file = (dseq, path) => ({ t: "ops", ops: [{ dseq, t: dseq, by: "person", op: "mkdir", path, kind: "folder" }] });
    const open = async (cookie, device) => { const ws = await h.socket(cookie); ws.send({ t: "hello", v: 3, device, name: device, index_after: 0 }); return { ws, welcome: await ws.next((m) => m.t === "welcome") }; };

    // ---- signed out, and an account that isn't listed
    const sB = await signIn(B), b = as(sB), nobody = as(null);
    ok((await nobody("GET", CLOUD + "token")).status === 401 && (await nobody("GET", CHAIN)).status === 401, "signed out: a 401");
    const noDrive = await each(b, CLOUD, DRIVE), noChain = await each(b, "/api/sync/v1/e2e/", CHAINS);
    ok(all404(noDrive) && all404(noChain), "an account that isn't listed: the same 404 on every route of volumes, and on every one of the key chain", [noDrive, noChain]);
    ok((await stored(B)).length === 0, "and nothing was stored for it");
    ok((await h.enable(sB)).status === 200, "it turns sync on as before");
    const bs = await open(sB, "device-list-b001"), put = await bs.ws.ask(file(1, "/as-before"));
    ok(bs.welcome?.state === "active" && put?.t === "ack", "and syncs in its own way", [bs.welcome, put]);
    bs.ws.ws.close();

    // ---- the notebook page's own sync, of an account that is listed later
    const sA = await signIn(A), a = as(sA), LIST = { CLOUD_ACCOUNTS: `${A},${C},${D},${E5},${F},${G},${H}` };
    ok((await h.enable(sA)).status === 200, "(an account with the notebook page's sync on)");
    // (three more that have something there: a folder, a notebook and a file; a notebook alone, made by its first change, with
    // nothing in the log; a file alone)
    const nb = "aaaaaaaaaaa1", bytes = Buffer.from("what is in the file"), ndoc = "aaaaaaaaaaa2";
    const patch = (doc, n) => ({ t: "batch", doc, epoch: 1, fgen: { clientS001: 0 }, patches: [{ cseq: n, id: `${String(n).padStart(11, "0")}_clientS001`, parents: [], size: 3 }], body: Buffer.from("one").toString("base64") });
    const putBlob = (cookie, b) => h.fetchAt(h.url, "/api/sync/v1/blob/" + sha(b), { method: "PUT", headers: { cookie, origin: h.url, "content-type": "application/octet-stream", "x-sb-ct-sha256": sha(b) }, body: b });
    const getBlob = async (cookie, b) => { const r = await h.fetchAt(h.url, "/api/sync/v1/blob/" + sha(b), { headers: { cookie, "sec-fetch-site": "same-origin" }, redirect: "manual" }); await r.arrayBuffer(); return r.status; };
    const sE = await signIn(E5), sF = await signIn(F), sG = await signIn(G), sH = await signIn(H), had = [];
    for (const s of [sE, sF, sG, sH]) had.push((await h.enable(s)).status);
    const es0 = await open(sE, "device-list-e001"), fs0 = await open(sF, "device-list-f001");
    had.push((await es0.ws.ask(file(1, "/before")))?.t, (await es0.ws.ask(patch(nb, 1)))?.t, (await putBlob(sE, bytes)).status, (await fs0.ws.ask(patch(ndoc, 1)))?.t, (await putBlob(sG, bytes)).status);
    es0.ws.ws.close(); fs0.ws.ws.close();
    ok(J(had) === '[200,200,200,200,"ack","ack",201,"ack",201]', "(three more with something synced)", had);
    await h.rebind(LIST);
    const as1 = await open(sA, "device-list-a001"), late = await as1.ws.ask(file(1, "/late"));
    ok(as1.welcome?.state === "readonly" && late?.code === "readonly", "listed: with nothing there yet, nothing is taken", [as1.welcome, late]);

    // ---- a listed one that has something in the notebook page's sync
    /** all it has there, as a device reads it */
    const readAll = async (cookie, device, doc) => {
      const x = await open(cookie, device), ix = await x.ws.ask({ t: "pull_index", after: 0 }), p = await x.ws.ask({ t: "pull", doc, epoch: 1, after: 0 });
      x.ws.ws.close();
      return { state: x.welcome?.state, paths: ix?.ops?.map((o) => o.path), patches: p?.items?.length ?? p?.code, file: await getBlob(cookie, bytes) };
    };
    const were = await readAll(sE, "device-list-e001", nb);
    ok(were.state === "active" && J(were.paths) === '["/before"]' && were.patches === 1 && were.file < 400, "one that has something there: its folder, notebook and file are served", were);
    // (a sign-in long ago: refused all the same, before it is asked to sign in again)
    await (await db()).prepare("UPDATE sessions SET reauth_ms = 1 WHERE account_id = ?1").bind(F).run();
    for (const [what, cookie, who] of [["a folder, a notebook and a file", sE, E5], ["a notebook alone", sF, F], ["a file alone", sG, G]]) {
      const x = as(cookie), chain = await x("GET", CHAIN), no = await x("POST", CHAIN, (await genesis(who, "https://sagebrush.space")).append), after = await x("GET", CHAIN);
      ok([chain, no, after].every((r) => r.status === 404 && r.reason === "plaintext_log") && (await stored(who)).length === 0, `it has ${what}: no key chain begins; its routes answer as for an account that isn't listed, with the reason`, [chain, no, after]);
    }
    const still = await readAll(sE, "device-list-e002", nb), fStill = await readAll(sF, "device-list-f002", ndoc), gStill = await getBlob(sG, bytes);
    ok(J(still) === J(were) && fStill.patches === 1 && gStill < 400, "all of it is served as before, to a new device too", [still, fStill, gStill]);
    const es1 = await open(sE, "device-list-e001"), on = await es1.ws.ask(file(2, "/after"));
    es1.ws.ws.close();
    ok(on?.t === "ack" && (await as(sE)("GET", "/api/sync/v1/status")).state === "active", "and its sync goes on", on);
    {
      const x = as(sE), tok = await x("GET", CLOUD + "token");
      ok((await x("POST", CLOUD + "volumes", { sealed_meta: "", config: "Yw==", key_commitment: "none" }, { authorization: "Bearer " + tok.token })).status === 403, "it makes no volume either");
    }
    // (something stored between the append's checks and its transaction: the transaction looks again)
    {
      const ns = await h.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"), obj = ns.get(ns.idFromName("acct:" + hashOf(H))), x = as(sH);
      ok(J((await x("GET", CHAIN)).entries) === "[]", "one that turned that sync on and has nothing there may begin one");
      await obj.testE2E({ hold: 1500 });
      const going = x("POST", CHAIN, (await genesis(H, "https://sagebrush.space")).append);
      await new Promise((go) => setTimeout(go, 500));
      await obj.testE2E({ plant: "reservation" });
      const no = await going;
      ok(no.status === 409 && no.reason === "plaintext_log" && (await x("GET", CHAIN)).status === 404 && (await stored(H)).length === 0, "something stored while its key chain was being checked: none begins", no);
    }

    // ---- a listed one: the key chain first, then the volume
    const plain = await a("GET", CLOUD + "token"), bearer = (t) => ({ authorization: "Bearer " + t });
    ok(plain.status === 200 && typeof plain.token === "string", "with no key chain yet its session gets a token", plain);
    const own = await a("GET", CLOUD + "own", undefined, bearer(plain.token)), vol = { sealed_meta: "", config: Buffer.from("config").toString("base64"), key_commitment: "none" };
    const early = [await a("POST", CLOUD + "volumes", vol, bearer(plain.token)), await a("POST", CLOUD + "own", { vid: vid0 }, { ...bearer(plain.token), "x-sagebrush-account": hashOf(A) }), await a("GET", `${CLOUD}volumes/${vid0}/head`, undefined, bearer(plain.token))];
    ok(own.status === 200 && own.vid === null && early.every((r) => r.status === 403 && r.error.code === "chain"), "which tells it that it has no volume, and makes and opens none before the key chain", [own, early]);
    const g = await genesis(A, "https://sagebrush.space"), wrong = await a("POST", CHAIN, (await genesis(A, "https://dev.sagebrush.space")).append), begun = await a("POST", CHAIN, g.append);
    ok(wrong.status === 400 && begun.status === 201, "it begins its key chain, made for this site", [wrong, begun]);
    const old = await a("GET", CLOUD + "own", undefined, bearer(plain.token)), t = await tokenOf(a, g);
    ok(old.status === 401 && t.asked.challenge && !t.asked.token && t.status === 200, "from then on a token is a device's, by its signature", [old, t]);
    const made = await a("POST", CLOUD + "volumes", vol, bearer(t.token));
    ok(made.status === 201, "it makes its volume", made);
    const head = (await a("GET", CHAIN)).head, sealed = new Uint8Array(SEALED_VOLUME_KEY).fill(7), commitment = b64(random(32));
    sealed[0] = 1;
    const row = { key_gen: 1, recipient_kind: "account-epoch", recipient_id: "0", alg: 1, commitment, signer: g.id };
    const msg = await volumeKeyPutMessage({ account: g.ctx.account, chainGeneration: head.generation ?? head.hash, vid: made.vid, keyGen: 1, recipientKind: "account-epoch", recipientId: "0", alg: 1, sealed, commitment, signer: g.id });
    const kept = await a("PUT", `${KEYS}/${made.vid}`, { ...row, sealed: b64(sealed), sig: b64(await g.sign.sign(msg)) });
    const claim = await a("POST", CLOUD + "own", { vid: made.vid }, { ...bearer(t.token), "x-sagebrush-account": hashOf(A) });
    ok(kept.status === 201 && claim.status === 200 && claim.vid === made.vid && (await a("GET", CLOUD + "own", undefined, bearer(t.token))).vid === made.vid, "its key is kept in the key chain, and it is the account's own", [kept, claim]);
    ok((await a("GET", `${CLOUD}volumes/${made.vid}/head`, undefined, bearer(t.token))).status === 200 && (await b("GET", `${CLOUD}volumes/${made.vid}/head`, undefined, bearer(t.token))).status === 404, "it opens it; the account that isn't listed gets its 404");

    // ---- the notebook page's own sync, once there is a key chain
    const st = await a("GET", "/api/sync/v1/status"), en = await h.enable(sA), more = await as1.ws.ask(file(1, "/after")), up = await a("PUT", "/api/sync/v1/blob/" + sha("x"), "x", { "x-sb-ct-sha256": sha("x") });
    ok(st.available === true && st.state === "readonly" && en.status === 200 && (await en.json()).state === "readonly" && more?.code === "readonly" && up.status >= 400, "the notebook page's sync takes nothing new from it", [st, more, up]);
    as1.ws.ws.close();
    // (one that never had it on: it isn't turned on any more)
    const sC = await signIn(C), c = as(sC), st0 = await c("GET", "/api/sync/v1/status");
    ok(st0.available === false && (await c("POST", CHAIN, (await genesis(C, "https://sagebrush.space")).append)).status === 201, "another listed account, which never synced: only its key chain can be begun", st0);
    const st1 = await c("GET", "/api/sync/v1/status"), en1 = await c("POST", "/api/sync/v1/enable", {});
    ok(st1.available === false && st1.reason === "closed" && /can't be turned on any more/.test(st1.message) && en1.status === 403, "with one or without, it can't turn the notebook page's sync on", [st1, en1]);

    // ---- off the list
    const sD = await signIn(D), d = as(sD);
    ok((await d("GET", CHAIN)).status === 200, "(a listed account without a key chain reads that it has none)");
    for (const [what, list] of [["another account's", B], ["nobody", ","]]) {
      await h.rebind({ CLOUD_ACCOUNTS: list });
      const drive = await each(a, CLOUD, DRIVE), chain = await a("GET", CHAIN), again = await a("POST", CHAIN, g.append), keys = await a("GET", KEYS), waiting = await a("GET", "/api/sync/v1/e2e/enroll");
      ok(all404(drive), `the list is ${what}: its files aren't served`, drive);
      ok(chain.status === 200 && chain.entries[0] === g.append.entry && again.status === 400 && keys.volumes?.[0]?.vid === made.vid && J(waiting.waiting) === "[]", "its key chain is there as before, its volume's key in it", [chain.status, again, keys, waiting]);
      ok((await a("GET", "/api/sync/v1/status")).state === "readonly", "and the notebook page's sync is still closed for it");
      const none = await each(d, "/api/sync/v1/e2e/", CHAINS), begin = await d("POST", CHAIN, (await genesis(D, "https://sagebrush.space")).append);
      ok(all404(none) && begin.status === 404 && (await stored(D)).length === 0, "an account that hadn't begun one gets the 404, and begins none", [none, begin]);
    }
    await h.rebind({ CLOUD_ACCOUNTS: "" });
    ok(all404(await each(a, CLOUD, DRIVE)) && all404(await each(a, "/api/sync/v1/e2e/", CHAINS)) && (await a("GET", "/api/sync/v1/status")).state === "readonly", "no list at all: nothing of either is served, to the account that has them too");

    // ---- listed again
    await h.rebind(LIST);
    const t2 = await tokenOf(a, g), back = await a("GET", CLOUD + "own", undefined, bearer(t2.token));
    ok(back.vid === made.vid && (await a("GET", KEYS)).volumes?.[0]?.vid === made.vid, "listed again: its volume and its key chain are there", back);
    // (who may sync is apart: with nobody let, a listed account has its files all the same)
    await h.rebind({ ...LIST, SYNC_ADMIT: "" });
    const t3 = await tokenOf(a, g);
    ok((await a("GET", CLOUD + "own", undefined, bearer(t3.token))).vid === made.vid && (await b("GET", "/api/sync/v1/status")).available === false, "with sync open to nobody a listed account has its files all the same", t3);
    // …its feed too, till it signs out
    {
      const r = await h.fetchAt(h.url, CLOUD + "feed", { headers: { cookie: sA, origin: h.url, upgrade: "websocket", "sec-websocket-protocol": `sagebrush-drive-feed, token.${t3.token}, account.${hashOf(A)}` } }), told = [];
      let closed = null;
      r.webSocket?.addEventListener("message", (e) => told.push(JSON.parse(e.data).t));
      r.webSocket?.addEventListener("close", (e) => (closed = e.code));
      r.webSocket?.accept();
      const until = async (f) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((go) => setTimeout(go, 25)); };
      await until(() => told.length);
      r.webSocket?.send('{"t":"ping"}');
      await until(() => told.length > 1);
      const before = closed, out = await h.fetchAt(h.url, "/auth/logout", { method: "POST", headers: { cookie: sA, origin: h.url } });
      await until(() => closed !== null);
      ok(J(told) === '["hello","pong"]' && before === null && closed === 4401, "and its open feed, which a sign-out ends", [r.status, told, before, out.status, closed]);
    }
  } finally { await h.stop(); }
}

// ---- DEV: whoever may sync; a key chain begun is kept by one who may not any more
{
  const h = await startCloud({ accounts: [A, B], cloud: true, bindings: { SYNC_E2E: "1" } });
  try {
    const as = caller(h), sA = await h.signIn(A), a = as(sA), g = await genesis(A, "https://dev.sagebrush.space");
    const session = await a("GET", CLOUD + "token");
    ok((await a("POST", CLOUD + "volumes", { sealed_meta: "", config: "Yw==", key_commitment: "none" }, { authorization: "Bearer " + session.token })).status === 201, "on DEV a volume is made without a key chain too, as before");
    ok((await h.enable(sA)).status === 200 && (await a("POST", CHAIN, g.append)).status === 201 && (await a("GET", "/api/sync/v1/status")).state === "active", "a key chain begun, sync goes on, encrypted");
    await h.rebind({ SYNC_ACCOUNTS: B });
    const chain = await a("GET", CHAIN), status = await a("GET", "/api/sync/v1/status"), put = await a("POST", "/api/sync/v1/blobs/check", { blobs: [] });
    ok(chain.status === 200 && chain.entries[0] === g.append.entry && status.available === false && put.status === 403 && (await a("GET", CLOUD + "token")).status === 404, "it may not sync any more: its key chain is read as before, nothing is synced, and its volumes aren't served", [chain.status, status, put]);
  } finally { await h.stop(); }
}
console.log(failures ? `\n${failures} of ${count} FAILED` : `\nall ${count} passed`);
process.exit(failures ? 1 : 0);
