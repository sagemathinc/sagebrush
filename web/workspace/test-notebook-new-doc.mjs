// ci: web-runner-sync.1 order=12 runner=bun chrome
// A notebook synced in the clear, once its account is end-to-end encrypted: its server refuses the notebook's document
// for good (`plain_doc`), and it goes on as a new one (web/workspace/doc-sync.ts docOf), text, history and edits not sent
// before.  In headless Chromium, each device a browser context of its own (test-doc-sync.page.js's page, and
// test-notebook-new-doc.page.js), against the reference server behind a small front that can hold back, lose or refuse
// one message.  A real key chain begins on the account between the clear sync and the sealed one.
//   CHROME=chromium bun web/workspace/test-notebook-new-doc.mjs
// SERVER=cloud: the same against cloud's server, by cloud's own entry (web/cloud/sync/test-notebook-new-doc-cloud.mjs).
// CONTROL=<name> runs it with one part of the code taken out (CONTROLS below), and expects failures; CASES=a,b runs some.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, copyFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ReferenceServer, SESSION_COOKIE } from "../sync-protocol/reference-server.ts";
import { accountHash } from "../sync-protocol/protocol.ts";
import { devtoolsPort } from "../test-port.mjs";
import { chainRoutes } from "./ref-chain.mjs";
import { e2eCore } from "./e2e/core-ready.ts";
import { keyFromSeed } from "./fleet/core/ed25519.mjs";
import { b64, idOfBytes, newId, random } from "./fleet/core/bytes.mjs";
import * as E from "./e2e/core/index.mjs";
import { hpkeDouble as hpke } from "./e2e/hpke-double.mjs";

await e2eCore();
const here = dirname(fileURLToPath(import.meta.url));
const J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLOUD = process.env.SERVER === "cloud", CONTROL = process.env.CONTROL ?? "";
const only = (process.env.CASES ?? "").split(",").filter(Boolean);

// ---- the bundle, with one part taken out for a control: [file, what, instead]
const CONTROLS = {
  "refused-as-before": ["doc-sync.ts", "if (!this.sealed || !plainDoc(a)) return false;", "return false;"],
  "any-unknown": ["doc-sync.ts", "if (!this.sealed || !plainDoc(a)) return false;", 'if (a.code !== "unknown_doc") return false;'],
  "own-id-each": ["doc-sync.ts", "const doc = docOf(id), place = placeOf(link), was", 'const doc = crypto.randomUUID().replace(/^(.{14})./, "$1c"), place = placeOf(link), was'],
  "new-history-each": ["doc-sync.ts", "rows.push({ time: payload.time, env: payload });", "rows.push({ time: e.id, env: { ...payload, time: e.id, parents: e.parents } });"],
  "not-pulled-first": ["journal/rows.js", "const own = here.length ? await arrived(st, reg, here, changes) : 0;", "const own = 0;"],
  "edits-only": ["doc-sync.ts", "client: makeClientId(), ...o }));", "client: makeClientId(), ...o, whole: false }));"],
  "said-synced": ["journal/rows.js", "|| (v?.again ?? 0) > 0) { out.ids.push(id); return; }", ") { out.ids.push(id); return; }\n          return;"],
  "one-client": ["doc-sync.ts", 'if (a.code === "forbidden" && tries++', "if (false && tries++"],
  "same-place": ["doc-sync.ts", "known !== undefined ? known !== place :", "known !== undefined ? false :"],
  "stops-if-moved": ["doc-sync.ts", "if ((e as { moved?: boolean })?.moved && this.live(id, conn)) continue;", ""],
  "old-cursor": ["doc-sync.ts", ": start && (cursor || claimed))) {", ": false)) {"],
  "past-the-head": ["doc-sync.ts", "(head as number) < cursor.after) {", "false) {"],
  "gone-from-there": ["doc-sync.ts", "if (this.sealed && start && (cursor || (claimed && !wire))", "if (false"],
  "never-settles": ["doc-sync.ts", "if (this.sealed && this.live(id, conn)) { await this.goAs(id, placeOf(link), id); this.again.add(id); }", "if (this.sealed) continue;"],
  "says-nothing-missing": ["journal/rows.js", "return clients.filter(([c, n]) => (held.get(c) ?? 0) < n);", "return [];"],
  "any-news-will-do": ["journal/rows.js", "const need = await lacking(st, id, m, w.need);", "const need = [];"],
  "own-ack-late": ["journal/rows.js", 'if (await rq(st.get(rowKey(reg.h, "w")))) return 0;', ""],
  "unknown-is-synced": ["journal/rows.js", ": { ...now, ask: 1 })", ": now)"],
  "empty-is-there": ["doc-sync.ts", "if (!items.length) return this.answered(id, start, place, conn, !!wire);", "if (!items.length) return this.answered(id, start, place, conn);"],
  "late-answer": ["journal/rows.js", "if (!w || w.place !== place || w.doc !== doc || w.client !== client) return false;", "if (!w) return false;"],
  "all-at-once": ["doc-sync.ts", "AT_ONCE = 4;", "AT_ONCE = 400;"],
  "in-one-piece": ["doc-sync.ts", "PIECE = 250_000;", "PIECE = 250_000_000;"],
  "stops-at-order": ["doc-sync.ts", '["order", "conflict", "fenced", "unknown_client"].includes(String(a.code))', "false"],
};
if (CONTROL && !CONTROLS[CONTROL]) throw new Error(`no control ${CONTROL}`);
const site = mkdtempSync(join(tmpdir(), "sb-nd-")), src = mkdtempSync(join(tmpdir(), "sb-nd-src-"));
writeFileSync(join(src, "entry.js"), [
  ["W", "api.ts"], ["W2", "index.ts"], ["R", "../journal/rows.js"], ["N", "../notebook/journal.js"], ["H", "../notebook/history.js"], ["DS", "doc-sync.ts"], ["P", "../sync-protocol/protocol.ts"],
  ["NB", "../notebook/notebook.js"], ["ST", "../notebook/stores.js"], ["E", "e2e/index.ts"], ["DK", "doc-keys.ts"], ["MO", "my-files-other.ts"],
].map(([as, f]) => (as === "W2" || as === "R" ? `import * as ${as}_ from ${J(join(here, f))};` : as === "W" ? `import * as W_ from ${J(join(here, f))};` : `export * as ${as} from ${J(join(here, f))};`)).join("\n") + "\nexport const W = { ...W_, ...W2_, unackedDocs: R_.unackedDocs };\n");
let cut = 0;
const b = await Bun.build({ entrypoints: [join(src, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm", plugins: CONTROL ? [{ name: "control", setup(build) {
  const [file, what, instead] = CONTROLS[CONTROL];
  build.onLoad({ filter: /(doc-sync\.ts|journal[\\/]rows\.js)$/ }, ({ path }) => {
    const text = readFileSync(path, "utf8"), loader = path.endsWith(".ts") ? "ts" : "js";
    if (!path.replaceAll("\\", "/").endsWith("/" + file)) return { contents: text, loader };
    if (text.split(what).length !== 2) throw new Error(`control ${CONTROL}: its text isn't there once`);
    cut++;
    return { contents: text.replace(what, () => instead), loader };
  });
} }] : [] });
rmSync(src, { recursive: true, force: true });
if (!b.success || (CONTROL && cut !== 1)) { console.error("the bundle failed", b.logs, cut); process.exit(1); }
copyFileSync(join(here, "test-doc-sync.page.js"), join(site, "device.js"));
copyFileSync(join(here, "test-notebook-new-doc.page.js"), join(site, "more.js"));
writeFileSync(join(site, "index.html"), `<!doctype html><meta charset="utf-8"><title>notebook as a new document</title><script type="module" src="./device.js"></script><script type="module" src="./more.js"></script>`);

