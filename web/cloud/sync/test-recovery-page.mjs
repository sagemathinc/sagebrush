// ci: web-sync.13 order=43 chrome
// The account's recovery and its unfinished changes (web/workspace/e2e/device-keys.ts, recovery-code.ts, volume-keys.ts),
// in headless Chromium with real WebCrypto and IndexedDB (each browser is an origin of its own), against the sync server
// in Miniflare:
//   - recovery with the code: a new browser, a new code and a new epoch, the drive opened first; a code that isn't it, and
//     one replaced since, get the same refusal, and nothing changes;
//   - a recovery whose entry is stored late: its keys are kept until the chain has it or another in its place, whatever the
//     person does meanwhile, and only one tab does one at a time;
//   - a new recovery code: whichever step fails, one of the two codes opens what the page says it does, over a reload;
//   - a removal whose drive key couldn't be sealed for the next epoch is unfinished, for every browser, until it is;
//   - an account whose key chain this browser has seen isn't begun anew because the server has none;
//   - a browser that was removed knows it from its own copy of the chain, and keeps its place in it.
//   CHROME=google-chrome node web/cloud/sync/test-recovery-page.mjs
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { startCloud } from "./test-harness.mjs";
import { browser } from "../../agents/a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 700) : "")); if (!c) failures++; };
const acct = (n) => `9b7f0000-00${String(n).padStart(2, "0")}-4e2e-8e2e-e2e2e2e2e2${String(n).padStart(2, "0")}`;
const ACCOUNTS = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12].map(acct);
const R2 = { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) };
const C = await startCloud({ accounts: ACCOUNTS, cloud: true, bindings: { SYNC_E2E: "1", ...R2 } });

const dir = mkdtempSync(join(tmpdir(), "sb-recovery-")), entry = join(dir, "entry.ts"), ws = join(here, "../../workspace");
writeFileSync(entry, [
  `export * as K from ${J(join(ws, "e2e", "device-keys.ts"))};`,
  `export { VolumeKeys, openAll, sealAgain, unfinished } from ${J(join(ws, "e2e", "volume-keys.ts"))};`,
  `export { e2eAccountOf } from ${J(join(ws, "e2e-here.ts"))};`,
  `export { accountHash } from ${J(join(here, "../../sync-protocol/protocol.ts"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.code = async (f) => { try { return { ok: await f() }; } catch (e) { return { code: e?.why ?? e?.code ?? String(e?.stack ?? e), message: String(e?.message), removed: e?.removed }; } };
window.hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
window.KEY = new Uint8Array(64).fill(7);
const id = await (await fetch("/account")).text();
window.acct = e2eAccountOf(await accountHash(id));
window.load = (t) => K.DeviceKeys.load(acct, t);
window.chain = async () => (await (await fetch("/api/sync/v1/e2e/chain?from=0")).json()).entries.map((e) => JSON.parse(e).body.op);
window.opened = async (t) => { const o = await new VolumeKeys(await load(t), t).open(vid); return { mk: hex(o.mk) === hex(KEY), current: o.current }; };
// (every request goes through \`f\`: what it returns is the answer, and what it throws is a request that got lost)
window.via = (f) => async (m, p, b) => (await f(m, p, b)) ?? K.sameOrigin(m, p, b);
window.names = async () => (await (await load()).devices()).map((d) => d.device.name).sort();
window.stores = () => new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onerror = () => no(r.error); r.onsuccess = async () => { const out = {}; for (const s of r.result.objectStoreNames) out[s] = await new Promise((k) => { const q = r.result.transaction(s).objectStore(s).getAllKeys(); q.onsuccess = () => k(q.result); }); r.result.close(); ok(out); }; });
window.ready = true;</script>`;

const servers = [];
/** A browser signed in as \`account\`: an origin of its own, so its IndexedDB is too. */
async function site(account) {
  const cookie = await C.signIn(account);
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x"), chunks = [];
    if (u.pathname === "/s.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
    if (u.pathname === "/account") return res.writeHead(200).end(account);
    if (!u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "text/html" }).end(html);
    for await (const c of req) chunks.push(c);
    const r = await C.fetchAt(C.url, u.pathname + u.search, { method: req.method, headers: { cookie, origin: C.url, ...Object.fromEntries(Object.entries(req.headers).filter(([k]) => k.startsWith("x-") || k === "authorization")), ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks).toString() } : {}) });
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" }).end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}/`;
}
const volumes = await C.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync");
let made = 0;
async function volume(account) {
  const vid = "abcdefghijklmnop"[made++].repeat(26), owner = createHash("sha256").update("sagebrush-account\n" + account).digest("hex");
  const r = await volumes.get(volumes.idFromName("vol:" + vid)).create({ vid, owner, device: "one", sealed_meta: "", config: Buffer.from("config").toString("base64url"), key_commitment: "kc" });
  if (r.ok?.generation !== 0) throw new Error("no volume: " + J(r));
  return vid;
}

