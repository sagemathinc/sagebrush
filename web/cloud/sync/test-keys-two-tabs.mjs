// ci: web-sync.13 order=44 chrome
// Two tabs of one browser, and its keys (web/workspace/e2e/device-keys.ts), in headless Chromium with real WebCrypto and
// IndexedDB, against the sync server in Miniflare. One tab goes through a whole step (begins the key chain, recovers with
// the code, is approved from another browser, or loads after one of these whose answer was lost). At each request of it in
// turn, that request is held, or its answer is, or it gets lost (stored, not stored, or stored after everything), while the
// other tab goes through a step of its own. Whatever the order:
//   - a device of this browser that the account's key chain has, has its keys in this browser;
//   - the account isn't marked as tampered with here, and its files open in this browser if it is a device;
//   - nobody is told that the account's keys are gone, or were tampered with, nor that this browser isn't a device when it was
//     one all along;
//   - its recovery code is one that somebody was shown, or this browser says that nobody was.
//   CHROME=google-chrome node web/cloud/sync/test-keys-two-tabs.mjs        (ONLY=text: the runs whose name has it)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "../../agents/a14-cases.mjs";
import { startCloud } from "./test-harness.mjs";

const ws = join(dirname(fileURLToPath(import.meta.url)), "../../workspace"), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
const acct = (n) => `9b7e0000-0${String(n).padStart(3, "0")}-4e2e-8e2e-e2e2e2e2e${String(n).padStart(3, "0")}`;
const ACCOUNTS = Array.from({ length: 400 }, (_, n) => acct(n));
const C = await startCloud({ accounts: ACCOUNTS, cloud: true, bindings: { SYNC_E2E: "1", R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) } });
const volumes = await C.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync");