// ---- the server (an account for each case), its key chain, and the front
const NAMES = ["whole", "reasons", "reasons2", "stops", "tabs", "equal", "edits", "between", "offline", "client", "trash", "reader", "place", "place2", "open", "listed", "board", "again", "back", "behind", "parts", "answers", "claimed", "gone", "late", "late2", "many", "full", "big"];
const accounts = Object.fromEntries(NAMES.map((n, i) => [n, `d6d6d6d6-0000-4d6d-8d6d-${i.toString(16).padStart(12, "0")}`]));
const AUD = "https://dev.sagebrush.space";
let ref = null, cloud = null, chains = null;
if (CLOUD) {
  const startCloud = globalThis.__docSyncCloud?.startCloud;
  if (typeof startCloud !== "function") { console.error("no startCloud given: run SERVER=cloud through cloud's entry"); process.exit(1); }
  cloud = await startCloud({ accounts: Object.values(accounts), bindings: { SYNC_E2E: "1", SYNC_TEST_PIN_MS: "60000" } });
} else { ref = new ReferenceServer(); chains = chainRoutes(ref, AUD); }
const sessions = new Map(), decls = [], fronts = new Map();
const signIn = async (account) => (CLOUD ? cloud.signIn(account) : `${SESSION_COOKIE}=${ref.signIn(account)}`);
const session = async (dev, account) => { const k = `${dev} ${account}`; if (!sessions.has(k)) sessions.set(k, await signIn(account)); return sessions.get(k); };
async function api(account, path, body) {
  const cookie = await session("api", account), hash = await accountHash(account);
  const headers = { cookie, "content-type": "application/json", "x-sync-account": hash, "x-sagebrush-account": account, origin: CLOUD ? cloud.url : "http://ref" };
  if (CLOUD) return fetch(cloud.url + path, { method: "POST", headers, body: J(body) });
  const req = new Request("http://ref" + path, { method: "POST", headers, body: J(body) });
  return (await chains(req, account)) ?? ref.fetch(req);
}
/** The account's key chain begun: what it synced in the clear is refused from here on. */
async function encrypt(account) {
  const hash = await accountHash(account), ctx = { aud: AUD, account: idOfBytes(Uint8Array.from(Buffer.from(hash.slice(0, 32), "hex"))) }, text = (x) => new TextDecoder().decode(x);
  const id = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem(), signer = E.deviceSigner(id, sign), S = E.newEpochSecret();
  const rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
  const epoch = { n: 0, suite: 1, commit: await E.epochCommit(S, ctx.account, 0), keyring: null };
  const entry = await E.sealEntry(signer, E.nextBody(null, ctx, "genesis", { device: { id, name: "laptop", kind: "browser", sign: b64(sign.raw), kem: b64(kem.publicRaw) }, recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch }), sign, { recovery: rk.sign });
  const { state } = await E.applyChainEntry(null, entry, ctx), wrappers = [];
  for (const recipient of [{ kind: "device", id }, { kind: "recovery", id: ctx.account }]) wrappers.push(text(await E.wrapEpoch({ hpke, state, ctx, sender: { id, sign, signer }, recipient, n: 0, S })));
  const r = await api(account, "/api/sync/v1/e2e/chain", { entry: text(entry), keyring: null, wrappers });
  if (r.status !== 201) throw new Error("the key chain wasn't taken: " + r.status + " " + (await r.text()));
}
/** The account's synced data deleted, as "Delete my synced data" does it, and sync on again. */
async function deleted(account) {
  const { generation } = await (await api(account, "/api/sync/v1/enable", {})).json();
  const r = await api(account, "/api/sync/v1/delete", { confirm: "delete", generation });
  if (r.status !== 202) throw new Error("not deleted: " + r.status + " " + (await r.text()));
  let now;
  if (!(await until(async () => (now = await (await api(account, "/api/sync/v1/enable", {})).json()).state === "active" && now.generation > generation, 30_000))) throw new Error("sync isn't on again: " + J(now));
}
const cloudSocket = (cookie) => new Promise((ok) => {
  const w = new WebSocket(cloud.url.replace(/^http/, "ws") + "/api/sync/v1/account", { headers: { cookie, origin: cloud.url } });
  const s = { send: (m) => w.send(m), close: () => w.close(), onmessage: null, onclose: null };
  w.onmessage = (e) => s.onmessage?.(String(e.data));
  w.onclose = (e) => s.onclose?.(e.code);
  w.onopen = () => ok(s);
  w.onerror = () => ok({});
});
// (what the front does with one message of device `dev`: the `n`th that `is` one is `lost` (it never reaches the server),
// its answer is `lost` after the server did it, `held` until told, or answered with `error` (each one until told, with
// `keep`); resolves when it happened)
const rules = new Map();
// (how many patches of each client a document of an account's took, as its acks said it: what the server says of one synced
// in the clear, to a pull, is checked against it; and taken out for a device in `unsaid`, as from a server that doesn't say it)
const took = new Map(), unsaid = new Set(), wrong = [];
let said = 0;
// (by device: its requests unanswered, the most there were, its answers each `slow` ms late, and the documents its batches were of, in order)
const loads = new Map();
function rule(dev, is, how, { n = 1, error, keep = false } = {}) {
  const r = { is, how, n, error, keep }, hit = new Promise((ok) => { r.hit = ok; });
  const free = new Promise((ok) => { r.free = ok; });
  r.freed = free;
  rules.set(dev, [...(rules.get(dev) ?? []), r]);
  return { hit, free: r.free, off: () => { const l = rules.get(dev) ?? []; if (l.includes(r)) l.splice(l.indexOf(r), 1); } };
}
const front = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  async fetch(req, server) {
    const u = new URL(req.url);
    if (u.pathname === "/api/sync/v1/account") return server.upgrade(req, { data: { dev: u.searchParams.get("dev") } }) ? undefined : new Response("no", { status: 400 });
    // (the sealed index's key declarations, which the devices of an account share)
    if (u.pathname === "/test/decl") {
      const q = await req.json();
      const d = q.op === "current" ? decls.findLast((x) => x.document === q.doc)
        : q.op === "exact" ? decls.find((x) => x.document === q.doc && x.cekId === q.cekId && x.keyEpoch === q.keyEpoch)
        : decls.find((x) => x.document === q.d.document && x.keyEpoch === q.d.keyEpoch) ?? (decls.push(q.d), q.d);
      return Response.json(d ?? null);
    }
    const f = { "/": "index.html", "/all.js": "all.js", "/device.js": "device.js", "/more.js": "more.js" }[u.pathname];
    return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".js") ? "text/javascript" : "text/html" } }) : new Response("not found", { status: 404 });
  },
  websocket: {
    async open(ws) {
      const [dev, account] = [ws.data.dev, fronts.get(ws.data.dev)], cookie = await session(dev, account);
      // (cloud's server where sync is encrypted takes nothing in the clear, key chain or not: told to, before the chain; its
      // object may have been put away since the last time)
      if (CLOUD) await fetch(`${cloud.url}/__test/e2e?account=${account}`, { method: "POST", body: J({ plain: true }) }).then((r) => r.text());
      const s = CLOUD ? await cloudSocket(cookie) : await ref.connect(cookie);
      if (!s.send) return ws.close(4401, "no session");
      ws.data.lost = new Map();
      s.onmessage = async (text) => {
        const m = JSON.parse(text), r = Number.isSafeInteger(m.req) && ws.data.lost.get(m.req), load = loads.get(dev), of = ws.data.docs?.get(m.req);
        if (m.t === "ack" && of?.patches && Number.isSafeInteger(m.batch?.seq)) for (const e of of.patches) { const at = took.get(of.doc) ?? took.set(of.doc, new Map()).get(of.doc); at.set(e.id.slice(12), (at.get(e.id.slice(12)) ?? new Set()).add(e.cseq)); }
        if (load && Number.isSafeInteger(m.req)) { await sleep(load.slow); load.now--; if (m.code === "busy") load.busy++; }
        if (m.detail?.reason === "plain_doc" && of) {
          const { clients, more, ...rest } = m.detail, acked = [...(took.get(of.doc) ?? [])].map(([c, n]) => [c, n.size]).sort((x, y) => (x[0] < y[0] ? -1 : 1));
          if (of.pull) said++;
          // (never less than what it acknowledged; more is one whose answer was lost)
          if (of.pull && (!Array.isArray(clients) || more || acked.some(([c, n]) => !clients.some(([d, k]) => d === c && k >= n)))) wrong.push([of.doc, clients, acked]);
          if (unsaid.has(dev)) text = J({ ...m, detail: rest });
        }
        if (r) { ws.data.lost.delete(m.req); r.hit(); if (r.how !== "held") return; await r.freed; }
        try { ws.send(text); } catch {}
      };
      s.onclose = (c) => { try { ws.close(c); } catch {} };
      ws.data.s = s;
      for (const m of ws.data.queue ?? []) ws.data.pass(m);
      ws.data.queue = null;
    },
    message(ws, raw) {
      ws.data.pass ??= (text) => {
        const m = JSON.parse(text), mine = rules.get(ws.data.dev) ?? [], r = mine.find((x) => x.is(m)), load = loads.get(ws.data.dev);
        if (m.doc) (ws.data.docs ??= new Map()).set(m.req, { doc: `${fronts.get(ws.data.dev)} ${m.doc}`, patches: m.t === "batch" ? m.patches : null, pull: m.t === "pull" });
        if (load && Number.isSafeInteger(m.req)) { load.most = Math.max(load.most, ++load.now); if (m.t === "batch") load.docs.push(m.doc); }
        if (!r || --r.n > 0) return ws.data.s.send(text);
        if (!r.keep) mine.splice(mine.indexOf(r), 1);
        if (r.how === "lost") return r.hit();
        if (r.how === "error") { ws.send(J({ t: "error", req: m.req, ...r.error })); return r.hit(); }
        ws.data.lost.set(m.req, r);
        ws.data.s.send(text);
      };
      if (ws.data.s && !ws.data.queue) ws.data.pass(String(raw)); else (ws.data.queue ??= []).push(String(raw));
    },
    close(ws) { ws.data.s?.close(); },
  },
});

