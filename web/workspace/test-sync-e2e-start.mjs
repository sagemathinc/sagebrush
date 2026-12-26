// ci: web-sync.1 order=63 runner=bun
// Whether a page's sync starts end to end (web/workspace/sync-e2e.ts; plan notes m1-page-keys-plan M1d), with a fake
// server, a fake E2E chunk and this browser's marks in memory: with the account marked as syncing sealed here, the
// server saying there's no chain (404, empty) is no sync, never plain (the downgrade check); with no mark, the E2E routes off or
// an empty chain is plain sync, and the chunk is never fetched; a
// chain with this browser's device is sealed sync with its keys and the whole sealing kit; a chain with no device here,
// or one this device refused, is no sync, with the reason, never plain; and an answer that can't be read is no sync
// for now, tried again; so is one after a recovery, until the person said which other browsers stay.
//   bun web/workspace/test-sync-e2e-start.mjs
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
const S = await import(join(here, "sync-e2e.ts"));
const { e2eAccountOf } = await import(join(here, "e2e-here.ts"));
// (the signed-in account's hash, and the E2E account id the server names for it)
const H = "ab".repeat(32), ACC = e2eAccountOf(H);
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : "")); if (!c) failures++; };

/** A server answering the chain read as given (status, body, or a thrown error). */
const server = (status, body) => {
  const s = { asked: [] };
  s.get = async (path) => {
    s.asked.push(path);
    if (status === "throw") throw new Error("offline");
    return { status, json: async () => (body === "bad" ? Promise.reject(new Error("not json")) : body) };
  };
  return s;
};
/** A chunk whose DeviceKeys.load gives `keys` (or throws `code`); `fail` makes the chunk itself not load. */
const chunk = ({ keys = null, code = null, fail = false } = {}) => {
  const c = { loads: 0 };
  c.load = async () => {
    c.loads++;
    if (fail) throw new Error("chunk");
    const kit = { sealOps() {}, sopsItem() {}, envHashOf() {}, verifyRow() {}, PULL_START: 1, SealedHalt: class {}, sealFile() {}, openFile() {}, sealedSize() {} };
    return { ...kit, DeviceKeys: { load: async () => { if (code) throw Object.assign(new Error(code), { code }); return keys; } } };
  };
  return c;
};
/** This browser's E2E state (a device or a pin), in memory: the account hashes it holds; `fail` makes reading it throw. */
const hereOf = (have = [], fail = false) => ({ sealed: async (h) => { if (fail) throw new Error("idb"); return have.includes(h); } });
/** Which other browsers stay, still to be said or not, in memory: the E2E accounts it is still to be said for. */
const unsaid = { accounts: new Set(), told: null, fail: false };
const others = { unsaid: async (a) => { if (unsaid.fail) throw new Error("idb"); return unsaid.accounts.has(a); }, on: (a, f) => { unsaid.told = { a, f }; return () => { unsaid.told = null; }; } };
const run = (srv, ch, here = hereOf(), contentSealed = true) => S.e2eStart({ hash: H, get: srv.get, chunk: ch.load, here, others, contentSealed });
const entries = { account: ACC, entries: ["genesis"] };

// ---- no sync without keys: the routes off (not available on this site), or no chain yet (to be set up); the chunk never fetched
for (const [what, srv, want] of [["the E2E routes off (404)", server(404, {}), { kind: "blocked", reason: S.NOT_HERE, retry: false }], ["an empty chain", server(200, { account: ACC, entries: [] }), { kind: "setup" }]]) {
  const ch = chunk({ keys: {} });
  const r = await run(srv, ch);
  ok(JSON.stringify(r) === JSON.stringify(want) && ch.loads === 0 && srv.asked[0] === "/api/sync/v1/e2e/chain?from=0", `${what}: ${want.kind === "setup" ? "sync to be set up" : "no sync, not available on this site"}, and the E2E chunk isn't fetched`, { r, loads: ch.loads });
}