const B = await browser();
const open = async (url, vid) => {
  const P = await B.tab();
  const go = async () => { await P.send("Page.navigate", { url: "about:blank" }); await P.send("Page.navigate", { url }); await P.until(`window.ready === true`, 15000); await P.ev(`window.vid = ${J(vid)}`); };
  await go();
  return { run: (body) => P.ev(`code(async () => { ${body} })`), reload: go };
};
/** A browser's enrollment carried through, by one the account has. */
const enroll = async (had, fresh, name) => {
  const s = await fresh.run(`window.en = await K.DeviceKeys.enroll(${J(name)}, acct); return en.session`);
  await had.run(`window.ap = await (await load()).approveEnrollment(${J(s.ok)}, { pollMs: 50 }); return 1`);
  const there = await fresh.run(`return en.code({ pollMs: 50 })`), at = await had.run(`return ap.code({ pollMs: 50 })`);
  if (there.ok !== at.ok) throw new Error("the digits differ: " + J([there, at]));
  await had.run(`await ap.approve(); window.added = ap.complete({ pollMs: 50 }); return 1`);
  await fresh.run(`en.confirmCode(${J(there.ok)}); await en.approved({ pollMs: 50 }); await en.finish({ pollMs: 50 }); return 1`);
  const r = await had.run(`return (await added).device`);
  if (!r.ok) throw new Error("not added: " + J(r));
  return r.ok;
};
const begin = (b, name = "one") => b.run(`const m = await K.DeviceKeys.create(${J(name)}, acct); await m.confirm(); await new VolumeKeys(m.keys).store(vid, KEY); return m.recoveryCode`);