// ---- Chromium
const profile = mkdtempSync(join(tmpdir(), "sb-nd-chrome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
const results = [], errors = [];
let at = "start";
const check = (ok, what) => { results.push({ ok: !!ok, what }); console.log(`${ok ? "ok  " : "FAIL"} ${what.slice(0, 900)}`); };
async function end(code) {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  front.stop(true);
  await cloud?.stop?.();
  await sleep(200);
  for (const d of [profile, site]) try { rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
  process.exit(code);
}
const deadline = setTimeout(() => { console.error(`FAIL: not done in time, at: ${at}`); void end(2); }, Number(process.env.DEADLINE_MS) || 420_000);
let send;
/** A device's name, whose the front takes its connections for: each used once, as the cases run side by side. */
function named(dev, account) {
  if (fronts.has(dev)) throw new Error(`two cases use the device name ${dev}`);
  fronts.set(dev, account);
}
/** A browser of one person's: its own data; its pages come and go (`page`). */
async function browser(dev, account) {
  named(dev, account);
  const { browserContextId } = await send("Target.createBrowserContext");
  const B = { dev, account, sealed: false };
  B.page = async () => {
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Runtime.enable", {}, sessionId);
    await send("Page.navigate", { url: `http://127.0.0.1:${front.port}/` }, sessionId);
    const ev = async (expression) => {
      const r = await Promise.race([send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId), sleep(60_000).then(() => ({ error: "timed out" }))]);
      if (r?.exceptionDetails || r?.error) throw new Error(`${dev}: ${expression.slice(0, 120)}: ` + J(r.exceptionDetails ?? r.error).slice(0, 600));
      return r.result?.value;
    };
    for (let i = 0; i < 200 && !(await ev("window.ready === true && window.ready2 === true").catch(() => false)); i++) await sleep(50);
    const p = { dev, ev, call: (f, ...args) => { at = `${dev}.${f}`; return ev(`T.${f}(${args.map((a) => J(a)).join(", ")})`); }, close: () => send("Target.closeTarget", { targetId }) };
    await p.call("init", dev);
    if (B.sealed) await p.call("useDocKeys", "e2eaccount", { 1: 0x61 });
    p.connect = (as = B.dev, ...device) => p.call("connect", as, fronts.get(as), ...device);
    return p;
  };
  B.seal = async (p) => { B.sealed = true; if (p) await p.call("useDocKeys", "e2eaccount", { 1: 0x61 }); };
  return B;
}
const ids = (n) => ({ X: `91a10000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`, W: `91a10000-0000-c000-8000-${n.toString(16).padStart(12, "0")}` });
const settle = async (...ps) => { for (let i = 0; i < 3; i++) await Promise.all(ps.map((p) => p.call("idle"))); };
const until = async (f, ms = 20_000) => { for (const t = Date.now() + ms; Date.now() < t; await sleep(100)) if (await f()) return true; return false; };
const placeOf = accountHash;
/** Settled with nothing left to send (a server that takes so many batches at a time has the rest sent a moment later). */
const settled = async (p, place) => { await settle(p); await until(async () => (await p.call("waiting", place)).length === 0, 30_000); await settle(p); };
/** A notebook of `texts.length` versions on `B`'s page `p`, synced in the clear, all but the last `unsent` of them. */
async function plain(p, X, texts, unsent = 0) {
  await p.connect();
  await p.call("open", X, [["a", texts[0]]]);
  await p.call("kick", X);
  await p.call("idle");
  for (const [i, t] of texts.entries()) {
    if (!i) continue;
    if (i === texts.length - unsent) await p.call("disconnect");
    await p.call("edit", X, [["a", t]]);
    await p.call("idle");
  }
  if (!unsent) await p.call("disconnect");
}
/** What a device that has none of it gets of notebook X from the server. */
async function fresh(dev, account, X) {
  const B = await browser(dev, account);
  await B.seal();
  const p = await B.page();
  await p.connect();
  await p.call("kick", X, true);
  await p.call("idle");
  if (!(await p.call("journal", X)).start) return { codes: null, times: [], versions: [], stopped: await p.call("stopped") };
  const { codes } = await p.call("open", X);
  await p.call("idle");
  const out = { codes, times: await p.call("times", X), versions: await p.call("versions", X), stopped: await p.call("stopped") };
  await p.close();
  return out;
}
const cases = {
  /** One device: the whole notebook goes once, its unsent edits too; nothing of it here changes; it goes on both ways. */
  async whole(account) {
    const { X, W } = ids(1), place = await placeOf(account), B = await browser("A", account), p = await B.page();
    await plain(p, X, ["ONE", "TWO", "THREE", "FOUR"], 2);
    const [t0, v0, r0] = [await p.call("times", X), await p.call("versions", X), await p.call("record", X)];
    check((await p.call("journal", X)).lrows === 2 && t0.length === 4, "whole: two versions on the server in the clear, two more not sent");
    const h = await p.connect().then(() => p.call("head", account, X));
    await p.call("disconnect");
    await encrypt(account);
    await B.seal(p);
    await p.connect();
    const line = await p.call("line", place);
    await settle(p);
    const [g, s, asked] = [await p.call("going", X), await p.call("served", account, W), await p.call("docsAsked")];
    check(!(await p.call("stopped"))[X] && g.wire?.doc === W && g.lrows === 0, "whole: refused as synced in the clear, it goes as another document, and all of it went: " + J(g));
    check(s.patches === 4, "whole: the server has each of its four versions once, the two not sent before among them: " + J(s));
    check(J(await p.call("served", account, X)) === J({ code: "unknown_doc", reason: "plain_doc" }), "whole: its old document stays refused");
    check(J(asked.filter((d) => d !== X)) === J([W]), "whole: one new id, whatever was asked: " + J(asked));
    check(J(await p.call("times", X)) === J(t0) && J(await p.call("versions", X)) === J(v0) && (await p.call("record", X)).codes === r0.codes, "whole: here its text, its history and each of its versions are what they were: " + J(v0));
    check(!/^Synced/.test(line), "whole: the sync line doesn't say Synced while it hasn't gone: " + line);
    check(h === 2 && /^Synced/.test(await p.call("line", place)), "whole: and says it once it has, nothing missing where the old document's last seq is this device's own: " + J([h, await p.call("line", place)]));
    const f = await fresh("AF", account, X);
    check(f.codes === J([["a", "FOUR"]]) && J(f.times) === J(t0) && J(f.versions) === J(v0), "whole: another device gets its text and the same history: " + J(f));
    await p.call("edit", X, [["a", "FIVE"]]);
    await settle(p);
    check((await p.call("served", account, W)).patches === 5 && (await fresh("AG", account, X)).codes === J([["a", "FIVE"]]), "whole: the open notebook goes on: its next edit is sent, and read elsewhere");
    await p.call("disconnect");
    const p2 = await B.page();
    await p2.connect();
    await settle(p2);
    check(J(await p2.call("docsAsked")) === J([W]) && !(await p2.call("kinds", W)).includes("batch"), "whole: a later page asks for the new document alone, and sends nothing again: " + J(await p2.call("kinds", W)));
    await Promise.all([p.close(), p2.close()]);
  },
  /** plain_doc on each path DocSync asks; unknown_doc with no reason is what it was on each. */
  async reasons(account) {
    const B = await browser("R", account);
    await B.seal();
    await encrypt(account);
    let n = 0x20;
    for (const t of ["pull", "doc_claim", "batch"]) for (const plainly of [true, false]) {
      const { X, W } = ids(n++), p = await B.page();
      await p.call("open", X, [["a", "ONE"]]);
      const is = (m) => m.t === t && m.doc === X;
      rule("R", is, "error", { error: { code: "unknown_doc", detail: plainly ? { reason: "plain_doc" } : {} } });
      await p.connect();
      await settle(p);
      const [g, st] = [await p.call("going", X), (await p.call("stopped"))[X]];
      if (plainly) check(g.wire?.doc === W && !st && g.lrows === 0 && (await p.call("served", account, W)).patches === 1, `reasons: plain_doc answering a ${t}: it goes as another document: ` + J(g.wire));
      else check(!g.wire && !(await p.call("docsAsked")).includes(W) && (t === "pull" ? !st && g.lrows === 0 : st?.code === "unknown_doc" && g.lrows === 1), `reasons: unknown_doc alone answering a ${t}: never a new id: ` + J({ st, lrows: g.lrows }));
      await p.close();
    }
    // (one that had been synced, deleted for good elsewhere since: refused on each path, stopped, nothing lost here)
    {
      const { X, W } = ids(0x40), p = await B.page(), gone = { error: { code: "unknown_doc", detail: { message: "this document was deleted" } } };
      const Bc = await browser("RC", account), q = await Bc.page();
      fronts.set("RC", accounts.reasons2);
      await plain(q, X, ["ONE", "TWO"], 1);
      await p.close();
      await Bc.seal(q);
      fronts.set("RC", account);
      for (const t of ["pull", "pull", "doc_claim"]) rule("RC", (m) => m.t === t && m.doc === X, "error", gone);
      await q.connect();
      await settle(q);
      const st = (await q.call("stopped"))[X];
      check(st?.code === "unknown_doc" && !(await q.call("docsAsked")).includes(W) && (await q.call("record", X)).codes === J([["a", "TWO"]]) && (await q.call("versions", X)).length === 2, "reasons: a synced notebook the server says is deleted: stopped, kept here, never a new id: " + J(st));
      await q.close();
    }
    // (an id that has no such other form: kept here whole, said)
    const X = "91a10000-0000-c000-8000-0000000000ff", p = await B.page();
    await p.call("open", X, [["a", "ONE"]]);
    rule("R", (m) => m.t === "pull" && m.doc === X, "error", { error: { code: "unknown_doc", detail: { reason: "plain_doc" } } });
    await p.connect();
    await settle(p);
    check((await p.call("stopped"))[X]?.code === "plain_doc" && (await p.call("going", X)).lrows === 1, "reasons: an id that can't be made another stops, kept whole: " + J((await p.call("stopped"))[X]));
    await p.close();
  },
  /** The page closed at each step of it, then a really new page over the same data. */
  async stops(account) {
    const place = await placeOf(account), B = await browser("S", account), steps = [];
    const X = (i) => ids(0x100 + i).X, W = (i) => ids(0x100 + i).W;
    for (const [what, t, w, n] of [["refused", "pull", false, 1], ["its id kept", "pull", true, 1], ["the first claim", "doc_claim", true, 1], ["the first patches", "batch", true, 1], ["the middle of them", "batch", true, 2], ["the last", "batch", true, 3]])
      for (const how of ["lost", "done"]) steps.push({ what, t, w, n, how });
    let p = await B.page();
    await p.connect();
    // (those whose answer will be lost have nothing unsent: all of it was synced, in the clear)
    const more = async (i, texts) => { for (const t of texts) await p.call("edit", X(i), [["a", t]]); };
    for (const [i, s] of steps.entries()) {
      await p.call("open", X(i), [["a", "ONE"]]);
      await p.call("kick", X(i));
      await more(i, s.how === "lost" ? ["TWO", "THREE"] : ["TWO", "THREE", "FOUR", "FIVE"]);
    }
    await settled(p, place);
    await p.call("disconnect");
    for (const [i, s] of steps.entries()) if (s.how === "lost") await more(i, ["FOUR", "FIVE"]);
    const before = {};
    for (const [i] of steps.entries()) before[i] = [await p.call("times", X(i)), await p.call("versions", X(i))];
    await p.close();
    await encrypt(account);
    await B.seal();
    // (all of them at once, each its own step: every page after goes on with all of them)
    p = await B.page();
    await p.call("batchOf", 2);
    const hits = steps.map((s, i) => rule("S", (m) => m.t === s.t && m.doc === (s.w ? W(i) : X(i)), s.how === "lost" ? "lost" : "answer", { n: s.n }));
    void p.connect().catch(() => {});
    const all = await Promise.race([Promise.all(hits.map((h) => h.hit)).then(() => true), sleep(60_000)]);
    check(all, "stops: each notebook's page is at its step: " + J(steps.map((s) => `${s.what}, ${s.how}`)));
    await p.close();
    rules.delete("S");
    p = await B.page();
    await p.call("batchOf", 2);
    const left = await p.call("waiting", place), line = await p.call("line", place);
    // (by the server's word, whose answer this browser never had, the last one is done: it isn't known here)
    check(J(left) === J(steps.map((_, i) => X(i)).sort()) && !/^Synced/.test(line), "stops: a new page over the same data says none of them is synced: " + line);
    await p.connect();
    await settled(p, place);
    for (const [i, s] of steps.entries()) {
      const g = await p.call("going", X(i)), sv = await p.call("served", account, W(i));
      const f = await fresh("S" + i, account, X(i));
      check(g.wire?.doc === W(i) && g.lrows === 0 && g.again === 0 && sv.patches === 5 && f.codes === J([["a", "FIVE"]]) && J([f.times, f.versions]) === J(before[i]),
        `stops: closed at ${s.what} (${s.how === "lost" ? "before the server had it" : "its answer lost"}): the next page goes on, everything once: ` + J({ wire: g.wire, lrows: g.lrows, server: sv, codes: f.codes, n: f.times.length }));
    }
    const asked = (await p.call("docsAsked")).filter((d) => !steps.some((_, i) => d === W(i) || d === X(i)));
    check(asked.length === 0 && /^Synced/.test(await p.call("line", place)), "stops: no other id is ever asked for, and then it says Synced: " + J(asked));
    await p.close();
  },
  /** Two tabs of one browser: one that carries the connection, both that do, and an edit in each. */
  async tabs(account) {
    const { X, W } = ids(0x200), B = await browser("T", account);
    let p = await B.page();
    await plain(p, X, ["ONE", "TWO", "THREE"]);
    await p.close();
    await encrypt(account);
    await B.seal();
    named("T2", account);
    const [one, two] = [await B.page(), await B.page()];
    for (const q of [one, two]) await q.call("batchOf", 1);
    await one.call("open", X);
    // (both with a connection of the same browser, as when one takes over from the other)
    await Promise.all([one.connect(), two.connect()]);
    await settle(one, two);
    await one.call("edit", X, [["a", "FOUR"]]);
    await two.call("kick", X);
    await settle(one, two);
    const g = await one.call("going", X), sv = await one.call("served", account, W), f = await fresh("TF", account, X);
    // (what the server took from each of them, one version at a time)
    const sent = [await one.call("events"), await two.call("events")].map((l) => l.filter((e) => e.t === "ack" && e.as === W).map((e) => [e.patch, e.n]));
    check(J([...new Set([...(await one.call("docsAsked")), ...(await two.call("docsAsked"))])].filter((d) => d !== X)) === J([W]), "tabs: two tabs starting at once: one new id");
    // (one tab may read what waits just before the other's answer takes it off: sent twice then, each of the four at most, and stored once here, below)
    check(sv.patches >= 4 && sv.patches <= 8 && sent.flat().length >= 4 && sent.every((l) => l.every(([, n]) => n === 1) && new Set(l.map(([p]) => p)).size === l.length), "tabs: and what the server has is its four versions, none sent more than once by a tab: " + J({ sv, sent }));
    check(g.lrows === 0 && !(await one.call("stopped"))[X] && !(await two.call("stopped"))[X] && f.codes === J([["a", "FOUR"]]) && J(f.times) === J(await one.call("times", X)), "tabs: neither stops, and it is there whole, each version once in its history: " + J({ stopped: [await one.call("stopped"), await two.call("stopped")], g, sv, f }));
    // (another device's edit, told to both: one tab's answer comes when the other has stored the same page)
    const C = await browser("TC", account);
    await C.seal();
    const c = await C.page();
    await c.connect();
    await c.call("kick", X, true);
    await settle(c);
    await c.call("open", X);
    const late = rule("T", (m) => m.t === "pull" && m.doc === W, "held");
    await c.call("edit", X, [["a", "FROM C"]]);
    await late.hit;
    await until(async () => (await one.call("times", X)).length === 5, 10_000);
    late.free();
    await settle(one, two);
    const st = [await one.call("stopped"), await two.call("stopped")];
    check(J(st) === "[{},{}]" && (await one.call("times", X)).length === 5 && (await one.call("record", X)).codes === J([["a", "FROM C"]]), "tabs: a page the other tab has stored already: read on from there, never stopped: " + J(st));
    await Promise.all([one.close(), two.close(), c.close()]);
  },
  /** Two devices with the same notebook, both going again at once. */
  async equal(account) {
    const { X, W } = ids(0x300), [A, C] = [await browser("EA", account), await browser("EC", account)], [a, c] = [await A.page(), await C.page()];
    await a.connect(); await c.connect();
    await a.call("open", X, [["a", "ONE"], ["b", "SAME"]]);
    await a.call("kick", X); await a.call("idle");
    await a.call("edit", X, [["a", "TWO"], ["b", "SAME"]]);
    await settle(a, c);
    await c.call("open", X);
    await settle(a, c);
    const t0 = await a.call("times", X);
    check(J(await c.call("times", X)) === J(t0), "equal: two devices with the same history");
    await a.call("disconnect"); await c.call("disconnect");
    await encrypt(account);
    await A.seal(a); await C.seal(c);
    for (const q of [a, c]) await q.call("batchOf", 1);
    // (both pulled the new document, empty, before either sent anything)
    const held = [rule("EA", (m) => m.t === "doc_claim" && m.doc === W, "held"), rule("EC", (m) => m.t === "doc_claim" && m.doc === W, "held")];
    void a.connect(); void c.connect();
    await Promise.all(held.map((h) => h.hit));
    for (const h of held) h.free();
    await settle(a, c);
    const f = await fresh("EF", account, X), want = J([["a", "TWO"], ["b", "SAME"]]);
    check((await a.call("record", X)).codes === want && (await c.call("record", X)).codes === want && f.codes === want, "equal: both sent it all at once: each still has the text once, and a third device too: " + J([(await a.call("record", X)).codes, (await c.call("record", X)).codes, f.codes]));
    check(J(await a.call("times", X)) === J(t0) && J(await c.call("times", X)) === J(t0) && J(f.times) === J(t0), "equal: and the history it had, nothing twice in it: " + J({ had: t0.length, f: f.times.length, server: await a.call("served", account, W) }));
    await a.call("edit", X, [["a", "TWO"], ["b", "FROM A"]]);
    await settle(a, c);
    await c.call("edit", X, [["a", "FROM C"], ["b", "FROM A"]]);
    await settle(a, c);
    check((await a.call("record", X)).codes === J([["a", "FROM C"], ["b", "FROM A"]]), "equal: and edits go both ways after: " + (await a.call("record", X)).codes);
    await Promise.all([a.close(), c.close()]);
  },
  /** Two devices with different edits not sent, and histories that only partly overlap. */
  async edits(account) {
    const { X, W } = ids(0x400), [A, C] = [await browser("DA", account), await browser("DC", account)], [a, c] = [await A.page(), await C.page()];
    await a.connect(); await c.connect();
    await a.call("open", X, [["a", "ONE"], ["b", "B"]]);
    await a.call("kick", X); await a.call("idle");
    await settle(a, c);
    await c.call("open", X);
    await settle(a, c);
    // (C goes offline; A syncs two more versions C never reads, then has one not sent; C has two of its own)
    await c.call("disconnect");
    for (const t of ["TWO", "THREE"]) { await a.call("edit", X, [["a", t], ["b", "B"]]); await a.call("idle"); }
    await a.call("disconnect");
    await a.call("edit", X, [["a", "A-UNSENT"], ["b", "B"]]);
    await c.call("edit", X, [["a", "ONE"], ["b", "B"], ["c", "C-UNSENT"]]);
    await c.call("edit", X, [["a", "ONE"], ["b", "C-SECOND"], ["c", "C-UNSENT"]]);
    const all = [...new Set([...(await a.call("times", X)), ...(await c.call("times", X))])].sort();
    const [va, vc] = [await a.call("versions", X), await c.call("versions", X)];
    await encrypt(account);
    await A.seal(a); await C.seal(c);
    const held = [rule("DA", (m) => m.t === "doc_claim" && m.doc === W, "held"), rule("DC", (m) => m.t === "doc_claim" && m.doc === W, "held")];
    void a.connect(); void c.connect();
    await Promise.all(held.map((h) => h.hit));
    for (const h of held) h.free();
    await settle(a, c);
    const f = await fresh("DF", account, X), got = [(await a.call("record", X)).codes, (await c.call("record", X)).codes, f.codes], want = J([["a", "A-UNSENT"], ["b", "C-SECOND"], ["c", "C-UNSENT"]]);
    check(J([await a.call("stopped"), await c.call("stopped")]) === "[{},{}]", "edits: neither device stops: " + J([await a.call("stopped"), await c.call("stopped")]));
    check(got.every((g) => g === want), "edits: both devices' unsent edits are in the one text, on both and on a third: " + J(got));
    check(all.every((t) => f.times.includes(t)) && [...va, ...vc].every((v) => f.versions.includes(v)), "edits: and every version either had is in the history: " + J({ had: all.length, has: f.times.length }));
    await Promise.all([a.close(), c.close()]);
  },
  /** A second device comes while the first is in the middle of sending it. */
  async between(account) {
    const { X, W } = ids(0x500), [A, C] = [await browser("BA", account), await browser("BC", account)], [a, c] = [await A.page(), await C.page()];
    await a.connect(); await c.connect();
    await a.call("open", X, [["a", "ONE"], ["b", "B"]]);
    await a.call("kick", X); await a.call("idle");
    for (const t of ["TWO", "THREE", "FOUR"]) { await a.call("edit", X, [["a", t], ["b", "B"]]); await a.call("idle"); }
    await settle(a, c);
    await c.call("open", X);
    await settle(a, c);
    await a.call("disconnect"); await c.call("disconnect");
    await c.call("edit", X, [["a", "FOUR"], ["b", "C-UNSENT"]]);
    await encrypt(account);
    await A.seal(a); await C.seal(c);
    for (const q of [a, c]) await q.call("batchOf", 1);
    const mid = rule("BA", (m) => m.t === "batch" && m.doc === W, "held", { n: 2 });
    void a.connect();
    await mid.hit;
    await c.connect();
    await settle(c);
    const want = J([["a", "FOUR"], ["b", "C-UNSENT"]]);
    check((await c.call("record", X)).codes === want && (await c.call("going", X)).lrows === 0, "between: with half of it there, the second keeps its text and edit, and sends what isn't there: " + (await c.call("record", X)).codes);
    mid.free();
    await settle(a, c);
    const f = await fresh("BF", account, X), got = [(await a.call("record", X)).codes, (await c.call("record", X)).codes, f.codes];
    check(got.every((g) => g === want) && J(f.times) === J(await c.call("times", X)) && J([await a.call("stopped"), await c.call("stopped")]) === "[{},{}]", "between: the first goes on, and all have one text and one history: " + J(got));
    await Promise.all([a.close(), c.close()]);
  },
  /** One device offline for long: the other has gone on, and edited since. */
  async offline(account) {
    const { X, W } = ids(0x600), [A, C] = [await browser("LA", account), await browser("LC", account)], [a, c] = [await A.page(), await C.page()];
    await a.connect(); await c.connect();
    await a.call("open", X, [["a", "ONE"], ["b", "B"]]);
    await a.call("kick", X); await a.call("idle");
    await settle(a, c);
    await c.call("open", X);
    await settle(a, c);
    await c.call("disconnect");
    await c.call("edit", X, [["a", "ONE"], ["b", "LONG AGO"]]);
    await a.call("disconnect");
    await encrypt(account);
    await A.seal(a);
    await a.connect();
    await settle(a);
    for (const t of ["TWO", "THREE"]) { await a.call("edit", X, [["a", t], ["b", "B"]]); await a.call("idle"); }
    // (still without keys, its old page: refused, and its edit kept)
    await c.connect();
    await settle(c);
    check((await c.call("going", X)).lrows === 1 && (await c.call("record", X)).codes === J([["a", "ONE"], ["b", "LONG AGO"]]), "offline: before it has the account's keys nothing of it goes, or is lost");
    await c.call("disconnect");
    await C.seal(c);
    await c.connect();
    await settle(a, c);
    const f = await fresh("LF", account, X), got = [(await a.call("record", X)).codes, (await c.call("record", X)).codes, f.codes], want = J([["a", "THREE"], ["b", "LONG AGO"]]);
    check(got.every((g) => g === want), "offline: its old edit and all that was made since are in one text: " + J(got));
    check((await c.call("kinds", W)).filter((k) => k === "batch").length >= 1 && (await c.call("served", account, W)).patches <= f.times.length + 1, "offline: of its history only what wasn't there was sent: " + J({ server: await c.call("served", account, W), history: f.times.length }));
    await Promise.all([a.close(), c.close()]);
  },
  /** The carrying client isn't this browser's to the server any more; and a connection cut in the middle, on one page. */
  async client(account) {
    const { X, W } = ids(0x700), B = await browser("CA", account);
    let p = await B.page();
    await plain(p, X, ["ONE", "TWO", "THREE", "FOUR"]);
    await p.close();
    await encrypt(account);
    await B.seal();
    named("CB", account);
    p = await B.page();
    await p.call("batchOf", 1);
    const mid = rule("CA", (m) => m.t === "batch" && m.doc === W, "answer", { n: 2 });
    void p.connect();
    await mid.hit;
    const was = (await p.call("going", X)).wire.client;
    await p.call("disconnect");
    await p.connect("CB");
    await settle(p);
    const g = await p.call("going", X), f = await fresh("CF", account, X);
    check(g.wire.client !== was && g.lrows === 0 && !(await p.call("stopped"))[X] && (await p.call("served", account, W)).patches === 4 && f.codes === J([["a", "FOUR"]]) && f.times.length === 4, "client: known to the server as another device, it goes on with another client, nothing twice: " + J({ g, st: await p.call("stopped"), n: f.times.length }));
    // (its place there not what it was taken for: asked again)
    rule("CB", (m) => m.t === "batch" && m.doc === W, "error", { error: { code: "order", detail: { next_cseq: 1 } } });
    await p.call("open", X);
    await p.call("edit", X, [["a", "FIVE"]]);
    await settle(p);
    check((await p.call("going", X)).lrows === 0 && (await p.call("served", account, W)).patches === 5, "client: a batch refused for its order is sent again from where the server is");
    await p.close();
  },
  /** In Trash here: its contents go, it never comes out by that; taken out of Trash, it goes on. */
  async trash(account) {
    const { X, W } = ids(0x800), B = await browser("RA", account), p = await B.page();
    await plain(p, X, ["ONE", "TWO"], 1);
    await p.call("list", X);
    const e0 = await p.call("trash", X);
    await encrypt(account);
    await B.seal(p);
    await p.connect();
    await settle(p);
    check(/^\/Trash\//.test(e0?.path ?? "") && J(await p.call("at", e0.path)) === J(e0), "trash: in Trash here, it stays there, naming the same notebook: " + J(await p.call("at", e0.path)));
    const e1 = await p.call("restore", e0.path);
    await p.call("edit", X, [["a", "THREE"]]);
    await settle(p);
    const f = await fresh("RF", account, X);
    check(e1.ref === X && !/^\/Trash\//.test(e1.path) && f.codes === J([["a", "THREE"]]) && f.times.length === 3, "trash: taken out, it syncs whole: " + J({ e1, f }));
    await p.close();
  },
  /** A device that knows only the old id: told by a link, a tab, or its Files entry, before the new document is there. */
  async reader(account) {
    const { X, W } = ids(0x900), [A, C] = [await browser("GA", account), await browser("GC", account)], a = await A.page();
    await plain(a, X, ["ONE", "TWO"]);
    await encrypt(account);
    await A.seal(a); await C.seal();
    const c = await C.page();
    await c.connect();
    await c.call("kick", X, true);
    await settle(c);
    check(!(await c.call("journal", X)).start && !(await c.call("stopped"))[X], "reader: asked for by its old id before anyone sent it again: not here yet, never stopped");
    check(await c.ev(`T.ds.absent.has(${J(X)})`), "reader: known to wait for a device that has it");
    await a.connect();
    await settle(a, c);
    const got = (await c.call("journal", X)).start ? (await c.call("open", X)).codes : null;
    check(got === J([["a", "TWO"]]) && J(await c.call("times", X)) === J(await a.call("times", X)), "reader: told of the new document, it has the notebook under the id it knew: " + got);
    check(!(await c.ev(`T.ds.absent.has(${J(X)})`)), "reader: and waits no more");
    await c.call("edit", X, [["a", "FROM C"]]);
    await settle(a, c);
    check((await a.call("record", X)).codes === J([["a", "FROM C"]]), "reader: and its edit reaches the tab that was open all along");
    check(J(await a.call("others", X)) === J({ of: W, back: X }), "reader: each id is made from the other");
    await Promise.all([a.close(), c.close()]);
  },
  /** Open and quiet, its connection up, while the account is encrypted; an edit typed after that, before anything told it. */
  async open(account) {
    const { X, W } = ids(0xb00), B = await browser("OA", account), p = await B.page();
    await p.connect();
    await p.call("open", X, [["a", "ONE"]]);
    await p.call("kick", X); await p.call("idle");
    await p.call("edit", X, [["a", "TWO"]]);
    await settle(p);
    await encrypt(account);
    await p.call("edit", X, [["a", "TYPED AFTER"]]);
    await settle(p);
    check((await p.call("stopped"))[X]?.code === "plain_doc" && (await p.call("record", X)).codes === J([["a", "TYPED AFTER"]]) && (await p.call("going", X)).lrows === 1, "open: an edit typed after the switch, before this page has the keys: kept, not sent, nothing lost: " + J((await p.call("stopped"))[X]));
    await p.call("disconnect");
    await B.seal(p);
    await p.connect();
    await settle(p);
    await p.call("edit", X, [["a", "AND ON"]]);
    await settle(p);
    const f = await fresh("OF", account, X);
    check((await p.call("going", X)).wire?.doc === W && f.codes === J([["a", "AND ON"]]) && f.versions.includes(J([["a", "TYPED AFTER"]])) && f.times.length === 4, "open: with the keys it goes whole, that edit too, from the same open notebook: " + J(f));
    await p.close();
  },
  /** One that was only listed: nothing of it ever sent. (Servers differ in what they say of it: refused as synced in the
   * clear, it goes as another document; not known, under its own id.) */
  async listed(account) {
    const { X, W } = ids(0xc00), B = await browser("IA", account), p = await B.page();
    await p.connect();
    const ack = await p.call("raw", { t: "ops", ops: [{ dseq: 1, t: 1, by: "person", kind: "notebook", op: "create", path: "/only.ipynb", ref: X }] });
    await p.call("disconnect");
    await p.call("open", X, [["a", "ONE"]]);
    await p.call("edit", X, [["a", "TWO"]]);
    await encrypt(account);
    await B.seal(p);
    await p.connect();
    await settle(p);
    const said = await p.call("served", account, X), f = await fresh("IF", account, X), g = await p.call("going", X);
    check(Number.isInteger(ack?.ops?.[0]?.seq) && (said.reason === "plain_doc" ? g.wire?.doc === W : !g.wire) && f.codes === J([["a", "TWO"]]) && f.times.length === 2 && g.lrows === 0, `listed: only listed before, it goes whole (${said.reason === "plain_doc" ? "refused as plain_doc: as another document" : "not known: under its own id"}): ` + J({ ack, said, f }));
    await p.close();
  },
  /** A board's document, whose contents don't sync here: asked about, it is refused once; notebooks go on beside it. */
  async board(account) {
    const X = ids(0xd00).X, board = "b0a4d0000001", B = await browser("KA", account), p = await B.page(), body = Buffer.from('{"patch":"plain"}'), client = "clientBOARD00001";
    await plain(p, X, ["ONE", "TWO"]);
    await p.connect();
    await p.call("raw", { t: "doc_claim", doc: board, epoch: 1, client });
    const ack = await p.call("raw", { t: "batch", doc: board, epoch: 1, kind: "board", patches: [{ cseq: 1, id: "00000000001_" + client, parents: [], size: body.length }], body: body.toString("base64"), fgen: { [client]: 0 } });
    await p.call("disconnect");
    await encrypt(account);
    await B.seal(p);
    await p.connect();
    for (let i = 0; i < 4; i++) { await p.call("kick", board, true); await p.call("idle"); }
    await settle(p);
    const k = await p.call("kinds", board), g = await p.call("going", board);
    check(ack?.t === "ack" && J(k) === J(["pull"]) && !g.wire && !g.start && (await p.call("stopped"))[board]?.code === "plain_doc" && !errors.length, "board: a board's document refused for the same reason: asked once, no new id, nothing made of it: " + J({ k, st: (await p.call("stopped"))[board] }));
    check((await fresh("KF", account, X)).codes === J([["a", "TWO"]]) && (await p.call("others", board)).back === board, "board: and a notebook beside it goes on");
    await p.close();
  },
  /** The account's synced data deleted, and sync on again: as another place, whose server has none of it. */
  async place(account) {
    const { X } = ids(0xa00), Y = ids(0xa01).X, B = await browser("PA", account), other = accounts.place2;
    // (Y synced in the clear before, X sealed)
    const p0 = await B.page();
    await plain(p0, Y, ["Y-ONE", "Y-TWO"], 1);
    await p0.close();
    await encrypt(account); await encrypt(other);
    await B.seal();
    named("PB", other);
    const p = await B.page();
    rule("PA", (m) => m.doc === Y, "lost");
    await p.connect();
    await p.call("open", X, [["a", "ONE"]]);
    await p.call("kick", X); await p.call("idle");
    await p.call("edit", X, [["a", "TWO"]]);
    await until(async () => (await p.call("going", X)).lrows === 0);
    await p.call("disconnect");
    const line = await p.call("line", await placeOf(other));
    await p.connect("PB");
    await settle(p);
    const f = await fresh("PF", other, X), g = await p.call("going", X);
    check(!/^Synced/.test(line) && f.codes === J([["a", "TWO"]]) && f.times.length === 2 && g.wire?.doc === X, "place: where the server has none of what had been synced, all of it goes again, under its own id: " + J({ line, f, wire: g.wire }));
    const fy = await fresh("PG", other, Y), gy = await p.call("going", Y);
    check(fy.codes === J([["a", "Y-TWO"]]) && fy.times.length === 2 && gy.wire?.doc === Y && !(await p.call("stopped"))[Y], "place: and so does one synced in the clear there: " + J({ fy, wire: gy.wire, st: await p.call("stopped") }));
    await p.close();
  },
  /** Synced in the clear on two devices by an earlier build (no place noted), the second's edit never read by the first;
   * the account's synced data deleted, a key chain begun, sync on again; the first comes back first. */
  async again(account) {
    const { X } = ids(0xe00), place = await placeOf(account), [A, C] = [await browser("NA", account), await browser("NC", account)], [a, c] = [await A.page(), await C.page()];
    await a.connect(); await c.connect();
    await a.call("open", X, [["a", "ONE"], ["b", "B"]]);
    await a.call("kick", X); await a.call("idle");
    await settle(a, c);
    await c.call("open", X);
    await settle(a, c);
    await a.call("disconnect");
    await c.call("edit", X, [["a", "ONE"], ["b", "C-SYNCED"]]);
    await settle(c);
    const gc = await c.call("going", X);
    await c.call("disconnect");
    await deleted(account);
    await encrypt(account);
    await A.seal(a); await C.seal(c);
    await a.connect();
    await settled(a, place);
    const h = await a.call("head", account, X), line = await c.call("line", place);
    // (its cursor is where the new document ends, so an answer to it is empty, as if it had read all there is)
    check(gc.lrows === 0 && gc.start.place === undefined && gc.cursor.after === h, "again: (the second device had sent all it had, and read as far as the first's new document goes): " + J({ gc, h }));
    await c.connect();
    await settle(a, c);
    const want = J([["a", "ONE"], ["b", "C-SYNCED"]]), f = await fresh("NF", account, X), got = [(await a.call("record", X)).codes, (await c.call("record", X)).codes, f.codes];
    check(!/^Synced/.test(line) && got.every((x) => x === want) && f.times.length === 2 && J(f.times) === J(await c.call("times", X)), "again: the second goes again too: what only it had is there, on the first and on a third: " + J({ line, got, n: f.times.length }));
    check(J([await a.call("stopped"), await c.call("stopped")]) === "[{},{}]" && /^Synced/.test(await c.call("line", place)), "again: neither stops, and it says Synced then: " + (await c.call("line", place)));
    await c.call("docsAsked");
    const n0 = (await c.call("kinds", X)).length;
    await c.call("edit", X, [["a", "ONE"], ["b", "LATER"]]);
    await settle(a, c);
    const n1 = (await c.call("kinds", X)).length;
    check((await a.call("record", X)).codes === J([["a", "ONE"], ["b", "LATER"]]) && n1 - n0 <= 8, "again: its later edits go, in a few requests: " + J([n1 - n0, (await a.call("record", X)).codes]));
    await Promise.all([a.close(), c.close()]);
  },
  /** The server has less of a document than this device had read or sent there, its place the same: gone back to older data. */
  async back(account) {
    const [X, Y, Z] = [ids(0xf00).X, ids(0xf01).X, ids(0xf02).X], place = await placeOf(account), [A, C] = [await browser("QA", account), await browser("QC", account)];
    await encrypt(account);
    await A.seal(); await C.seal();
    const [a, c] = [await A.page(), await C.page()];
    await a.connect();
    for (const n of [X, Y, Z]) {
      await a.call("open", n, [["a", "ONE"], ["b", "B"]]);
      await a.call("kick", n); await a.call("idle");
    }
    await c.connect();
    for (const n of [X, Y, Z]) await c.call("kick", n, true);
    await settle(c);
    for (const n of [X, Y, Z]) await c.call("open", n);
    await a.call("disconnect");
    // (X: read further than the server will have; Y: sent, then a new edit; Z: read, and the server will have none of it)
    await c.call("edit", X, [["a", "ONE"], ["b", "TWO"]]); await settle(c);
    await c.call("edit", X, [["a", "ONE"], ["b", "THREE"]]); await settle(c);
    await c.call("edit", Y, [["a", "ONE"], ["b", "TWO"]]); await settle(c);
    const [gx, gy] = [await c.call("going", X), await c.call("going", Y)];
    await c.call("disconnect");
    await c.call("edit", Y, [["a", "ONE"], ["b", "THREE"]]);
    await deleted(account);
    const D = await browser("QD", account);
    await D.seal();
    const d = await D.page();
    // (what the server has now: the first version of X and of Y, from a device that has only that)
    await a.close();
    const a2 = await A.page();
    rule("QA", (m) => m.doc === Z, "lost", { keep: true });
    await a2.connect();
    for (const n of [X, Y]) await a2.call("kick", n);
    await settle(a2);
    check((await a2.call("head", account, X)) === 1 && (await a2.call("head", account, Y)) === 1 && gx.cursor.after === 2 && gy.cursor.after === 1, "back: (the server has the first version alone, less than the other device had read of one and sent of the other): " + J([gx.cursor, gy.cursor, await a2.call("stopped")]));
    await a2.close();
    await c.connect();
    await settled(c, place);
    const [fx, fy, fz] = [await fresh("QX", account, X), await fresh("QY", account, Y), await fresh("QZ", account, Z)], st = await c.call("stopped");
    check(!st[X] && fx.codes === J([["a", "ONE"], ["b", "THREE"]]) && fx.times.length === 3, "back: its cursor is past the document's end: it goes again whole: " + J({ st: st[X], fx }));
    check(!st[Y] && fy.codes === J([["a", "ONE"], ["b", "THREE"]]) && fy.times.length === 3, "back: patches the server had taken are asked for again: it goes again whole: " + J({ st: st[Y], fy }));
    check(!st[Z] && fz.codes === J([["a", "ONE"], ["b", "B"]]) && fz.times.length === 1, "back: none of the document is there: it goes again whole: " + J({ st: st[Z], fz }));
    const n = [X, Y, Z].map(() => 0);
    for (const [i, doc] of [X, Y, Z].entries()) n[i] = (await c.call("kinds", doc)).length;
    check(n.every((k) => k <= 24) && /^Synced/.test(await c.call("line", place)), "back: in a few requests each: " + J([n, await c.call("line", place)]));
    await Promise.all([c.close(), d.close()]);
  },
  /** Edits another device synced in the clear, never read here, and that device doesn't come back: until it does. */
  async behind(account) {
    const { X, W } = ids(0x1000), Y = ids(0x1001).X, place = await placeOf(account), [A, C, D] = [await browser("HA", account), await browser("HC", account), await browser("HD", account)], [a, c, d] = [await A.page(), await C.page(), await D.page()];
    await a.connect(); await c.connect(); await d.connect();
    for (const n of [X, Y]) { await a.call("open", n, [["a", "ONE"], ["b", "B"]]); await a.call("kick", n); await a.call("idle"); }
    await settle(a, c, d);
    await d.call("open", X);
    await settle(d);
    await d.call("disconnect");
    for (const n of [X, Y]) await c.call("open", n);
    await settle(a, c);
    // (Y: the second device's own edits, sent, the last never read back)
    for (const t of ["C-ONE", "C-TWO"]) { await c.call("edit", Y, [["a", "ONE"], ["b", t]]); await settle(c); }
    await settle(a, c);
    await c.call("disconnect");
    for (const t of ["TWO", "THREE"]) { await a.call("edit", X, [["a", t], ["b", "B"]]); await a.call("idle"); }
    const h = [await a.call("head", account, X), await a.call("head", account, Y)], cur = [(await c.call("going", X)).cursor.after, (await c.call("going", Y)).cursor.after];
    await a.call("disconnect");
    await encrypt(account);
    await A.seal(a); await C.seal(c); await D.seal(d);
    // (a third device, as far behind, comes first and writes: its new edit isn't what the second lacks)
    await d.connect();
    await settled(d, place);
    await d.call("edit", X, [["a", "ONE"], ["b", "FROM D FIRST"]]);
    await settle(d);
    await d.call("disconnect");
    // (from a server that doesn't say what the old document had: not known, so never said to be synced; then from one that does)
    unsaid.add("HC");
    await c.connect();
    await settled(c, place);
    const unsure = await c.call("line", place);
    await c.call("disconnect");
    unsaid.delete("HC");
    await c.connect();
    await settled(c, place);
    check(unsure === "Edits made on another device before encryption may not be here yet (2 notebooks). Open Sagebrush there once.", "behind: a server that doesn't say what the old documents had: that it isn't known: " + unsure);
    const line = await c.call("line", place), g = await c.call("going", X), gy = await c.call("going", Y), MISSING = "Edits made on another device before encryption aren't here yet. Open Sagebrush there once.";
    check(J([h, cur]) === J([[3, 3], [1, 2]]) && (await c.call("record", X)).codes === J([["a", "ONE"], ["b", "FROM D FIRST"]]) && g.wire?.doc === W && g.lrows === 0 && !(await c.call("stopped"))[X], "behind: it goes on with what it has, never stopped: " + J({ h, cur, wire: g.wire }));
    check(line === MISSING && !!g.wire.need && !gy.wire.need, "behind: and says that edits made on another device aren't here, of that notebook alone: " + J([line, gy.wire]));
    await c.call("edit", X, [["a", "ONE"], ["b", "FROM C"]]);
    const f = await fresh("HF", account, X);
    await d.connect();
    await settle(d);
    await d.call("edit", X, [["a", "ONE"], ["b", "FROM D"]]);
    await settle(c, d);
    check(f.codes === J([["a", "ONE"], ["b", "FROM C"]]) && (await c.call("record", X)).codes === J([["a", "ONE"], ["b", "FROM D"]]) && (await c.call("line", place)) === MISSING, "behind: it syncs on, and what a third device writes since isn't what is missing: " + J([f.codes, (await c.call("record", X)).codes, await c.call("line", place)]));
    await a.connect();
    await settle(a, c, d);
    const got = [];
    for (const q of [a, c, d]) got.push((await q.call("record", X)).codes);
    check(got.every((x) => x === J([["a", "THREE"], ["b", "FROM D"]])) && /^Synced/.test(await c.call("line", place)) && /^Synced/.test(await a.call("line", place)), "behind: opened there once, it is all here, and nothing more is said: " + J([got, await c.call("line", place), await a.call("line", place)]));
    await Promise.all([a.close(), c.close(), d.close()]);
  },
  /** What is missing is known by client: a part of it isn't all, this device's own is never it, and a browser new to the
   * notebook knows it too. */
  async parts(account) {
    const { X, W } = ids(0x1300), place = await placeOf(account), MISSING = "Edits made on another device before encryption aren't here yet. Open Sagebrush there once.";
    const [A, B, C] = [await browser("YA", account), await browser("YB", account), await browser("YC", account)], [a, b, c] = [await A.page(), await B.page(), await C.page()];
    await a.connect(); await b.connect(); await c.connect();
    await a.call("open", X, [["a", "ONE"]]); await a.call("kick", X);
    await settle(a, b, c);
    // (the first: its own version, sent and read back; the second: the next, too; the third: all three)
    await b.call("open", X); await c.call("open", X);
    await a.call("disconnect");
    await c.call("edit", X, [["a", "TWO"]]); await settle(b, c);
    await b.call("disconnect");
    await c.call("edit", X, [["a", "THREE"]]); await settle(c);
    await c.call("disconnect");
    await encrypt(account);
    await A.seal(a); await B.seal(b); await C.seal(c);
    const state = async (p) => [(await p.call("record", X)).codes, await p.call("line", place)], says = [];
    await a.connect(); await settled(a, place); says.push(await state(a));
    // (a browser that never had it: one version of three)
    const N = await browser("YN", account);
    await N.seal();
    const n = await N.page();
    await n.connect(); await n.call("kick", X, true); await settle(n);
    says.push([(await n.call("journal", X)).start ? "started" : "not here", await n.call("line", place)]);
    await b.connect(); await settle(a, b, n); says.push(await state(a));
    await c.connect(); await settle(a, b, c, n); says.push(await state(a));
    const last = [await n.call("line", place), (await n.call("open", X)).codes, (await n.call("times", X)).length];
    check(J(says.slice(0, 3)) === J([[J([["a", "ONE"]]), MISSING], ["started", MISSING], [J([["a", "TWO"]]), MISSING]]) && says[3][0] === J([["a", "THREE"]]) && /^Synced/.test(says[3][1]), "parts: said until all of it is here, never only a part, by a browser new to it too: " + J(says));
    check(/^Synced/.test(last[0]) && last[1] === J([["a", "THREE"]]) && last[2] === 3, "parts: and then it is said synced there, whole: " + J(last));
    await Promise.all([a.close(), b.close(), c.close(), n.close()]);
  },
  /** An answer lost, or late: its own version is never taken for another device's, nor dropped from what goes. */
  async answers(account) {
    const Y = ids(0x1401), X = ids(0x1400), place = await placeOf(account), B = await browser("WA", account), p = await B.page();
    await p.connect();
    // (X: its only version stored, the answer lost)
    const lost = rule("WA", (m) => m.t === "batch" && m.doc === X.X, "lost");
    await p.call("open", X.X, [["a", "ONE"]]); await p.call("kick", X.X);
    await lost.hit;
    // (Y: the second version stored, its answer held until the other tab has made the notebook go as another)
    await p.call("open", Y.X, [["a", "ONE"]]); await p.call("kick", Y.X); await sleep(300);
    const held = rule("WA", (m) => m.t === "batch" && m.doc === Y.X, "held");
    await p.call("edit", Y.X, [["a", "TWO"]]);
    await held.hit;
    await encrypt(account);
    await B.seal();
    const two = await B.page(), stay = rule("WB", (m) => m.t === "batch", "error", { keep: true, error: { code: "readonly" } });
    named("WB", account);
    await two.connect("WB");
    await until(async () => !!(await two.call("going", Y.X)).wire && !!(await two.call("going", X.X)).wire, 15_000);
    const l0 = (await two.call("going", Y.X)).lrows;
    held.free();
    await sleep(800);
    const l1 = (await two.call("going", Y.X)).lrows;
    await p.close();
    stay.off();
    await two.call("disconnect");
    await two.connect("WB");
    await settled(two, place);
    const f = await fresh("WF", account, Y.X), g = await fresh("WG", account, X.X), line = await two.call("line", place);
    check(l0 === 2 && l1 === 2 && f.codes === J([["a", "TWO"]]) && f.times.length === 2, "answers: one that comes late, of the document it went to before, takes nothing from what is to go: " + J([l0, l1, f]));
    check(g.times.length === 1 && /^Synced/.test(line), "answers: a version whose answer was lost is this device's own, and nothing is waited for: " + J([g, line]));
    await two.close();
  },
  /** The new document made, and its device gone before anything of it was sent: known to wait, never synced. */
  async claimed(account) {
    const { X, W } = ids(0x1500), place = await placeOf(account), [A, C] = [await browser("XA", account), await browser("XC", account)], a = await A.page();
    await plain(a, X, ["ONE"]);
    await encrypt(account);
    await A.seal(a); await C.seal();
    const cut = rule("XA", (m) => m.t === "batch" && m.doc === W, "lost");
    void a.connect();
    await cut.hit;
    await a.close();
    const c = await C.page();
    await c.connect();
    for (let i = 0; i < 2; i++) { await c.call("kick", X, true); await settle(c); }
    const absent = await c.ev(`T.ds.absent.has(${J(X)})`), line = await c.call("line", place);
    check(absent && /^Edits made on another device/.test(line) && !(await c.call("stopped"))[X], "claimed: made and empty: it waits for the device that has it: " + J([absent, line]));
    const a2 = await A.page();
    await a2.connect();
    await settle(a2, c);
    check((await c.call("open", X)).codes === J([["a", "ONE"]]) && /^Synced/.test(await c.call("line", place)), "claimed: and has it once that device is back: " + (await c.call("line", place)));
    await Promise.all([a2.close(), c.close()]);
  },
  /** Deleted for good in the account while it synced in the clear, by its list; a device that has it comes back after. */
  async gone(account) {
    const { X, W } = ids(0x1100), Y = ids(0x1101), [A, C] = [await browser("UA", account), await browser("UC", account)], [a, c] = [await A.page(), await C.page()];
    // (a device's id as the page makes it: the account's list is read by it)
    await a.connect("UA", "aaaa0000aaaa0000"); await c.connect();
    for (const n of [X, Y.X]) { await a.call("open", n, [["a", "ONE"]]); await a.call("kick", n); await a.call("idle"); }
    await settle(a, c);
    for (const n of [X, Y.X]) await c.call("open", n);
    await settle(c);
    await c.call("disconnect");
    for (const n of [X, Y.X]) await c.call("edit", n, [["a", "C-UNSENT"]]);
    const op = (dseq, o) => ({ dseq, t: 1, by: "person", kind: "notebook", ...o });
    const ack = await a.call("raw", { t: "ops", ops: [op(1, { op: "create", path: "/x.ipynb", ref: X }), op(2, { op: "create", path: "/y.ipynb", ref: Y.X }), op(3, { op: "remove", ref: X, path: "/x.ipynb", to: "/Trash/x.ipynb" }), op(4, { op: "remove", ref: Y.X, path: "/y.ipynb", to: "/Trash/y.ipynb" }), op(5, { op: "forget", ref: X, path: "/Trash/x.ipynb" })] });
    await a.close();
    await encrypt(account);
    await C.seal(c);
    await c.connect();
    await settle(c);
    const st = await c.call("stopped"), sv = [await c.call("served", account, X), await c.call("served", account, W)];
    check(ack.ops?.length === 5 && ack.ops.every((o) => Number.isInteger(o.seq)) && st[X]?.code === "unknown_doc" && J(sv) === J([{ code: "unknown_doc", reason: null }, { code: "unknown_doc", reason: null }]) && !(await c.call("docsAsked")).slice(0, -1).includes(W) && (await c.call("record", X)).codes === J([["a", "C-UNSENT"]]), "gone: deleted for good before the account was encrypted: never made anew, stopped, kept in this browser: " + J({ ack, st, sv }));
    check(!st[Y.X] && (await c.call("going", Y.X)).wire?.doc === Y.W && (await fresh("UF", account, Y.X)).codes === J([["a", "C-UNSENT"]]), "gone: the one that was only in Trash goes on");
    await c.close();
  },
  /** One tab's batch is acknowledged late, after another tab moved the notebook on to another place. */
  async late(account) {
    const { X } = ids(0x1200), other = accounts.late2, B = await browser("VA", account);
    let p = await B.page();
    await plain(p, X, ["ONE", "TWO", "THREE"]);
    await p.close();
    await encrypt(account); await encrypt(other);
    await B.seal();
    const [one, two] = [await B.page(), await B.page()], slow = rule("VA", (m) => m.t === "batch", "held");
    await one.connect();
    await slow.hit;
    named("VB", other);
    const claim = rule("VB", (m) => m.t === "doc_claim", "held");
    void two.connect("VB");
    await claim.hit;
    slow.free();
    await sleep(500);
    const g = await two.call("going", X);
    claim.free();
    await settle(one, two);
    const f = await fresh("VF", other, X);
    check(g.lrows === 3 && f.codes === J([["a", "THREE"]]) && f.times.length === 3, "late: an answer from where the notebook went before takes nothing from what is to go now: " + J({ lrows: g.lrows, f }));
    await Promise.all([one.close(), two.close()]);
  },
  /** Many notebooks at once, over a connection whose answers take a while. */
  async many(account) {
    const n = Number(process.env.MANY) || 48, place = await placeOf(account), B = await browser("ZA", account), xs = Array.from({ length: n }, (_, i) => ids(0x2000 + i));
    let p = await B.page();
    await p.connect();
    for (const { X } of xs) { await p.call("open", X, [["a", "ONE"]]); await p.call("kick", X); }
    await settled(p, place);
    await p.call("disconnect");
    await p.close();
    await encrypt(account);
    await B.seal();
    p = await B.page();
    const load = { slow: 40, now: 0, most: 0, busy: 0, docs: [] }, last = xs[n - 1];
    loads.set("ZA", load);
    await p.call("open", last.X);
    const t = Date.now();
    void p.connect();
    await until(async () => load.docs.length >= 4, 20_000);
    await p.call("edit", last.X, [["a", "TYPED"]]);
    await until(async () => load.docs.includes(last.W), 30_000);
    const before = load.docs.indexOf(last.W);
    const done = await until(async () => (await p.call("waiting", place)).length === 0, 120_000), took = Date.now() - t;
    await settle(p);
    let there = 0;
    for (const { W } of xs) if ((await p.call("served", account, W)).patches >= 1) there++;
    check(done && there === n && load.most <= 8 && load.busy === 0 && J(await p.call("stopped")) === "{}", `many: ${n} notebooks at once all go, never over the server's requests at a time, none refused as too many: ` + J({ there, most: load.most, busy: load.busy, ms: took }));
    check(before < n / 2, "many: the one just edited doesn't wait for all the others: " + J(before));
    await p.close();
  },
  /** The account has no room for it, as its earlier, readable copy is still counted; then it has. */
  async full(account) {
    const { X, W } = ids(0x1300), place = await placeOf(account), B = await browser("JA", account), p = await B.page();
    await plain(p, X, ["ONE", "TWO"]);
    await encrypt(account);
    await B.seal(p);
    const none = rule("JA", (m) => m.t === "batch" && m.doc === W, "error", { keep: true, error: { code: "storage_full", detail: { message: "no room" } } });
    await p.connect();
    await none.hit;
    await settle(p);
    const line = await p.call("line", place);
    await sleep(600);
    const later = await p.call("line", place), kept = (await p.call("record", X)).codes;
    none.off();
    await settled(p, place);
    check(line === "Storage full: edits in 1 notebook wait" && later === line && kept === J([["a", "TWO"]]) && !(await p.call("stopped"))[X], "full: no room for it: said, nothing lost or stopped: " + J([line, later]));
    check((await fresh("JF", account, X)).codes === J([["a", "TWO"]]) && /^Synced/.test(await p.call("line", place)), "full: once there is room it goes, with nothing asked: " + (await p.call("line", place)));
    await p.close();
  },
  /** Patches about as large as the server takes: carried, they are larger than it takes. */
  async big(account) {
    const { X, W } = ids(0x1400), place = await placeOf(account), B = await browser("MA", account), p = await B.page();
    await p.connect();
    await p.call("open", X, [["a", "ONE"]]);
    await p.call("kick", X); await p.call("idle");
    // (each save replaces the cell's text: about its length in the patch, and what it takes out)
    for (const [i, n] of [261_800, 10, 249_900, 20, 130_900].entries()) { await p.call("editBig", X, n, 7 + i); await p.call("idle"); }
    await settled(p, place);
    const g0 = await p.call("going", X), st0 = await p.call("stopped"), d = await p.call("digest", X), t0 = await p.call("times", X);
    await p.call("disconnect");
    await encrypt(account);
    await B.seal(p);
    await p.connect();
    await settled(p, place);
    const g = await p.call("going", X), st = await p.call("stopped"), s = await p.call("served", account, W), F = await browser("MF", account);
    await F.seal();
    const q = await F.page();
    await q.connect();
    await q.call("kick", X, true);
    await settle(q);
    const got = (await q.call("journal", X)).start ? (await q.call("open", X), await settle(q), await q.call("digest", X)) : null;
    check(g0.lrows === 0 && !st0[X] && !st[X] && g.lrows === 0 && s.patches > t0.length && got === d && J(await q.call("times", X)) === J(t0), "big: each patch the server took goes again, in pieces where it has to, and another device has them all: " + J({ st0, st, before: g0.lrows, left: g.lrows, history: t0.length, server: s.patches, same: got === d }));
    await Promise.all([p.close(), q.close()]);
  },
};
try {
  const port = await devtoolsPort(profile), version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.error ? { error: m.error } : m.result); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? J(m.params.exceptionDetails));
  };
  send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(J({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  for (const a of Object.values(accounts)) { const r = await (await api(a, "/api/sync/v1/enable", {})).json(); if (r.state !== "active") throw new Error("not enabled: " + J(r)); }
  await Promise.all(Object.entries(cases).filter(([name]) => !only.length || only.includes(name)).map(async ([name, run]) => {
    const t = Date.now();
    try { await run(accounts[name]); } catch (e) { check(false, `${name}: ${e?.stack ?? e}`); }
    console.log(`     (${name}: ${((Date.now() - t) / 1000).toFixed(1)} s)`);
  }));
} catch (e) {
  check(false, `at ${at}: ${e?.stack ?? e}`);
}
check(!wrong.length && (said > 0 || !!process.env.CASES), `what the server says a refused document had taken of each client (${said} times) is what it acknowledged: ` + J(wrong.slice(0, 3)));
clearTimeout(deadline);
const bad = results.filter((r) => !r.ok);
if (errors.length) console.log("page errors:", errors.slice(0, 5).join("\n"));
console.log(bad.length || errors.length ? `FAIL: ${bad.length} of ${results.length} checks, ${errors.length} page errors` : `ok: a notebook goes on as a new document, ${results.length} checks`);
await end(bad.length || errors.length ? 1 : 0);