const dir = mkdtempSync(join(tmpdir(), "sb-two-tabs-")), entry = join(dir, "entry.ts");
writeFileSync(entry, [
  `export * as K from ${J(join(ws, "e2e", "device-keys.ts"))};`,
  `export { VolumeKeys, openAll, sealAgain } from ${J(join(ws, "e2e", "volume-keys.ts"))};`,
  `export { e2eCore } from ${J(join(ws, "e2e", "core-ready.ts"))};`,
  `export { e2eAccountOf } from ${J(join(ws, "e2e-here.ts"))};`,
  `export { accountHash } from ${J(join(ws, "../sync-protocol/protocol.ts"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
const page = async () => {
  const CHAIN = "/api/sync/v1/e2e/chain", FAST = { pollMs: 25, waitMs: 8000 };
  // (once a step can't go on, how long the other end waits for it says nothing)
  window.wait = (ms) => { FAST.waitMs = ms; return true; };
  window.code = async (f) => { try { return { ok: await f() }; } catch (e) { return { code: e?.why ?? e?.code ?? String(e?.stack ?? e) }; } };
  window.use = async (id, v) => { window.acct = e2eAccountOf(await accountHash(id)); window.vid = v; window.late = window.held = window.session = window.end = null; window.asked = []; window.busy = 0; window.over?.abort(); window.over = new AbortController(); };
  /** Requests as they are, but for the one named `at` ("POST chain 1": the first of its kind), which goes as `mode` says. */
  const steps = (at, mode) => {
    const seen = {};
    let cut = false;
    return async (m, p, b) => {
      const kind = `${m} ${p.split("?")[0].replace("/api/sync/v1/", "").replace("e2e/", "").replace(/\/[a-z2-7]{26}/g, "")}`, name = `${kind} ${(seen[kind] = (seen[kind] ?? 0) + 1)}`;
      asked.push(name);
      const send = () => K.sameOrigin(m, p, b), wait = () => new Promise((r) => { window.held = r; });
      if (cut) throw new Error("lost");
      if (name !== at) return send();
      if (mode === "asked late") { await wait(); return send(); }
      if (mode === "lost once") { await wait(); throw new Error("lost"); }
      cut = mode.startsWith("cut");
      if (mode === "cut, stored at the end") window.late = send;
      const r = mode === "answered late" || mode === "cut, stored" ? await send() : null;
      await wait();
      if (cut) throw new Error("lost");
      return r;
    };
  };
  const enrolled = async (t) => {
    const en = await K.DeviceKeys.enroll("mine", acct, t);
    window.session = en.session;
    try {
      en.confirmCode(await en.code({ ...FAST, signal: over.signal }));
      await en.approved({ ...FAST, signal: over.signal });
    } catch (e) { await en.cancel().catch(() => {}); throw e; }
    return en;
  };
  const flows = {
    load: async (t) => ({ none: !(await K.DeviceKeys.load(acct, t)) }),
    look: async (t) => { if ((await K.DeviceKeys.standing(acct, t)) === "gone") throw Object.assign(new Error("gone"), { code: "keys_gone" }); },
    begin: async (t) => (await K.DeviceKeys.create("mine", acct, t)).recoveryCode,
    recover: async (t, typed) => (await K.DeviceKeys.recover(typed, "mine", acct, (r) => openAll(r, t), t)).recoveryCode,
    enroll: async (t) => { await (await enrolled(t)).finish(FAST); },
    // (up to the last message, the approval on its way: the page closes there)
    asked: async (t) => { await enrolled(t); },
    cancel: async (t) => { await (await K.DeviceKeys.enroll("mine", acct, t)).cancel(); },
  };
  window.go = (flow, typed, at = null, mode = "") => { window.end = null; void code(() => flows[flow](steps(at, mode), typed)).then((r) => { window.end = r; }); };
  window.approve = async (s) => {
    const o = { ...FAST, signal: over.signal }, ap = await (await K.DeviceKeys.load(acct)).approveEnrollment(s, o);
    await ap.code(o);
    await ap.approve();
    return ap.complete(o);
  };
  const all = (s) => new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onerror = () => no(r.error); r.onsuccess = () => { const q = r.result.transaction(s).objectStore(s).getAll(IDBKeyRange.only(acct)); const k = r.result.transaction("pending").objectStore("pending").getAll(); k.onsuccess = () => { r.result.close(); ok([q.result, k.result]); }; }; });
  /** What this browser has, against what the chain has of it. `shown`: the codes that somebody was shown. */
  window.look = async (shown, drive) => {
    const loaded = await code(() => K.DeviceKeys.load(acct)), k = loaded.ok;
    const entries = (await (await fetch(CHAIN + "?from=0")).json()).entries.map((e) => JSON.parse(e).body), there = new Set();
    for (const b of entries) { if (b.device?.name === "mine") there.add(b.device.id); if (b.remove) there.delete(b.remove); }
    const [[device], pending] = await all("devices"), [[pin]] = await all("pins");
    const here = [device?.id, ...pending.map((p) => p.rec?.id ?? p.commit?.rec.id)];
    const out = { ops: entries.map((b) => b.op), lost: [...there].filter((id) => !here.includes(id)).length, forked: !!pin?.forked, loaded: k ? "device" : loaded.code ?? "none", device: there.size > 0 };
    if (k) {
      if (drive) { await sealAgain(k); out.opens = (await code(async () => (await new VolumeKeys(k).open(vid)).mk.length)).ok === 64; }
      await k.chain(true);
      const E = e2eCore(), of = async (c) => (await E.recoveryKeys(E.seedOfCode(c), acct, k.ctx.aud)).sign.key;
      out.coded = (await K.DeviceKeys.load(acct)).recoveryUnconfirmed || (await Promise.all(shown.map(of))).includes(k.state.recovery.signKey);
    }
    out.good = !out.lost && !out.forked && (!out.device || (out.loaded === "device" && out.coded && out.opens !== false));
    return out;
  };
  window.ready = true;
};
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m); await (${page})();</script>`;

/** An origin of its own, whose requests are of whoever `session.cookie` signs in. */
const site = async (session) => {
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x"), chunks = [];
    if (u.pathname === "/s.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
    if (!u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "text/html" }).end(html);
    for await (const c of req) chunks.push(c);
    const r = await C.fetchAt(C.url, u.pathname + u.search, { method: req.method, headers: { cookie: session.cookie, origin: C.url, ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
    res.writeHead(r.status, { "content-type": "application/json" }).end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}/`;
};
const servers = [], B = await browser();
const tab = async (url) => {
  const P = await B.tab();
  await P.send("Page.navigate", { url });
  await P.until(`window.ready === true`, 15000);
  return { ev: (x) => P.ev(x), run: (body) => P.ev(`code(async () => { ${body} })`), until: (x, ms = 20000) => P.until(x, ms) };
};

let used = 0;
/** Two tabs `a` and `b` of one browser, and another browser, `had`, for one run after another, each with its own account. */
const lane = async () => {
  const session = { cookie: null }, mine = await site(session), had = await tab(await site(session)), a = await tab(mine), b = await tab(mine), tabs = [had, a, b];
  const patience = async (ms) => { for (const t of tabs) await t.ev(`wait(${ms})`); };
  /** An account of its own, its cookie in every tab; begun by another browser, with a drive, unless it is `fresh`. */
  const account = async (fresh) => {
    const id = ACCOUNTS[used++], n = used.toString(26).replace(/./g, (c) => "abcdefghijklmnopqrstuvwxyz"[parseInt(c, 26)]), vid = n.padStart(26, "z");
    session.cookie = await C.signIn(id);
    for (const t of tabs) await t.ev(`use(${J(id)}, ${J(vid)})`);
    if (fresh) return null;
    const owner = createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
    await volumes.get(volumes.idFromName("vol:" + vid)).create({ vid, owner, device: "one", sealed_meta: "", config: Buffer.from("config").toString("base64url"), key_commitment: "kc" });
    const r = await had.run(`const m = await K.DeviceKeys.create("other", acct); await m.confirm(); await new VolumeKeys(m.keys).store(vid, new Uint8Array(64).fill(7)); return m.recoveryCode`);
    if (!r.ok) throw new Error("no account: " + J(r));
    return r.ok;
  };
  /** The other browser approves this tab's setup, once there is one to approve (its first requests may be held). */
  const approving = async (t, flow) => {
    if (flow !== "enroll" && flow !== "asked") return;
    for (;;) {
      const [s, end] = await t.ev(`[session, !!end]`);
      if (s) return void (await had.ev(`(busy++, void code(() => approve(${J(s)})).then(() => { busy--; }), true)`));
      if (end) return;
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  const whole = async (t, flow, typed) => { await t.ev(`(session = end = null, go(${J(flow)}, ${J(typed)}), true)`); const approved = approving(t, flow); await t.until(`window.end`); await approved; return t.ev(`end`); };
  /** What came before, in this browser: a step whose answers were lost, though the chain has it. */
  const before = { "": async () => {},
    "after a recovery whose answer was lost": async (code) => { await a.ev(`(go("recover", ${J(code)}, "POST chain 1", "cut, stored"), true)`); await a.until(`held`); await a.ev(`(held(), held = null, true)`); await a.until(`end`); },
    "after an approval, the page closed at once": async () => {
      await whole(a, "asked", null);
      for (let i = 0; i < 200 && (await had.run(`return (await (await K.DeviceKeys.load(acct)).devices()).length`)).ok !== 2; i++) await new Promise((r) => setTimeout(r, 50));
    } };
  return async (first, flow, at, mode, other) => {
    const fresh = flow === "begin" || flow === "look", typed = await account(fresh);
    await patience(15000);
    await before[first](typed);
    if (other) await patience(2000);
    await a.ev(`(asked = [], session = end = null, go(${J(flow)}, ${J(typed)}, ${J(at)}, ${J(mode)}), true)`);
    const approved = approving(a, flow);
    await a.until(`held || end`);
    const got = { b: other ? await whole(b, other, typed) : null };
    await a.ev(`(held?.(), true)`);
    await a.until(`end`);
    await approved;
    got.a = await a.ev(`end`);
    // (what the other browser was doing has ended too: nothing changes the chain while it is looked at)
    await had.until(`!busy`);
    const shown = [typed, got.a.ok, got.b?.ok].filter((x) => typeof x === "string");
    got.now = await b.ev(`look(${J(shown)}, ${!fresh})`);
    if (await a.ev(`!!late`)) { got.late = (await a.run(`return (await late()).status`)).ok; got.then = await b.ev(`look(${J(shown)}, ${!fresh})`); }
    got.asked = await a.ev(`asked`);
    return got;
  };
};
try {
  const LANES = 4, lanes = await Promise.all(Array.from({ length: LANES }, lane)), todo = [];
  const WRONG = ["keys_gone", "forked", "chain_fork", "chain_reset", "no_chain"];
  const READ = ["answered late", "cut"], SENT = ["asked late", "answered late", "lost once", "cut, stored", "cut, stored at the end"];
  for (const [first, flow, others] of [
    ["", "look", ["begin"]],
    ["", "begin", ["load", "begin"]],
    ["", "recover", ["load", "recover", "enroll", "cancel"]],
    ["", "enroll", ["load", "recover", "enroll", "cancel"]],
    ["after a recovery whose answer was lost", "load", ["load", "recover", "cancel"]],
    ["after a recovery whose answer was lost", "recover", ["load", "recover"]],
    ["after an approval, the page closed at once", "load", ["load", "recover", "cancel"]],
  ]) {
    const plain = await lanes[0](first, flow, null, "", null), what = `${flow}${first && " " + first}`;
    ok(plain.now.good && plain.now.device === (flow !== "look") && !plain.a.code, `${what}, alone`, plain);
    // (its requests, but for those that only wait for the other browser, and the ones that change nothing here)
    for (const at of plain.asked.filter((x, i, l) => /chain|wrapper|^POST/.test(x) && l.indexOf(x) === i)) for (const mode of at.startsWith("POST") ? SENT : READ) for (const other of others) {
      const name = `${what}: ${at} ${mode}; meanwhile ${other}`;
      if (process.env.ONLY && !name.includes(process.env.ONLY)) continue;
      todo.push(async (run) => {
        const r = await run(first, flow, at, mode, other);
        ok(r.now.good && r.then?.good !== false && ![r.a.code, r.b.code].some((x) => WRONG.includes(x)) && !(first && (r.a.ok?.none || r.b.ok?.none)), name, { a: r.a.code ?? r.a.ok ?? "done", b: r.b.code ?? r.b.ok ?? "done", now: r.now, late: r.late, then: r.then });
      });
    }
  }
  await Promise.all(lanes.map(async (run) => { for (let f; (f = todo.shift()); ) await f(run); }));
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close?.();
  for (const s of servers) s.close();
  await C.stop?.();
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
