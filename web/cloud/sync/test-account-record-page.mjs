// ci: web-sync.13 order=65 chrome
// The account's own record as a browser reads and writes it (web/workspace/e2e/account-record.ts), in headless Chromium
// with real WebCrypto and IndexedDB (each browser is an origin of its own), against the sync server in Miniflare:
//   - written by one browser and read by another; the last version taken kept, sealed, over a reload;
//   - a new browser waits until one of the account's has written one since it came in, unless it is told to take what is
//     there (a recovery);
//   - one not signed as it should be is an error, and an older version or another of the same number isn't taken: never an
//     empty record. An answer that comes late is asked for again;
//   - a page closed at any step of a write: nothing another browser added is taken for removed here;
//   - a store from earlier goes on, from what the browsers have and what is only there;
//   - a removed browser's version isn't read: what counts is the last one taken here;
//   - two browsers writing at once, a lost answer, and a key chain that moves: read again, and nothing lost.
//   CHROME=google-chrome node web/cloud/sync/test-account-record-page.mjs
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { startCloud } from "./test-harness.mjs";
import { browser } from "../../agents/a14-cases.mjs";
import { toBlank } from "../../test-deadline.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 700) : "")); if (!c) failures++; };
const ACCOUNT = "7ec07d00-0201-4e2e-8e2e-e2e2e2e2e211";
const C = await startCloud({ accounts: [ACCOUNT], bindings: { SYNC_E2E: "1", SYNC_TEST_PIN_MS: "1000" } });
let minutes = 0;
// (the server counts an account's writes and changes by the minute: this test's own minutes)
const minute = () => C.fetchAt(C.url, "/__test/e2e?account=" + ACCOUNT, { method: "POST", body: J({ shift: ++minutes * 61_000 }) });