// ---- E2E state for the account in this browser (genesis or a load wrote a device or a pin): the server saying there's no chain is a downgrade, never a setup, and the chunk isn't needed
for (const [what, srv, reason] of [["the E2E routes off (404)", server(404, {}), S.DOWNGRADED], ["an empty chain", server(200, { account: ACC, entries: [] }), S.DOWNGRADED]]) {
  const ch = chunk({ keys: {} });
  const r = await run(srv, ch, hereOf([H]));
  ok(r.kind === "blocked" && r.reason === reason && r.retry === false && ch.loads === 0, `this browser's device or pin for the account, and ${what}: no sync, with the reason, never set up again`, r);
}
{
  const other = await run(server(200, { account: ACC, entries: [] }), chunk(), hereOf(["another account"]));
  ok(other.kind === "setup", "another account's E2E state doesn't block this one: to be set up", other);
  const keys = { account: "a", device: { id: "d" }, recoveryUnconfirmed: false };
  const r = await run(server(200, entries), chunk({ keys }), hereOf([H]));
  ok(r.kind === "sealed" && r.e2e.keys === keys, "E2E state here, and a chain with this browser's device: sealed sync, as without the mark", r);
  for (const [what, srv] of [["a 5xx", server(503, {})], ["the chain read throws", server("throw")]]) {
    const u = await run(srv, chunk(), hereOf([H]));
    ok(u.kind === "blocked" && u.reason === S.UNREADABLE && u.retry === true, `E2E state here, and ${what}: no sync for now, tried again`, u);
  }
  const none = await run(server(200, entries), chunk({ keys: null }), hereOf([H]));
  ok(none.kind === "blocked" && none.reason === S.NO_DEVICE, "E2E state here (a pin, the device gone), and a chain: no sync, set it up again", none);
}

// ---- in with the recovery code: held until the person said which of the account's other browsers stay (e2e/others-stay.ts)
{
  const keys = { account: "a", device: { id: "d" }, recoveryUnconfirmed: true };
  // (the mark is set before the keys are there, and here only as they are read)
  const c = chunk({ keys }), load = c.load;
  c.load = async () => { const m = await load(); return { ...m, DeviceKeys: { load: async () => { unsaid.accounts.add(ACC); return m.DeviceKeys.load(); } } }; };
  const held = await run(server(200, entries), c, hereOf([H]));
  ok(held.kind === "blocked" && held.reason === S.OTHERS_UNSAID && held.retry === true, "which other browsers stay isn't said yet: no sync for now, tried again", held);
  // (what the try again waits for besides its time: told of it, or said between the look and the listening)
  let calls = 0;
  const settle = () => new Promise((r) => setTimeout(r, 5));
  const stop = held.until(() => calls++);
  await settle();
  unsaid.told.f(true);
  const before = [calls, unsaid.told.a === ACC];
  unsaid.told.f(false);
  const after = calls;
  stop();
  unsaid.accounts.delete(ACC);
  held.until(() => calls++)();
  await settle();
  ok(before[0] === 0 && before[1] && after === 1 && calls === 2 && unsaid.told === null, "it calls back once it's said, also when that was before it listened", { before, after, calls });
  unsaid.fail = true;
  const lost = await run(server(200, entries), chunk({ keys }), hereOf([H]));
  unsaid.fail = false;
  ok(lost.kind === "blocked" && lost.reason === S.UNREADABLE && lost.retry === true, "whether it's said can't be read: no sync for now, tried again", lost);
  unsaid.accounts.add("another account");
  const said = await run(server(200, entries), chunk({ keys }), hereOf([H]));
  ok(said.kind === "sealed" && said.e2e.keys === keys, "it is said: sealed sync; another account's open question doesn't hold this one", said);
}

