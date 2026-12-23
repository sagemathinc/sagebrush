// ci: checks.3 order=137 runner=bun
// Tests for the one request path of sensitive actions (web/auth-client/request.ts), with every outside part a fake:
// what is sent, when the dialog opens, and that nothing is repeated but for the same account, confirmed, once.
import { ACCOUNT_HEADER, CHANNEL, covers, newId, requester } from "./request.ts";

let n = 0, bad = 0;
const ok = (c, what, got) => { n++; if (!c) { bad++; console.log("FAIL", what, got === undefined ? "" : JSON.stringify(got)); } };
const tick = async (k = 20) => { for (let i = 0; i < k; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
const json = (status, b) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const STALE = { error: "fresh_auth_required", action: "sync.delete", max_age_ms: 900_000, reauth: "/auth/login?reauth=1" };

// a server whose session (account, confirmed sign-in) the test changes, and a page around the requester
function world() {
  const w = { session: { accounts: ["A", "hash-of-" + "A"], confirmedAgoMs: null, freshLeftMs: 0 }, sent: [], ran: [], dialogs: [], hear: new Set(), asked: 0, builds: 0, holdSession: null, max: 900_000, ids: 0 };
  const fresh = () => covers(w.session, w.session.accounts[0], { action: "", max_age_ms: w.max });
  w.fetch = async (url, init) => {
    const named = init.headers.get(ACCOUNT_HEADER);
    w.sent.push({ url, named, body: init.body, credentials: init.credentials });
    if (named !== w.session.accounts[0]) return json(409, { error: "account_mismatch" });
    if (!fresh()) return json(401, { ...STALE, max_age_ms: w.max });
    w.ran.push({ account: w.session.accounts[0], body: init.body });
    return json(200, { ok: true });
  };
  w.req = requester({
    fetch: w.fetch,
    session: async () => { w.asked++; const s = w.session; if (w.holdSession) await w.holdSession; return s; },
    open: (q) => { const x = { ...q, open: true, close() { x.open = false; } }; w.dialogs.push(x); return x; },
    listen: (on) => { w.hear.add(on); return () => w.hear.delete(on); },
    newId: () => `id${++w.ids}`,
  });
  w.say = (m) => { for (const on of [...w.hear]) on(m); };
  w.go = (account = "A", tag = "x") => w.req(account, () => ({ url: "/api/sync/v1/delete", init: { method: "POST", body: `${tag}${++w.builds}` } }));
  w.confirm = (account = "A") => { w.session = { accounts: [account, "hash-of-" + account], confirmedAgoMs: 5, freshLeftMs: 899_995 }; };
  w.hint = (id) => w.say({ type: CHANNEL, id, ok: true });
  return w;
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
  ok(w.dialogs[0].refusal.action === "sync.delete" && w.dialogs[0].refusal.max_age_ms === 900_000, "the dialog is told the action and its window");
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
  w.session = { accounts: ["A", "hash-of-" + "A"], confirmedAgoMs: null, freshLeftMs: 0 };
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
{ // still refused after confirming (an admin's window): returned, no second dialog
  const w = world();
  const real = w.fetch; let k = 0;
  const req = requester({ fetch: async (u, i) => { k++; await real(u, i); return json(401, STALE); }, session: async () => w.session, open: (q) => { w.dialogs.push(q); return { close() {} }; }, listen: () => () => {}, newId });
  const p = req("A", () => ({ url: "/x", init: {} })); await tick();
  w.confirm(); w.dialogs[0].recheck();
  const r = await p;
  ok(r.kind === "answer" && r.response.status === 401 && k === 2 && w.dialogs.length === 1, "refused again: repeated once only", k);
}
{ // other 401s aren't this refusal, and a caller must name an account
  const w = world();
  for (const b of [{ error: "sign in first" }, null, { error: "fresh_auth_required" }]) {
    const req = requester({ fetch: async () => json(401, b), session: async () => null, open: () => { throw new Error("opened"); }, listen: () => () => {}, newId });
    ok((await req("A", () => ({ url: "/x", init: {} }))).kind === "answer", "another 401 is the caller's", b);
  }
  ok(await w.go("").then(() => false, () => true) && w.sent.length === 0, "no account: refused before anything is sent");
}
{ // the window: an admin's 5 minutes, whatever the grant
  const q = { action: "admin.grants", max_age_ms: 300_000 };
  ok(covers({ accounts: ["A", "hash-of-" + "A"], confirmedAgoMs: 300_000, freshLeftMs: 1 }, "A", q) && !covers({ accounts: ["A", "hash-of-" + "A"], confirmedAgoMs: 300_001, freshLeftMs: 1e7 }, "A", q), "the action's own window");
  ok(!covers({ accounts: ["A", "hash-of-" + "A"], confirmedAgoMs: 1, freshLeftMs: 0 }, "A", q) && !covers({ accounts: ["A", "hash-of-" + "A"], confirmedAgoMs: null, freshLeftMs: 9 }, "A", q), "an ended grant, or none, covers nothing");
  ok(covers({ accounts: ["A", "hash-of-A"], confirmedAgoMs: 1, freshLeftMs: 1 }, "hash-of-A", q), "a page that knows its account by its hash");
  ok(!covers({ accounts: ["B", "hash-of-" + "B"], confirmedAgoMs: 1, freshLeftMs: 1e6 }, "A", q), "somebody else's fresh session covers nothing");
  const ids = new Set(Array.from({ length: 1000 }, newId));
  ok(ids.size === 1000 && [...ids].every((i) => /^[A-Za-z0-9_-]{22}$/.test(i)), "an id is 128 bits, base64url");
}
console.log(`${n - bad}/${n} checks pass`);
process.exit(bad ? 1 : 0);
