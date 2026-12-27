// ci: web-sync.1 order=66 runner=bun
// The person's hosts in all their browsers (account-hosts.ts, account-local.ts), several browsers in one process, each with
// a storage of its own, over a stand-in for the account's record that refuses a write in another's place as the real one
// does; and the vouchers they make, before a real host's list of browsers (host/src/sessions.ts):
//   - a host paired, moved, pinned or forgotten in one is so in the others, whatever another does at the same time or while
//     it's away; at random too: they end alike, and nothing is lost;
//   - signed out, or its records gone: never taken for hosts the person removed;
//   - a page closed between two steps; the forty-first host; another key; hosts paired while signed out;
//   - who signs for whom, and when a voucher goes or is made anew; not for a browser in by the recovery code, till asked.
//   bun web/workspace/hostlink/test-account-hosts.mjs
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { b32lower, b64u, signer, verifySig } from "../../../host/src/relay/wire.ts";
import { Sessions } from "../../../host/src/sessions.ts";
import { inOrder, readList, writeList } from "../account-list.ts";

let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; if (!c || !msg.startsWith("(")) console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail)?.slice(0, 700) : "")); if (!c) failures++; };
class Store { m = new Map(); getItem(k) { return this.m.get(k) ?? null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
globalThis.localStorage = new Store(); globalThis.sessionStorage = new Store();
// (no browser has a key of its own per host here: the store says there is none)
let opened = 0;
globalThis.indexedDB = { open(name) {
  if (name === DEVICE_DB) opened++;
  const r = { transaction: { abort() {} } };
  queueMicrotask(() => { r.onupgradeneeded?.(); r.onerror?.({ preventDefault() {} }); });
  return r;
} };
const { AccountHosts } = await import("./account-hosts.ts");
const { hostRecords, keepHost, forgetHostRecord } = await import("./hosts.ts");
const { accountSigners, setAlone } = await import("./account-local.ts");
const { DEVICE_DB, forgetHosts, forgetKept, HOST_CHAT_LISTS, HOST_CHAT_PINS, HOSTS_ACCOUNT, HOSTS_KEY, OWNER_KEY, SIDE_ORDER_KEY } = await import("./sign-out.ts");
const { SIGNED_IN_KEY } = await import("../signed-in.ts");

const DAY = 86_400_000, id26 = () => `${b32lower(randomBytes(20)).slice(0, 25)}a`, key43 = () => b64u(randomBytes(32));
let clock = 1_800_000_000_000;
/** An account: its browsers by its key chain, and its record on the server. */
function account() {
  const A = { id: "acct-1", e2e: id26(), generation: key43(), devices: [], row: null, seq: 0, busy: 0, all: [] };
  A.browser = (name, o = {}) => {
    const s = signer(randomBytes(32)), id = id26(), dev = { id, name, kind: o.kind ?? "browser", sign: s.pub, added: ++A.seq, removed: null, by: o.by?.id ?? null, code: o.code ?? o.by?.dev.code ?? false };
    A.devices.push(dev);
    const B = { id, dev, key: b64u(s.pub), store: new Store(), kept: null, session: new Store() };
    B.device = { device: { id, sign: async (b) => new Uint8Array(Buffer.from(s.sign(new TextDecoder().decode(b)), "base64url")) }, site: "https://sagebrush.space", account: A.e2e, devices: async () => A.devices.map((x) => ({ device: { ...x }, current: x.id === id, at: 1_700_000_000_000 })), chain: async () => ({ generation: A.generation }) };
    const read = async ({ orOlder } = {}) => {
      const r = A.row, base = B.kept?.data ?? null, seen = B.seen;
      if (!r) return { usable: false, why: "none", base };
      const w = A.devices.find((x) => x.id === r.signer);
      if (w.removed !== null) return { usable: false, why: "removed", base };
      // (from before what this browser has seen, or another of the same number)
      if (seen && (r.version < seen.version || (r.version === seen.version && r !== seen))) return { usable: false, why: "older", base, there: B.past.has(r) ? null : r.data };
      const old = !B.kept && r.at < dev.added;
      if (old && !orOlder) return { usable: false, why: "waiting", base };
      B.saw(r);
      return { usable: true, data: r.data, base, version: r.version, signer: r.signer, next: !!B.kept && r.version === B.kept.version + 1, current: r.epoch === A.epoch, old, at: r.at, took: async () => { if (B.dies === "took") throw new Error("the page closed"); B.kept = r; } };
    };
    B.past = new Set(); B.saw = (r) => { B.past.add(r); if (!B.seen || r.version > B.seen.version) B.seen = r; };
    B.record = { read, write: async (make, o) => {
      const r = await read(o);
      if (!r.usable && (r.why === "waiting" || (r.why === "removed" && !r.base && !o?.orOlder))) throw Object.assign(new Error("waits"), { why: "waiting" });
      const data = await make(r);
      if (data === null) return false;
      A.writes = (A.writes ?? 0) + 1;
      const now = A.row = { version: Math.max(A.row?.version ?? 0, B.seen?.version ?? 0) + 1, data, signer: id, at: A.seq, epoch: A.epoch };
      if (B.dies === "wrote") throw new Error("the page closed");
      B.saw(now);
      return { took: async () => { if (B.dies === "written") throw new Error("the page closed"); B.kept = now; } };
    } };
    B.open = () => {
      const keys = { current: B.device, chunk: async () => ({ verifyStrict: async (key, text, sig) => sig.length === 64 && verifySig(key, new TextDecoder().decode(text), b64u(sig)), forgetRecord: async () => { B.kept = null; } }), id: async () => A.e2e, onChange: () => () => {} };
      B.keys = keys;
      B.hosts = new AccountHosts({ account: A.id, keys, ours: async () => true, now: () => clock, record: () => B.record, signer: async () => (B.signs ??= randomBytes(65).toString("base64url")) });
      return B;
    };
    B.on = (f) => { globalThis.localStorage = B.store; globalThis.sessionStorage = B.session; return f(); };
    B.sync = async () => { clock += 1000; globalThis.localStorage = B.store; globalThis.sessionStorage = B.session; await B.hosts.sync(); B.hosts.stop(); return B; };
    B.on(() => localStorage.setItem(OWNER_KEY, A.id));
    A.all.push(B);
    return B.open();
  };
  A.epoch = 0;
  A.remove = (B) => { B.dev.removed = ++A.seq; A.epoch++; };
  A.list = () => readList(A.row.data);
  return A;
}
let n = 0;
const machine = (o = {}) => ({ id: id26(), name: `host ${++n}`, key: key43(), relay: "wss://relay.example/r", ...o });
const pair = (B, h) => B.on(() => { clock += 10; keepHost({ ...h, paired: clock }); });
const names = (B) => B.on(() => hostRecords().map((r) => r.name).sort().join());
const order = (B) => B.on(() => { const l = JSON.parse(localStorage.getItem(SIDE_ORDER_KEY) ?? "[]"), at = (k) => { const i = l.indexOf(k); return i < 0 ? 1e9 : i; }, R = hostRecords(); return [...R.map((r) => `host:${r.id}`), "browser"].sort((a, b) => at(a) - at(b)).map((k) => (k === "browser" ? k : R.find((r) => `host:${r.id}` === k).name)); });
const move = (B, name, before) => B.on(() => { const R = hostRecords(), k = (x) => (x === "browser" ? x : `host:${R.find((r) => r.name === x).id}`), l = order(B).filter((x) => x !== name); l.splice(before ? l.indexOf(before) : l.length, 0, name); localStorage.setItem(SIDE_ORDER_KEY, JSON.stringify(l.map(k))); });
const pins = (B) => B.on(() => Object.keys(JSON.parse(localStorage.getItem(HOST_CHAT_PINS) ?? "{}")).sort().join());
const chat = () => b32lower(randomBytes(20)).slice(0, 16);
const pin = (B, h, c, on = true) => B.on(() => { const l = JSON.parse(localStorage.getItem(HOST_CHAT_LISTS) ?? "{}"); l[h.id] = [...(l[h.id] ?? []), { id: c }]; localStorage.setItem(HOST_CHAT_LISTS, JSON.stringify(l)); const p = JSON.parse(localStorage.getItem(HOST_CHAT_PINS) ?? "{}"); if (on) p[c] = true; else delete p[c]; localStorage.setItem(HOST_CHAT_PINS, JSON.stringify(p)); });
const forget = (B, h) => B.on(() => { forgetKept(h.id); forgetHostRecord(h.id); });

// ---- hosts paired before the account had a list: the order on the screen stays
{
  const A = account(), a = A.browser("Chrome on Linux"), B = account(), b = B.browser("Chrome on Linux");
  for (const x of [a, b]) for (const name of ["lite", "gpu1"]) pair(x, machine({ name }));
  await a.sync(); await a.sync();
  ok(order(a).join() === "lite,gpu1,browser" && inOrder(A.list()).every((h) => h.place < A.list().here) && a.on(() => localStorage.getItem(SIDE_ORDER_KEY)) === null, "never arranged: the hosts, then this browser's chats, as before", [order(a), A.list()]);
  move(b, "browser", "gpu1"); await b.sync(); await b.sync();
  ok(order(b).join() === "lite,browser,gpu1", "arranged by the person: as they have it", order(b));
}

// ---- one browser, then another
{
  const A = account(), a = A.browser("Chrome on Linux");
  await a.sync();
  ok(A.row?.version === 1 && A.list().hosts.length === 0, "an account has its record from the start, with no host in it");
  const lite = machine({ name: "lite", port: 4000 }), gpu = machine({ name: "gpu1" });
  pair(a, lite); pair(a, gpu); move(a, "browser", "gpu1");
  await a.sync(); await a.sync();
  const h = A.list().hosts.find((x) => x.id === lite.id);
  ok(A.row.version === 2 && inOrder(A.list()).map((x) => x.name).join() === "lite,gpu1" && h.by === a.id && h.port === undefined && h.relay === lite.relay, "its hosts go up, once, in order, by whom; a port of this device's doesn't", [A.row.version, A.list()]);
  const b = A.browser("Firefox on Linux", { by: a });
  await b.sync();
  ok(b.hosts.waiting && names(b) === "" && A.row.version === 2, "a new browser takes no list from before it came in, and writes none");
  await a.on(() => a.hosts.approved(b.id)); a.hosts.stop();
  await b.sync();
  ok(names(b) === "gpu1,lite" && order(b).join() === "lite,browser,gpu1" && !b.hosts.waiting, "…once the one that let it in has written: the hosts are there, in their order", [names(b), order(b)]);
  ok(b.on(() => hostRecords().find((r) => r.id === lite.id).key === lite.key), "…with their keys");
  const c1 = chat(), v = A.row.version;
  pin(a, lite, c1); move(a, "gpu1", "lite"); await a.sync(); await b.sync();
  ok(pins(b) === c1 && order(b).join() === "gpu1,lite,browser", "a pinned chat and the order follow", [pins(b), order(b)]);
  await a.sync(); await b.sync(); await a.sync();
  ok(A.row.version === v + 1, "nothing new: nothing is written", A.row.version - v);
  // both at once, each another
  move(a, "browser", "gpu1"); const third = machine({ name: "third" }); pair(b, third); pin(b, lite, c1, false);
  await a.sync(); await b.sync(); await a.sync();
  ok(order(a).join() === order(b).join() && order(a)[0] === "browser" && names(a) === "gpu1,lite,third" && pins(a) === "" && pins(b) === "", "both at once: a move here, a host and an unpinned chat there: all of it in both", [order(a), order(b), pins(a)]);
  forget(a, gpu); await a.sync(); move(b, "gpu1", "lite"); await b.sync();
  ok(names(b) === "lite,third" && !A.list().hosts.some((x) => x.id === gpu.id), "forgotten in one while the other moved it: gone in both");
  forget(a, lite); pair(a, { ...lite, port: 5000 }); await a.sync(); await b.sync();
  ok(names(b) === "lite,third" && names(a) === names(b), "forgotten and paired again: it stays");
}
// ---- what else stands among them: projects in Agents, My files in Files
{
  const A = account(), a = A.browser("a"); await a.sync();
  const x = machine({ name: "x" }), y = machine({ name: "y" }), z = machine({ name: "z" }); for (const h of [x, y, z]) pair(a, h);
  await a.sync();
  const b = A.browser("b", { by: a }); await a.on(() => a.hosts.approved(b.id)); a.hosts.stop(); await b.sync(); await a.sync();
  const K = (h) => `host:${h.id}`, put = (l) => b.on(() => localStorage.setItem(SIDE_ORDER_KEY, JSON.stringify(l))), kept = () => b.on(() => JSON.parse(localStorage.getItem(SIDE_ORDER_KEY)).map((k) => [x, y, z].find((h) => K(h) === k)?.name ?? k).join());
  put(["files:browser", K(x), "project:p", K(y), K(z), "browser", "project:q"]); await b.sync();
  move(a, "z", "x"); await a.sync(); await b.sync();
  ok(kept() === "files:browser,z,x,project:p,y,browser,project:q" && order(b).join() === "z,x,y,browser", "a host moved in another browser: My files stays at the top, a project under what it was under, the last at the end", kept());
}
// ---- whose signature is the person's
{
  const A = account(), a = A.browser("a"), theirs = (B) => B.on(() => accountSigners().sort().join()), of = (...l) => l.sort().join();
  await a.sync();
  const b = A.browser("b", { by: a }); await a.on(() => a.hosts.approved(b.id)); a.hosts.stop(); await b.sync(); await a.sync();
  ok(theirs(a) === b.signs && theirs(b) === a.signs, "what one browser of the account signs is the person's in the other", [theirs(a), theirs(b)]);
  const c = A.browser("c", { code: true }); await a.sync(); c.hosts.orOlder = true; await c.sync(); await a.sync(); await b.sync();
  ok(!theirs(a).includes(c.signs) && !theirs(b).includes(c.signs) && theirs(c) === of(a.signs, b.signs), "…not what one signs that came in with the recovery code", [theirs(a), theirs(c)]);
  await a.on(() => a.hosts.letIn(c.id)); a.hosts.stop();
  ok(theirs(a) === of(b.signs, c.signs) && theirs(b) === a.signs, "…till the person lets it in, there");
  const had = b.signs; b.signs = undefined; b.on(() => { for (const k of [HOSTS_KEY, HOSTS_ACCOUNT]) localStorage.removeItem(k); }); await b.sync(); await a.sync();
  ok(b.signs !== had && theirs(b).split(",").includes(had) && theirs(a) === of(had, b.signs, c.signs), "signed out and in, with another key: what it signed before is still the person's, there too", [theirs(a), theirs(b)]);
  a.on(() => localStorage.setItem(SIGNED_IN_KEY, "")); const out = theirs(a); a.on(() => localStorage.removeItem(SIGNED_IN_KEY));
  a.on(() => localStorage.setItem(OWNER_KEY, "acct-2")); const other = theirs(a); a.on(() => localStorage.setItem(OWNER_KEY, A.id));
  ok(out === "" && other === "" && theirs(a) !== "", "nobody signed in here, or another account: none");
  A.remove(b); await a.sync();
  ok(theirs(a) === c.signs && !A.list().signers.some((x) => x.by === b.id), "a browser that's removed: what it signs isn't any more", theirs(a));
}
// ---- signed out, or another account in: nothing is said of the hosts, and nothing signed
{
  const A = account(), a = A.browser("a"), h = machine(); pair(a, h); await a.sync(); const c = A.browser("c", { code: true }); await a.sync();
  a.on(() => { a.hosts.accepted(h.id, true); a.hosts.heard(h.id, [a.key]); }); a.hosts.stop();
  const said = () => a.on(async () => [a.hosts.follows, a.hosts.ready, a.hosts.names().length, a.hosts.asks().length, a.hosts.addedBy(a.id).length, !!(await a.hosts.identity(h, randomBytes(32)))].map(Number).join(""));
  const now = await said();
  a.on(() => localStorage.setItem(SIGNED_IN_KEY, "")); const out = await said(), w = A.row.version; pair(a, machine()); await a.sync(); const wrote = A.row.version - w; a.on(() => localStorage.removeItem(SIGNED_IN_KEY));
  a.on(() => localStorage.setItem(OWNER_KEY, "acct-2")); const other = await said(); a.on(() => localStorage.setItem(OWNER_KEY, A.id));
  ok(now === "111111" && out === "000000" && other === "000000" && wrote === 0, "signed out, or another account in: no name, no question, nothing signed or written", [now, out, other, wrote]);
}
// ---- a sign-out, and records that are gone: not a removal
{
  const A = account(), a = A.browser("a"), h = machine(); pair(a, h); await a.sync();
  for (const [what, lose] of [["a sign-out", () => { for (const k of [HOSTS_KEY, HOSTS_ACCOUNT, HOST_CHAT_PINS]) localStorage.removeItem(k); }], ["its hosts' records gone", () => localStorage.removeItem(HOSTS_KEY)], ["its hosts' records unreadable", () => localStorage.setItem(HOSTS_KEY, "{")]]) {
    a.on(lose); await a.sync();
    ok(names(a) === h.name && A.list().hosts.length === 1, `${what}: the hosts come back, none is taken for removed`, names(a));
  }
  a.on(() => localStorage.setItem(OWNER_KEY, "somebody-else"));
  const v = A.row.version; pair(a, machine()); await a.sync();
  ok(A.row.version === v, "hosts that aren't this account's: nothing of them goes up");
}
{
  const A = account(), a = A.browser("a"), h = machine(), { read } = a.record; await a.sync();
  const during = async (f) => { a.record.read = async (o) => { const r = await read(o); f(); return r; }; pair(a, h); await a.sync(); a.record.read = read; };
  await during(() => { a.keys.current = null; });
  ok(A.list().hosts.length === 0, "the keys gone while it looks: nothing goes up");
  a.keys.current = a.device; await during(() => { a.keys.current = { ...a.device }; });
  ok(A.list().hosts.length === 1, "the keys read again meanwhile, the same browser: it goes on");
}
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine(), { read } = a.record;
  await a.sync(); await b.sync(); pair(b, h); await b.sync();
  a.record.read = async (o) => { const r = await read(o); await forgetHosts(); localStorage.setItem(OWNER_KEY, A.id); return r; };
  await a.sync(); a.record.read = read;
  ok(names(a) === "", "signed out while it looks, though whose the hosts are is still there: nothing is put in place after", names(a));
  await a.sync(); ok(names(a) === h.name, "…and at the next look it is");
}
// ---- what another browser writes: who added a host, and a list by a newer Sagebrush
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine(), h2 = machine();
  await a.sync(); await b.sync(); await a.sync(); pair(b, h); await b.sync();
  const l = A.list(); l.hosts[0].by = a.id; A.row = { ...A.row, data: writeList(l) }; await a.sync();
  ok(names(a) === "" && a.hosts.addedBy(a.id).length === 0 && a.on(() => a.hosts.adder(h.id)) === null, "a host the list says another browser added than the one that signed it: nothing is done with it", A.list().hosts);
  await b.sync();
  await a.sync();
  ok(a.hosts.addedBy(b.id).length === 1 && a.hosts.addedBy(a.id).length === 0 && a.on(() => a.hosts.adder(h.id)) === "b", "…till a browser that has it says so in its own word", A.list().hosts);
  const good = A.row, v = good.version + 1;
  A.row = { ...good, version: v, data: new TextEncoder().encode(JSON.stringify({ v: 2 })) }; pair(a, h2); await a.sync();
  ok(a.hosts.newer && A.row.version === v && names(a) === [h.name, h2.name].sort().join(), "a list by a newer Sagebrush: said, not written over, and the hosts here stay", [a.hosts.newer, A.row.version - v, names(a)]);
  A.row = { ...good, version: v + 1 }; await a.sync();
  ok(!a.hosts.newer && A.list().hosts.length === 2, "…and once it can be read, it goes on");
}
{
  const A = account(), a = A.browser("a"), h = machine(); pair(a, h); await a.sync();
  const { devices } = a.device; let go, at; const gate = new Promise((r) => { go = r; }), read = new Promise((r) => { at = r; });
  a.device.devices = async () => { const l = await devices(); at(); await gate; return l; };
  const under = a.on(() => a.hosts.sync()); await read; a.device.devices = devices;
  const z = A.browser("z", { by: a }), done = a.on(() => a.hosts.approved(z.id)); go();
  ok((await done) && A.list().vouchers.some((x) => x.to === z.id), "approved while it's already looking, which read the browsers before: done only once that one is signed for", A.list().vouchers);
  await under; a.hosts.stop();
}
// ---- a page that closes in the middle
for (const [dies, when] of [["took", "once the hosts were in place, before they were taken for so"], ["wrote", "once it had written, before it knew"], ["written", "once it knew, before that was taken for what it has"]]) {
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h1 = machine(), h2 = machine(), h3 = machine();
  pair(a, h1); await a.sync(); await b.sync(); pair(a, h2); await a.sync(); pair(b, h3);
  const warn = console.warn; console.warn = () => {};
  b.dies = dies; await b.sync(); b.dies = null; console.warn = warn;
  b.open(); await b.sync(); await a.sync();
  ok(names(a) === names(b) && [h1, h2, h3].every((h) => names(a).split(",").includes(h.name)), `closed ${when}: opened again, nothing is lost`, [names(a), names(b)]);
}
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h1 = machine(), h2 = machine(), mine = machine();
  await a.sync(); await b.sync(); await a.sync(); await b.sync(); pair(a, h1); pair(a, h2); await a.sync();
  const warn = console.warn; console.warn = () => {}; b.dies = "took"; await b.sync(); b.dies = null; console.warn = warn;
  const had = names(b); pair(b, mine); forget(a, h1); await a.sync(); b.open(); await b.sync(); const at = names(b), up = A.list().hosts.some((h) => h.id === h1.id); await a.sync(); await b.sync();
  ok(had.split(",").length === 2 && !at.split(",").includes(h1.name) && !up && names(a) === names(b) && names(a) === [h2.name, mine.name].sort().join(), "closed once the hosts were in place, and one forgotten in the other browser before it's opened again: it doesn't come back, not even for a moment, and one paired here stays", [had, at, up, names(a), names(b)]);
}
// ---- a store from earlier: the browsers go on from what they have, and what is only there
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), c = A.browser("c", { by: a }), H = ["first", "second", "third", "fourth"].map((name) => machine({ name }));
  pair(a, H[0]); await a.sync(); await b.sync(); await c.sync(); await a.sync(); await b.sync(); await c.sync();
  const was = A.row; pair(a, H[1]); await a.sync(); await b.sync(); const last = A.row.version;
  A.row = was; await b.sync();
  ok(names(b) === "first,second" && A.row.version === last + 1 && A.list().hosts.length === 2, "the record is an earlier one than this browser has seen: its hosts stay, and it writes them again, above both", [names(b), A.row.version - last]);
  await c.sync(); await a.sync();
  ok([a, b, c].every((B) => names(B) === "first,second"), "…so every browser has them", [a, b, c].map(names));
  const then = A.row; pair(a, H[2]); await a.sync(); await b.sync(); A.row = then; pair(c, H[3]); await c.sync(); await a.sync(); await b.sync(); await c.sync(); await a.sync();
  ok([a, b, c].every((B) => names(B) === "first,fourth,second,third"), "…one paired meanwhile in a browser that hadn't seen the later one: that stays too", [a, b, c].map(names));
  forget(a, H[0]); await a.sync(); await b.sync(); A.row = then; await a.sync(); await b.sync(); await c.sync(); await a.sync(); await b.sync();
  ok([a, b].every((B) => !names(B).includes("first")), "…and a host forgotten since doesn't come back where that was seen", [a, b, c].map(names));
}
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine(); await a.sync(); await b.sync(); await a.sync(); pair(a, h); await a.sync(); await b.sync(); await b.sync();
  A.remove(b); A.row = { version: A.row.version + 1, data: A.row.data, signer: b.id, at: A.seq, epoch: A.epoch };
  a.on(() => { for (const k of [HOSTS_KEY, HOSTS_ACCOUNT]) localStorage.removeItem(k); }); await a.sync();
  ok(names(a) === h.name && A.list().hosts.length === 1 && A.row.signer === a.id, "its hosts' records gone here, and the last list by a browser that's removed: they come back from what it took last, and no empty list is written", [names(a), A.list().hosts.length]);
}
// ---- the forty-first, another key, one that can't be kept here, paired while signed out
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), many = Array.from({ length: 40 }, () => machine());
  for (const h of many) pair(a, h);
  await a.sync(); await b.sync();
  const more = machine(); pair(b, more); await b.sync();
  ok(b.hosts.left.join() === more.id && names(b).split(",").length === 41 && A.list().hosts.length === 40, "a 41st host stays in its browser, and that's said");
  await b.sync(); ok(names(b).split(",").includes(more.name), "…also the next time");
  forget(a, many[0]); await a.sync(); await b.sync(); await a.sync();
  ok(b.hosts.left.length === 0 && names(a).split(",").includes(more.name), "…one forgotten: there's room, and it's in the others too");
}
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine({ name: "same" });
  await a.sync(); await b.sync();
  pair(a, h); await a.sync(); const other = { ...h, key: key43() }; pair(b, other); await b.sync();
  ok(b.hosts.otherKey.join() === h.id && b.on(() => hostRecords()[0].key) === other.key && A.list().hosts[0].key === h.key, "another key for a host than the one pinned here: never taken, nor written over, and said");
  await b.sync(); await a.sync(); await b.sync();
  ok(b.hosts.otherKey.join() === h.id && b.on(() => hostRecords()[0].key) === other.key && a.on(() => hostRecords()[0].key) === h.key, "…and so it stays");
}
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine({ name: "alone" });
  await a.sync(); await b.sync(); pair(b, h); b.on(() => setAlone(hostRecords()[0], true)); await b.sync(); await a.sync();
  ok(names(a) === "" && names(b) === "alone" && b.on(() => b.hosts.alone()).join() === h.id, "paired while signed out: this browser's own");
  b.on(() => b.hosts.keep(h.id)); await b.sync(); await a.sync();
  ok(names(a) === "alone", "…until the person puts it in the account");
}
// ---- vouchers, before a real host
{
  const home = mkdtempSync(join(tmpdir(), "sb-account-hosts-"));
  let k = 0;
  const real = () => { const m = machine(); m.sessions = new Sessions({ path: join(home, `${++k}.json`), now: () => clock, host: { id: m.id, key: m.key } }); return m; };
  const says = (B, h, ch) => B.on(() => B.hosts.identity(h, ch));
  const enter = async (B, h, o = {}) => { B.ch ??= new Map(); const ch = o.ch ?? (B.ch.get(h.id) ?? B.ch.set(h.id, randomBytes(32)).get(h.id)); return h.sessions.hello(b64u(ch), { kind: "browser", name: B.dev.name, identity: await says(B, h, ch), ...(o.code ? { code: h.sessions.newCode().code } : {}) }); };
  /** what the page does as a host lets it in; the connection ends after (`stay`: it doesn't) */
  const met = async (B, h, o) => { const r = await enter(B, h, o); B.on(() => { B.hosts.accepted(h.id, r.ok); if (r.ok) B.hosts.heard(h.id, h.sessions.list().devices.flatMap((d) => d.identity ?? [])); }); await B.sync(); if (!o?.stay) B.hosts.unheard(h.id); return r; };
  const A = account(), a = A.browser("Chrome on Linux"), h = real(), h2 = real();
  await a.sync(); pair(a, h); await a.sync(); await met(a, h, { code: true });
  const b = A.browser("Firefox\u202e on\nWindows", { by: a });
  ok((await a.on(() => a.hosts.approved(b.id))) && A.list().vouchers.length === 1 && A.list().vouchers[0].to === b.id, "approved here: signed for at once, in the record", A.list().vouchers);
  a.hosts.stop();
  ok((await enter(b, h)).ok === false, "(before it has the list: refused)");
  await b.sync();
  const r = await enter(b, h);
  ok(r.ok && r.paired === "new" && r.device.letInBy === a.key, "the new browser shows it to the host, the first one closed: in", r);
  await met(b, h); await a.sync();
  ok(A.list().vouchers.length === 0, "used: it's gone from the record", A.list().vouchers);
  // a host only b is paired with
  pair(b, h2); await b.sync(); await met(b, h2, { code: true }); await a.sync();
  ok(!(await enter(a, h2)).ok === false || A.list().vouchers.some((v) => v.host === h2.id && v.to === a.id && v.by === b.id), "a host paired in the second: it says it doesn't know the first, which is signed for by itself", A.list().vouchers);
  ok((await met(a, h2)).ok, "…and let in");
  await b.sync(); await a.sync();
  const w = A.writes; for (const B of [a, b, a, b]) await B.sync();
  ok(A.writes === w && A.list().vouchers.length === 0, "…and then nothing more is signed or written", [A.writes - w, A.list().vouchers]);
  // one that never comes: signed for again after a week, by one of them
  const c = A.browser("c", { by: a }); await a.on(() => a.hosts.approved(c.id)); a.hosts.stop();
  const first = A.list().vouchers.filter((v) => v.to === c.id).map((v) => v.at);
  await b.sync(); await a.sync();
  ok(first.length === 2 && A.list().vouchers.filter((v) => v.to === c.id).every((v) => first.includes(v.at)), "a browser that hasn't come yet: signed for once at each host");
  clock += 8 * DAY; await met(a, h); await met(b, h2); await a.sync();
  ok(A.list().vouchers.filter((v) => v.to === c.id && clock - v.at < DAY).length === 2, "…anew after a week, by one that sees the host doesn't know it", A.list().vouchers);
  await c.sync(); ok((await met(c, h)).ok && (await met(c, h2)).ok, "…so it's let in after all");
  // removed
  A.remove(c); await a.sync();
  ok(a.hosts.removedKeys().join() === c.key && h.sessions.refuse(b64u(a.ch.get(h.id)), a.hosts.removedKeys()) === 1 && (await enter(c, h)).reason !== undefined, "removed from the account: each host is told by which key");
  { const { write } = c.record, warn = console.warn; c.record.write = async () => { throw new Error("not one of the account's browsers"); }; console.warn = () => {}; await c.sync(); console.warn = warn; c.record.write = write; }
  ok((await says(c, h, randomBytes(32))) === undefined && (await says(a, h, randomBytes(32))) !== undefined, "…and it says nothing of the account to a host any more");
  ok(!A.list().vouchers.some((v) => v.to === c.id || v.by === c.id), "…and no voucher is for it or by it");
  const late = A.browser("late", { by: a }); await a.on(() => a.hosts.approved(late.id)); a.hosts.stop();
  const some = A.list().vouchers.filter((v) => v.to === late.id).length; clock += 15 * DAY; await b.sync();
  ok(some === 2 && !A.list().vouchers.some((v) => v.to === late.id), "a voucher no host would take any more goes from the record", A.list().vouchers);
  A.remove(late); await a.sync();
  // in by the recovery code
  const x = A.browser("Chrome on Windows", { code: true });
  x.hosts.orOlder = true; await x.on(() => x.hosts.recovered()); x.hosts.stop();
  ok(names(x) === names(a) && x.hosts.old, "in by the recovery code: the list, though it may be old");
  const y = A.browser("let in by it", { by: x }), z = A.browser("by that one", { by: y });
  await x.on(() => x.hosts.approved(y.id)); x.hosts.stop();
  for (const B of [b, a]) await met(B, h, { stay: true });
  ok(!A.list().vouchers.some((v) => [x.id, y.id, z.id].includes(v.to)) && !(await enter(x, h)).ok, "…but no host lets it in, nor any it let in, at any remove: nobody signs for them by themselves", A.list().vouchers);
  const asks = a.on(() => a.hosts.asks());
  ok(asks.map((q) => [q.name, q.by].join()).join(";") === "Chrome on Windows,;let in by it,Chrome on Windows;by that one,let in by it" && asks[0].hosts.includes(h.name), "…the person is asked about each, and told how it came in", asks);
  await a.on(() => a.hosts.letIn(x.id)); a.hosts.stop(); await x.sync();
  ok((await enter(x, h)).ok && !a.on(() => a.hosts.asks()).some((q) => q.id === x.id), "let in at the person's word: the host takes it, and it isn't asked about again");
  await met(x, h); const q = A.browser("approved in x", { by: x }); await x.on(() => x.hosts.approved(q.id)); x.hosts.stop(); await q.sync();
  ok((await enter(q, h)).ok, "…and it can then let in, by the person's digits, one of its own");
  // a tool or a machine of the account
  const cli = A.browser("a tool", { kind: "cli" }); await a.sync(); await met(a, h);
  ok(!A.list().vouchers.some((v) => v.to === cli.id) && !a.on(() => a.hosts.asks()).some((t) => t.id === cli.id), "a command-line device is never signed for, nor asked about");
  rmSync(home, { recursive: true });
}
// ---- the recovered browser keeps the list when the others go
{
  const A = account(), a = A.browser("a"), h = machine(); pair(a, h); await a.sync();
  const x = A.browser("x", { code: true });
  await x.on(() => x.hosts.recovered()); x.hosts.stop(); A.remove(a); await x.sync();
  ok(names(x) === h.name && A.row.signer === x.id && A.list().hosts.length === 1 && A.row.epoch === A.epoch, "recovered, then the old browser removed: its hosts are still listed, sealed anew");
  await x.on(() => x.hosts.gone());
  ok(names(x) === "" && x.kept === null, "a browser that isn't the account's any more: the account's hosts go here");
}
{
  const A = account(), a = A.browser("a"), b = A.browser("b"), L = [1, 2, 3, 4, 5, 6].map(() => machine()), kept = (B) => B.on(() => hostRecords().map((r) => r.name).join());
  for (const h of L) pair(a, h);
  await a.sync(); await b.sync();
  ok(kept(b) === kept(a) && kept(b) === L.map((h) => h.name).join(), "several hosts come to a browser in the order they had", [kept(a), kept(b)]);
}
for (const own of [false, true]) {
  const A = account(), a = A.browser("a"), h = machine(), mine = machine(); pair(a, h); await a.sync();
  if (own) { pair(a, mine); a.on(() => setAlone(hostRecords().find((r) => r.id === mine.id), true)); }
  opened = 0; await a.on(() => a.hosts.gone());
  ok(own ? names(a) === mine.name && opened === 1 : names(a) === "" && opened === 2, own ? "…one of this browser alone stays: only the key of the one that goes is deleted" : "…and with the last of them the key they shared, besides its own", [names(a), opened]);
}
// ---- a browser that waits for the person's word, and what it adds
{
  const A = account(), a = A.browser("a"), own = machine({ name: "own" }); pair(a, own); await a.sync();
  const b = A.browser("b", { by: a }); await a.on(() => a.hosts.approved(b.id)); a.hosts.stop(); await b.sync(); await a.sync(); await b.sync();
  const x = A.browser("x", { code: true }); x.hosts.orOlder = true; await x.sync(); await a.sync(); await b.sync();
  const signs = (B) => B.on(() => accountSigners()), asks = (B) => B.on(() => B.hosts.asks().map((q) => [q.name, q.hosts.join(), q.added.join()].join("/")).join(";"));
  // (as a program of its own would write it, twice, so that the others miss a version)
  const write = async (change) => { await x.sync(); for (let i = 0; i < 2; i++) { const l = A.list(); change(l); A.row = { version: A.row.version + 1, data: writeList(l), signer: x.id, at: ++A.seq, epoch: A.epoch }; } };
  await write((l) => { for (const s of l.signers) if (s.key === x.signs) s.by = b.id; });
  await a.sync();
  ok(!signs(a).includes(x.signs) && signs(a).includes(b.signs), "a signing key listed as another browser's: it isn't the person's, though versions were missed", A.list().signers);
  await x.sync(); await write((l) => { for (const s of l.signers) if (s.key === x.signs) s.by = a.id; }); await a.sync(); await b.sync();
  ok(!signs(b).includes(x.signs), "…nor listed as this browser's own, which signs only what it has itself", A.list().signers);
  const theirs = machine({ name: "theirs" }); pair(x, theirs); await x.sync(); await a.sync(); await b.sync();
  ok(names(a) === "own" && names(b) === "own" && A.list().hosts.length === 2 && a.on(() => a.hosts.names().join()) === "own", "a host it adds stays in the list, and isn't kept in the others", [names(a), names(b), A.list().hosts]);
  ok(asks(a) === "x//theirs" && a.on(() => a.hosts.addedBy(x.id).map((h) => h.name).join()) === "theirs", "…the question names it, and so does the removal", asks(a));
  const c = A.browser("c", { by: a }); await a.on(() => a.hosts.approved(c.id)); a.hosts.stop(); await c.sync();
  ok(names(c) === "own" && asks(c) === "x//theirs", "…also in a browser that comes later", names(c));
  await write((l) => { for (const h of l.hosts) if (h.name === "theirs") h.by = a.id; }); await a.sync(); await b.sync(); await a.sync();
  ok(names(a) === "own" && names(b) === "own", "…listed as another browser's, neither", [names(a), names(b)]);
  await x.sync(); await a.on(() => a.hosts.letIn(x.id)); a.hosts.stop();
  ok(names(a) === "own,theirs" && names(b) === "own" && asks(a) === "" && signs(a).includes(x.signs) && a.on(() => a.hosts.adder(theirs.id)) === "x", "let in at the person's word: its host is kept there, and only there", [names(a), names(b), asks(a)]);
  const second = machine({ name: "second" }); pair(x, second); await x.sync(); await b.sync(); await a.sync();
  A.remove(x); await b.on(() => b.hosts.forget(b.hosts.addedBy(x.id).filter((h) => h.name === "second").map((h) => h.id))); b.hosts.stop(); await b.sync();
  ok(!A.list().hosts.some((h) => h.name === "second"), "removed, and a host it added forgotten with it, from a browser that never kept it", A.list().hosts.map((h) => h.name));
  await a.sync(); await b.sync(); await c.sync();
  ok([a, b, c].every((B) => names(B) === "own,theirs") && a.on(() => a.hosts.adder(theirs.id)) === null, "…one that a browser of the person's has stays, by that one's word now, and comes to the others", [names(a), names(b), names(c)]);
}
{
  const A = account(), a = A.browser("a"), h = machine({ name: "h" }); pair(a, h); await a.sync();
  const b = A.browser("b", { by: a }); await a.on(() => a.hosts.approved(b.id)); a.hosts.stop(); await b.sync(); await a.sync(); await b.sync();
  const was = A.list().hosts[0];
  A.remove(a); await b.sync(); const c = A.browser("c", { by: b }); await b.on(() => b.hosts.approved(c.id)); b.hosts.stop(); await c.sync();
  ok(names(b) === "h" && names(c) === "h" && b.on(() => b.hosts.addedBy(b.id).length) === 1, "the browser that added a host is removed: the host stays, and comes to a browser that's added after", [names(b), names(c)]);
  // the same entry again, once the host is forgotten
  const x = A.browser("x", { code: true }); x.hosts.orOlder = true; await x.sync(); await b.sync(); await c.sync();
  const entry = A.list().hosts[0]; forget(b, h); await b.sync(); await c.sync(); const gone = names(b) + names(c);
  const l = A.list(); l.hosts.push(entry); A.row = { version: A.row.version + 1, data: writeList(l), signer: x.id, at: ++A.seq, epoch: A.epoch };
  await b.sync(); await c.sync();
  ok(gone === "" && names(b) === "" && names(c) === "" && A.list().hosts.length === 0, "a host forgotten: its old entry doesn't bring it back", [gone, names(b), names(c)]);
  pair(b, h); await b.sync(); await c.sync();
  ok(names(c) === "h", "…paired again, it's back", names(c));
}
{
  const A = account(), a = A.browser("a"), x = A.browser("x", { code: true }), h = machine({ name: "h" }); await a.sync(); x.hosts.orOlder = true; await x.sync();
  pair(x, h); await x.sync(); await a.sync(); pair(a, h); await a.sync(); const c = A.browser("c", { by: a }); await a.on(() => a.hosts.approved(c.id)); a.hosts.stop(); await c.sync(); await x.sync(); const v = A.row.version; await a.sync(); await x.sync(); await c.sync(); await a.sync();
  ok(names(a) === "h" && names(c) === "h" && names(x) === "h" && A.row.version === v, "a host paired in both: this browser's word counts for the later ones, and the two don't write over each other for ever", [names(c), A.row.version - v]);
  const y = A.browser("y", { code: true }); y.hosts.orOlder = true; A.remove(a); A.remove(c); await y.sync(); pair(y, h); await y.sync(); await x.sync(); await y.sync(); await x.sync(); await y.sync(); const w = A.row.version; await x.sync(); await y.sync(); await x.sync();
  ok(A.row.version === w, "…nor do two that both came in with the code", A.row.version - w);
}
// ---- what is said of the hosts after a removal
{
  const A = account(), a = A.browser("a"), L = ["met", "new", "old", "off"].map((name) => machine({ name })); for (const h of L) pair(a, h); await a.sync();
  const b = A.browser("b", { by: a }); await a.on(() => a.hosts.approved(b.id)); a.hosts.stop(); await b.sync(); await a.sync();
  a.on(() => { a.hosts.heard(L[0].id, [a.key, b.key]); a.hosts.heard(L[1].id, [a.key]); }); a.hosts.stop();
  a.hosts.connect({ drop: async () => {}, tell: async () => new Map([[L[0].id, "unsure"], [L[1].id, "unsure"], [L[2].id, "older"]]) });
  const sure = a.on(() => a.hosts.knownAt(b.id)); A.remove(b); const said = await a.on(() => a.hosts.removed(sure)); a.hosts.stop();
  ok(sure.join() === L[0].id && said.startsWith("met doesn't let it in any more. new may still know it from before. If it's listed under “Paired with” in that host's window, remove it there.") && /off isn't connected/.test(said) && /old needs an update/.test(said), "after a removal: a host that knew who it was doesn't let it in; one with browsers it can't tell apart may, and where to look", said);
}
// ---- at random
{
  let seed = Number(process.env.SEED ?? 1);
  const rnd = (k) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % k; };
  let bad = null, rounds = 0;
  for (; rounds < 150 && !bad; rounds++) {
    const s0 = seed; const A = account(), B = [A.browser("0")]; await B[0].sync();
    for (let i = 1; i < 3; i++) { B.push(A.browser(String(i), { by: B[0] })); await B[0].sync(); await B[i].sync(); }
    const alive = new Map(), log = [], hostOf = new Map();
    for (let step = 0; step < 30; step++) {
      const i = rnd(3), b = B[i];
      // (a page that closed in the middle: opened again, it looks at the record before the person does anything in it)
      if (b.shut) { b.shut = false; b.open(); await b.sync(); log.push([i, "opened"]); }
      const here = b.on(() => hostRecords()), what = rnd(7);
      if (what === 0 && here.length < 12) { const h = machine(); pair(b, h); alive.set(h.name, h); log.push([i, "pair", h.name]); }
      else if (what === 1 && here.length) { const r = here[rnd(here.length)]; forget(b, r); alive.delete(r.name); log.push([i, "forget", r.name]); }
      else if (what === 2 && here.length) { const o = order(b), x = o[rnd(o.length)], y = o[rnd(o.length)]; if (x !== y) { move(b, x, y); log.push([i, "move", x, y]); } }
      else if (what === 3 && here.length) { const h = here[rnd(here.length)], c = chat(); pin(b, h, c); hostOf.set(c, h.id); log.push([i, "pin"]); }
      else if (what === 4 && rnd(6) === 0) { b.on(() => { for (const k of [HOSTS_KEY, HOSTS_ACCOUNT, HOST_CHAT_PINS, SIDE_ORDER_KEY]) localStorage.removeItem(k); }); /* (what never went up is lost, as at any sign-out) */ const up = new Set(A.list().hosts.map((h) => h.name)); for (const nm of here.map((r) => r.name)) if (!up.has(nm) && !B.some((o) => o !== b && names(o).split(",").includes(nm))) alive.delete(nm); log.push([i, "signs out"]); for (const nm of up) if (![...alive.keys()].includes(nm)) alive.set(nm, null); }
      else {
        const dies = [null, null, null, "took", "wrote", "written"][rnd(6)];
        if (dies) { const warn = console.warn; console.warn = () => {}; b.dies = dies; await b.sync(); b.dies = null; console.warn = warn; b.shut = true; log.push([i, "closed", dies]); }
        else { await b.sync(); log.push([i, "sync"]); }
      }
    }
    for (const b of B) if (b.shut) b.open();
    for (let k = 0; k < 3; k++) for (const b of B) await b.sync();
    const w = A.writes; for (const b of B) await b.sync();
    // (a pin of a host that's gone shows nothing)
    const pinned = (b) => pins(b).split(",").filter((c) => A.list().hosts.some((h) => h.id === hostOf.get(c))).join();
    const same = new Set(B.map((b) => [names(b), order(b).join(), pinned(b)].join("|"))).size === 1;
    // (forgotten where it was known: gone; else there. A sign-out may bring back one forgotten there and not yet said)
    const now = names(B[0]).split(",").filter(Boolean), lost = [...alive].filter(([nm, h]) => h && !now.includes(nm)).map(([nm]) => nm), back = now.filter((nm) => !alive.has(nm));
    if (!same || A.writes !== w || lost.length || back.length) bad = { seed: s0, same, more: A.writes - w, lost, back, orders: B.map((b) => order(b).join()), pins: B.map(pins), log: log.map((l) => l.join(" ")) };
  }
  ok(!bad, `at random, ${rounds} times three browsers: they end alike, nothing is lost or comes back, and they come to rest`, bad);
}
console.log(failures ? `account-hosts: ${failures} of ${count} FAILED` : `account-hosts: all ${count} passed`);
process.exit(failures ? 1 : 0);