const dir = mkdtempSync(join(tmpdir(), "sb-account-record-")), entry = join(dir, "entry.ts"), ws = join(here, "../../workspace");
writeFileSync(entry, [
  `export * as K from ${J(join(ws, "e2e", "device-keys.ts"))};`,
  `export * as R from ${J(join(ws, "e2e", "account-record.ts"))};`,
  `export * as L from ${J(join(ws, "account-list.ts"))};`,
  `export { e2eAccountOf } from ${J(join(ws, "e2e-here.ts"))};`,
  `export { accountHash } from ${J(join(here, "../../sync-protocol/protocol.ts"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.code = async (f) => { try { return { ok: await f() }; } catch (e) { return { code: e?.why ?? e?.code ?? String(e?.stack ?? e), message: String(e?.message) }; } };
window.acct = e2eAccountOf(await accountHash(await (await fetch("/account")).text()));
window.aud = (await (await fetch("/api/sync/v1/e2e/chain?from=0")).json()).aud;
window.load = (t) => K.DeviceKeys.load(acct, t);
window.enc = (s) => new TextEncoder().encode(s); window.dec = (b) => b && new TextDecoder().decode(b);
// (every request of the record's goes through \`f\`: what it returns is the answer; undefined lets it through)
window.via = (f) => { const t = async (m, p, b) => { if (!p.includes("/e2e/record")) return K.sameOrigin(m, p, b); t.n[m] = (t.n[m] ?? 0) + 1; return (await f(m, p, b, t.n[m])) ?? K.sameOrigin(m, p, b); }; t.n = {}; return t; };
window.rec = async (t, keys) => new R.AccountRecord(keys ?? (await load()), aud, R.keptRecord, t);
// (what a read says, with its data as text; \`take\`: and it is taken over)
window.told = async (r, take) => { const o = { ...r, base: dec(r.base), ...("there" in r ? { there: dec(r.there) } : {}) }; if (r.usable) { o.data = dec(r.data); delete o.took; if (take) await r.took(); } return o; };
window.look = async (o, t) => told(await (await rec(t)).read(o));
window.take = async (o, t) => told(await (await rec(t)).read(o), true);
window.wrote = async (w) => w && (await w.took(), true);
window.put = async (s, o, t) => wrote(await (await rec(t)).write(() => enc(s), o));
window.add = async (what, t) => wrote(await (await rec(t)).write((r) => enc([dec(r.data), what].join("+"))));
// (a caller that keeps something here, words, and merges three ways: \`stop\`, the page is as if closed at that step)
window.words = (x) => new Set((x ?? "").split("+").filter(Boolean));
window.merge = (base, mine, theirs) => { const b = words(base), m = words(mine), t = words(theirs); return [...new Set([...m, ...t])].filter((w) => (m.has(w) && t.has(w)) || !b.has(w)).sort().join("+"); };
window.sync = async (stop) => {
  const here = (s) => (s === undefined ? localStorage.getItem("words") ?? "" : localStorage.setItem("words", s)), closed = (at) => (at === stop ? (window.stopped = at, new Promise(() => {})) : null);
  let want; const w = await (await rec(via(async (m, p, b) => { if (m !== "PUT") return; await closed("not sent"); const r = await K.sameOrigin(m, p, b); await closed("stored"); return r; }))).write(async (r) => { await closed("read"); return enc(want = merge(dec(r.base), here(), dec(r.usable ? r.data : r.there ?? r.base))); });
  await closed("written"); here(want); await closed("in place"); await w.took(); await closed("taken"); return want; };
window.row = async () => (await (await fetch("/api/sync/v1/e2e/record")).json()).record;
window.me = async () => (await load()).device.id;
window.ready = true;</script>`;

const servers = [];
async function site() {
  const cookie = await C.signIn(ACCOUNT);
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x"), chunks = [];
    if (u.pathname === "/s.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
    if (u.pathname === "/account") return res.writeHead(200).end(ACCOUNT);
    if (!u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "text/html" }).end(html);
    for await (const c of req) chunks.push(c);
    const r = await C.fetchAt(C.url, u.pathname + u.search, { method: req.method, headers: { cookie, origin: C.url, ...Object.fromEntries(Object.entries(req.headers).filter(([k]) => k.startsWith("x-"))), ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" }).end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return { url: `http://127.0.0.1:${server.address().port}/`, cookie };
}
const B = await browser();
const open = async () => {
  const { url, cookie } = await site();
  if ((await C.enable(cookie)).status !== 200) throw new Error("sync isn't on");
  const P = await B.tab();
  const go = async () => { await toBlank(P.send); await P.send("Page.navigate", { url }); await P.until(`window.ready === true`, 15000); };
  await go();
  return { run: (body) => P.ev(`code(async () => { ${body} })`), reload: go };
};
/** A browser's enrollment carried through, by one the account has. */
const enroll = async (had, fresh, name) => {
  await minute();
  const s = await fresh.run(`window.en = await K.DeviceKeys.enroll(${J(name)}, acct); return en.session`);
  await had.run(`window.ap = await (await load()).approveEnrollment(${J(s.ok)}, { pollMs: 50 }); return 1`);
  const there = await fresh.run(`return en.code({ pollMs: 50 })`), at = await had.run(`return ap.code({ pollMs: 50 })`);
  if (!there.ok || there.ok !== at.ok) throw new Error("the digits differ: " + J([s, there, at]));
  await had.run(`await ap.approve(); window.added = ap.complete({ pollMs: 50 }); return 1`);
  await fresh.run(`en.confirmCode(${J(there.ok)}); await en.approved({ pollMs: 50 }); await en.finish({ pollMs: 50 }); return 1`);
  const r = await had.run(`return (await added).device`);
  if (!r.ok) throw new Error("not added: " + J(r));
  return r.ok;
};
const is = (r, want) => !!r.ok && Object.entries(want).every(([k, v]) => J(r.ok[k]) === J(v));

try {
  let r;
  const one = await open(), two = await open();
  const made = await one.run(`const m = await K.DeviceKeys.create("one", acct); await m.confirm(); return { code: m.recoveryCode, id: m.keys.device.id }`);
  ok(!!made.ok?.code, "(an account with a key chain)", made);
  const ONE = made.ok.id, TWO = await enroll(one, two, "two");

  // ---- one writes, the other reads
  r = await two.run(`return look()`);
  ok(is(r, { usable: false, why: "none", base: null }), "nothing written yet: said, and not as an empty record", r);
  r = await one.run(`return [await put("hosts 1"), await look()]`);
  ok(r.ok?.[0] === true && is({ ok: r.ok[1] }, { usable: true, data: "hosts 1", base: "hosts 1", version: 1, signer: ONE, current: true, old: false }), "written: this browser reads it back, and it is the last one it took", r);
  r = await two.run(`return look()`);
  ok(is(r, { usable: true, data: "hosts 1", base: null, version: 1, signer: ONE, next: false, current: true, old: false }), "the other browser reads the same, and by whom it is", r);
  r = await two.run(`await take(); return look()`);
  ok(is(r, { data: "hosts 1", base: "hosts 1" }), "taken over there: the last one taken", r);
  r = await two.run(`let got; const t = via(async (m, p, b) => { const r = await K.sameOrigin(m, p, b); got = r.json.record; return r; }), x = await look({}, t); return { bytes: "sealed" in got, version: got.version, data: x.data }`);
  ok(is(r, { bytes: false, version: 1, data: "hosts 1" }), "unchanged since: the server is asked, and sends no bytes", r);
  await two.reload();
  await one.run(`return put("hosts 2")`);
  r = await two.run(`return look()`);
  ok(is(r, { data: "hosts 2", base: "hosts 1", version: 2, next: true }), "the next version, after a reload: what is new and what was taken before, side by side", r);
  r = await two.run(`await look(); return look()`);
  ok(is(r, { base: "hosts 1" }), "read and not taken over: still new", r);
  await one.run(`return put("hosts 3")`);
  r = await two.run(`return take()`);
  ok(is(r, { data: "hosts 3", base: "hosts 1", version: 3, next: false }), "two versions on: not the next one", r);
  r = await one.run(`return (await rec()).write((x) => null)`);
  ok(r.ok === false && (await one.run(`return (await row()).version`)).ok === 3, "nothing to change: nothing is written", r);

  // ---- what is kept and what is sent say nothing
  r = await two.run(`const kept = await R.keptRecord.get(acct), all = JSON.stringify(kept) + JSON.stringify(await row()); return { v: kept.row.version, plain: all.includes("hosts") || atob(kept.row.sealed.replaceAll("-", "+").replaceAll("_", "/")).includes("hosts") }`);
  ok(is(r, { v: 3, plain: false }), "the copy kept in the browser is the sealed one", r);
  r = await one.run(`const D = "a".repeat(26), K0 = "k".repeat(43), host = (i) => ({ id: "a".repeat(24) + "abcdefghijklmnopqrstuvwxyz234567"[i >> 5] + "abcdefghijklmnopqrstuvwxyz234567"[i & 31], key: K0, name: "a host with a longer name " + i, relay: "wss://relay.example/relay", place: i, at: i, by: D });
    const none = L.writeList(L.emptyList()), forty = L.writeList({ ...L.emptyList(), hosts: Array.from({ length: 40 }, (_, i) => host(i)) }), k = await (await load()).epochKeys(0), g = (await row()).generation;
    return [none.length, forty.length, (await R.sealRecord(k, g, 1, none)).length, (await R.sealRecord(k, g, 1, forty)).length]`);
  ok(r.ok?.[0] < 200 && r.ok[1] > 5000 && r.ok[2] === 65536 && r.ok[3] === 65536, "no host and forty weigh the same, sealed", r);
  r = await one.run(`return (await rec()).write(() => new Uint8Array(300000))`);
  ok(r.code === "too_large" && (await one.run(`return (await row()).version`)).ok === 3, "more than a record holds: an error, and nothing is sent", r);

  // ---- what a server might give instead: an error each time, never an empty record, and nothing taken
  await one.run(`window.v3 = await row(); await put("hosts 4"); window.v4 = await row(); return 1`);
  const v3 = (await one.run(`return v3`)).ok;
  await two.run(`await take(); return 1`);
  const instead = (body) => two.run(`const real = await row(); const was = ${J(v3)}; return look({}, via((m) => m === "GET" ? { status: 200, json: { record: ${body} } } : undefined))`);
  for (const [what, body, why] of [
    ["the newest under another hash", "({ ...real, hash: was.hash })", "not_ours"],
    ["the version before with the newest one's number", "({ ...was, version: 5, prev: real.hash })", "not_ours"],
    ["the newest with a later number", "({ ...real, version: 5, prev: real.hash })", "not_ours"],
    ["one with other bytes", "({ ...real, version: 5, prev: real.hash, sealed: was.sealed })", "not_ours"],
    ["one of a browser the key chain hasn't", `({ ...real, version: 5, prev: real.hash, signer: "${"a".repeat(26)}" })`, "not_ours"],
    ["one written at a point the key chain never had", "({ ...real, version: 5, prev: real.hash, head: was.hash })", "not_ours"],
    ["one of a size none has", `({ ...real, version: 5, prev: real.hash, sealed: "AAAA" })`, "bad_form"],
    ["one without its bytes, that isn't the one it has", "({ ...real, version: 5, prev: real.hash, hash: was.hash, sealed: undefined })", "bad_form"],
    ["something else", `"none"`, "bad_form"],
    ["no answer to the question", "undefined", "bad_form"],
  ]) { r = await instead(body); ok(r.code === why, `${what}: refused (${r.code})`, r); }
  r = await instead("was");
  ok(is(r, { usable: false, why: "older", base: "hosts 4", there: null }), "the version before the one it took: not taken, and said, with what it took last", r);
  r = await two.run(`return look({}, via(() => ({ status: 500, json: {} })))`);
  ok(r.code === "server", "a server's error is an error", r);
  r = await two.run(`return look()`);
  ok(is(r, { data: "hosts 4", base: "hosts 4", version: 4 }), "(and the real one is read as before)", r);
  // (a signature that is right by its hash and wrong by its key)
  r = await two.run(`const real = await row(); return look({}, via((m) => m === "GET" ? { status: 200, json: { record: { ...real, sig: ${J(v3.sig)} } } } : undefined))`);
  ok(r.code === "not_ours", "another version's signature: refused", r);
  // (this browser's own verified chain says which kind of device signed)
  const viewed = (o) => two.run(`const k = await load(), real = await k.chain(true), view = { ...real, get currentEpoch() { return real.currentEpoch; }, ...(${o})(real) };
    return told(await (await rec(undefined, { account: k.account, device: k.device, epochKeys: (n) => k.epochKeys(n), chain: async () => view, chainAsPinned: async () => view })).read())`);
  const kind = (k) => viewed(`(real) => ({ device: (id) => ({ ...real.device(id), kind: ${J(k)} }) })`);
  r = [await kind("cli"), await kind("provisioned"), await kind("app")];
  ok(r[0].code === "not_ours" && r[1].code === "not_ours" && is(r[2], { data: "hosts 4" }), "one signed by a command-line device or a machine: refused; by the app: read", r);
  r = await viewed(`(real) => ({ epochAt: (h) => real.epochAt(h) + 1 })`);
  ok(r.code === "not_ours", "one sealed for another epoch than the key chain was at where it was written: refused", r);
  r = await two.run(`const k = await (await load()).epochKeys(0), a = "g".repeat(43), b = await R.sealRecord(k, a, 7, enc("x")), out = [dec(await R.openRecord(k, a, 7, b))];
    for (const [g, v] of [[a, 8], ["h".repeat(43), 7]]) out.push((await code(() => R.openRecord(k, g, v, b))).code);
    const c = b.slice(); c[200] ^= 1; out.push((await code(() => R.openRecord(k, a, 7, c))).code); return out`);
  ok(J(r.ok) === J(["x", "wont_open", "wont_open", "wont_open"]), "sealed bytes open as the version and key chain they were sealed for only", r);

  // ---- a server that lost it, or that has one from before the key chain was begun anew
  r = await two.run(`const real = await row(); return [await look({}, via((m) => m === "GET" ? { status: 200, json: { record: null } } : undefined)), await look({}, via((m) => m === "GET" ? { status: 200, json: { record: { ...real, generation: "g".repeat(43) } } } : undefined))]`);
  ok(r.ok?.every((x) => is({ ok: x }, { usable: false, why: "none", base: "hosts 4" })), "none there, or one of a key chain that is over: said, with the last one taken here", r);
  r = await two.run(`let sent; await put("again", {}, via((m, p, b) => m === "GET" ? { status: 200, json: { record: null } } : (sent = b, { status: 201, json: {} }))).catch(() => {}); const v = (await R.keptRecord.get(acct)).row.version; return { version: sent.version, prev: sent.prev === (await row()).hash, v }`);
  ok(is(r, { version: 5, prev: true, v: 5 }), "written again there, it goes on from the last one taken, so that no other browser sees it go back", r);
  r = await two.run(`await R.forgetRecord(acct); const real = await row(), x = await code(() => look({}, via((m) => m === "GET" ? { status: 200, json: { record: { ...real, hash: "h".repeat(43) } } } : undefined))); await take(); return x.code`);
  ok(r.ok === "not_ours", "one under another hash than its own: refused, also by a browser that has taken none", r);

  // ---- two at once, a lost answer, a chain that moves
  await minute();
  await one.run(`await put("s"); return 1`);
  for (let i = 0; i < 3; i++) await Promise.all([one.run(`return add("a${i}")`), two.run(`return add("b${i}")`)]);
  r = await one.run(`return (await look()).data`);
  ok(J(r.ok?.split("+").sort()) === J(["a0", "a1", "a2", "b0", "b1", "b2", "s"]), "two browsers writing at once: each one's change is there", r);
  r = await one.run(`let n = 0; const t = via(async (m, p, b) => { if (m === "PUT" && n++ === 0) { await K.sameOrigin(m, p, b); throw new TypeError("lost"); } }), v = (await row()).version; await add("c", t); return { puts: t.n.PUT, by: (await row()).version - v, c: (await look()).data.split("+").filter((x) => x === "c").length }`);
  ok(is(r, { puts: 2, by: 1, c: 1 }), "an answer that got lost: sent again as it was, and stored once", r);
  r = await one.run(`const t = via((m) => m === "PUT" ? { status: 409, json: { error: "conflict", reason: "record_moved" } } : undefined), x = await code(() => add("d", t)); return { why: x.code, puts: t.n.PUT }`);
  ok(is(r, { why: "busy", puts: 6 }), "never its turn: an error after six tries", r);
  // (another tab of this browser has taken a newer version while the answer was on its way)
  await two.run(`await take(); window.late = look({}, via(async (m, p, b, n) => { if (n > 1) return; const r = await K.sameOrigin(m, p, b); window.asked = true; await new Promise((go) => { window.go = go; }); return r; })); while (!window.asked) await new Promise((x) => setTimeout(x, 20)); return 1`);
  const before = (await one.run(`await take(); await add("later"); return (await row()).version`)).ok;
  r = await two.run(`await take(); go(); return late`);
  ok(is(r, { usable: true, version: before }) && r.ok.data.endsWith("+later"), "an answer that was long on its way, a newer version taken meanwhile: asked for again, and the newer one read", r);
  r = await one.run(`return code(() => add("d", via((m) => m === "PUT" ? { status: 403, json: { error: "forbidden" } } : undefined)))`);
  ok(r.ok?.code === "forbidden", "refused for another reason: an error at once", r);

  // ---- a page closed at each step of a write, while the other browser adds one thing and takes another out
  {
    await one.run(`await put("all"); localStorage.setItem("words", "all"); return 1`);
    await two.run(`await take(); localStorage.setItem("words", "all"); return sync()`);
    const lost = [];
    let n = 0;
    for (const step of ["read", "not sent", "stored", "written", "in place", "taken"]) {
      await minute();
      n++;
      await one.run(`const w = words(localStorage.getItem("words")); w.delete("one${n - 1}"); w.add("one${n}"); localStorage.setItem("words", [...w].join("+")); return sync()`);
      await two.run(`const w = words(localStorage.getItem("words")); w.delete("two${n - 1}"); w.add("two${n}"); localStorage.setItem("words", [...w].join("+")); window.stopped = null; void sync(${J(step)}); while (!window.stopped) await new Promise((x) => setTimeout(x, 20)); return 1`);
      await two.reload();
      const got = [(await two.run(`return sync()`)).ok, (await one.run(`return sync()`)).ok];
      if (got.some((x) => x !== `all+one${n}+two${n}`)) lost.push([step, ...got]);
    }
    ok(lost.length === 0 && n === 6, "a page closed at any of the six steps of a write, and opened again: what the other browser added stays, what it took out is gone, and so with its own", lost);
  }
  r = await one.run(`await put("t"); const x = await rec(), w = await x.write(() => enc("t2")), was = (await look()).base; await w.took(); return [was, (await look()).base]`);
  ok(J(r.ok) === J(["t", "t2"]), "written, and not said to be taken over: what was taken before still counts", r);

  // ---- a store from earlier
  {
    const store = (record) => C.fetchAt(C.url, "/__test/e2e?account=" + ACCOUNT, { method: "POST", body: J({ record }) });
    await minute();
    await one.run(`await put("s"); return 1`);
    const three = await open(); await enroll(one, three, "a third");
    await one.run(`await add("0"); return 1`);
    for (const x of [two, three]) await x.run(`return take()`);
    const v = (await one.run(`return (await row()).version`)).ok, first = (await one.run(`return (await row()).hash`)).ok;
    await store("keep");
    await one.run(`return add("one")`); await two.run(`return take()`);
    await store("back");
    r = await two.run(`return [await take(), (await R.keptRecord.get(acct)).row.version]`);
    ok(is({ ok: r.ok?.[0] }, { usable: false, why: "older", base: "s+0+one", there: null }) && r.ok[1] === v + 1, "an older version than this browser has seen: not taken, and what it took last stays", r);
    // (one that never saw the newer version writes there: another version of the same number)
    await three.run(`return add("three")`);
    r = await two.run(`return look()`);
    ok(is(r, { usable: false, why: "older", base: "s+0+one", there: "s+0+three" }), "another version of the same number: not taken either, and what it says is given, for a write to keep it", r);
    r = await two.run(`localStorage.setItem("words", "s+0+one+two"); await (await rec()).write((x) => enc(merge(null, dec(x.base), dec(x.there)) + "+two")).then(wrote); const x = await row(); return { version: x.version, prev: x.prev }`);
    const there = (await three.run(`return R.keptRecord.get(acct)`)).ok;
    ok(is(r, { version: v + 2, prev: there.row.hash }), "but written over: above both, after the one that is there", [r, v, first]);
    r = [await one.run(`return take()`), await two.run(`return look()`), await three.run(`return take()`)];
    ok(r.every((x) => is(x, { usable: true, data: "0+one+s+three+two", version: v + 2 })), "…and every browser goes on from that, with what each had", r);
    const id = (await three.run(`return me()`)).ok;
    await three.run(`await add("last of it"); return 1`);
    const its = (await one.run(`return row()`)).ok;
    await minute();
    await one.run(`await (await load()).removeDevice(${J(id)}); await (await rec()).write((x) => enc(dec(x.base) + "+on")).then(wrote); await put("s"); return 1`);
    r = await one.run(`return look({}, via((m) => m === "GET" ? { status: 200, json: { record: ${J(its)} } } : undefined))`);
    ok(is(r, { usable: false, why: "older", there: null }), "an older one by a browser that's removed since: nothing of it is given", r);
    await two.run(`return take()`);
  }
  // ---- the browser enrolled again, as another device
  {
    const again = await open(), was = await enroll(one, again, "again");
    await one.run(`return put("s+for again")`);
    await again.run(`return take()`);
    r = await again.run(`const was = await R.keptRecord.get(acct); await K.forgetKeys(acct); return was.device`);
    const now = await enroll(one, again, "again");
    ok(r.ok === was && now !== was, "(another device in the same browser, with the copy of the one before)", [r, was, now]);
    r = await again.run(`return [await look(), await code(() => put("mine")), (await R.keptRecord.get(acct)).device]`);
    ok(is({ ok: r.ok?.[0] }, { usable: false, why: "waiting", base: null }) && r.ok[1].code === "waiting" && r.ok[2] === was, "a browser set up again waits as a new one does: what it kept as another device doesn't count", r);
    await one.run(`return put("s")`);
    r = await again.run(`await take(); return [await look(), (await R.keptRecord.get(acct)).device]`);
    ok(is({ ok: r.ok?.[0] }, { usable: true, data: "s", base: "s", old: false }) && r.ok[1] === now, "…till one is written since, which it keeps as its own", r);
    // (the key chain is read after the record: one written by a browser that came in meanwhile is known)
    await two.run(`window.asked = false; window.late = look({}, via(async (m, p, b, n) => { if (n > 1) return; window.asked = true; await new Promise((go) => { window.go = go; }); })); while (!window.asked) await new Promise((x) => setTimeout(x, 20)); return 1`);
    const newer = await open(), id = await enroll(one, newer, "newer");
    await one.run(`return put("s")`);
    await newer.run(`await take(); return add("by the newer")`);
    r = await two.run(`go(); return late`);
    ok(is(r, { usable: true, data: "s+by the newer", signer: id }), "a browser added, and its version written, while this one asked: read, for the key chain is looked at after the record", r);
    await two.run(`return take()`);
    await minute();
    await one.run(`await take(); for (const d of ${J([was, now, id])}) await (await load()).removeDevice(d); await put("s"); return 1`);
    await two.run(`return take()`);
  }
  // ---- a copy in the form of before, a row alone
  r = await two.run(`await take(); const row = (await R.keptRecord.get(acct)).row;
    const store = (f) => new Promise((ok, bad) => { const r = indexedDB.open("sagebrush-account-record-v1"); r.onerror = bad; r.onsuccess = () => { const t = r.result.transaction("taken", "readwrite"); f(t.objectStore("taken")); t.oncomplete = () => { r.result.close(); ok(); }; t.onabort = bad; }; });
    await store((s) => s.put(row, acct)); const first = await code(async () => take()), then = await look(); await store((s) => s.put({ some: "thing" }, acct)); const odd = await code(() => look()); await R.forgetRecord(acct); await take(); return [first, then, odd]`);
  ok(is(r.ok?.[0] ?? {}, { usable: true, data: "s", base: null }) && is({ ok: r.ok[1] }, { base: "s" }) && !!r.ok[2].code, "the copy kept here is in the form of before: as if none was taken, and the next one is kept; what is nothing known is an error", r);
  // ---- a copy kept here that doesn't open
  r = await two.run(`const k = await load(), real = await row(), as = (o) => new R.AccountRecord(k, aud, { get: async () => ({ device: k.device.id, row: { ...real, hash: "h".repeat(43), ...o }, seen: { version: real.version - 1, hash: "h".repeat(43) }, past: [] }), see: async () => {}, take: async () => {} });
    return [await code(async () => told(await as({ generation: "g".repeat(43) }).read())), await code(async () => told(await as({ sealed: real.sealed.slice(0, 200) + (real.sealed[200] === "A" ? "B" : "A") + real.sealed.slice(201) }).read()))]`);
  ok(is(r.ok?.[0] ?? {}, { usable: true, data: "s", base: null }) && r.ok[1].code === "wont_open", "the copy kept here is of a key chain that is over, and doesn't open any more: none was taken; one of the key chain there is that doesn't open: an error, never none", r);

  // ---- a new browser waits for a version written since it came in
  const three = await open(), THREE = await enroll(one, three, "three");
  r = await three.run(`return [await look(), await code(() => put("mine")), await look({ orOlder: true })]`);
  ok(is({ ok: r.ok?.[0] }, { usable: false, why: "waiting", base: null }) && r.ok[1].code === "waiting", "a version from before it came in: not read, and not written over", r);
  ok(r.ok?.[2].usable === true && r.ok[2].old === true && r.ok[2].data === "s", "unless it is told to take what is there, which says that it may be old", r);
  r = await three.run(`await take({ orOlder: true }); const again = await look(); await R.forgetRecord(acct); return again`);
  ok(is(r, { usable: true, old: false }), "taken once, it is the last one taken, and read like any other", r);
  await one.run(`return add("for three")`);
  r = await three.run(`return take()`);
  ok(is(r, { usable: true, old: false, signer: ONE }) && r.ok.data.endsWith("for three"), "one written since: read", r);

  // ---- a writer that is removed
  await minute();
  await one.run(`await put("good"); return 1`);
  await two.run(`await put("from two"); return 1`);
  await three.run(`await take(); return 1`);
  await two.run(`await put("last of two"); return 1`);
  const four = await open();
  await enroll(one, four, "four");
  r = await one.run(`await (await load()).removeDevice(${J(TWO)}); return look()`);
  ok(is(r, { usable: false, why: "removed", base: "good" }), "the last version of a browser removed since isn't read; there is the last one taken here", r);
  r = await three.run(`return look()`);
  ok(is(r, { usable: false, why: "removed", base: "from two" }), "each browser has its own: one that took what the other wrote while it was the account's keeps it", r);
  r = await four.run(`return [await look(), await code(() => put("x"))]`);
  ok(is({ ok: r.ok?.[0] }, { usable: false, why: "removed", base: null }) && r.ok[1].code === "waiting", "one that has none waits for another to write, and begins nothing anew", r);
  r = await one.run(`await (await rec()).write((x) => enc(dec(x.base) + " again")).then(wrote); return look()`);
  ok(is(r, { usable: true, data: "good again", signer: ONE, current: true, next: false }), "written again from there, for the new epoch", r);
  r = await four.run(`return take()`);
  ok(is(r, { usable: true, data: "good again", old: false }), "and then the one that waited has it", r);
  r = await two.run(`return look()`);
  ok(!!r.code, "the removed browser reads nothing any more", r);

  // ---- the epoch ends under a version
  await minute();
  r = await one.run(`await (await load()).removeDevice(${J((await four.run(`return me()`)).ok)}); return look()`);
  ok(is(r, { usable: true, data: "good again", current: false }), "a version of an epoch that is over: read, and said", r);
  r = await one.run(`await put("good again"); return look()`);
  ok(is(r, { usable: true, current: true }), "written again, it is of the new one", r);
  const five = await open(), FIVE = await enroll(one, five, "five");
  await one.run(`return put("before five goes")`);
  r = await one.run(`let once = false; const t = via(async (m) => { if (m === "PUT" && !once) { once = true; await (await load()).removeDevice(${J(FIVE)}); } }); await put("moved", {}, t); return { puts: t.n.PUT, ...(await look()) }`);
  ok(is(r, { puts: 2, data: "moved", current: true }), "a browser removed just as this one writes: sealed again for the epoch that began", r);

  // ---- recovery: what is there is taken and written again before the lost browsers are removed
  await minute();
  const six = await open();
  r = await six.run(`let early; const r = await K.DeviceKeys.recover(${J(made.ok.code)}, "six", acct, async (reader) => { early = await told(await new R.AccountRecord(reader, aud, R.keptRecord).read({ orOlder: true })); }); await r.confirm();
    const wait = await look(), w = await (await rec()).write((x) => x.data, { orOlder: true }); await w.took(); return { early: early.data, wait: wait.why, now: await look() }`);
  ok(is(r, { early: "moved", wait: "waiting" }) && is({ ok: r.ok.now }, { usable: true, data: "moved", old: false, current: true }), "a recovered browser takes the list that is there, and writes it again as its own", r);
  r = await six.run(`const k = await load(); for (const d of [${J(ONE)}, ${J(THREE)}]) await (await load()).removeDevice(d); return look()`);
  ok(is(r, { usable: true, data: "moved" }), "so it is still there once the others are removed", r);

  // ---- who let each one in
  {
    const seven = await open(), id = await enroll(six, seven, "seven"), SIX = (await six.run(`return me()`)).ok;
    r = await seven.run(`return (await (await load()).devices({ removed: true })).map((x) => [x.device.id, x.device.by, x.device.code])`);
    const of = (x) => r.ok?.find((d) => d[0] === x)?.slice(1);
    ok(J([of(ONE), of(TWO), of(SIX), of(id)]) === J([[null, false], [ONE, false], [null, true], [SIX, true]]), "the first browser was let in by nobody, and without the code; one it added, by it; one in by the recovery code, by nobody; and one that added has come in with it too", r);
  }

  // ---- two tabs, and forgetting
  r = await six.run(`const now = await R.keptRecord.get(acct); await R.keptRecord.take(acct, now.device, { ...now.row, version: now.row.version + 5 }); await R.keptRecord.take(acct, now.device, now.row); await R.keptRecord.see(acct, now.device, now.row); const k = await R.keptRecord.get(acct), v = k.row.version - now.row.version, seen = k.seen.version - now.row.version; await R.forgetRecord(acct); return { v, seen, gone: await R.keptRecord.get(acct) }`);
  ok(is(r, { v: 5, seen: 5, gone: null }), "a newer copy another tab kept isn't replaced by an older; forgotten, none is left", r);
} catch (e) {
  ok(false, "it ran to its end", String(e?.stack ?? e));
} finally {
  await B.close?.();
  for (const s of servers) s.close();
  await C.stop();
}
console.log(failures ? `account-record-page: ${failures} of ${count} FAILED` : `account-record-page: all ${count} passed`);
process.exit(failures ? 1 : 0);