// ---- the account binding: the chain answer's E2E account must be the one this page derives for the signed-in account
{
  let asked = null;
  const ch = chunk({ keys: { account: ACC, device: { id: "d" }, recoveryUnconfirmed: false } });
  const load = ch.load;
  ch.load = async () => { const m = await load(); return { ...m, DeviceKeys: { load: async (expect) => { asked = expect; return m.DeviceKeys.load(); } } }; };
  const other = e2eAccountOf("cd".repeat(32));
  for (const [what, body] of [["a chain", { account: other, entries: ["genesis"] }], ["an empty chain", { account: other, entries: [] }]]) {
    const c2 = chunk({ keys: {} });
    const r = await run(server(200, body), c2);
    ok(r.kind === "blocked" && r.reason === S.WRONG_ACCOUNT && r.retry === false && c2.loads === 0, `${what} naming another E2E account: no sync, final, the chunk not fetched`, r);
  }
  const none = await run(server(200, { entries: ["genesis"] }), chunk());
  ok(none.kind === "blocked" && none.reason === S.UNREADABLE, "a chain answer naming no account: unreadable, tried again", none);
  const r = await run(server(200, entries), ch);
  ok(r.kind === "sealed" && asked === ACC, "the device is loaded with the page's own E2E account id, for the chunk to refuse an answer naming another", { r: r.kind, asked });
  const wa = await run(server(200, entries), chunk({ code: "wrong_account" }));
  ok(wa.kind === "blocked" && wa.reason === S.WRONG_ACCOUNT && wa.retry === false, "the chunk's refusal (wrong_account): no sync, final", wa);
}

// ---- this browser's E2E state unreadable: no sync for now, tried again (never plain on a 404 it can't check)
{
  const ch = chunk();
  const unread = await run(server(404, {}), ch, hereOf([], true));
  ok(unread.kind === "blocked" && unread.reason === S.UNREADABLE && unread.retry === true && ch.loads === 0, "this browser's E2E state unreadable, and a 404: no sync for now, tried again (never plain)", unread);
}

// ---- file contents sealed (CONTENT_SEALED, as shipped since the turn-on): a chain and this browser's device is sealed
// sync, with the kit that seals files too; and, were contents not sealed (the switch as it was), no sync, with the
// reason, never a client that would send file contents as they are; the device loaded either way, so its fork marks apply
{
  ok(S.CONTENT_SEALED === true, "as shipped, the sync client seals file contents (CONTENT_SEALED true)");
  const shipped = await S.e2eStart({ hash: H, others, get: server(200, entries).get, chunk: chunk({ keys: { account: "a", device: { id: "d" }, recoveryUnconfirmed: false } }).load, here: hereOf([H]) });
  ok(shipped.kind === "sealed" && ["sealFile", "openFile", "sealedSize"].every((k) => shipped.e2e.kit[k] !== undefined), "as shipped, a chain and this browser's device: sealed sync, its kit sealing files too (sealFile, openFile, sealedSize)", shipped.kind === "sealed" ? Object.keys(shipped.e2e.kit) : shipped);
  let loaded = 0;
  const ch = chunk({ keys: { account: "a", device: { id: "d" }, recoveryUnconfirmed: false } });
  const load = ch.load;
  ch.load = async () => { const m = await load(); return { ...m, DeviceKeys: { load: async () => { loaded++; return m.DeviceKeys.load(); } } }; };
  const r = await S.e2eStart({ hash: H, others, get: server(200, entries).get, chunk: ch.load, here: hereOf([H]), contentSealed: false });
  ok(r.kind === "blocked" && r.reason === S.CONTENTS_PENDING && r.retry === false && loaded === 1, "contents not sealed: a chain and this browser's device is no sync (the reason: encrypted file contents not yet), the device loaded and verified", { r, loaded });
  const forked = await S.e2eStart({ hash: H, others, get: server(200, entries).get, chunk: chunk({ code: "chain_fork" }).load, here: hereOf([H]), contentSealed: false });
  ok(forked.kind === "blocked" && forked.reason === S.FORKED, "contents not sealed: a refused chain still says so (forked), not only that contents aren't sealed", forked);
}

