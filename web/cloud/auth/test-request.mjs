// ci: checks.3 order=137 runner=bun
// Tests for the one request path of sensitive actions (web/auth-client/request.ts), against the real gate (sensitive.ts), its
// window and channel fakes: what is sent, when the dialog opens, and that nothing is repeated but for the same account, confirmed, once.
import { ACCOUNT_HEADER, CHANNEL, covers, newId, requester } from "../../auth-client/request.ts";
import { fleetSessionNow } from "../../auth-client/dialog.ts";
import { freshCovers, requireFresh } from "./sensitive.ts";

let n = 0, bad = 0;
const ok = (c, what, got) => { n++; if (!c) { bad++; console.log("FAIL", what, got === undefined ? "" : JSON.stringify(got)); } };
const tick = async (k = 20) => { for (let i = 0; i < k; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
const json = (status, b) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const MIN = 60_000;

// a server that judges with the real gate (sensitive.ts), whose session (account, sign-in, grant) and clock the test
// changes, and a page around the requester
function world() {
  const w = { now: 1_800_000_000_000, session: { accounts: ["A", "hash-of-A"], reauthMs: null, freshUntil: null }, sent: [], ran: [], dialogs: [], hear: new Set(), asked: 0, builds: 0, holdSession: null, ids: 0 };
  w.fetch = async (url, init) => {
    w.sent.push({ url, named: init.headers.get(ACCOUNT_HEADER), body: init.body, credentials: init.credentials });
    const no = requireFresh({ method: init.method, headers: init.headers }, url, w.session, w.now);
    if (no) return no;
    w.ran.push({ account: w.session.accounts[0], url, body: init.body });
    return json(200, { ok: true });
  };
  // (as GET /api/share/session answers it)
  w.said = () => ({ accounts: w.session.accounts, confirmedAgoMs: w.session.reauthMs === null ? null : w.now - w.session.reauthMs, freshLeftMs: freshCovers(w.session, w.now) ? w.session.freshUntil - w.now : 0 });
  w.req = requester({
    fetch: w.fetch,
    session: async () => { w.asked++; const s = w.said(); if (w.holdSession) await w.holdSession; return s; },
    open: (q) => { const x = { ...q, open: true, close() { x.open = false; } }; w.dialogs.push(x); return x; },
    listen: (on) => { w.hear.add(on); return () => w.hear.delete(on); },
    newId: () => `id${++w.ids}`,
  });
  w.say = (m) => { for (const on of [...w.hear]) on(m); };
  w.go = (account = "A", tag = "x", url = "/api/sync/v1/delete") => w.req(account, () => ({ url, init: { method: "POST", body: `${tag}${++w.builds}` } }));
  /** the person signs in as `account`, `ago` ms before now, for a sign-in that counts for `grant` ms */
  w.confirm = (account = "A", ago = 5, grant = 15 * MIN) => { w.session = { accounts: [account, "hash-of-" + account], reauthMs: w.now - ago, freshUntil: w.now - ago + grant }; };
  w.hint = (id) => w.say({ type: CHANNEL, id, ok: true });
  return w;
}
const settled = (p) => Promise.race([p.then((r) => (r.kind === "answer" ? r.response.status : r.kind)), tick().then(() => "waiting")]);

{ // a longer choice: what the person chose decides, not the refusal's default 15 minutes
  const w = world();
  const p = w.go(); await tick();
  w.confirm("A", 20 * MIN, 24 * 60 * MIN); w.dialogs[0].recheck();
  ok((await settled(p)) === 200 && w.ran.length === 1 && w.sent.length === 2, "24 hours chosen, back 20 minutes later with no message: done once", [await settled(p), w.sent.length]);
}
{ // two actions with different limits at one dialog: each is repeated only when its own limit is met
  const w = world();
  const del = w.go("A", "d"), adm = w.go("A", "a", "/api/admin/grants"); await tick();
  ok(w.dialogs.length === 1, "two limits: one dialog");
  w.confirm("A", 6 * MIN); w.dialogs[0].recheck();
  const first = [await settled(del), await settled(adm)];
  ok(JSON.stringify(first) === '[200,"waiting"]' && w.dialogs[0].open && w.sent.length === 3, "signed in 6 minutes ago: the deletion runs; the admin's action, which needs 5, still waits and isn't sent", [first, w.sent.length]);
  w.confirm(); w.hint("id1");
  ok((await settled(adm)) === 200 && !w.dialogs[0].open && w.ran.length === 2 && w.sent.length === 4, "signed in again: the admin's action runs once, the dialog closed, the deletion not repeated", w.sent.length);
}
{ // the same, closed instead: only the one still waiting is cancelled
  const w = world();
  const del = w.go("A", "d"), adm = w.go("A", "a", "/api/admin/grants"); await tick();
  w.confirm("A", 6 * MIN); w.dialogs[0].recheck(); await tick();
  w.dialogs[0].closed();
  ok((await settled(del)) === 200 && (await settled(adm)) === "cancelled" && w.sent.length === 3, "closed with one still waiting: that one is cancelled, never sent");
}
{ // fresh already: one request, no dialog
  const w = world(); w.confirm();
  const r = await w.go();
  ok(r.kind === "answer" && r.response.status === 200 && w.sent.length === 1 && w.dialogs.length === 0, "a fresh session: sent once, no dialog");
  ok(w.sent[0].named === "A" && w.sent[0].credentials === "same-origin", "the account the page showed is named", w.sent[0]);
}
{ // stale: dialog, confirmed, the request built anew and sent once more
  const w = world();
  const p = w.go(); await tick();
  ok(w.dialogs.length === 1 && w.ran.length === 0, "a stale session: a dialog, nothing done");
  ok(w.dialogs[0].refusal.action === "sync.delete" && w.dialogs[0].refusal.max_age_ms === 900_000 && w.dialogs[0].refusal.own_limit === false, "the dialog is told the action and its window");
  w.confirm(); w.hint("id1");
  const r = await p;
  ok(r.kind === "answer" && r.response.status === 200 && w.ran.length === 1 && w.sent.length === 2, "confirmed: done once", w.sent.length);
  ok(w.ran[0].body === "x2" && w.sent.every((s) => s.named === "A"), "the repeat is built anew and still names the account", w.sent);
  ok(!w.dialogs[0].open && w.hear.size === 0, "the dialog is closed and the channel left");
  w.hint("id1"); w.dialogs[0].recheck(); w.dialogs[0].closed(); await tick();
  ok(w.sent.length === 2, "a later hint, recheck or close repeats nothing");
}
{ // confirmed as somebody else: nothing repeated, and nothing done to them
  const w = world();
  const p = w.go(); await tick();
  w.confirm("B"); w.hint("id1");
  const r = await p;
  ok(r.kind === "other-account" && w.sent.length === 1 && w.ran.length === 0, "another account: not repeated", r.kind);
}
{ // the account changes between the page's question and the repeat: the server's own check
  const w = world();
  const p = w.go(); await tick();
  w.confirm();
  let let_; w.holdSession = new Promise((r) => (let_ = r));
  w.hint("id1"); await tick();
  w.confirm("B"); let_();
  const r = await p;
  ok(r.kind === "answer" && r.response.status === 409 && w.ran.length === 0, "the account changed at the last moment: 409, nothing done", r.response?.status);
}
{ // messages that must do nothing
  const w = world();
  const p = w.go(); await tick();
  for (const m of [null, "x", 1, {}, { type: CHANNEL }, { type: CHANNEL, id: "id2", ok: true }, { type: CHANNEL, id: "id1", ok: false }, { type: CHANNEL, id: "id1", ok: "true" }, { type: "other", id: "id1", ok: true }]) w.say(m);
  await tick();
  ok(w.asked === 0 && w.dialogs[0].open, "a message of another kind or dialog: not even a question", w.asked);
  w.say({ type: CHANNEL, id: "id1", ok: true, account: "A", fresh: true }); await tick();
  ok(w.asked === 1 && w.sent.length === 1 && w.dialogs[0].open, "a false hint: one question, the server says stale, nothing repeated");
  w.dialogs[0].closed();
  ok((await p).kind === "cancelled", "closed: cancelled");
}
{ // closed while the question is under way, though the answer would be yes
  const w = world();
  const p = w.go(); await tick();
  w.confirm();
  let let_; w.holdSession = new Promise((r) => (let_ = r));
  w.hint("id1"); await tick();
  w.dialogs[0].closed(); let_();
  const r = await p; await tick();
  ok(r.kind === "cancelled" && w.sent.length === 1, "closed meanwhile: cancelled, nothing repeated", r.kind);
}
{ // a hint while a question that predates the sign-in is under way: asked again
  const w = world();
  const p = w.go(); await tick();
  let let_; w.holdSession = new Promise((r) => (let_ = r));
  w.dialogs[0].recheck(); await tick();
  w.confirm(); w.hint("id1"); w.holdSession = null; let_();
  ok((await Promise.race([p, tick(200).then(() => ({ kind: "stuck" }))])).kind === "answer" && w.asked === 2, "an old answer doesn't lose the hint", w.asked);
}
{ // two actions refused together: one dialog, each repeated once; another account's action doesn't share it
  const w = world();
  const a = w.go("A", "a"), b = w.go("A", "b"); await tick();
  ok(w.dialogs.length === 1, "two refusals: one dialog", w.dialogs.length);
  w.confirm(); w.hint("id1");
  await Promise.all([a, b]);
  ok(w.ran.length === 2 && w.ran.map((x) => x.body[0]).sort().join("") === "ab", "each done once", w.ran);
  w.session = { accounts: ["A", "hash-of-A"], reauthMs: null, freshUntil: null };
  const c = w.go(); await tick();
  ok(w.dialogs.length === 2 && w.dialogs[1].id !== w.dialogs[0].id, "the next dialog has its own id");
  w.hint("id1"); await tick();
  ok(w.dialogs[1].open && w.asked === 1, "the last dialog's hint isn't this one's", w.asked);
  // (the first dialog, long over, closed once more: the open one is still the one that others wait for)
  w.dialogs[0].closed();
  const e = w.go(); await tick();
  ok(w.dialogs.length === 2 && w.dialogs[1].open, "an old dialog's late close leaves the open one in place", w.dialogs.length);
  w.dialogs[1].closed(); await Promise.all([c, e]);
}
{ // the question alone (sbRequest.confirm): nothing is sent, and it shares the dialog that is open
  const w = world(), q = { action: "fleet.chain", max_age_ms: 15 * MIN, own_limit: false };
  let p = w.req.confirm("A", q); const also = w.go(); await tick();
  ok(w.dialogs.length === 1 && w.sent.length === 1, "confirm: one dialog, shared with an action refused meanwhile", w.dialogs.length);
  w.confirm(); w.hint("id1");
  ok((await p) === "confirmed" && (await also).kind === "answer" && w.sent.length === 2 && w.ran.length === 1, "confirm: confirmed, and nothing sent for it", w.sent.length);
  w.session = { accounts: ["A", "hash-of-A"], reauthMs: null, freshUntil: null };
  p = w.req.confirm("A", q); await tick(); w.dialogs[1].closed();
  ok((await p) === "cancelled", "confirm: closed is cancelled");
  p = w.req.confirm("A", q); await tick(); w.confirm("B"); w.hint("id3");
  ok((await p) === "other-account" && w.sent.length === 2, "confirm: somebody else's sign-in is another account");
}
{ // the fleet service's session: its last half minute doesn't count
  const s = (reauthMs, nowMs, freshMs = 300_000) => fleetSessionNow({ account: "h", reauthMs, nowMs, freshMs });
  ok(s(1000, 1000).freshLeftMs === 270_000 && s(1000, 1000 + 269_999).freshLeftMs === 1 && s(1000, 1000 + 270_000).freshLeftMs === 0 && s(1000, 1000, 0).freshLeftMs === 0, "a fleet session's sign-in counts until half a minute before its end");
  ok(s(null, 5).confirmedAgoMs === null && s(null, 5).freshLeftMs === 0 && s(1000, 6000).confirmedAgoMs === 5000 && s(1000, 6000).accounts.join() === "h", "a fleet session never confirmed counts for nothing");
}
{ // still refused after confirming (an admin's window): returned, no second dialog
  const w = world();
  const real = w.fetch; let k = 0;
  const req = requester({ fetch: async (u, i) => { k++; await real(u, i); return json(401, { error: "fresh_auth_required", action: "x", max_age_ms: 900_000, own_limit: false }); }, session: async () => w.said(), open: (q) => { w.dialogs.push(q); return { close() {} }; }, listen: () => () => {}, newId });
  const p = req("A", () => ({ url: "/x", init: {} })); await tick();
  w.confirm(); w.dialogs[0].recheck();
  const r = await p;
  ok(r.kind === "answer" && r.response.status === 401 && k === 2 && w.dialogs.length === 1, "refused again: repeated once only", k);
}
{ // other 401s aren't this refusal, and a caller must name an account
  const w = world();
  for (const b of [{ error: "sign in first" }, null, { error: "fresh_auth_required" }, { error: "fresh_auth_required", action: "x", max_age_ms: 1 }]) {
    const req = requester({ fetch: async () => json(401, b), session: async () => null, open: () => { throw new Error("opened"); }, listen: () => () => {}, newId });
    ok((await req("A", () => ({ url: "/x", init: {} }))).kind === "answer", "another 401 is the caller's", b);
  }
  ok(await w.go("").then(() => false, () => true) && w.sent.length === 0, "no account: refused before anything is sent");
}
{ // the window: an admin's 5 minutes, whatever the grant
  const q = { action: "admin.grants", max_age_ms: 300_000, own_limit: true };
  ok(covers({ accounts: ["A", "hash-of-" + "A"], confirmedAgoMs: 300_000, freshLeftMs: 1 }, "A", q) && !covers({ accounts: ["A", "hash-of-" + "A"], confirmedAgoMs: 300_001, freshLeftMs: 1e7 }, "A", q), "the action's own window");
  ok(!covers({ accounts: ["A", "hash-of-" + "A"], confirmedAgoMs: 1, freshLeftMs: 0 }, "A", q) && !covers({ accounts: ["A", "hash-of-" + "A"], confirmedAgoMs: null, freshLeftMs: 9 }, "A", q), "an ended grant, or none, covers nothing");
  ok(covers({ accounts: ["A", "hash-of-A"], confirmedAgoMs: 1, freshLeftMs: 1 }, "hash-of-A", q), "a page that knows its account by its hash");
  ok(!covers({ accounts: ["B", "hash-of-" + "B"], confirmedAgoMs: 1, freshLeftMs: 1e6 }, "A", q), "somebody else's fresh session covers nothing");
  const ids = new Set(Array.from({ length: 1000 }, newId));
  ok(ids.size === 1000 && [...ids].every((i) => /^[A-Za-z0-9_-]{22}$/.test(i)), "an id is 128 bits, base64url");
}
console.log(`${n - bad}/${n} checks pass`);
process.exit(bad ? 1 : 0);
