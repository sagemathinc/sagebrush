// ci: web-sync.10 order=41
// "Clear history" isn't offered anywhere, so the server doesn't take it: refused before anything is looked at, the same when
// it's sent again, and every earlier patch is still there. It is taken only by a test's Worker with SYNC_TEST_CLEAR_HISTORY "on"
// (web/sync/env.ts clearsHistory), never by one built without the test seams, whatever is set.
//
//   node web/cloud/sync/test-clear-off.mjs
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { useCrypto, webCrypto } from "../../workspace/fleet/core/index.mjs";
import { keyFromSeed } from "../../workspace/fleet/core/ed25519.mjs";
import { b64 as code64, idOfBytes, newId, random } from "../../workspace/fleet/core/bytes.mjs";
import * as E from "../../workspace/e2e/core/index.mjs";
import { hpkeDouble as hpke } from "../../workspace/e2e/hpke-double.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ACCOUNT = "abababab-0011-4aba-8aba-abababab0011", DOC = "d0c0d0c00011", CLIENT = "clientC001";
let count = 0, failures = 0;
const ok = (cond, what) => { count++; if (!cond) { failures++; console.log("FAIL", what); } };
const pid = (t, c) => t.toString(36).padStart(11, "0") + "_" + c;
const b64 = (s) => Buffer.from(s).toString("base64");
const open = async (h, device) => {
  const s = await h.socket(await h.signIn(ACCOUNT));
  s.send({ t: "hello", v: 3, device, name: device, index_after: 0 });
  await s.next((m) => m.t === "welcome");
  return s;
};
const texts = (p) => (p?.items ?? []).flatMap((b) => { let at = 0; const body = Buffer.from(b.body, "base64"); return b.patches.map((e) => body.subarray(at, (at += e.size)).toString()); });