// ---- the account's E2E id, as the page derives it, is the server's (web/sync/e2e-chain.ts)
{
  const { e2eAccount } = await import(join(here, "..", "sync", "e2e-chain.ts"));
  const { e2eAccountOf } = await import(join(here, "e2e-here.ts"));
  const hashes = ["0".repeat(64), "f".repeat(64), ...Array.from({ length: 200 }, () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join(""))];
  const bad = hashes.filter((h) => e2eAccountOf(h) !== e2eAccount(h));
  ok(bad.length === 0, "the page's E2E account id for an account hash is the server's, for 202 hashes", bad.slice(0, 3));
}

// ---- sealed: a chain and this browser's device
{
  const keys = { account: "a", device: { id: "d" }, recoveryUnconfirmed: false };
  const r = await run(server(200, entries), chunk({ keys }));
  const kit = r.e2e?.kit ?? {};
  ok(r.kind === "sealed" && r.e2e.keys === keys && ["sealOps", "sopsItem", "envHashOf", "verifyRow", "PULL_START", "SealedHalt", "sealFile", "openFile", "sealedSize"].every((k) => kit[k] !== undefined) && r.recoveryUnconfirmed === false,
    "a chain and this browser's device: sealed sync, with the device's keys and the whole sealing kit", Object.keys(kit));
  let resumed = 0;
  const e = await run(server(200, entries), chunk({ keys: { ...keys, resumeEnrollments: async () => { resumed++; throw new Error("offline"); } } }));
  await new Promise((r) => setTimeout(r, 0));
  ok(e.kind === "sealed" && resumed === 1, "sealed: this device's approvals that reached their append are finished in the background, once (and their failure doesn't stop sync)", { kind: e.kind, resumed });
  const u = await run(server(200, entries), chunk({ keys: { ...keys, recoveryUnconfirmed: true } }));
  ok(u.kind === "sealed" && u.recoveryUnconfirmed === true, "a device whose recovery code may never have been shown says so to the page");
}

// ---- blocked, final: never plain sync into a sealed account
{
  const none = await run(server(200, entries), chunk({ keys: null }));
  ok(none.kind === "blocked" && none.reason === S.NO_DEVICE && none.retry === false, "a chain and no device here: no sync, with the reason to set this browser up (never plain)", none);
  for (const code of ["forked", "chain_fork", "chain_reset", "chain_unanchored"]) {
    const r = await run(server(200, entries), chunk({ code }));
    ok(r.kind === "blocked" && r.reason === S.FORKED && r.retry === false, `this device's chain refused (${code}): no sync, with the reason to reset`, r);
  }
  const old = await run(server(200, entries), chunk({ code: "unsupported_op" }));
  ok(old.kind === "blocked" && old.reason === S.UPDATE_NEEDED && old.retry === false, "a chain a newer client wrote to: no sync, with the reason to update (never the one that offers a reset)", old);
  const nd = await run(server(200, entries), chunk({ code: "no_device" }));
  ok(nd.kind === "blocked" && nd.reason === S.NO_DEVICE && nd.retry === false, "this device no longer in the chain: no sync, set it up again", nd);
}

// ---- blocked for now, tried again: this browser's setup from another device is finishing
{
  const r = await run(server(200, entries), chunk({ code: "enroll_pending" }));
  ok(r.kind === "blocked" && r.reason === S.SETUP_PENDING && r.retry === true, "a setup from another device past its last step: no sync yet, the reason, tried again (each load reconciles it)", r);
}

// ---- blocked for now, tried again: the answer couldn't be read
for (const [what, srv, ch] of [
  ["the chain read throws (offline)", server("throw"), chunk()],
  ["a 5xx", server(503, {}), chunk()],
  ["a 401", server(401, {}), chunk()],
  ["an answer that isn't JSON", server(200, "bad"), chunk()],
  ["an answer with no entries list", server(200, { account: ACC, entries: "x" }), chunk()],
  ["the chunk doesn't load", server(200, entries), chunk({ fail: true })],
  ["the device's load fails another way", server(200, entries), chunk({ code: "server" })],
]) {
  const r = await run(srv, ch);
  ok(r.kind === "blocked" && r.reason === S.UNREADABLE && r.retry === true, `${what}: no sync for now, tried again (never plain)`, r);
}

console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
