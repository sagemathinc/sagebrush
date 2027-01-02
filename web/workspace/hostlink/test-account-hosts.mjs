// ci: web-sync.1 order=66 runner=bun
// The person's hosts in all their browsers (account-hosts.ts, account-local.ts), several browsers in one process, each with
// a storage of its own, over a stand-in for the account's record that refuses a write in another's place as the real one
// does; and the vouchers they make, before a real host's list of browsers (host/src/sessions.ts):
//   - a host paired, moved, pinned or forgotten in one is so in the others, whatever another does at the same time or while
//     it's away; at random too: they end alike, and nothing is lost;
//   - signed out, or its records gone: never taken for hosts the person removed;
//   - a page closed between two steps; the forty-first host; another key; hosts paired while signed out;
//   - whom each host lets in, by its own answer, and who let each in;
//   - who signs for whom, and when a voucher goes or is made anew; not for a browser in by the recovery code, whatever is pressed.
//   bun web/workspace/hostlink/test-account-hosts.mjs
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { b32lower, b64u, signer, verifySig } from "../../../host/src/relay/wire.ts";
import { voucherText } from "../../../host/src/link/vouch.ts";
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
const { dropAt, forgotSaid } = await import("./drop-at.ts");
const { hostRecords, keepHost, forgetHostRecord } = await import("./hosts.ts");
const { accountSigners, adopt, setAlone } = await import("./account-local.ts");
const { DEVICE_DB, forgetHosts, forgetKept, HOST_CHAT_LISTS, HOST_CHAT_PINS, HOSTS_ACCOUNT, HOSTS_KEY, OWNER_KEY, SIDE_ORDER_KEY } = await import("./sign-out.ts");
const { SIGNED_IN_KEY } = await import("../signed-in.ts");