try {
  let r;
  // ---- recovery
  {
    const A = acct(1), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid);
    const code = (await begin(one)).ok;
    ok(typeof code === "string" && code.length > 20, "(an account with a drive, and its recovery code)", code);
    const recover = (typed, before = "(r) => openAll(r)", t = "K.sameOrigin") => `const r = await K.DeviceKeys.recover(${J(typed)}, "two", acct, ${before}, ${t}); window.rec = r; return { code: r.recoveryCode, unconfirmed: r.keys.recoveryUnconfirmed }`;
    const swapped = code.replace(/[a-z0-9]/i, (c) => (c === "7" ? "6" : "7"));
    const other = (await one.run(`return (await K.DeviceKeys.load(acct)).recoveryCode().begin()`)).ok;
    const wrong = [];
    for (const c of [other, swapped, "nonsense", ""]) wrong.push(await two.run(recover(c)));
    ok(wrong.every((x) => x.code === "recovery_failed") && new Set(wrong.map((x) => x.message)).size === 1, "a code of another form, or that isn't this account's: one refusal, the same for all", wrong);
    r = await two.run(`return { chain: await chain(), stores: await stores() }`);
    ok(J(r.ok?.chain) === J(["genesis"]) && r.ok.stores.devices.length === 0, "and nothing changed, there or here", r);
    r = await two.run(recover(code, `async () => { throw Object.assign(new Error("the drive"), { code: "drive" }); }`));
    ok(r.code === "drive" && J((await two.run(`return chain()`)).ok) === J(["genesis"]), "a drive that doesn't open: the recovery stops before anything changes", r);
    r = await two.run(recover(code, undefined, `via((m, p) => m === "POST" && p.endsWith("/e2e/chain") ? { status: 401, json: { error: "fresh_auth_required" } } : undefined)`));
    ok(r.code === "sign_in" && (await two.run(`return stores()`)).ok.devices.length === 0, "a sign-in that isn't recent: said, and no keys are left here", r);
    r = await two.run(recover(code, `async (x) => { window.first = { chain: await chain(), n: (await x.chain()).currentEpoch }; await openAll(x); }`));
    const next = r.ok?.code;
    ok(next && next !== code && r.ok.unconfirmed === true, "with the code: this browser is one of the account's, with a new code to save", r);
    r = await two.run(`return { first, chain: await chain(), names: await names() }`);
    ok(J(r.ok?.first) === J({ chain: ["genesis"], n: 0 }) && J(r.ok.chain) === J(["genesis", "recover"]) && J(r.ok.names) === J(["one", "two"]), "the drive was opened first; then one entry, the lost browser still listed", r);
    r = await two.run(`const before = await unfinished(await load()), o = await opened(), s = await sealAgain(await load()); return { before, o, s, after: await unfinished(await load()), now: await opened() }`);
    ok(J(r.ok) === J({ before: [vid], o: { mk: true, current: false }, s: { left: 0 }, after: [], now: { mk: true, current: true } }), "the drive opens, and is sealed for the new epoch", r);
    const three = await open(await site(A), vid);
    r = await three.run(recover(code));
    ok(r.code === "recovery_failed" && r.message === wrong[0].message, "the code used opens nothing more, with the same words", r);
    r = await three.run(recover(next));
    ok(!!r.ok?.code && J((await three.run(`await sealAgain(await load()); return opened()`)).ok) === J({ mk: true, current: true }), "the new one does", r);
    // (another device changes the chain while the drive is being opened: the recovery is done again on the chain as it is then)
    const late = await open(await site(A), vid);
    const going = late.run(recover(r.ok.code, `async (x) => { await openAll(x); window.tries = (window.tries ?? 0) + 1; while (tries === 1 && !window.go) await new Promise((r) => setTimeout(r, 50)); }`));
    for (let i = 0; i < 200 && (await late.run(`return window.tries ?? 0`)).ok !== 1; i++) await new Promise((r) => setTimeout(r, 50));
    const removed = await three.run(`const k = await load(), d = (await k.devices()).find((x) => x.device.name === "one"); await k.removeDevice(d.device.id); return sealAgain(k)`);
    await late.run(`window.go = true; return 1`);
    r = await going;
    const after = await late.run(`await sealAgain(await load()); return { tries, chain: await chain(), names: await names(), o: await opened() }`);
    ok(J(removed.ok) === J({ left: 0 }) && !!r.ok?.code && after.ok?.tries === 2 && J(after.ok.chain.slice(-2)) === J(["remove", "recover"]) && !after.ok.names.includes("one") && after.ok.o.mk, "a change of the chain meanwhile: done again on it, and the removed device stays removed", { removed, r, after });
    // (its answer lost: whether it's there is found out at the next load)
    const four = await open(await site(A), vid);
    r = await four.run(recover(r.ok.code, undefined, `via(async (m, p, b) => { if (m === "POST" && p.endsWith("/e2e/chain")) { await K.sameOrigin(m, p, b); window.lost = true; } if (window.lost) throw new Error("lost"); })`));
    ok(r.code === "unconfirmed", "a recovery whose answers are lost: not known", r);
    r = await four.run(`const k = await load(); return { name: k.device.id !== "", unconfirmed: k.recoveryUnconfirmed, o: await opened() }`);
    ok(r.ok?.unconfirmed === true && r.ok.o.mk, "it is found at the next load, its code marked as never saved, and the drive opens", r);
    // (one that never got there: this browser isn't a device, and wasn't removed either)
    const never = await open(await site(A), vid), last = (await four.run(`await sealAgain(await load()); const c = (await load()).recoveryCode(), code = await c.begin(); await c.finish(code); return code`)).ok;
    r = await never.run(recover(last, undefined, `via((m, p) => { if (m === "POST" && p.endsWith("/e2e/chain")) window.lost = true; if (window.lost) throw new Error("lost"); })`));
    const gone = await never.run(`return [await load(), await K.DeviceKeys.standing(acct)]`);
    ok(r.code === "unconfirmed" && J(gone.ok) === J([null, "exists"]), "a recovery that never reached the server: no device here, and not said to have been removed", { r, gone });
  }

  // ---- a recovery whose entry is stored late
  {
    const recover = (typed, t, name = "two") => `const r = await K.DeviceKeys.recover(${J(typed)}, ${J(name)}, acct, (r) => openAll(r), ${t}); window.rec = r; return { code: r.recoveryCode, unconfirmed: r.keys.recoveryUnconfirmed }`;
    // (its request kept, and everything after it lost)
    const kept = `via((m, p, b) => { if (m === "POST" && p.endsWith("/e2e/chain")) { window.kept = b; window.lost = true; } if (window.lost) throw new Error("lost"); })`;
    const late = `window.lost = false; const s = (await K.sameOrigin("POST", "/api/sync/v1/e2e/chain", window.kept)).status; window.kept = null;`;
    const tries = `(await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const q = r.result.transaction("pending").objectStore("pending").getAllKeys(); q.onsuccess = () => { r.result.close(); ok(q.result); }; }; })).filter((k) => k.startsWith("R:")).length`;
    {
      const A = acct(8), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), code = (await begin(one)).ok;
      r = await two.run(recover(code, kept));
      ok(r.code === "unconfirmed", "(a recovery whose request got no answer)", r);
      r = await two.run(recover(code, `via(async (m, p) => { if (m === "POST" && p.endsWith("/e2e/chain") && window.kept) { ${late} window.lateStatus = s; } })`));
      ok(J(r.ok) === J({ code: null, unconfirmed: true }), "tried again, and the first one stored just before the second: this browser is in with the first, its code said to be one nobody saw", r);
      r = await two.run(`const s = await sealAgain(await load()); return { lateStatus, chain: await chain(), left: s.left, o: await opened(), tries: ${tries} }`);
      ok(J(r.ok) === J({ lateStatus: 201, chain: ["genesis", "recover"], left: 0, o: { mk: true, current: true }, tries: 0 }), "its files open, now and at the next load, and no other try is left here", r);
      const fresh = (await two.run(`const c = (await load()).recoveryCode(), code = await c.begin(); await c.finish(code); return code`)).ok, three = await open(await site(A), vid);
      r = await three.run(recover(fresh, "K.sameOrigin", "three"));
      ok(!!r.ok?.code, "and a new code from there opens them in another browser", r);
    }
    {
      // (the first stored only after the person went for an approval instead)
      const A = acct(9), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), code = (await begin(one)).ok;
      await two.run(recover(code, kept));
      r = await two.run(`const en = await K.DeviceKeys.enroll("two", acct), n = ${tries}; await en.cancel(); ${late} const k = await load(); await sealAgain(k); return { n, s, unconfirmed: k.recoveryUnconfirmed, o: await opened() }`);
      ok(J(r.ok) === J({ n: 1, s: 201, unconfirmed: true, o: { mk: true, current: true } }), "stored after an approval was begun here: found at the next load", r);
    }
    {
      // (approved while the first is under way: what comes too late is refused, and its keys go)
      const A = acct(10), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), code = (await begin(one)).ok;
      await two.run(recover(code, kept));
      await enroll(one, two, "two");
      r = await two.run(`${late} const k = await load(); return { s, unconfirmed: k.recoveryUnconfirmed, o: await opened() }`);
      ok(J(r.ok) === J({ s: 409, unconfirmed: false, o: { mk: true, current: true } }), "approved instead: the late one is refused, and nothing changes", r);
      await two.run(`await K.forgetKeys(acct); return 1`);
      r = await two.run(`const before = ${tries}, k = await load(); return { before, k, after: ${tries} }`);
      ok(J(r.ok) === J({ before: 1, k: null, after: 0 }), "its keys go once the chain has another entry in its place", r);
    }
    {
      // (stored while an approval is under way: the approval begins anew on it)
      const A = acct(11), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid), code = (await begin(one)).ok;
      await two.run(recover(code, kept));
      await two.run(`window.en = await K.DeviceKeys.enroll("two", acct); ${late} return s`);
      await one.run(`await sealAgain(await load()); return 1`);
      await one.run(`window.ap = await (await load()).approveEnrollment(${J((await two.run(`return en.session`)).ok)}, { pollMs: 50 }); return 1`);
      const six = (await two.run(`return en.code({ pollMs: 50 })`)).ok;
      await one.run(`await ap.code({ pollMs: 50 }); await ap.approve(); window.added = ap.complete({ pollMs: 50 }); return 1`);
      r = await two.run(`en.confirmCode(${J(six)}); await en.approved({ pollMs: 50 }); const k = await en.finish({ pollMs: 50 }); return { a: k.recoveryUnconfirmed, b: (await load()).recoveryUnconfirmed, chain: await chain() }`);
      ok(J(r.ok) === J({ a: true, b: true, chain: ["genesis", "recover", "add"] }), "stored while this browser was being approved: in, and the code said to be one nobody saw", r);
    }
    {
      // (two tabs of one browser)
      const A = acct(12), vid = await volume(A), one = await open(await site(A), vid), url = await site(A), a = await open(url, vid), b = await open(url, vid), code = (await begin(one)).ok;
      const going = a.run(recover(code, `via(async (m, p) => { if (m === "POST" && p.endsWith("/e2e/chain")) { window.at = 1; while (!window.go) await new Promise((r) => setTimeout(r, 20)); } })`));
      for (let i = 0; i < 200 && (await a.run(`return window.at ?? 0`)).ok !== 1; i++) await new Promise((r) => setTimeout(r, 50));
      const second = await b.run(recover(code, "K.sameOrigin"));
      await a.run(`window.go = 1; return 1`);
      const first = await going;
      r = await a.run(`await rec.confirm(); await rec.keys.chain(true); const k = await load(); await sealAgain(k); return { same: k.device.id === rec.keys.device.id, unconfirmed: k.recoveryUnconfirmed, o: await opened(), chain: await chain() }`);
      ok(second.code === "busy" && !!first.ok?.code && J(r.ok) === J({ same: true, unconfirmed: false, o: { mk: true, current: true }, chain: ["genesis", "recover"] }), "two tabs at once: the second is told that another does it, and the first one's keys and code are good", { first, second, r });
    }
  }

  // ---- a removal, its last step failing; every browser sees it
  {
    const A = acct(2), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid);
    const code = (await begin(one)).ok;
    const id = await enroll(one, two, "two");
    ok(J((await two.run(`return opened()`)).ok) === J({ mk: true, current: true }), "a browser approved from the first opens the drive");
    const three = await open(await site(A), vid), t = await enroll(one, three, "three");
    ok(J((await three.run(`return opened()`)).ok) === J({ mk: true, current: true }), "(and a third)");
    r = await one.run(`const no = via((m, p) => m === "PUT" && p.includes("/volume-key/") ? { status: 503, json: {} } : undefined), k = await load(no); await k.removeDevice(${J(id)}); return sealAgain(k, no).then(({ left, why }) => ({ left, why }))`);
    ok(J(r.ok) === J({ left: 1, why: "failed" }), "a removal whose drive key couldn't be stored for the next epoch: one left, to try again", r);
    r = await one.run(`return sealAgain(await load(), via((m, p) => m === "PUT" && p.includes("/volume-key/") ? { status: 401, json: { error: "fresh_auth_required" } } : undefined)).then(({ left, why }) => ({ left, why }))`);
    ok(J(r.ok) === J({ left: 1, why: "sign_in" }), "or a sign-in to confirm", r);
    await one.reload();
    r = [await one.run(`return unfinished(await load())`), await three.run(`return unfinished(await load())`)];
    ok(r.every((x) => J(x.ok) === J([vid])), "unfinished still after a reload, and for another browser", r);
    // (a browser approved meanwhile never opened it)
    const four = await open(await site(A), vid);
    await enroll(three, four, "four");
    r = [await four.run(`return opened()`), await four.run(`return sealAgain(await load()).then(({ left, why }) => ({ left, why }))`)];
    ok(r[0].code === "older_epoch_unseen" && J(r[1].ok) === J({ left: 1, why: "unseen" }), "a browser approved meanwhile can't open the drive, nor finish it", r);
    // (nor does a recovery now, which changes nothing)
    const five = await open(await site(A), vid);
    r = await five.run(`await K.DeviceKeys.recover(${J(code)}, "five", acct, (x) => openAll(x)); return 1`);
    const n = (await five.run(`return chain()`)).ok.length;
    ok(r.code === "no_row_for_epoch" && (await five.run(`return stores()`)).ok.devices.length === 0, "a recovery stops before it changes anything", r);
    r = await three.run(`const s = await sealAgain(await load()); return { s, left: await unfinished(await load()) }`);
    ok(J(r.ok) === J({ s: { left: 0 }, left: [] }), "another browser finishes it", r);
    ok(J((await four.run(`return opened()`)).ok) === J({ mk: true, current: true }), "and the new one opens the drive");
    r = await five.run(`const x = await K.DeviceKeys.recover(${J(code)}, "five", acct, (y) => openAll(y)); return { s: await sealAgain(x.keys), o: await opened(), n: (await chain()).length }`);
    ok(J(r.ok) === J({ s: { left: 0 }, o: { mk: true, current: true }, n: n + 1 }), "and the recovery goes through with the same code", r);

    // ---- the browser that was removed
    r = await two.run(`return load()`);
    ok(r.code === "no_device" && r.removed === true, "the removed browser finds it in its own copy of the chain", r);
    r = await two.run(`return K.DeviceKeys.load(acct, via((m, p) => p.includes("/e2e/chain") ? { status: 200, json: { account: acct, aud: "https://dev.sagebrush.space", entries: [] } } : undefined))`);
    ok(r.code !== "ok" && r.removed !== true, "a server that has no chain any more doesn't make it so", r);
    await two.run(`await new Promise((ok) => { const q = indexedDB.open("sagebrush-e2e-v1"); q.onsuccess = () => { const tx = q.result.transaction("pins", "readwrite"), s = tx.objectStore("pins"), g = s.get(acct); g.onsuccess = () => { delete g.result.forked; s.put(g.result, acct); }; tx.oncomplete = () => { q.result.close(); ok(); }; }; }); return 1`);
    r = await two.run(`await K.forgetKeys(acct); return stores()`);
    ok(r.ok?.devices.length === 0 && r.ok.pins.length === 1 && r.ok.pending.length === 0, "its keys forgotten, its place in the chain kept", r);
    ok(J((await enroll(five, two, "two again") && await two.run(`return opened()`)).ok) === J({ mk: true, current: true }), "and it can be approved again");
    void t;
  }

  // ---- a new recovery code, for two things it opens
  {
    const A = acct(3), vid = await volume(A), one = await open(await site(A), vid);
    const code = (await begin(one)).ok;
    // (the second thing, as a fleet's would be: its key, kept by a server of its own)
    const taker = `window.more = { what: "hosts", idOf: async (s) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(s)))), now: async () => localStorage.hosts ?? "old", take: async (s) => { if (window.down) throw new Error("down"); localStorage.hosts = await more.idOf(s); } }; window.rc = async (t) => (await load(t)).recoveryCode([more]);`;
    await one.run(taker + `return 1`);
    r = await one.run(`return (await rc()).status()`);
    ok(r.ok === null, "no code is being replaced", r);
    const next = (await one.run(`return (await rc()).begin()`)).ok;
    r = await one.run(`return { s: await (await rc()).status(), chain: await chain(), kept: JSON.stringify(await new Promise((ok) => { const q = indexedDB.open("sagebrush-e2e-v1"); q.onsuccess = () => { const g = q.result.transaction("pending").objectStore("pending").getAll(); g.onsuccess = () => { q.result.close(); ok(g.result); }; }; })) }`);
    ok(J(r.ok?.s) === J({ has: [], left: ["files", "hosts"] }) && J(r.ok.chain) === J(["genesis"]), "a new code made: nothing has it yet, the old one opens everything", r);
    ok(r.ok.kept.includes("ids") && !r.ok.kept.includes(next) && !r.ok.kept.replace(/[^a-z0-9]/gi, "").includes(next.replace(/[^a-z0-9]/gi, "")), "and the code itself isn't kept here", r);
    r = await one.run(`return (await rc()).finish(${J(code)})`);
    ok(r.code === "other_code", "the old code typed for it: refused", r);
    // (the first step fails)
    r = await one.run(`return (await rc(via((m, p) => m === "POST" && p.endsWith("/e2e/chain") ? { status: 401, json: { error: "fresh_auth_required" } } : undefined))).finish(${J(next)})`);
    ok(r.code === "sign_in" && J((await one.run(`return (await rc()).status()`)).ok) === J({ has: [], left: ["files", "hosts"] }), "the first step refused: the old code still opens everything", r);
    const opens = async (c) => { const x = await open(await site(A), vid); return x.run(`let n = 0; try { await K.DeviceKeys.recover(${J(c)}, "x", acct, async (y) => { await openAll(y); n = 1; throw Object.assign(new Error("enough"), { code: "enough" }); }); } catch (e) { return [n, e.code]; }`); };
    ok(J([(await opens(code)).ok, (await opens(next)).ok]) === J([[1, "enough"], [0, "recovery_failed"]]), "(as a recovery finds: the old one, not the new one)");
    // (the second fails)
    r = await one.run(`window.down = true; return (await rc()).finish(${J(next)})`);
    const half = await one.run(`return (await rc()).status()`);
    ok(r.message === "down" && J(half.ok) === J({ has: ["files"], left: ["hosts"] }), "the second step failing: the new code opens the files, the old one still the rest", { r, half });
    ok((await one.run(`return (await rc()).drop()`)).ok === false, "and it can't be given up any more");
    ok(J([(await opens(code)).ok, (await opens(next)).ok]) === J([[0, "recovery_failed"], [1, "enough"]]), "(as a recovery finds: the new one now)");
    await one.reload();
    await one.run(taker + `return 1`);
    ok(J((await one.run(`return (await rc()).status()`)).ok) === J({ has: ["files"], left: ["hosts"] }), "after a reload it is still said");
    r = await one.run(`await (await rc()).finish(${J(next)}); return { s: await (await rc()).status(), hosts: localStorage.hosts === await more.idOf(new Uint8Array(0)), moved: localStorage.hosts !== undefined, chain: await chain() }`);
    ok(r.ok?.s === null && r.ok.moved && J(r.ok.chain) === J(["genesis", "replace-recovery"]), "the same code typed again finishes it, the files' step not made twice", r);
    ok(J([(await opens(code)).ok, (await opens(next)).ok]) === J([[0, "recovery_failed"], [1, "enough"]]), "the new code opens the drive, the old one nothing");
    // (its answer lost)
    const third = (await one.run(`return (await rc()).begin()`)).ok;
    r = await one.run(`window.lost = false; return (await rc(via(async (m, p, b) => { if (lost) throw new Error("lost"); if (m === "POST" && p.endsWith("/e2e/chain")) { await K.sameOrigin(m, p, b); lost = true; throw new Error("lost"); } }))).finish(${J(third)})`);
    ok(r.code === "unconfirmed", "a step whose answer is lost: not known", r);
    ok(J((await one.run(`return (await rc()).status()`)).ok) === J({ has: ["files"], left: ["hosts"] }), "and read from the chain afterwards");
    r = await one.run(`window.down = false; await (await rc()).finish(${J(third)}); const again = (await rc()); await again.begin(); return { dropped: await again.drop(), s: await again.status() }`);
    ok(r.ok?.dropped === true && r.ok.s === null, "finished; and one that nothing has yet is given up", r);
  }

  // ---- "no chain", from a server that had one
  {
    const A = acct(4), vid = await volume(A), one = await open(await site(A), vid);
    await begin(one);
    const none = `via((m, p) => p.includes("/e2e/chain") ? { status: 200, json: { account: acct, aud: "https://dev.sagebrush.space", entries: [] } } : undefined)`;
    r = await one.run(`await K.forgetKeys(acct); return K.DeviceKeys.create("one", acct, ${none})`);
    ok(r.code === "keys_gone", "an account whose chain was seen here isn't begun again when the server says it has none", r);
    r = await one.run(`await K.resetDevice(acct); return K.DeviceKeys.create("one", acct, ${none})`);
    ok(r.code === "keys_gone", "nor one whose drive's key was seen here", r);
    r = await one.run(`return [await K.DeviceKeys.standing(acct, ${none}), await K.DeviceKeys.standing(acct)]`);
    ok(J(r.ok) === J(["gone", "exists"]), "and it's told apart from an account with none yet", r);
    const fresh = await open(await site(acct(5)), vid);
    r = await fresh.run(`const s = await K.DeviceKeys.standing(acct); return { s, n: (await K.DeviceKeys.create("one", acct)).keys.device.id.length }`);
    ok(r.ok?.s === "none" && r.ok.n === 26, "(where nothing was seen, it is)", r);
  }

  // ---- the waiting list, as a browser asks for it
  {
    const A = acct(6), vid = await volume(A), one = await open(await site(A), vid), two = await open(await site(A), vid);
    await begin(one);
    r = await one.run(`return (await load()).waitingEnrollments()`);
    ok(J(r.ok) === J([]), "no browser waits", r);
    const s = (await two.run(`window.en = await K.DeviceKeys.enroll("two", acct); return en.session`)).ok;
    ok(J((await one.run(`return (await load()).waitingEnrollments()`)).ok) === J([s]), "one that asks is seen by the account's others");
    await one.run(`window.ap = await (await load()).approveEnrollment(${J(s)}, { pollMs: 50 }); return 1`);
    ok(J((await one.run(`return (await load()).waitingEnrollments()`)).ok) === J([]), "and not once one of them has answered");
    r = await one.run(`const k = await load(), out = []; for (const seq of [1000, 0]) { const real = k.t; k.t = async (m, p, ...a) => { const r = await real(m, p, ...a); return { ...r, json: { ...r.json, seq } }; }; await k.waitingEnrollments(); out.push(k.behind); k.t = real; } await k.waitingEnrollments(); return [...out, k.behind];`);
    ok(J(r.ok) === J([true, false, false]), "asking also tells whether the account's devices changed since this one read them", r);
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close?.();
  for (const s of servers) s.close();
  await C.stop?.();
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