const cases = [
  { name: "the switch isn't set", bindings: { SYNC_TEST_PIN_MS: "60000" }, taken: false },
  { name: 'the switch has another value than "on"', bindings: { SYNC_TEST_PIN_MS: "60000", SYNC_TEST_CLEAR_HISTORY: "1" }, taken: false },
  { name: "the switch is on, without the test seams, as a deployed one is", bindings: { SYNC_TEST_CLEAR_HISTORY: "on" }, taken: false },
  { name: "the switch is on, in a test", bindings: { SYNC_TEST_PIN_MS: "60000", SYNC_TEST_CLEAR_HISTORY: "on" }, taken: true },
];
for (const c of cases) {
  const h = await startCloud({ accounts: [ACCOUNT], bindings: c.bindings });
  try {
    await h.enable(await h.signIn(ACCOUNT));
    const s = await open(h, "device-clear-01");
    const w = ["one", "two", "three"];
    for (let i = 0; i < w.length; i++) {
      const a = await s.ask({ t: "batch", doc: DOC, epoch: 1, kind: "notebook", patches: [{ cseq: i + 1, id: pid(100 + i, CLIENT), parents: i ? [pid(99 + i, CLIENT)] : [], size: w[i].length }], body: b64(w[i]) });
      ok(a?.t === "ack", `${c.name}: patch ${i + 1} is stored ${JSON.stringify(a).slice(0, 200)}`);
    }
    const fgen = s.claims.find((x) => x.client === CLIENT)?.answer?.claim?.fgen;
    const clear = { t: "clear", doc: DOC, expect_head: { epoch: 1, seq: 3 }, fgen: { [CLIENT]: fgen }, root: { patches: [{ cseq: 4, id: pid(200, CLIENT), parents: [], size: 4 }], body: b64("root") } };
    const a = await s.ask(clear), again = await s.ask(clear);
    if (c.taken) ok(a?.t === "ack" && a.batch.head.epoch === 2 && again?.t === "ack" && again.batch.seq === a.batch.seq, `${c.name}: taken, and sent again it's the same one (${JSON.stringify([a, again]).slice(0, 300)})`);
    else {
      const off = (x) => x?.t === "error" && x.code === "forbidden" && x.detail?.why === "clear_off";
      ok(off(a), `${c.name}: refused (${JSON.stringify(a).slice(0, 200)})`);
      ok(off(again), `${c.name}: sent again after a lost answer, refused in the same way (${JSON.stringify(again).slice(0, 200)})`);
      // (one for a document that isn't there, and one that makes no sense, say no more than that)
      ok(off(await s.ask({ ...clear, doc: "d0c0d0c00012", noClaim: true })) && off(await s.ask({ ...clear, expect_head: null, noClaim: true })), `${c.name}: nothing else is answered by it either`);
      // (the document goes on where it was)
      const next = await s.ask({ t: "batch", doc: DOC, epoch: 1, kind: "notebook", patches: [{ cseq: 4, id: pid(200, CLIENT), parents: [pid(102, CLIENT)], size: 4 }], body: b64("four") });
      ok(next?.t === "ack" && next.batch.head.epoch === 1, `${c.name}: the document takes its next change (${JSON.stringify(next).slice(0, 200)})`);
    }
    // (long enough for the alarm that deletes a cleared epoch's rows, where there is one)
    await new Promise((r) => setTimeout(r, 1500));
    const f = await open(h, "device-clear-02");
    const old = await f.ask({ t: "pull", doc: DOC, epoch: 1, after: 0 });
    if (c.taken) ok(old?.t === "error" && old.code === "epoch", `${c.name}: the earlier patches are gone (${JSON.stringify(old).slice(0, 200)})`);
    else ok(old?.t === "batches" && texts(old).join() === "one,two,three,four" && old.head.epoch === 1, `${c.name}: another device reads every patch (${texts(old)})`);
    s.ws.close();
    f.ws.close();
  } finally {
    await h.stop();
  }
}
// ---- an account with a key chain: a piece of the right form is refused too
{
  useCrypto(webCrypto());
  const h = await startCloud({ accounts: [ACCOUNT], bindings: { SYNC_TEST_PIN_MS: "60000", SYNC_E2E: "1" } });
  try {
    const hash = createHash("sha256").update("sagebrush-account\n" + ACCOUNT).digest("hex"), cookie = await h.signIn(ACCOUNT), text = (b) => new TextDecoder().decode(b);
    await h.enable(cookie);
    const ctx = { aud: "https://dev.sagebrush.space", account: idOfBytes(Uint8Array.from(Buffer.from(hash.slice(0, 32), "hex"))) };
    const id = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem(), signer = E.deviceSigner(id, sign), rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud), S = E.newEpochSecret();
    const entry = await E.sealEntry(signer, E.nextBody(null, ctx, "genesis", {
      device: { id, name: "laptop", kind: "browser", sign: code64(sign.raw), kem: code64(kem.publicRaw) }, recovery: { sign: code64(rk.sign.raw), kem: code64(rk.kem.publicRaw) },
      epoch: { n: 0, suite: 1, commit: await E.epochCommit(S, ctx.account, 0), keyring: null },
    }), sign, { recovery: rk.sign });
    const state = (await E.applyChainEntry(null, entry, ctx)).state, wrappers = [];
    for (const recipient of [{ kind: "device", id }, { kind: "recovery", id: ctx.account }]) wrappers.push(text(await E.wrapEpoch({ hpke, state, ctx, sender: { id, sign, kem, signer }, recipient, n: 0, S })));
    const made = await dispatch(h.mf, h.url + "/api/sync/v1/e2e/chain", { method: "POST", headers: { cookie, origin: h.url, "x-sync-account": hash, "content-type": "application/json" }, body: JSON.stringify({ entry: text(entry), keyring: null, wrappers }) });
    ok(made.status === 201, `with a key chain: it has one (${made.status} ${(await made.text()).slice(0, 200)})`);
    // (the form of a sealed piece, web/sync-protocol/protocol.ts isSealedSlice, with nothing in it that opens)
    const piece = (n) => Buffer.concat([Buffer.from([1, 0, 0, 0, 32]), Buffer.from("a".repeat(32)), Buffer.from([0, 0, 0, 0, 0, 0, 0, 1]), Buffer.alloc(68, n)]), one = piece(1), two = piece(2), root = piece(9);
    const s = await open(h, "device-clear-05");
    for (const [i, p] of [one, two].entries()) {
      const a = await s.ask({ t: "batch", doc: DOC, epoch: 1, kind: "notebook", patches: [{ cseq: i + 1, id: pid(100 + i, CLIENT), parents: i ? [pid(99 + i, CLIENT)] : [], size: p.length }], body: p.toString("base64") });
      ok(a?.t === "ack", `with a key chain: patch ${i + 1} is stored (${JSON.stringify(a).slice(0, 200)})`);
    }
    const other = await open(h, "device-clear-06"), CT = "clientC009";
    const a = await other.ask({ t: "clear", doc: DOC, expect_head: { epoch: 1, seq: 2 }, root: { patches: [{ cseq: 1, id: pid(200, CT), parents: [], size: root.length }], body: root.toString("base64") } });
    ok(a?.t === "error" && a.code === "forbidden" && a.detail?.why === "clear_off", `with a key chain: refused (${JSON.stringify(a).slice(0, 200)})`);
    await new Promise((r) => setTimeout(r, 1500));
    const p = await (await open(h, "device-clear-07")).ask({ t: "pull", doc: DOC, epoch: 1, after: 0 });
    ok(p?.t === "batches" && p.head.epoch === 1 && Buffer.concat(p.items.map((x) => Buffer.from(x.body, "base64"))).equals(Buffer.concat([one, two])), `with a key chain: every piece is still there, byte for byte (${JSON.stringify(p).slice(0, 200)})`);
  } finally {
    await h.stop();
  }
}
// ---- the document's own object, the sockets opened before, and the epochs ended before: one site, which took it and then
// doesn't any more
{
  const on = { SYNC_TEST_PIN_MS: "60000", SYNC_TEST_CLEAR_HISTORY: "on" }, h = await startCloud({ accounts: [ACCOUNT], bindings: on });
  try {
    const cookie = await h.signIn(ACCOUNT), owner = createHash("sha256").update("sagebrush-account\n" + ACCOUNT).digest("hex"), D2 = "d0c0d0c00013", CQ = "clientC002";
    await h.enable(cookie);
    const object = async (doc) => { const ns = await h.mf.getDurableObjectNamespace("SYNC_DOC", "sync"); return ns.get(ns.idFromName(`doc:${owner}:${doc}`)); };
    const s = await open(h, "device-clear-03");
    const put = (doc, client, cseq, text) => s.ask({ t: "batch", doc, epoch: 1, kind: "notebook", patches: [{ cseq, id: pid(100 + cseq, client), parents: cseq > 1 ? [pid(99 + cseq, client)] : [], size: text.length }], body: b64(text) });
    for (const [doc, client] of [[DOC, CLIENT], [D2, CQ]]) for (const [i, w] of ["one", "two"].entries()) ok((await put(doc, client, i + 1, w))?.t === "ack", `(${doc}: patch ${i + 1})`);
    const fgen = (client) => s.claims.find((x) => x.client === client)?.answer?.claim?.fgen;
    const root = (client) => ({ patches: [{ cseq: 3, id: pid(200, client), parents: [], size: 4 }], body: b64("root") });
    await (await object(DOC)).testHoldAlarm({ on: true });
    const cl = await s.ask({ t: "clear", doc: DOC, expect_head: { epoch: 1, seq: 2 }, fgen: { [CLIENT]: fgen(CLIENT) }, root: root(CLIENT) });
    const before = await (await object(DOC)).testRetired();
    ok(cl?.t === "ack" && before.retired.length === 1 && before.rows["1"]?.batches === 2, `one document is cleared, its ended epoch still to be deleted (${JSON.stringify([cl, before]).slice(0, 300)})`);
    await h.rebind({ SYNC_TEST_CLEAR_HISTORY: "" });
    // (the alarm that was held is set again: it goes on where the document was)
    const s2 = await open(h, "device-clear-04");
    const on2 = await s2.ask({ t: "batch", doc: DOC, epoch: 2, kind: "notebook", patches: [{ cseq: 1, id: pid(300, "clientC003"), parents: [pid(200, CLIENT)], size: 3 }], body: b64("new") });
    ok(on2?.t === "ack", `the cleared document takes its next change (${JSON.stringify(on2).slice(0, 200)})`);
    await (await object(DOC)).testArmAlarm();
    let after;
    for (let i = 0; i < 100; i++) { after = await (await object(DOC)).testRetired(); if (!after.retired.length) break; await new Promise((r) => setTimeout(r, 100)); }
    ok(after.retired.length === 0 && !after.rows["1"] && after.rows["2"]?.batches === 2, `an epoch that ended before goes on being deleted, and the new one stays (${JSON.stringify(after)})`);
    const d2 = await object(D2), w = { account: ACCOUNT, writer: "session:device-clear-03", author: "person", device: "device-clear-03" };
    const r = root(CQ), direct = await d2.clear({ ...w, expect_head: { epoch: 1, seq: 2 }, root: { doc: D2, epoch: 2, patches: r.patches, body: new TextEncoder().encode("root") }, fgen: { [CQ]: fgen(CQ) }, pin_expires: Date.now() + 60_000 });
    const rows = await d2.testRetired();
    ok(direct?.error?.code === "forbidden" && direct.error.detail?.why === "clear_off" && rows.retired.length === 0 && rows.rows["1"]?.batches === 2 && !rows.rows["2"], `the document's object refuses it by itself, before it writes anything (${JSON.stringify([direct, rows]).slice(0, 300)})`);
    s2.ws.close();
    const open2 = s.ws.readyState === 1 ? await s.ask({ t: "clear", doc: D2, expect_head: { epoch: 1, seq: 2 }, fgen: { [CQ]: fgen(CQ) }, root: r }) : null;
    // (here the change ends such a socket; one that lived on would meet the same refusal)
    ok(open2 === null || (open2?.code === "forbidden" && open2.detail?.why === "clear_off"), `a socket opened before the change is closed, or refused (${JSON.stringify(open2)?.slice(0, 200)})`);
  } finally {
    await h.stop();
  }
}
// ---- nothing goes past the refusal but the size probe, whose class is on DEV alone (site/test-no-probe-in-prod.mjs)
{
  const root = join(here, "../.."), own = readdirSync(root, { recursive: true }).filter((f) => /\.m?ts$/.test(f) && !/(^|\/)(node_modules|dist|vendor)\//.test(f) && /\bclearNow\b/.test(readFileSync(join(root, f), "utf8"))).sort();
  ok(JSON.stringify(own) === JSON.stringify(["cloud/sync/dev-probe.ts", "cloud/sync/doc.ts", "sync/doc.ts"]), `only the document's object, here and in the older server, and the size probe's name what clears (${own})`);
}
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