const flat = (l) => l.map((x) => x.text).join(" "), J = JSON.stringify;
const DAY = 86_400_000, id26 = () => `${b32lower(randomBytes(20)).slice(0, 25)}a`, key43 = () => b64u(randomBytes(32));
let clock = 1_800_000_000_000;
/** An account: its browsers by its key chain, and its record on the server. */
function account() {
  const A = { id: "acct-1", e2e: id26(), generation: key43(), devices: [], row: null, seq: 0, busy: 0, all: [] };
  A.browser = (name, o = {}) => {
    const s = signer(randomBytes(32)), id = id26(), dev = { id, name, kind: o.kind ?? "browser", sign: s.pub, added: ++A.seq, removed: null, by: o.by?.id ?? null, code: o.code ?? o.by?.dev.code ?? false };
    A.devices.push(dev);
    const B = { id, dev, key: b64u(s.pub), store: new Store(), kept: null, session: new Store() };
    B.device = { device: { id, sign: async (b) => new Uint8Array(Buffer.from(s.sign(new TextDecoder().decode(b)), "base64url")) }, site: "https://sagebrush.space", account: A.e2e, devices: async () => A.devices.map((x) => ({ device: { ...x }, current: x.id === id, at: 1_700_000_000_000 })), letInBy: (of) => { const from = (d) => !!d && (d.id === of || from(A.devices.find((y) => y.id === d.by))); return A.devices.filter((d) => d.removed === null && from(d)); }, chain: async () => ({ generation: A.generation }) };
    const read = async ({ orOlder } = {}) => {
      const r = A.row, base = B.kept?.data ?? null, seen = B.seen;
      if (!r) return { usable: false, why: "none", base };
      const w = A.devices.find((x) => x.id === r.signer);
      if (w.removed !== null) return { usable: false, why: "removed", version: r.version, base, there: B.blind ? null : r.data };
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
const pin = (B, h, c, on = true) => B.on(() => { const l = JSON.parse(localStorage.getItem(HOST_CHAT_LISTS) ?? "{}"); l[h.id] = [...(l[h.id] ?? []), { id: c }]; localStorage.setItem(HOST_CHAT_LISTS, JSON.stringify(l)); const p = JSON.parse(localStorage.getItem(HOST_CHAT_PINS) ?? "{}"); if (on) p[c] = "new"; else delete p[c]; localStorage.setItem(HOST_CHAT_PINS, JSON.stringify(p)); });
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
  a.on(() => localStorage.setItem("sb-hosts-let-in-v1", J([c.id]))); await a.sync();
  ok(theirs(a) === b.signs && theirs(b) === a.signs, "…nor with an earlier version's word that it was let in", theirs(a));
  const had = b.signs; b.signs = undefined; b.on(() => { for (const k of [HOSTS_KEY, HOSTS_ACCOUNT]) localStorage.removeItem(k); }); await b.sync(); await a.sync();
  ok(b.signs !== had && theirs(b).split(",").includes(had) && theirs(a) === of(had, b.signs), "signed out and in, with another key: what it signed before is still the person's, there too", [theirs(a), theirs(b)]);
  a.on(() => localStorage.setItem(SIGNED_IN_KEY, "")); const out = theirs(a); a.on(() => localStorage.removeItem(SIGNED_IN_KEY));
  a.on(() => localStorage.setItem(OWNER_KEY, "acct-2")); const other = theirs(a); a.on(() => localStorage.setItem(OWNER_KEY, A.id));
  ok(out === "" && other === "" && theirs(a) !== "", "nobody signed in here, or another account: none");
  A.remove(b); await a.sync();
  ok(theirs(a) === "" && !A.list().signers.some((x) => x.by === b.id), "a browser that's removed: what it signs isn't any more", theirs(a));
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
// (what was put in place here, or went up from here, and is taken out before the list was noted as taken)
for (const [dies, by] of [[null, 0], ["took", 1], ["wrote", 0], ["written", 0]]) {
  const when = dies ? `closed at "${dies}"` : "not closed", quiet = async (f) => { const warn = console.warn; console.warn = () => {}; try { await f(); } finally { console.warn = warn; } };
  // both of `B` have the pin and the new host, one of them, `shut`, without having noted that
  const made = async () => {
    const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine({ name: "h" }), late = machine({ name: "late" }), c = chat(), shut = [a, b][by], other = [a, b][1 - by];
    pair(a, h); for (const x of [a, b, a, b]) await x.sync();
    b.on(() => localStorage.setItem(HOST_CHAT_LISTS, JSON.stringify({ [h.id]: [{ id: c }] })));
    pin(a, h, c); pair(a, late); shut.dies = dies; await quiet(async () => { await a.sync(); await b.sync(); }); shut.dies = null;
    const all = async () => { for (const x of [shut, other, shut]) await x.sync(); return [pins(a), pins(b), A.list().pins.length, names(a), names(b)].join(); };
    return { A, a, b, h, late, c, shut, other, all, had: [pins(a) === c, pins(b) === c, names(a) === "h,late", names(b) === "h,late"].every(Boolean) };
  };
  { const { A, h, c, shut, other, all, had } = await made(); pin(other, h, c, false); await other.sync(); const off = A.list().pins.length === 0; shut.open(); const now = await all();
    ok(had && off && now === ",,0,h,late,h,late", `${when}: a chat unpinned in the other browser stays so`, [had, off, now]);
    pin(shut, h, c); const again = await all(); ok(again === [c, c, 1, "h,late", "h,late"].join(), "…and pinned again by the person it's pinned", again); }
  { const { h, c, shut, all } = await made(); shut.open(); pin(shut, h, c, false); const now = await all(); ok(now === ",,0,h,late,h,late", `${when}: a chat unpinned in that one, opened again, before it looks: unpinned in both`, now); }
  { const { h, c, shut, other, all } = await made(); pin(other, h, c, false); await other.sync(); shut.open(); pin(shut, h, c, false); pin(shut, h, c); const now = await all(); ok(now === [c, c, 1, "h,late", "h,late"].join(), `${when}: unpinned and pinned again there before it looks: pinned`, now); }
  { const { late, shut, all, c } = await made(); shut.open(); forget(shut, late); const now = await all(); ok(now === [c, c, 1, "h", "h"].join(), `${when}: a host forgotten in that one, opened again, before it looks: gone in both`, now);
    pair(shut, late); const again = await all(); ok(again === [c, c, 1, "h,late", "h,late"].join(), "…and paired again it's there", again); }
}
// (what was moved or named in the other browser since, a page that closed in the middle doesn't undo; what the person moves
//  or names in it after it's opened again counts, also back to how it was)
for (const kind of ["order", "name", "browser"]) for (const dies of [null, "took", "wrote", "written"]) {
  const made = async () => {
    const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), hs = ["one", "two", "three", "four", "five"].map((name) => machine({ name }));
    for (const h of hs) pair(a, h);
    for (const x of [a, b, a, b]) await x.sync();
    const shut = dies === "took" ? b : a, other = shut === a ? b : a, is = (x) => (kind === "name" ? names(x) : order(x).join());
    const change = (x, how) => (kind === "name" ? pair(x, { ...hs[4], name: how }) : move(x, kind === "order" ? "five" : "browser", { first: "one", last: "three", five: kind === "order" ? "browser" : null }[how]));
    const was = is(a), warn = console.warn; change(a, "first"); shut.dies = dies; console.warn = () => {}; try { await a.sync(); await b.sync(); } finally { console.warn = warn; } shut.dies = null;
    const first = is(a), all = async () => { for (const x of [shut, other, shut]) await x.sync(); return [is(a), is(b)].join("|"); };
    const saved = () => { const list = A.list(); return kind === "name" ? list.hosts.map(h => h.name).sort().join() : [...list.hosts, {name:"browser",place:list.here}].sort((x,y)=>x.place-y.place).map(h=>h.name).join(); };
    return { saved, shut, other, is, change, was, first, all, had: first === is(b) && first !== was };
  };
  const when = `${kind}, ${dies ? `closed at "${dies}"` : "not closed"}`;
  { const { shut, other, is, change, first, all, had } = await made(); change(other, "last"); const want = is(other); await other.sync(); shut.open(); const now = await all(); ok(had && want !== first && now === `${want}|${want}`, `${when}: changed again in the other browser: that stays`, [first, want, now]); }
  { const { shut, other, is, change, first, all, had, was, saved } = await made(); change(other, "five"); const want = is(other); await other.sync(); const before = saved(); shut.open(); const now = await all(); ok(had && want === was && before === want && saved() === want && want !== first && now === `${want}|${want}`, `${when}: restored to the original value in the other browser: that stays`, [first, want, now]); }
  { const { shut, is, change, was, all } = await made(); shut.open(); change(shut, "five"); const want = is(shut), now = await all(); ok(want === was && now === `${want}|${want}`, `${when}: put back to how it was in the one that closed, before it looks: so in both`, [was, want, now]); }
}
{
  // (both change the same one at once, and the one that comes second finds the other's written meanwhile)
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }); for (const name of ["one", "two", "three", "four", "five"]) pair(a, machine({ name }));
  for (const x of [a, b, a, b]) await x.sync();
  move(b, "five", "one"); move(a, "five", "three"); const want = order(a).join(), { write } = a.record; let once = true;
  a.record.write = async (...x) => { if (once) { once = false; await b.sync(); a.on(() => {}); } return write(...x); };
  await a.sync(); a.record.write = write; await b.sync(); await a.sync();
  ok(order(a).join() === want && order(b).join() === want, "one host moved in two browsers at once: as in the one that came last, in both", [want, order(a).join(), order(b).join()]);
}
// ---- this browser's storage gives out at any point, for a moment or till the page is opened again, while another browser's
// changes are put in place: nothing of that is taken for the person's own, and what they changed since stays
for (const kind of ["pin", "unpin", "order", "name", "browser", "host", "gone"]) for (const ends of ["once", "till it's opened again"]) for (const since of ["", "there", "here"]) {
  const bad = [];
  let at = 0, cut = true;
  for (; cut && at < 40; at++) {
    const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), hs = ["one", "two", "three", "four", "five"].map((name) => machine({ name })), extra = machine({ name: "extra" }), c = chat(), warn = console.warn;
    for (const h of hs) pair(a, h);
    for (const x of [a, b, a, b]) await x.sync();
    b.on(() => localStorage.setItem(HOST_CHAT_LISTS, JSON.stringify({ [hs[0].id]: [{ id: c }] })));
    pin(a, hs[0], c, kind !== "pin"); for (const x of [a, b, a, b]) await x.sync();
    const is = (x) => [names(x), order(x).join(), pins(x) === c].join("/");
    const change = (x, back) => ({ pin: () => pin(x, hs[0], c, !back), unpin: () => pin(x, hs[0], c, !!back), order: () => move(x, "five", back ? "three" : "one"), browser: () => move(x, "browser", back ? "three" : "one"), name: () => pair(x, { ...hs[4], name: back ? "last" : "first" }), host: () => (back ? forget(x, extra) : pair(x, extra)), gone: () => (back ? pair(x, hs[2]) : forget(x, hs[2])) })[kind]();
    change(a); await a.sync();
    const s = b.store, write = s.setItem.bind(s);
    let n = 0; cut = false;
    s.setItem = (k, v) => { if (n++ === at || (ends !== "once" && n > at)) { cut = true; throw new DOMException("full", "QuotaExceededError"); } write(k, v); };
    console.warn = () => {}; try { await b.sync(); } finally { console.warn = warn; delete s.setItem; }
    if (ends !== "once") b.open();
    // (changed again in one of the two, before that one looked again)
    let want = is(a);
    if (since === "there") { change(a, true); want = is(a); await a.sync(); }
    if (since === "here") { await b.sync(); change(b, true); want = is(b); }
    for (const x of [b, a, b, a]) await x.sync();
    const w = A.writes; for (const x of [a, b]) await x.sync();
    if (is(a) !== want || is(b) !== want || A.writes !== w) bad.push([at, want, is(a), is(b), A.writes - w]);
  }
  ok(!bad.length && at > 2 && at < 40, `${kind}: no room ${ends}, at each of ${at - 1} writes${since ? `, and changed again ${since}` : ""}: as the person has it in both`, bad.slice(0, 3));
}
{
  // (a host that came to a page that closed before it was noted as taken: taken out there, and paired again)
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine({ name: "h" }); for (const x of [a, b, a, b]) await x.sync();
  pair(a, h); await a.sync(); const warn = console.warn; console.warn = () => {}; b.dies = "took"; await b.sync(); b.dies = null; console.warn = warn; b.open(); forget(b, h); pair(b, { ...h, name: "again" }); for (const x of [b, a, b, a]) await x.sync();
  ok(names(a) === "again" && names(b) === "again", "a host that came as the page closed, taken out there and paired again: there in both, as it was paired last", [names(a), names(b)]);
}
for (const kind of ["name","order","browser","pin","forget"]) for(const dies of [null,"took"]) {
  const A=account(),a=A.browser("a"),b=A.browser("b",{by:a}),hs=["1","2","3","4","5"].map(name=>machine({name})),c=chat();
  for(const h of hs)pair(a,h);
  pin(a,hs[0],c); await a.sync();
  const warn=console.warn; b.dies=dies;console.warn=()=>{};try{await b.sync();}finally{b.dies=null;console.warn=warn;}
  const view=x=>kind==="pin"?!!pins(x):kind==="order"||kind==="browser"?order(x).join():names(x);
  const first=view(a), label=kind+" "+(dies??"control");
  ok(first===view(b)&&names(b)==="1,2,3,4,5"&&pins(b)===c,label+" first list visible in fresh B");
  b.open();
  if(kind==="name")pair(b,{...hs[4],name:"new"});
  if(kind==="order"||kind==="browser")move(b,kind==="order"?"5":"browser","1");
  if(kind==="pin")pin(b,hs[0],c,false);
  if(kind==="forget")forget(b,hs[4]);
  const want=view(b);
  for(const x of [b,a,b,a]) await x.sync();
  ok(first!==want && view(a)===want&&view(b)===want,label+" local edit before second sync",{first,want,a:view(a),b:view(b)});
}
for(const kind of ["host","pin"]) for(const dies of [null,"took","wrote","written"]) for(const again of [null,"took"]){
 const A=account(), a=A.browser("a"), b=A.browser("b",{by:a}), h=machine({name:"keep"}), x=machine({name:"extra"}), c=chat();
 pair(a,h);for (const t of [a,b,a,b])await t.sync();
 const shut=dies==="took"?b:a, other=shut===a?b:a;
 if(kind==="pin")pin(a,h,c);else pair(a,x);
 const view=t=>kind==="pin"?!!pins(t):names(t).includes("extra");
 const warn=console.warn;console.warn=()=>{};shut.dies=dies;
 await a.sync();await b.sync();shut.dies=null;
 const setup=view(a)&&view(b);
 shut.open();if(kind==="pin")pin(shut,h,c,false);else forget(shut,x);
 shut.dies=again;await shut.sync();shut.dies=null;console.warn=warn;
 const before=view(shut);shut.open();
 for (const t of [shut,other,shut])await t.sync();
 ok(setup&&!before&&!view(shut)&&!view(other),kind+" first "+dies+" then "+again,{setup,before,a:view(a),b:view(b)});
}
// A moves the last host to the front. B moves a different host while A's incoming order is still pending.
for(const stop of [null,HOSTS_ACCOUNT,SIDE_ORDER_KEY]) {
 const A=account(),a=A.browser("a"),b=A.browser("b",{by:a});
 for(const name of ["1","2","3","4","5","6","7"])pair(a,machine({name}));
 for(const x of [a,b,a,b])await x.sync();
 move(a,"7","1");await a.sync();
 const warn=console.warn, write=b.store.setItem;
 let cut=false;b.store.setItem=function(k,v){if(k===stop&&!cut){cut=true;throw new DOMException("full","QuotaExceededError");}write.call(this,k,v);};
 console.warn=()=>{};try{await b.sync();}finally{b.store.setItem=write;console.warn=warn;}
 b.open();const seen=order(b).join();
 move(b,"5","2");const local=order(b).join();
 for(const x of [b,a,b,a])await x.sync();
 ok(cut===!!stop&&order(a).join()==="7,1,5,2,3,4,6,browser"&&order(a).join()===order(b).join(),"separate moves "+stop,{cut,seen,local,a:order(a).join(),b:order(b).join()});
}
// B has room for the metadata and runs out when saving the pin. Neither user unpins it.
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine(), c = chat();
  pair(a, h); for (const x of [a,b,a,b]) await x.sync();
  b.on(() => localStorage.setItem(HOST_CHAT_LISTS, JSON.stringify({[h.id]:[{id:c}]})));
  pin(a, h, c); await a.sync();
  const s = b.store, write = s.setItem, warn = console.warn;
  const size = () => [...s.m].reduce((n,[k,v]) => n+k.length+v.length, 0), cap = size()+86;
  let refused = "";
  s.setItem = function(k,v) {
    if (size() - (this.getItem(k)?.length ?? -k.length) + String(v).length > cap) {
      refused = k; throw new DOMException("full", "QuotaExceededError");
    }
    write.call(this,k,v);
  };
  try { console.warn = () => {}; await b.sync(); } finally { s.setItem = write; console.warn = warn; }
  ok(A.list().pins.length === 1 && pins(a) === c, "still pinned in A before B retries");
  for (const x of [b,a,b]) await x.sync();
  ok(A.list().pins.length === 1 && pins(a) === c && pins(b) === c, "a storage failure cannot unpin a chat", {refused,a:!!pins(a),b:!!pins(b),account:A.list().pins.length});
}
for(const dies of [null,"took","wrote","written"]) {
 const A=account(),a=A.browser("a"),b=A.browser("b",{by:a}),h=machine(),c=chat();
 pair(a,h);pin(a,h,c);for(const x of [a,b,a,b])await x.sync();
 const shut=dies==="took"?b:a,other=shut===a?b:a;
 const warn=console.warn;shut.dies=dies;console.warn=()=>{};
 pin(a,h,c,false);try{await a.sync();await b.sync();}finally{shut.dies=null;console.warn=warn;}
 const off=!pins(a)&&!pins(b)&&!A.list().pins.length;
 pin(other,h,c);await other.sync();
 const on=pins(other)===c&&A.list().pins.length===1;
 shut.open();for(const x of [shut,other,shut])await x.sync();
 ok(off&&on&&pins(a)===c&&pins(b)===c&&A.list().pins.length===1,"explicit repin after unpin "+dies,{off,on,a:!!pins(a),b:!!pins(b),account:A.list().pins.length});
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
  const then = A.row; pair(a, H[2]); await a.sync(); await b.sync(); A.row = then; pair(c, H[3]); await c.sync(); await a.sync(); await b.sync();
  ok([a, b].every((B) => names(B) === "first,second,third" && B.on(() => B.hosts.found().map((h) => [h.name, h.by].join()).join(";")) === "fourth,c"), "…one paired meanwhile in a browser that hadn't seen the later one: not used by that, and asked about", [a, b].map((B) => [names(B), B.on(() => B.hosts.found())]));
  await c.sync(); await a.sync(); await b.sync();
  ok([a, b, c].every((B) => names(B) === "first,fourth,second,third"), "…and there for all, with no answer, once the browser that has it has looked", [a, b, c].map(names));
  forget(a, H[0]); await a.sync(); await b.sync(); A.row = then; await a.sync(); await b.sync(); await c.sync(); await a.sync(); await b.sync();
  ok([a, b].every((B) => !names(B).includes("first")), "…and a host forgotten since doesn't come back where that was seen", [a, b, c].map(names));
}
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine(); await a.sync(); await b.sync(); await a.sync(); pair(a, h); await a.sync(); await b.sync(); await b.sync();
  A.remove(b); A.row = { version: A.row.version + 1, data: A.row.data, signer: b.id, at: A.seq, epoch: A.epoch };
  a.on(() => { for (const k of [HOSTS_KEY, HOSTS_ACCOUNT]) localStorage.removeItem(k); }); await a.sync();
  ok(names(a) === h.name && A.list().hosts.length === 1 && A.row.signer === a.id, "its hosts' records gone here, and the last list by a browser that's removed: they come back from what it took last, and no empty list is written", [names(a), A.list().hosts.length]);
}
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine({ name: "h" }), x = machine({ name: "x" }), y = machine({ name: "y" }), c1 = chat(), c2 = chat(), all = async (...l) => { for (const B of l) await B.sync(); };
  await all(a, b, a); pair(a, h); await all(a, b, a, b); const c = A.browser("c", { by: a }); await a.on(() => a.hosts.approved(c.id)); a.hosts.stop(); await all(c, a, b);
  // (b is away: a host is added, and a chat pinned, and both taken out again)
  pair(a, x); pin(a, h, c1); pin(a, x, c2); await a.sync(); const between = A.row; forget(a, x); pin(a, h, c1, false); await a.sync(); const last = A.row; await b.sync();
  ok(names(b) === "h" && A.list().gone.hosts.some((g) => g.id === x.id) && A.list().gone.pins.some((p) => p.chat === c1), "a host added and forgotten while a browser was away, and a pin: the list says that they're gone", A.list().gone);
  A.row = between; await b.sync(); const found = b.on(() => b.hosts.found().length);
  ok(names(b) === "h" && pins(b) === "" && found === 0 && !A.list().hosts.some((g) => g.id === x.id) && A.row.version > last.version, "…and the version in between handed out after: neither is back, and there's nothing to ask", [names(b), pins(b), found]);
  await all(a, c, b); ok([a, b, c].every((B) => names(B) === "h" && pins(B) === "" && B.on(() => B.hosts.found().length) === 0), "…nor in the others", [a, b, c].map(names));
  // (one that the last list says nothing of: its browser is lost)
  for (const yes of [true, false]) {
    const was = A.row, z = yes ? x : y, had = names(a); pair(c, z); await c.sync(); const fork = A.row; A.row = was; pin(a, h, chat()); await a.sync(); pin(a, h, chat()); await a.sync(); A.row = fork; await a.sync(); await b.sync();
    const asks = (B) => B.on(() => B.hosts.found().map((f) => [f.name, f.by, f.long].join()).join(";"));
    ok(names(a) === had && names(b) === had && asks(a) === `${z.name},c,false` && asks(b) === asks(a) && !a.on(() => a.hosts.names()).includes(z.name), `${z.name}: only an earlier version has it: not used, and the person is asked, in each browser`, [names(a), asks(a), asks(b)]);
    await b.on(() => b.hosts.answer(z.id, yes)); b.hosts.stop(); await a.sync();
    ok(names(a) === names(b) && names(a) === (yes ? "h,x" : "h,x") && !asks(a) && !asks(b) && names(a).includes(z.name) === yes, yes ? "…theirs: used in all, by the word of the browser they said it in" : "…not theirs: in none, and not asked about again", [names(a), names(b), asks(a)]);
    if (!yes) { A.row = fork; await a.sync(); await b.sync(); ok(!asks(a) && !asks(b) && names(a) === "h,x", "…also when that version is handed out again", [names(a), asks(a)]); await c.sync(); ok(!names(c).includes("y"), "…and its own browser lets it go too", names(c)); }
  }
}
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine({ name: "h" }), late = machine({ name: "late" }), warn = console.warn;
  await a.sync(); await b.sync(); await a.sync(); await b.sync(); pair(b, late);
  console.warn = () => {}; b.dies = "wrote"; await b.sync(); b.dies = null; console.warn = warn;
  await a.sync(); const there = names(a); forget(a, late); await a.sync(); b.open(); await b.sync(); const at = names(b), up = A.list().hosts.length; await a.sync();
  ok(there === "late" && at === "" && up === 0 && names(a) === "", "a host that went up from a page that closed before it heard so, and was forgotten in another browser: not put up again", [there, at, up, names(a)]);
  // (one browser's clock is a year ahead of the other's)
  const t = clock; clock += 365 * DAY; pair(a, h); await a.sync(); clock = t + 60_000; await b.sync(); forget(b, h); await b.sync(); await a.sync(); const gone = names(a) + names(b);
  pair(b, h); await b.sync(); await a.sync(); await b.sync();
  ok(gone === "" && names(a) === "h" && names(b) === "h", "forgotten, and paired again in a browser whose clock is behind: it's there, in both", [gone, names(a), names(b)]);
  pin(a, h, "chatchatchatchat"); clock += 365 * DAY; await a.sync(); clock -= 364 * DAY; await b.sync(); pin(b, h, "chatchatchatchat", false); await b.sync(); await a.sync(); const off = pins(a); pin(b, h, "chatchatchatchat"); await b.sync(); await a.sync();
  ok(off === "" && pins(a) === "chatchatchatchat", "…a pin likewise", [off, pins(a)]);
  // (…and in one that never saw it there)
  const k = machine({ name: "k" }), s = clock; clock += 800 * DAY; pair(a, k); await a.sync(); forget(a, k); await a.sync(); clock = s; pair(b, k); await b.sync(); await a.sync();
  ok(names(a) === "h,k" && names(b) === "h,k", "…also where the browser that pairs it hadn't seen it come or go", [names(a), names(b)]);
}
// ---- with a browser that has a version from before the list said what is gone
{
  /** The list as such a browser writes it: what it read, `out` taken out. */
  const before = (A, out) => { const x = JSON.parse(new TextDecoder().decode(A.row.data)); delete x.gone; delete x.found; x.hosts = x.hosts.filter((h) => h.id !== out?.id); A.row = { ...A.row, version: A.row.version + 1, data: new TextEncoder().encode(JSON.stringify(x)) }; };
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine({ name: "h" }), x = machine({ name: "x" }), late = machine({ name: "late" }), all = async () => { for (const B of [a, b, a, b]) await B.sync(); };
  await all(); pair(a, h); pair(a, x); await all(); const between = A.row;
  before(A, x); await all();
  ok(names(a) === "h" && names(b) === "h" && A.list().gone.hosts.some((g) => g.id === x.id), "it takes a host out: gone in the others, and the list says so from then on", [names(a), names(b), A.list().gone]);
  before(A); const v = A.row.version; await all();
  ok(A.row.version === v + 1 && A.list().gone.hosts.some((g) => g.id === x.id) && A.list().gone.hostsTo > 0, "it writes the list again: what is gone goes up once more, and that there may be others", [A.row.version - v, A.list().gone]);
  A.row = between; await all(); ok(names(a) === "h" && names(b) === "h" && !a.on(() => a.hosts.found().length), "…and the version with the host in it, handed out after, brings nothing back", [names(a), names(b)]);
  const warn = console.warn; pair(a, late); await a.sync(); console.warn = () => {}; b.dies = "took"; await b.sync(); b.dies = null; console.warn = warn; const came = names(b); before(A, late); b.open(); await b.sync(); await all();
  ok(came === "h,late" && names(a) === "h" && names(b) === "h" && !A.list().hosts.some((g) => g.id === late.id), "it takes out a host, and here the page closed just as that had come: not put up again", [came, names(a), names(b)]);
  // (it puts back one that it had in use itself, as a page that closed in the middle does; here the person signed out and in since)
  for (const B of [a, b]) B.on(() => { for (const k of [HOSTS_KEY, HOSTS_ACCOUNT, HOST_CHAT_PINS, SIDE_ORDER_KEY]) localStorage.removeItem(k); });
  A.row = { ...between, version: A.row.version + 1 }; before(A); await a.sync(); const again = names(a); await all();
  ok(again === "h" && names(a) === "h" && names(b) === "h" && !A.list().hosts.some((g) => g.id === x.id), "signed out and in again: what this browser's last list says is gone stays gone, though that one puts it back", [again, names(a), names(b)]);
  // (this browser had that version itself: what it noted then)
  const C = account(), c = C.browser("c"), two = machine({ name: "two" }); await c.sync(); pair(c, h); pair(c, x); pair(c, two); await c.sync(); const had = C.row, at = C.list().hosts.find((g) => g.id === x.id).at; before(C, x); c.kept = c.seen = C.row; C.row.version += 1; c.past.add(C.row);
  c.on(() => { forgetHostRecord(x.id); const f = JSON.parse(localStorage.getItem(HOSTS_ACCOUNT)); delete f.hosts[x.id]; delete f.base; f.over = { [x.id]: at }; localStorage.setItem(HOSTS_ACCOUNT, JSON.stringify(f)); }); c.past.delete(had); c.open();
  // (a page that closed before the list said it: noted still. And what such a browser takes out meanwhile is gone here all the same)
  before(C); console.warn = () => {}; c.dies = "took"; await c.sync(); const two2 = names(c); before(C, two); await c.sync(); c.dies = null; console.warn = warn; c.open();
  C.row = had; await c.sync(); ok(two2 === "h,two" && names(c) === "h" && !c.on(() => c.hosts.found().length) && C.list().gone.hosts.some((g) => g.id === x.id), "what this browser itself noted as gone in that version counts, and goes into the list; what such a browser takes out now is gone too", [two2, names(c), C.list().gone]);
  await c.sync(); await c.sync(); ok(!c.on(() => localStorage.getItem(HOSTS_ACCOUNT)).includes('"over"'), "…and isn't kept here once the list says it");
  // (the list this browser took last says nothing of what is gone, and an earlier one turns up: there may be others)
  const E = account(), e = E.browser("e"), z = machine({ name: "z" }); await e.sync(); pair(e, h); await e.sync(); const first = E.row; before(E); e.on(() => { const f = JSON.parse(localStorage.getItem(HOSTS_ACCOUNT)); delete f.base; localStorage.setItem(HOSTS_ACCOUNT, JSON.stringify(f)); }); e.kept = e.seen = E.row; e.past.add(E.row); e.past.delete(first); E.row = first; await e.sync();
  ok(E.list().gone.hostsTo > 0 && names(e) === "h", "the last list by such a browser, and an earlier one turns up: that there may be others gone is said", E.list().gone);
  // (a host by nobody known, of a time for which the list doesn't know all that is gone)
  const g = E.browser("g", { by: e }); await e.on(() => e.hosts.approved(g.id)); e.hosts.stop(); await g.sync(); await e.sync();
  E.row = { ...first, data: writeList({ ...readList(first.data), hosts: [...readList(first.data).hosts, { id: z.id, key: z.key, name: "z", relay: z.relay, place: 9, at: 1_800_000_000_001, by: id26() }] }) }; await e.sync();
  const q = e.on(() => e.hosts.found());
  ok(names(e) === "h" && q.length === 1 && q[0].name === "z" && q[0].by === null && q[0].long === true, "a host only an earlier list has, by nobody known, from before the list knows all: asked about, as one that may have been removed", q);
  ok(e.on(() => adopt(E.id, E.list().found[0], e.id) && !e.hosts.found().length && names(e) === "h,z"), "said to be theirs: used, and not asked about any more, before the list is written");
  await e.sync(); await g.sync(); ok(names(g) === "h,z" && E.list().hosts.find((y) => y.id === z.id).by === e.id && !E.list().found.length, "…and in the other browser too, by the word of the one they said it in", [names(g), E.list().hosts.map((y) => y.by === e.id)]);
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
  ok(a.hosts.removedKeys().join() === c.key && h.sessions.refuse(b64u(a.ch.get(h.id)), a.hosts.removedKeys()).removed === 1 && (await enter(c, h)).reason !== undefined, "removed from the account: each host is told by which key");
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
  // (no voucher gets it in: none is signed, one that an earlier version signed isn't kept or shown, and a host takes none by itself or by another such browser)
  a.on(() => localStorage.setItem("sb-hosts-let-in-v1", J([x.id, y.id]))); clock += 8 * DAY; for (const B of [a, b]) await met(B, h, { stay: true });
  ok(!A.list().vouchers.some((v) => [x.id, y.id, z.id].includes(v.to)), "…nor where an earlier version let them in: nothing is signed for them", A.list().vouchers);
  const OF = { site: a.device.site, account: A.e2e, generation: A.generation }, word = async (by, to, at = clock) => { const u = { of: OF, host: h.id, hostKey: h.key, identity: to.key, kind: "browser", name: to.dev.name, by: by.key, at }; return { ...u, sig: b64u(await by.device.device.sign(new TextEncoder().encode(voucherText(u)))) }; };
  const shows = async (to, by) => { const ch = randomBytes(32), i = await says(to, h, ch); return h.sessions.hello(b64u(ch), { kind: "browser", name: to.dev.name, identity: { ...i, voucher: await word(by, to) } }); };
  const got = []; for (const [to, by] of [[x, x], [x, y], [y, y], [y, x], [z, y]]) got.push((await shows(to, by)).ok);
  ok(!got.includes(true), "a voucher that such a browser signs for itself, or another such one: the host takes none", got);
  { const l = A.list(), v = await word(a, x), put = () => { l.vouchers = [{ host: h.id, to: x.id, by: a.id, at: v.at, sig: v.sig }]; A.row = { version: A.row.version + 1, data: writeList(l), signer: a.id, at: ++A.seq, epoch: A.epoch }; };
    put(); await x.sync(); const own = !!(await says(x, h, randomBytes(32))).voucher; put(); await b.sync();
    ok(!own && x.hosts.voucherFor(h.id) === "" && !A.list().vouchers.some((w) => w.to === x.id), "one in the list by a browser that didn't approve it: not shown to a host, and taken out", [own, A.list().vouchers]); }
  // (a host that asks about a browser its link let in: the person says yes to this one)
  const link = await met(x, h, { code: true }); h.sessions.answerHere?.(b64u(x.ch.get(h.id))); await met(a, h, { stay: true });
  ok(link.ok && !a.on(() => a.hosts.asks()).some((q) => q.id === x.id && q.hosts.includes(h.name)), "paired by the host's link: in, and not said to be out", link);
  const q = A.browser("approved in x", { by: x }); await x.on(() => x.hosts.approved(q.id)); x.hosts.stop(); await q.sync();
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
  await x.on(() => x.hosts.gone(true));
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
// ---- the list was last changed by a browser that was removed since, and nobody wrote it anew: what it had is asked about, never lost
{
  const found = (B) => B.on(() => B.hosts.found().map((f) => `${f.name}:${f.by}:${f.gone}`).sort().join());
  const recover = async (A, name) => { const x = A.browser(name, { code: true }); await x.on(() => x.hosts.recovered()); x.hosts.stop(); return x; };
  const lost = async () => {
    const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), h = machine({ name: "home" }), k = machine({ name: "office" });
    pair(a, h); await a.sync(); await a.on(() => a.hosts.approved(b.id)); a.hosts.stop(); await b.sync(); pair(b, k); await b.sync(); await b.sync();
    A.remove(b); return { A, a, b, h, k };
  };
  { const { A, a, b, h } = await lost(), was = A.row, x = await recover(A, "x");
    ok(was.signer === b.id && names(x) === "" && A.list().hosts.length === 0 && found(x) === "home:a:false,office:b:true", "in by the recovery code: the hosts of that list are asked about, each with who added it and whether that one was removed, and none is used", [found(x), names(x), A.list()]);
    x.open(); await x.sync(); A.remove(a); await x.sync();
    ok(found(x) === "home:a:true,office:b:true" && names(x) === "", "…also after the page was loaded again, and the others removed", [found(x), A.list()]);
    const y = await recover(A, "y"); A.remove(x); await y.sync(); await y.sync();
    ok(found(y) === "home:a:true,office:b:true" && A.list().found.length === 2, "…and in a second recovery, the browser of the first lost before anything was answered", [found(y), A.list()]);
    const id = (n) => A.list().found.find((f) => f.name === n).id, row = A.row;
    ok(!(await y.on(() => y.hosts.answer(id("home"), true))) && !(await y.on(() => y.hosts.answer(id("office"), true))) && names(y) === "" && A.row === row && !A.list().vouchers.length, "…a yes alone uses neither, as those who added them were removed: no record of it here, nothing signed, nothing written", [names(y), A.list()]);
    pair(y, h); await y.on(() => y.hosts.answer(id("office"), false)); y.hosts.stop(); await y.sync();
    ok(names(y) === "home" && found(y) === "" && A.list().hosts[0].by === y.id && A.list().found.length === 0, "one paired anew at the computer and one taken off: neither is asked about any more", [names(y), A.list()]);
    A.row = { ...was, version: was.version }; await y.sync(); await y.sync();
    ok(names(y) === "home" && found(y) === "" && A.list().found.length === 0 && A.row.signer === y.id, "…nor when the server hands out the list from before again", [names(y), found(y), A.list()]); }
  { // (four: by a browser that stays, by the removed one, by nobody known, and one that was given another name)
    const { A, a, b, h, k } = await lost(), l = A.list(), at = (m) => l.hosts.find((e) => e.id === m.id), no = machine({ name: "nobody's" }), other = machine({ name: "other" });
    pair(a, other); A.dev = b.dev.removed; b.dev.removed = null; await a.sync(); await b.sync(); b.dev.removed = A.dev; const m = A.list(), of = (e) => m.hosts.find((y) => y.id === e.id);
    A.row = { ...A.row, version: A.row.version + 1, signer: b.id, data: writeList({ ...m, hosts: [of(h), of(k), { ...of(other), name: "yours" }, { ...of(h), id: no.id, key: no.key, name: no.name }], vouchers: [{ host: h.id, to: b.id, by: a.id, at: clock, sig: "A".repeat(86) }], signers: [{ by: b.id, key: "A".repeat(87), at: clock }], gone: { ...m.gone, hosts: [{ id: at(h).id, at: 1, pins: 0 }] }, pins: [{ host: h.id, chat: chat(), at: clock }] }) };
    const x = await recover(A, "x"), who = (B) => J(B.on(() => B.hosts.found().map((f) => [f.name, f.by, f.gone, f.sure, f.lets]).sort()));
    const all = J([["home", "a", false, true, "b"], ["nobody's", null, false, false, "b"], ["office", "b", true, false, "b"], ["yours", "a", false, true, "b"]].map((r) => (r[1] === "b" ? r : [...r.slice(0, 4), ""])));
    ok(who(x) === all && names(x) === "" && x.hosts.suspect && !A.list().vouchers.length && !A.list().pins.length && !A.list().signers.some((g) => g.by === b.id), "four hosts of a list that a removed browser wrote: each with who added it by its signature, or that nobody can tell; none is used, and nothing else of that list is taken", [who(x), A.list()]);
    x.open(); const other2 = x.hosts; await x.sync(); x.open(); await x.sync();
    ok(who(x) === all, "…the same after a reload", who(x));
    const c = A.browser("c", { by: x }); await c.sync(); await x.on(() => x.hosts.approved(c.id)); x.hosts.stop(); await c.sync();
    ok(who(c) === all, "…and in a browser that comes in meanwhile", who(c));
    const f = (n) => A.list().found.find((e) => e.name === n);
    const yes = await x.on(() => x.hosts.answer(f("home").id, true)); x.hosts.stop(); globalThis.localStorage = x.store; await other2.sync(); other2.stop();
    ok(yes && names(x) === "home" && !x.on(() => other2.found()).some((e) => e.name === "home") && x.on(() => other2.found()).length === 3, "one that a browser which stays had added: used by a yes; and in another page open at once it isn't asked about any more", [yes, names(x), x.on(() => other2.found())]);
    const row = A.row, no3 = [await x.on(() => x.hosts.answer(f("office").id, true)), await x.on(() => x.hosts.answer(f("nobody's").id, true))]; x.hosts.stop();
    ok(J(no3) === "[false,false]" && names(x) === "home" && A.row === row, "…the others aren't, by a yes alone", [no3, names(x)]); }
  { const { A, a, h, k } = await lost(), l = [...Array(3)].map((_, i) => A.browser(`c${i}`, { by: a })), more = [];
    await a.sync(); for (const c of l) { await a.on(() => a.hosts.approved(c.id)); a.hosts.stop(); await c.sync(); const m = machine({ name: `of ${c.dev.name}` }); more.push(m); pair(c, m); await c.sync(); await c.sync(); }
    for (const c of l) A.remove(c); A.remove(a); const x = await recover(A, "x"), names3 = x.on(() => x.hosts.found().map((f) => f.name).sort().join());
    ok(names3 === [h, k, ...more].map((m) => m.name).sort().join() && names(x) === "", "the last three versions by browsers that were removed: every host of theirs is asked about", names3); }
  { const { A, a, b, h, k } = await lost(), key = key43(), l = A.list();
    A.row = { ...A.row, data: writeList({ ...l, hosts: l.hosts.map((e) => (e.id === h.id ? { ...e, key, at: e.at + 9 * DAY } : e)), gone: { ...l.gone, hosts: [{ id: machine().id, at: clock + 9 * DAY, pins: 0 }], hostsTo: 1 }, pins: [{ host: h.id, chat: chat(), at: clock }] }), version: A.row.version + 1 };
    await a.sync(); const at = a.on(() => hostRecords().find((r) => r.id === h.id));
    ok(at?.key === h.key && A.list().hosts.length === 1 && A.list().pins.length === 0 && A.row.signer === a.id && found(a) === "office:b:true", "a browser that stays goes on from its own list: another key, a pin or a host gone by that one's word has no weight, and only its new host is asked about", [at, found(a), A.list()]);
    A.row = { ...A.row, data: writeList({ ...A.list(), found: [], gone: { ...A.list().gone, hosts: [{ id: h.id, at: clock + 9 * DAY, pins: 0 }] }, hosts: [] }), version: A.row.version + 1, signer: b.id };
    await a.sync(); ok(names(a) === "home" && A.list().hosts.length === 1, "…nor when it says that a host is gone", [names(a), A.list()]);
    void k; }
  { // (the list of a removed browser, which left the office out and has nothing new)
    const { A, a, b, h, k } = await lost(), v = (r) => ({ ...r, version: r.version + 1 }), left = (B) => B.on(() => B.hosts.suspect); void b;
    A.dev = b.dev.removed; b.dev.removed = null; await a.sync(); b.dev.removed = A.dev; const l = A.list(), before = left(a);
    A.row = v({ ...A.row, signer: b.id, data: writeList({ ...l, hosts: l.hosts.filter((e) => e.id !== k.id) }) });
    await a.sync(); const said = [left(a), found(a), names(a)]; a.open(); const loaded = left(a); await a.sync(); const again = left(a);
    a.on(() => a.hosts.toldSuspect()); a.hosts.stop(); await a.sync(); a.open(); const told = left(a); await a.sync(); const stays = left(a);
    A.row = v({ ...A.row, signer: b.id, data: writeList({ ...A.list(), hosts: [], gone: l.gone }) }); await a.sync(); const next = left(a);
    ok(before === false && said[0] && said[1] === "" && /home/.test(said[2]) && loaded && again && !told && !stays && next, "a refused list with a host fewer and none new: said, over a reload too, till the person was told; and anew when another one is refused", [before, said, loaded, again, told, stays, next]); void h; }
  // (the lost browser took a host out while it was still the account's, and is removed before the new one's first look, or after it)
  for (const trace of [true, false]) for (const order of ["before", "after", "after, with a list of its own written meanwhile", "after, by one it approved", "after 40 days", "after, by one that was there before"]) {
    const A = account(), a = A.browser("a"), h = machine({ name: "home" }), k = machine({ name: "office" }); pair(a, h); pair(a, k); await a.sync();
    const there = order.endsWith("before") && order !== "before", b = there ? A.browser("b", { by: a }) : null; if (b) { await a.on(() => a.hosts.approved(b.id)); a.hosts.stop(); await b.sync(); clock += 31 * DAY; await b.sync(); }
    if (trace) { forget(a, k); await a.sync(); } else { const l = A.list(); A.row = { ...A.row, version: A.row.version + 1, signer: a.id, data: writeList({ ...l, hosts: l.hosts.filter((e) => e.id !== k.id) }) }; }
    if (order === "before") A.remove(a);
    const x = b ?? (order.includes("approved") ? A.browser("x", { by: a }) : A.browser("x", { code: true }));
    if (b || order.includes("approved")) await x.sync(); else { await x.on(() => x.hosts.recovered()); x.hosts.stop(); }
    const left = () => x.on(() => x.hosts.suspect), early = left(), more = machine({ name: "more" });
    if (order.includes("written")) { pair(x, more); await x.sync(); }
    if (order.includes("40 days")) { clock += 40 * DAY; await x.sync(); pair(a, more); await a.sync(); await x.sync(); }
    A.remove(a); await x.sync(); const said = left(); x.open(); await x.sync(); const again = left(); x.on(() => x.hosts.toldSuspect()); x.hosts.stop(); await x.sync(); await x.sync(); const told = left();
    const quiet = there || order.includes("40 days");
    ok(early === (order === "before") && said === !quiet && again === !quiet && !told, `a host taken out by the browser that is lost, ${trace ? "with" : "without"} a word of it, which is removed ${order}: ${quiet ? "nothing is said by one that has followed the list for long" : "said that one may be missing, till the person was told"}`, [early, said, again, told]);
  }
  { // (in by the recovery code twice, the first of them lost too: what it kept in the list, by its own word, isn't followed by the second)
    const A = account(), a = A.browser("a"), h = machine({ name: "home" }), k = machine({ name: "office" }); pair(a, h); pair(a, k); await a.sync(); a.hosts.stop();
    const c = await recover(A, "c"); A.remove(a); await c.on(() => c.hosts.removed([a.id])); c.hosts.stop();
    const d = await recover(A, "d"), first = d.on(() => d.hosts.asks().map((q) => q.added.length).join()); A.remove(c); const said = await d.on(() => d.hosts.removed([c.id])); d.hosts.stop(); await d.sync();
    const asked = found(d), sure = d.on(() => d.hosts.found().some((f) => f.sure)), yes = await d.on(() => d.hosts.answer(h.id, true)); await d.on(() => d.hosts.answer(k.id, false)); d.hosts.stop(); await d.sync();
    ok(names(c) === "home,office" && first === "2" && asked === "home:c:true,office:c:true" && !sure && !yes && /hasn't been told yet/.test(J(said)) && names(d) === "" && found(d) === "home:c:true" && A.list().hosts.map((e) => e.id).join() === h.id, "in by the recovery code twice, the browser of the first removed: its hosts are asked about, none is used by a yes alone, and one taken off is off the list", [first, asked, said, yes, found(d), A.list().hosts]);
    pair(d, h); await d.sync(); ok(names(d) === "home" && found(d) === "" && A.list().hosts[0].by === d.id, "…and one paired anew is used", [names(d), found(d)]); }
  { // (a list of a kind this version doesn't know, by a removed browser: it isn't one that can't be read)
    const { A, a } = await lost(); A.row = { ...A.row, version: A.row.version + 1, data: new TextEncoder().encode(new TextDecoder().decode(A.row.data).replace('"v":1', '"v":2')) };
    const was = A.row; await a.sync(); await a.on(() => a.hosts.begin()); a.hosts.stop(); await a.sync();
    ok(A.row === was && a.hosts.newer && !a.hosts.unread, "a removed browser's list of a newer kind: nothing is written over it, and nobody is asked to", [A.row === was, a.hosts.newer, a.hosts.unread]); }
  for (const how of ["doesn't open", "isn't a list"]) {
    const { A, a, k } = await lost(), x = A.browser("x", { code: true }), told = [];
    if (how === "isn't a list") A.row = { ...A.row, data: new TextEncoder().encode("{") }; else x.blind = a.blind = true;
    const was = A.row; a.hosts.connect({ drop: async () => "done", tell: async (l) => { told.push(l); return new Map(); } });
    await a.sync(); const stays = A.row === was && a.hosts.unread && names(a) === "home"; await a.sync(); const looked = A.row === was;
    const l = A.browser("l", { by: a }), let_in = await a.on(() => a.hosts.approved(l.id)); a.hosts.stop();
    A.remove(l); const say = await a.on(() => a.hosts.removed([l.id])); a.hosts.stop(); A.epoch++; await a.sync();
    ok(stays && looked && !let_in && A.row === was && told.length === 1 && told[0].includes(l.key) && say.length > 0, `one that ${how} here: a browser with hosts of its own writes nothing over it by itself, at a look, for a new browser, after a removal or for a new epoch, and its hosts are told of the removal`, [stays, looked, let_in, A.row === was, told]);
    A.remove(a); await x.on(() => x.hosts.recovered()); x.hosts.stop(); await x.sync();
    const kept = A.row === was && x.hosts.unread; pair(x, k); await x.sync(); await x.sync(); const still = A.row === was && x.hosts.unread;
    const did = await x.on(() => x.hosts.begin()); x.hosts.stop();
    ok(kept && still && did && A.row.signer === x.id && A.list().hosts.length === 1 && !x.hosts.unread, "…nor one in by the recovery code, also with a host paired since; once the person says so, a new list is there", [kept, still, did, A.row.signer === x.id]);
  }
  { const { A, a, b } = await lost(), c = A.browser("c", { by: a }); void b; A.remove(a); await c.sync();
    ok(found(c) === "home:a:true,office:b:true" && !c.hosts.waiting, "a browser that was let in and has no list yet, with nobody else left: asked as well, and waits for nobody", [found(c), c.hosts.waiting]);
    const o = await lost(), d = o.A.browser("d", { by: o.a }), w = o.A.row; await d.sync(); ok(d.hosts.waiting && o.A.row === w, "…with another one there it waits for that, and writes nothing", d.hosts.waiting); }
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
  await x.sync(); await a.sync(); await b.sync(); await a.on(() => a.hosts.told(a.hosts.asks()[0])); await a.sync();
  ok(names(a) === "own" && asks(a) === "" && asks(b) === "x//theirs" && !signs(a).includes(x.signs), "the person was told, and leaves it so: its host isn't kept, nor its word taken", [names(a), asks(a), asks(b)]);
  pair(a, theirs); await a.sync();
  ok(names(a) === "own,theirs" && !signs(a).includes(x.signs), "that host paired here too: used here", [names(a), names(b), asks(a)]);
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
  {
    // (the account can't be read right after the removal: the page would tell the hosts of those removed before it)
    const c = A.browser("c", { by: a }); await a.on(() => a.hosts.approved(c.id)); await a.sync(); const { read } = a.record, warn = console.warn; let told = 0;
    a.on(() => a.hosts.heard(L[0].id, [a.key, b.key, c.key]));
    a.hosts.connect({ drop: async () => "done", tell: async () => { told++; return new Map(L.map((h) => [h.id, "told"])); } });
    const at = a.on(() => a.hosts.knownAt(c.id)); a.hosts.stop(); A.remove(c);
    const { devices } = a.device; a.device.devices = async () => { throw new Error("no answer"); }; a.record.read = async () => { throw new Error("no answer"); }; console.warn = () => {};
    const said = await a.on(() => a.hosts.removed([c.id], at)).then(flat); a.hosts.stop();
    a.device.devices = devices; a.record.read = read; console.warn = warn;
    ok(at.join() === L[0].id && told === 0 && !/doesn't let it in|don't let it in/.test(said) && /haven't been told yet, and still let it in until then\./.test(said) && ["met", "new", "old", "off"].every((n) => said.includes(n)), "the account can't be read after a removal: no host is said to have been told", [at, told, said]);
    const then = await a.on(() => a.hosts.removed([c.id], at)).then(flat); a.hosts.stop();
    ok(told === 1 && /answered that they don't let it in any more/.test(then), "…and once it can be, they're told, and that's said", then);
    a.hosts.connect({ drop: async () => "done", tell: async () => new Map([[L[0].id, "unsure"], [L[1].id, "unsure"], [L[2].id, "older"]]) });
  }
  {
    // (a long history: the one added first is removed last)
    const B = account(), x = B.browser("x"), h = machine({ name: "far" }); pair(x, h); await x.sync();
    const first = B.browser("first", { by: x }), more = Array.from({ length: 230 }, (_, i) => ({ ...first.dev, id: id26(), name: `n${i}`, sign: signer(randomBytes(32)).pub, added: ++B.seq }));
    B.devices.push(...more); for (const d of more) d.removed = ++B.seq;
    let asked; x.hosts.connect({ drop: async () => "done", tell: async (k) => { asked = k; return new Map([[h.id, "told"]]); } });
    await x.sync(); B.remove(first); await x.on(() => x.hosts.removed([first.id])); x.hosts.stop();
    const all = x.hosts.removedKeys();
    ok(all.length === 231 && all.at(-1) === first.key && asked.join() === first.key, "many removed before, and the one added first now: it's among those the hosts are told of, and the one that's asked about", [all.length, all.indexOf(first.key), asked]);
  }
  const sure = a.on(() => a.hosts.knownAt(b.id)); A.remove(b); const said = await a.on(() => a.hosts.removed([b.id], sure)).then(flat); a.hosts.stop();
  ok(sure.join() === L[0].id && said.startsWith("met answered that it doesn't let it in any more. new may still know it from before. If it's listed under “Paired with” in that computer's window, remove it there.") && /off isn't connected/.test(said) && /old needs an update/.test(said), "after a removal: a host that knew who it was doesn't let it in; one with browsers it can't tell apart may, and where to look", said);
  a.hosts.connect({ drop: async (h) => (h.id === L[0].id ? "refused" : "done"), tell: async () => new Map([[L[0].id, "stays"], [L[1].id, "told"], [L[2].id, "told"]]) });
  const keptSaid = await a.on(() => a.hosts.removed([b.id], [L[0].id])), kept = flat(keptSaid);
  ok(kept.includes("met refused, and still lets in a browser you removed. On that computer, list its browsers and remove that one by its code:") && keptSaid.some((x) => x.bad && /browsers remove CODE/.test(x.run)) && !/met (and|doesn't)/.test(kept), "after a removal that a host didn't do: never said to be done, also where the host knew who it was", kept);
  let asked; a.hosts.connect({ drop: async (h, ids, forget, removed) => { asked = [ids, removed]; return { [L[0].id]: "refused", [L[1].id]: "done" }[h.id] ?? "away"; }, tell: async () => new Map() });
  const went = await a.on(() => a.hosts.forgetSaid([L[0].id, L[1].id, L[2].id])); a.hosts.stop();
  ok([["met", "refused"], ["new", "done"], ["old", "away"]].every(([n, how]) => went.some((x) => J(x) === J(forgotSaid(n, how)))) && new Set(["done", "refused", "away"].map((h) => forgotSaid("x", h).text)).size === 3 && went.filter((x) => x.bad && x.run).length === 2, "hosts forgotten with a browser: what each said to it, in words, for the dialog", went);
  ok(asked[0].join() === a.key && asked[1]?.includes(b.key), "…and the removed browser is taken off there too, for good", asked);
}
// ---- a host asked to let browsers in no more: its answer counts
{
  const ID = ["me", "b", "c"].map((x) => `id-${x}`), asked = [];
  const list = { devices: [{ key: "k-me", identity: ID[0], current: true }, { key: "k-b", identity: ID[1] }, { key: "k-tool", kind: "host" }, { key: "k-own", kind: "cli" }], left: [{ key: "k-c", identity: ID[2] }] };
  const at = (answers = {}) => { asked.length = 0; return async (m, p) => (m === "device.list" ? ("list" in answers ? answers.list : { result: list }) : (asked.push(p), answers[p.key] ?? { result: { removed: true } })); };
  ok((await dropAt(at(), ID, true)) === "done" && asked.map((p) => p.key).join() === "k-b,k-c,k-me" && asked.every((p) => p.forget === true), "all the account's browsers, this one last, and nothing else that's paired", asked);
  await dropAt(at(), [ID[0], ID[1]], true, [ID[2]]);
  ok(asked.map((p) => `${p.key}${p.forget ? "?" : ""}`).join() === "k-b?,k-c,k-me?", "a host forgotten: the account's browsers may come back there, a removed one may not", asked);
  ok((await dropAt(at({ "k-b": { error: { message: "only a browser of the same account" } } }), ID, true)) === "refused" && asked.length === 3, "a host that refuses one: said, and the others are taken off all the same", asked);
  ok((await dropAt(at({ "k-me": { closed: { code: 4403 } } }), ID, true)) === "done" && (await dropAt(at({ "k-me": { closed: { code: 1006 } } }), ID, true)) === "away" && (await dropAt(at({ "k-b": { timeout: true } }), ID, true)) === "away", "ended by its own removal: done; a connection lost, or no answer: not known");
  ok((await dropAt(at({ list: { error: { message: "no" } } }), ID, true)) === "away" && asked.length === 0, "a host that doesn't say whom it knows: nothing is claimed");
  const and = (...more) => ({ list: { result: { ...list, devices: [...list.devices, ...more] } } });
  for (const kind of ["browser", "app"]) ok((await dropAt(at(and({ key: "k-old", kind })), ID, true)) === "unsure" && !asked.some((p) => p.key === "k-old"), `a host that has ${kind === "app" ? "an app" : "a browser"} which never said whose it is: not said to be done, and it isn't asked to go`, asked);
  ok((await dropAt(at({ ...and({ key: "k-old", kind: "browser" }), "k-b": { error: { message: "no" } } }), ID, true)) === "refused" && (await dropAt(at({ ...and({ key: "k-old", kind: "browser" }), "k-b": { timeout: true } }), ID, true)) === "away", "…one that refuses, or gives no answer, besides: that's what is said");
  ok((await dropAt(at({ list: { result: { devices: [{ key: "k-me", kind: "browser", current: true }], left: [{ key: "k-gone", kind: "browser" }] } } }), ID, true)) === "done", "…this browser itself, and one that has left, don't count");
  ok(/still accepts a browser that never said whose it is/.test(forgotSaid("Lab", "unsure").text) && /browsers remove CODE/.test(forgotSaid("Lab", "unsure").run), "…in words, with what to type there");
}
// ---- whether there may be hosts that this browser hasn't been told of
{
  const A = account(), a = A.browser("a"), b = A.browser("b", { by: a }), told = (x) => x.on(() => x.hosts.untold);
  await b.sync();
  ok(told(b) === true, "no host here, and a browser that hasn't been opened since they tell each other: said");
  await a.sync(); await b.sync();
  ok(told(b) === false && told(a) === false, "…it was, and has none: known to be none", [told(a), told(b)]);
  const h = machine({ name: "h" }), c = A.browser("c", { by: a }); await b.sync(); ok(told(b) === true, "…a new one of theirs may have some");
  pair(b, h); await b.sync();
  ok(told(b) === false, "a host here: nothing to wait for"); await c.sync();
  A.remove(a); const d = account(), e = d.browser("e"); await e.sync();
  ok(told(e) === false, "the person's only browser: nothing is said");
}
// ---- at random
{
  let seed = Number(process.env.SEED ?? 1);
  const rnd = (k) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % k; };
  let bad = null, rounds = 0;
  for (; rounds < 150 && !bad; rounds++) {
    const s0 = seed; const A = account(), B = [A.browser("0")]; await B[0].sync();
    for (let i = 1; i < 3; i++) { B.push(A.browser(String(i), { by: B[0] })); await B[0].sync(); await B[i].sync(); }
    const alive = new Map(), log = [], hostOf = new Map(), on = new Map(), off = new Map();
    for (let step = 0; step < 30; step++) {
      const i = rnd(3), b = B[i];
      // (a page that closed in the middle: opened again, it looks at the record before the person does anything in it)
      if (b.shut) { b.shut = false; b.open(); await b.sync(); log.push([i, "opened"]); }
      const here = b.on(() => hostRecords()), what = rnd(7);
      if (what === 0 && here.length < 12) { const h = machine(); pair(b, h); alive.set(h.name, h); log.push([i, "pair", h.name]); }
      else if (what === 1 && here.length) { const r = here[rnd(here.length)]; forget(b, r); alive.delete(r.name); log.push([i, "forget", r.name]); }
      else if (what === 2 && here.length) { const o = order(b), x = o[rnd(o.length)], y = o[rnd(o.length)]; if (x !== y) { move(b, x, y); log.push([i, "move", x, y]); } }
      else if (what === 3 && here.length) {
        // (a new one, or one that is there taken out, or one taken out pinned again)
        const h = here[rnd(here.length)], how = rnd(4), is = pins(b).split(",").filter(Boolean), was = [...off.keys()].filter((c) => here.some((r) => r.id === hostOf.get(c)) && !is.includes(c));
        if (how === 0 && is.length) { const c = is[rnd(is.length)]; pin(b, { id: hostOf.get(c) }, c, false); on.delete(c); off.set(c, i); log.push([i, "unpin", c]); }
        else if (how === 1 && was.length) { const c = was[rnd(was.length)]; pin(b, { id: hostOf.get(c) }, c); off.delete(c); log.push([i, "pin again", c]); }
        else { const c = chat(); pin(b, h, c); hostOf.set(c, h.id); on.set(c, i); log.push([i, "pin", c]); }
      }
      else if (what === 4 && rnd(6) === 0) { b.on(() => { for (const k of [HOSTS_KEY, HOSTS_ACCOUNT, HOST_CHAT_PINS, SIDE_ORDER_KEY]) localStorage.removeItem(k); }); /* (what never went up is lost, as at any sign-out) */ const up = new Set(A.list().hosts.map((h) => h.name)); for (const nm of here.map((r) => r.name)) if (!up.has(nm) && !B.some((o) => o !== b && names(o).split(",").includes(nm))) alive.delete(nm); for (const [c, by] of off) if (by === i) off.delete(c); for (const [c] of on) if (!A.list().pins.some((p) => p.chat === c)) on.delete(c); log.push([i, "signs out"]); for (const nm of up) if (![...alive.keys()].includes(nm)) alive.set(nm, null); }
      else {
        const dies = [null, null, null, "took", "wrote", "written", "full", "full"][rnd(8)];
        // (no room in the storage at one of its writes that make it larger: a browser lets any other through; the page
        //  stays open, or not)
        if (dies === "full") { const at = rnd(6), st = b.store, write = st.setItem.bind(st), warn = console.warn; let k = 0, cut = false; st.setItem = (key, v) => { if (k++ >= at && !cut && v.length > (st.getItem(key) ?? "").length) { cut = true; throw new DOMException("full", "QuotaExceededError"); } write(key, v); }; console.warn = () => {}; try { await b.sync(); } finally { console.warn = warn; delete st.setItem; } if (rnd(2)) b.shut = true; log.push([i, "full", at, !!b.shut]); }
        else if (dies) { const warn = console.warn; console.warn = () => {}; b.dies = dies; await b.sync(); b.dies = null; console.warn = warn; b.shut = true; log.push([i, "closed", dies]); }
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
    const now = names(B[0]).split(",").filter(Boolean), lost = [...alive].filter(([nm, h]) => h && !now.includes(nm)).map(([nm]) => nm), back = now.filter((nm) => !alive.has(nm)), pinsNow = pinned(B[0]).split(","), kept = (c) => alive.get([...alive].find(([, h]) => h?.id === hostOf.get(c))?.[0]);
    back.push(...[...off.keys()].filter((c) => pinsNow.includes(c))); lost.push(...[...on.keys()].filter((c) => kept(c) && !pinsNow.includes(c)));
    if (!same || A.writes !== w || lost.length || back.length) bad = { seed: s0, same, more: A.writes - w, lost, back, orders: B.map((b) => order(b).join()), pins: B.map(pins), log: log.map((l) => l.join(" ")) };
  }
  ok(!bad, `at random, ${rounds} times three browsers: they end alike, nothing is lost or comes back, and they come to rest`, bad);
}
// ---- at random, with earlier versions handed out
{
  let seed = Number(process.env.SEED ?? 1) + 50, bad = null, back = 0, asked = 0, rounds = 0;
  const rnd = (k) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % k; };
  for (; rounds < 100 && !bad; rounds++) {
    const A = account(), B = [A.browser("0")], log = [], forgot = new Set(), paired = new Set(), rows = []; await B[0].sync();
    for (let i = 1; i < 3; i++) { B.push(A.browser(String(i), { by: B[0] })); await B[0].sync(); await B[i].sync(); }
    const was = () => { if (rows.at(-1) !== A.row) rows.push(A.row); };
    for (let step = 0; step < 30; step++) {
      const i = rnd(3), b = B[i], here = b.on(() => hostRecords()), what = rnd(8);
      if (what === 0 && here.length < 8) { const h = machine(); pair(b, h); paired.add(h.name); log.push(`${i} pair ${h.name}`); }
      else if (what === 1 && here.length) { const r = here[rnd(here.length)]; forget(b, r); paired.delete(r.name); await b.sync(); was(); if (!A.list().hosts.some((h) => h.id === r.id)) forgot.add(r.name); log.push(`${i} forget ${r.name}`); }
      else if (what === 2 && rows.length > 2) { A.row = rows[Math.max(0, rows.length - 2 - rnd(4))]; back++; log.push(`back to ${A.row.version}: ${A.list().hosts.map((h) => h.name)}`); }
      else { await b.sync(); was(); asked += b.on(() => b.hosts.found().length); log.push(`${i} sync: ${names(b)} ${b.on(() => b.hosts.found().map((h) => `?${h.name}`))}`); }
    }
    for (let k = 0; k < 4; k++) for (const b of B) await b.sync();
    const found = B.map((b) => b.on(() => b.hosts.found().map((h) => h.name).sort().join()));
    const w = A.writes; for (const b of B) await b.sync();
    const again = [...forgot].filter((x) => B.some((b) => names(b).split(",").includes(x))), lost = [...paired].filter((x) => !names(B[0]).split(",").includes(x) && !found[0].split(",").includes(x));
    if (new Set(B.map((b) => names(b) + order(b))).size > 1 || new Set(found).size > 1 || again.length || lost.length || A.writes !== w) bad = { again, lost, found, names: B.map(names), more: A.writes - w, log };
  }
  ok(!bad && back > 50 && asked > 0, `at random, ${rounds} times three browsers, ${back} times an earlier version (${asked} times a question): none forgotten is used again, none in use is lost, and they end alike`, bad);
}
// ---- whom each host lets in, by its own answer
{
  const A = account(), a = A.browser("a"), L = ["on", "off", "mute"].map((name) => machine({ name })); for (const h of L) pair(a, h); await a.sync();
  const b = A.browser("b", { by: a }); await a.on(() => a.hosts.approved(b.id)); a.hosts.stop(); await a.sync();
  const D = (key, more) => ({ key, fingerprint: `code-${key}`, name: `say ${key}`, kind: "browser", current: false, added: 5000, lastUsed: 6000, ...more });
  let devices = [D("ka", { identity: a.key, current: true }), D("kb", { identity: b.key, addedBy: "code-ka" }), D("kc", { addedBy: "code-kb" }), D("kd", { identity: "z".repeat(43), name: "x\u202e\u0000y" }), D("kh", { kind: "host" }), null, { name: "no key" }];
  const ends = [];
  a.hosts.connect({ drop: async () => "done", tell: async () => new Map([[L[0].id, "told"], [L[1].id, "away"], [L[2].id, "away"]]), list: async (id) => { if (id === L[2].id) throw new Error("gone"); return id === L[0].id ? { devices } : null; }, end: async (h, k) => { ends.push([h, k]); if (k === "bad") throw new Error("gone"); return "removed"; } });
  const all = async () => { const l = await a.on(() => a.hosts.paired()); a.hosts.stop(); return L.map((h) => l.find((x) => x.host === h.id)); }, at = await all();
  ok(J(at.map((x) => [x.name, x.on, x.refuses, x.ones.map((d) => [d.key, d.whose, d.current, d.by])])) === J([["on", true, false, [["ka", "yours", true, ""], ["kb", "yours", false, "code-ka"], ["kc", "unnamed", false, "code-kb"], ["kd", "other", false, ""]]], ["off", false, false, []], ["mute", false, false, []]]) && at[0].ones[3].name === "x y" && at[0].ones[1].added === 5000, "whom each host lets in: as it answers, whose each is by the account, and no answer is no list", at);
  A.remove(b); await a.on(() => a.hosts.removed([b.id])); devices = devices.filter((d) => d?.key !== "kb"); const then = await all(), who = a.on(() => a.hosts.codeAt(L[0].id, then[0].ones.find((d) => d.key === "kc").by)); a.hosts.stop();
  ok(then.map((x) => x.refuses).join() === "true,false,false" && who?.id === b.id && who.key === "kb" && a.hosts.codeAt(L[1].id, "code-kb") === null, "…one that was removed is still named as who let another in there; and only a host that answered so refuses it", [then.map((x) => x.refuses), who]);
  ok((await a.hosts.endAt(L[0].id, "kc")) === "removed" && (await a.hosts.endAt(L[0].id, "bad")) === "away" && J(ends[0]) === J([L[0].id, "kc"]), "…and one pairing is ended there by its key: a connection lost is no answer", ends);
}
// ---- the dialog that removes a browser (my-files-keys-ui.ts), over stand-ins for the page and the keys
{
  class El { constructor(tag) { this.tag = tag; this.kids = []; } append(...k) { this.kids.push(...k); } setAttribute() {} }
  const had = Object.getOwnPropertyDescriptor(globalThis, "document");
  globalThis.document = { createElement: (t) => new El(t), addEventListener() {}, head: new El("head"), body: new El("body"), documentElement: new El("html") };
  const { KeysUI } = await import("../my-files-keys-ui.ts"), P = KeysUI.prototype;
  // (a site that can't end the account's other sign-ins, and has no relay: test-my-files-keys-ui.mjs has those)
  const real = globalThis.fetch, keys = { unfinished: false, chunk: async () => ({}), id: async () => "a" }, code = { recoveryUnconfirmed: true, devices: async () => [] };
  globalThis.fetch = async (u) => (String(u).startsWith("/api/relay/") ? new Response("", { status: 404 }) : Response.json({ account_id: "a", sign_out_others: false }));
  const box = (l = []) => ({ over: false, name() {}, say() {}, signedIn: async (_, f) => f(), ask: async (kids, acts) => { l.push(kids); return acts.at(-1).label; } });
  const remove = async (went) => {
    const calls = [], ui = Object.assign(Object.create(P), { keys, drop: async () => {}, lastStep: async () => {}, hosts: { sync: async () => {}, addedBy: () => [{ id: "l", name: "Lab" }], names: () => ["Lab"], knownAt: () => [], paired: async () => [], forget: async (ids) => new Map(ids.map((i) => [i, went])), forgetSaid: async (ids, without) => { calls.push([ids, without]); return [forgotSaid("Lab", went)]; }, removed: async () => [] } });
    return { said: await ui.remove(box(), code, { id: "t", name: "Tablet" }), calls };
  };
  const [no, off, yes] = [await remove("refused"), await remove("away"), await remove("done")];
  const at = (r) => { r.said = r.said.filter((x) => !/end sign-ins/.test(x.text)); return r.said.map((x) => x.text); };
  ok([no, off, yes].every((r) => at(r).length === 2) && no.said[1]?.bad && /it refused to remove/.test(at(no)[1]) && /browsers remove CODE/.test(no.said[1].run) && off.said[1]?.bad && /gave no answer/.test(at(off)[1]) && /answered that it no longer accepts/.test(at(yes)[1]) && !yes.said[1].bad, "a browser removed with a host it added: the dialog says whether that host refused, gave no answer, or did it", [no.said, off.said, yes.said]);
  ok(J(no.calls) === J([[["l"], ["t"]]]), "…and the host is told that this browser goes for good", no.calls);
  const added = async (is) => { const l = [], ui = Object.assign(Object.create(P), { hosts: { names: () => ["Lab"], olderNames: () => [], approved: async () => is } }); await ui.added(box(l), {}, "Tablet", "t"); return l[0].map((e) => e.textContent).join(" "); };
  const [put, not] = [await added(true), await added(false)];
  ok(/and uses your computers, now/.test(put) && !/uses your computers/.test(not) && /can't use your computers yet/.test(not), "a browser added, and the list of hosts not written yet: it isn't said to use them", [put, not]);
  // a removal whose answer was lost: the next look at the browsers shows that it was done
  let look = 0; const asks = [];
  const ui = Object.assign(Object.create(P), { keys, drop: async () => { throw new Error("no answer"); } });
  const ticking = { ...box(asks), closed: false, ask: async (kids, acts) => { kids[1].kids[0].kids[0].checked = true; return acts.at(-1).label; } };
  const r = await ui.others(ticking, { devices: async () => (look++ ? [] : [{ current: false, at: 1, device: { id: "o", name: "There", kind: "browser" } }]) });
  ok(J(r) === J({ asked: true, removed: ["o"], kept: [] }), "a removal whose answer was lost, and done: its hosts are told of it, and that's said", r);
  globalThis.fetch = real;
  if (had) Object.defineProperty(globalThis, "document", had); else delete globalThis.document;
}
// ---- the window about a browser that came in with the recovery code, pressed through: the page's own window and list, before
//      a real host
{
  class El extends EventTarget {
    constructor(tag) { super(); this.tag = tag; this.kids = []; this.attrs = {}; this.open = false; this.style = {}; this.dataset = {}; this.textContent = ""; }
    append(...k) { this.kids.push(...k); } replaceChildren(...k) { this.kids = k; } setAttribute(k, v) { this.attrs[k] = v; } remove() { const l = document.body.kids; if (l.includes(this)) l.splice(l.indexOf(this), 1); }
    showModal() { this.open = true; } close() { if (this.open) { this.open = false; this.dispatchEvent(new Event("close")); } } focus() { document.activeElement = this; }
    get all() { return this.kids.flatMap((k) => (k instanceof El ? [k, ...k.all] : [])); } get text() { return [this.textContent, ...this.kids.map((k) => (k instanceof El ? k.text : String(k)))].filter(Boolean).join(" "); }
  }
  const had = Object.getOwnPropertyDescriptor(globalThis, "document"), html = globalThis.HTMLElement, net = globalThis.fetch;
  // (a site that can't end the account's other sign-ins, as above)
  globalThis.fetch = (u, o) => (u === "/api/share/me" ? Promise.resolve(Response.json({ account_id: "a", sign_out_others: false })) : String(u).startsWith("/api/relay/") ? Promise.resolve(new Response("", { status: 404 })) : net(u, o));
  globalThis.HTMLElement = El;
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible", createElement: (t) => new El(t), createTextNode: (t) => String(t), getElementById: () => null, head: new El("head"), body: new El("body") });
  const { KeysUI } = await import("../my-files-keys-ui.ts");
  const home = mkdtempSync(join(tmpdir(), "sb-account-hosts-")), lab = machine({ name: "lab" });
  lab.sessions = new Sessions({ path: join(home, "lab.json"), now: () => clock, host: { id: lab.id, key: lab.key } });
  const chs = new Map(), enter = async (B, o = {}) => { const ch = chs.get(B) ?? chs.set(B, randomBytes(32)).get(B); return lab.sessions.hello(b64u(ch), { kind: "browser", name: B.dev.name, identity: o.identity ?? (await B.on(() => B.hosts.identity(lab, ch))), ...(o.code ? { code: lab.sessions.newCode().code } : {}) }); };
  const met = async (B, o) => { const r = await enter(B, o); B.on(() => { B.hosts.accepted(lab.id, r.ok); if (r.ok) B.hosts.heard(lab.id, lab.sessions.list().devices.flatMap((d) => d.identity ?? [])); }); await B.sync(); return r; };
  const A = account(), a = A.browser("a"); await a.sync(); pair(a, lab); await a.sync(); await met(a, { code: true });
  const x = A.browser("x", { code: true }); await x.on(() => x.hosts.recovered()); x.hosts.stop();
  const theirs = machine({ name: "theirs" }); pair(x, theirs); await x.sync(); await met(a);
  const pause = () => new Promise((r) => setTimeout(r, 5)), shown = () => document.body.kids.find((k) => k.tag === "dialog" && k.open), buttons = () => shown()?.all.filter((k) => k.tag === "button") ?? [];
  globalThis.localStorage = a.store; globalThis.sessionStorage = a.session;
  const mf = { view: { state: "ready", need: null, vid: "v", pending: 0 }, onChange() {}, recheck: async () => {} };
  const open = () => new KeysUI(mf, Object.assign(a.keys, { undecided: async () => null, unfinished: null, copies: [], need: async () => {}, codeSaved: async () => {} }), "", () => false, a.hosts);
  Object.assign(a.device, { waitingEnrollments: async () => [], recoveryCode: () => ({ status: async () => null }), resumeEnrollments: async () => {}, heldEnrollments: async () => [], recoverySaved: true, alone: false });
  const ui = open(); void ui.look(); for (let i = 0; i < 40 && !shown(); i++) await pause();
  const said = shown()?.text ?? "", first = buttons().map((b) => [b.textContent, b.className]), on = document.activeElement?.tag;
  // (each window's highlighted button, or where none is, the one that doesn't remove it)
  const pressed = [], signs = [], approved = a.hosts.approved; a.hosts.approved = (id) => { signs.push(id); return approved.call(a.hosts, id); };
  for (let i = 0; i < 6 && shown(); i++) { const l = buttons(), b = l.find((k) => k.className === "primary") ?? l.find((k) => !/^(Only remove|Lock)/.test(k.textContent)); if (!b) break; pressed.push(b.textContent); b.onclick(); await pause(); }
  for (let i = 0; i < 40 && shown(); i++) await pause();
  a.hosts.approved = approved; a.hosts.stop(); await met(a); await x.sync();
  ok(/“x” came in with the recovery code/.test(said) && said.includes("lab") && said.includes("theirs"), "a browser in by the recovery code: the window says so, with the hosts it can't use and the one it added", said);
  ok(J(first.map(([l]) => l)) === J(["Leave it so", "Only remove it", "Lock it out"]) && first.every(([, c]) => !c) && on === "h3", "…no button of it is highlighted, and none has the keyboard", [first, on]);
  const tried = await enter(x);
  ok(pressed.length > 0 && !tried.ok && !A.list().vouchers.some((v) => v.to === x.id) && !a.on(() => accountSigners()).includes(x.signs) && names(a) === "lab", "…pressed through: the host doesn't let it in, nothing is signed for it, and its host isn't kept here", [pressed, tried, A.list().vouchers, names(a)]);
  ok(pressed.at(-1) === "Leave it so" && signs.length === 0, "…\"Leave it so\" asks for no signing at all", [pressed, signs]);
  ui.stop?.();
  // (the person's word is kept: the page opened again)
  globalThis.localStorage = a.store; const again = open(); void again.look(); for (let i = 0; i < 10; i++) await pause();
  ok(!shown() && again.notice() === null, "…and it isn't asked again, in this page or the next", shown()?.text ?? again.notice());
  const more = machine({ name: "more" }); pair(x, more); await x.sync(); await a.sync(); globalThis.localStorage = a.store; void again.look(); for (let i = 0; i < 40 && !shown(); i++) await pause();
  ok(/more/.test(shown()?.text ?? ""), "…till it adds another host", shown()?.text);
  shown()?.close(); await pause(); again.stop?.();
  // let in by the host's own link
  const linked = await met(x, { code: true }); lab.sessions.answerHere?.(b64u(chs.get(x)));
  ok(linked.ok && (await met(a)).ok && !a.on(() => a.hosts.asks()).some((q) => q.hosts.length), "paired by the host's link: it's in, and isn't said to be out", a.on(() => a.hosts.asks()));
  // ---- locked out from that window, by way of one that it let in: both go, their hosts too, and the account's hosts are told
  {
    const y = A.browser("y", { by: x }), z = A.browser("z", { by: a }), out = [], laptop = machine({ name: "laptop" });
    // (one of the person's own, removed for another reason: the host it added is theirs)
    await a.sync(); await a.on(() => a.hosts.approved(z.id)); a.hosts.stop(); await z.sync(); pair(z, laptop); await z.sync(); await a.sync(); A.remove(z); globalThis.localStorage = a.store; globalThis.sessionStorage = a.session; await a.sync();
    // (the connection gone before anything; then the last answer lost; then done)
    let time = 0;
    a.device.lockedOut = async () => null;
    a.device.lockOut = async (what, remove) => { if (!time++) throw new Error("no connection"); out.push(what.name); for (const d of a.device.letInBy(what.id)) await remove(d.id); if (time === 2) throw new Error("no answer"); return { code: "the new code", removed: [z.id], confirm: async () => {} }; };
    const chunk = a.keys.chunk; a.keys.chunk = async () => ({ ...(await chunk()), removeBrowser: async (_, id) => { out.push(id === x.id ? "x" : "y"); A.remove(id === x.id ? x : y); } });
    const w = Object.assign(open(), { seal: async () => {}, showCode: async (_, code) => { out.push(code); return false; } }), tells = [], removed = a.hosts.removed; a.hosts.removed = (ids, sure) => { tells.push([ids.length, sure]); return removed.call(a.hosts, ids, sure); };
    const list = a.device.devices; let first = null; a.device.devices = async () => { first ||= shown()?.text ?? ""; return list.call(a.device); };
    void w.cameIn({ id: y.id, name: "y", at: null, by: "x", hosts: [], added: ["more"], ids: [] });
    const until = async (t) => { for (let i = 0; i < 400 && !t.test(shown()?.text ?? ""); i++) await pause(); return shown()?.text ?? ""; }, press = (t) => buttons().find((k) => k.textContent === t)?.onclick();
    const asked = await until(/recovery code\. Lock it out/); press("Lock it out");
    a.device.devices = list; ok(/One moment/.test(first), "…while the person's browsers are read, the window says to wait", first);
    const which = await until(/added these computers/), before = out.length; press("Go on");
    const none = await until(/Try again|Finish/); press("Try again"); press("Finish");
    const lost = await until(/wasn't shown to you yet/); press("Finish");
    const left = await until(/Browsers at your computers/); press("Done");
    const end = await until(/can't open your files any more/);
    ok(/“x” and “y” are removed, and you get a new recovery code/.test(asked) && J(out) === J(["x", "x", "y", "x", "the new code"]), "a browser let in by one that came in with the code: Lock it out names both, and removes both by the page's own way", [asked, out]);
    ok(/theirs/.test(which) && /more/.test(which) && /Forgot theirs/.test(end) && /Forgot more/.test(end) && /lab/.test(end) && J(tells) === J([[3, [lab.id]]]) && names(a) === "lab,laptop", "…the hosts that they added are forgotten, and the account's own are told, and that's said", [which, end, tells, names(a)]);
    ok(/laptop Off, or not connected/.test(left) && /lab Off, or not connected/.test(left) && !/Removed there|theirs/.test(left), "…each of the account's own hosts is named first, and none that isn't connected here is said to have let go of them", left);
    ok(before === 0 && /theirs/.test(which) && !/laptop/.test(which), "…asked about before anything is removed, and not those of a browser removed for another reason", [before, which]);
    ok(/“x” isn't locked out/.test(none) && /Nothing was changed: “x” can still open your files, and the old recovery code still works/.test(none) && !/wasn't shown/.test(none), "…stopped before anything was begun: it says that nothing was changed", none);
    ok(/Not finished yet/.test(lost) && !/Nothing was changed/.test(lost), "…done, and the answer lost: it isn't said that nothing was changed", lost);
    press("Done"); a.hosts.removed = removed; a.keys.chunk = chunk;
    // ---- in with the recovery code: which others stay. No answer is highlighted
    for (let i = 0; i < 40 && shown(); i++) await pause();
    const others = [["q1", "One"], ["q2", "Two"]].map(([id, name]) => ({ current: false, at: 1, device: { id, name, kind: "browser" } })), lit = () => buttons().filter((k) => k.className === "primary").map((k) => k.textContent).join(), went = [];
    w.drop = async (_, id) => { went.push(id); others.splice(others.findIndex((o) => o.device.id === id), 1); };
    let did = null; const ask = () => { did = null; void w.flow("Your other browsers", async (b) => { did = await w.others(b, { devices: async () => [...others] }); }); return until(/no longer have/); };
    await ask(); const ticks = () => shown().all.filter((k) => k.type === "checkbox"), plain = [ticks().map((t) => t.checked), lit()];
    press("I still have all of these"); for (let i = 0; i < 40 && !did; i++) await pause();
    ok(J(plain) === J([[false, false], ""]) && J(did?.kept) === J(["One", "Two"]) && did?.asked === false && went.length === 0 && others.length === 2, "in with the recovery code: no other browser is ticked, no answer is highlighted, and those that stay are named after", [plain, did, went]);
    for (let i = 0; i < 40 && shown(); i++) await pause();
    // (a saved copy that waits is named after it, with no browser removed and no host in the list too)
    w.keys.copies = [{ vid: "v", why: "unseen" }]; const names0 = a.hosts.names; a.hosts.names = () => []; const real = globalThis.fetch; globalThis.fetch = async (u, o) => u === "/api/share/me" ? real(u, o) : new Response(JSON.stringify({ hosts: [{ host: lab.id, volume: "v" }] }));
    let gone = false; void w.flow("Your other browsers", async (b) => { await w.hostsNow(b, [], []); gone = true; }); const waits = await until(/saved copy/); press("Go on"); for (let i = 0; i < 40 && !gone; i++) await pause();
    globalThis.fetch = real; a.hosts.names = names0; w.keys.copies = undefined; for (let i = 0; i < 40 && shown(); i++) await pause();
    ok(/Your saved copy of lab can't be opened in a new browser yet/.test(waits) && gone, "…a saved copy of a host's folder that waits is named then", waits);
    await ask(); press("Remove the ticked ones"); const none2 = await until(/Tick the ones to remove first/), t = ticks()[1]; t.checked = true; press("Remove the ticked ones");
    for (let i = 0; i < 40 && !did; i++) await pause();
    ok(/Tick the ones/.test(none2) && J(went) === J(["q2"]), "…none ticked: nothing goes; one ticked: that one goes", [none2, went]);
    w.stop?.();
  }
  if (had) Object.defineProperty(globalThis, "document", had); else delete globalThis.document;
  globalThis.HTMLElement = html; globalThis.fetch = net; rmSync(home, { recursive: true });
}
console.log(failures ? `account-hosts: ${failures} of ${count} FAILED` : `account-hosts: all ${count} passed`);
process.exit(failures ? 1 : 0);
