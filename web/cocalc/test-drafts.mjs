// ci: web-runner order=471 runner=bun
// web/cocalc/drafts.js against an in-memory store and a fake clock: the annex's draft and recovery-copy rows (S-45,
// S-52, S-54, and Codex's final-round F3 interleaving), so a copy dropped before it's confirmed fails here.
//   bun web/cocalc/test-drafts.mjs
import { Drafts, RECOVERY_KEEP_MS, DRAFT_EXPIRY_MS, SESSION_MARKER, OUT_BY_MAX, draftKey, legacyDraftKey } from "./drafts.js";

let checks = 0;
const fails = [];
const ok = (cond, what) => {
  checks++;
  if (!cond) { fails.push(what); console.log("FAIL " + what); }
};
function memKv() {
  // (a signed-in origin: the session marker there)
  const m = new Map([[SESSION_MARKER, { at: 0 }]]);
  return {
    m,
    entries: () => [...m.keys()].filter((k) => k !== SESSION_MARKER).length,
    get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined),
    put: async (k, v) => { m.set(k, structuredClone(v)); },
    del: async (k) => { m.delete(k); },
    keys: async (prefix) => [...m.keys()].filter((k) => k.startsWith(prefix)).sort(),
  };
}
const H = 60 * 60 * 1000;
function setup(tab = "t1") {
  const clock = { now: 0 };
  const kv = memKv();
  const d = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab, now: () => clock.now });
  return { clock, kv, d };
}
const doc = (s) => ({ name: "lab1", cells: [{ id: "c1", type: "code", code: s }] });

// a saved draft becomes a recovery copy, never deleted at once
{
  const { kv, d } = setup();
  await d.writeDraft(doc("a"), "s0", 1);
  ok((await kv.get(d.key)).kind === "draft", "an edit writes a draft");
  await d.saved(doc("a"), "sA", "rev1");
  ok((await kv.get(d.recoveryKey))?.kind === "recovery" && !(await kv.get(d.key)), "a landed save turns the draft into a recovery copy, not a deletion");
}
// S-45 / F3: the save lands on the move source after its final backup; the tab closes; it reopens while the source still
// serves the matching file; then placement switches to the destination without the save: the copy must still be there
{
  const { clock, kv, d } = setup();
  await d.saved(doc("mine"), "sMine", "rev1");
  clock.now = 2 * H;
  const reopened = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "t2", now: () => clock.now });
  await reopened.observedRead("sMine", "rev1");              // (the source still serves the matching file)
  const e = await kv.get(d.recoveryKey);
  ok(e?.kind === "recovery" && e.confirmations.length === 1, "S-45: a matching read on reopen records a confirmation; the copy stays");
  clock.now = 3 * H;
  await reopened.placementChanged("rev2");
  const offers = await reopened.observedRead("sOlder", "rev2"); // (the destination lacks the save)
  ok(offers.length === 1 && offers[0].entry.savedSha === "sMine", "S-45: after the switch, a non-matching read offers the copy");
  ok(!!(await kv.get(d.recoveryKey)), "S-45: and it's still kept");
}
// S-54: the timing rule: kept at 23 h; kept at 25 h on the old placement after a change; deleted at 25 h on the new one
{
  const { clock, kv, d } = setup();
  await d.saved(doc("x"), "sX", "rev1");
  clock.now = 23 * H; await d.observedRead("sX", "rev1");
  ok(!!(await kv.get(d.recoveryKey)), "S-54: a match at 23 h keeps it");
  clock.now = 24.5 * H; await d.placementChanged("rev2");
  clock.now = 25 * H; await d.observedRead("sX", "rev1");
  ok(!!(await kv.get(d.recoveryKey)), "S-54: a match at 25 h on the placement it was saved on, after a change, keeps it");
  clock.now = 25.5 * H; await d.observedRead("sX", "rev2");
  ok(!(await kv.get(d.recoveryKey)), "S-54: a match at 25.5 h on the new placement deletes it (both conditions held)");
}
// no placement change: a match after 24 h on the same placement confirms it; a match before 24 h never does
{
  const { clock, kv, d } = setup();
  await d.saved(doc("y"), "sY", "rev1");
  clock.now = 1 * H; await d.observedRead("sY", "rev1");
  clock.now = 24 * H + 1; ok(!d.confirmed(await kv.get(d.recoveryKey), "rev1"), "a match from before 24 h doesn't count after 24 h");
  await d.observedRead("sY", "rev1");
  ok(!(await kv.get(d.recoveryKey)), "a match after 24 h (no move) confirms and deletes it");
}
// S-52: crash drafts from other tabs are offered after 1 h and after 1 day; not from a live tab; expired after 30 days
{
  const { clock, kv } = setup();
  const crashed = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "dead", now: () => clock.now });
  await crashed.writeDraft(doc("lost"), "s0", 3);
  const me = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "me", now: () => clock.now });
  clock.now = 1 * H; ok((await me.offers()).length === 1, "S-52: a crash draft is offered after 1 h");
  clock.now = 24 * H; ok((await me.offers()).length === 1, "S-52: and after 1 day");
  ok((await me.offers(async (tab) => tab === "dead")).length === 0, "a draft from a live tab isn't offered");
  clock.now = DRAFT_EXPIRY_MS + 2 * H; ok((await me.offers()).length === 0 && !(await kv.get(draftKey("p1", "hw/lab1.ipynb", "dead"))), "a draft past 30 days is dropped");
}
// an unconfirmed recovery copy never expires by age alone
{
  const { clock, kv, d } = setup();
  await d.saved(doc("z"), "sZ", "rev1");
  clock.now = DRAFT_EXPIRY_MS * 2;
  await d.offers();
  ok(!!(await kv.get(d.recoveryKey)), "an unconfirmed recovery copy isn't expired by age");
}
// sign-out support: unconfirmed() sees drafts and unconfirmed copies; clearAll empties the origin
{
  const { clock, kv, d } = setup();
  ok(!(await d.unconfirmed("rev1")), "nothing kept: nothing unconfirmed");
  await d.saved(doc("q"), "sQ", "rev1");
  ok(await d.unconfirmed("rev1"), "an unconfirmed recovery copy counts");
  clock.now = 25 * H; await d.observedRead("sQ", "rev1");
  ok(!(await d.unconfirmed("rev1")), "once confirmed (and deleted), nothing unconfirmed");
  await d.writeDraft(doc("w"), "sQ", 9);
  ok(await d.unconfirmed("rev1"), "an unsaved draft counts");
  ok((await d.clearAll("rev1")) === 1 && kv.entries() === 1, "clearAll keeps an unsaved draft (and says so)");
  clock.now += DRAFT_EXPIRY_MS + 1;
  ok(!(await d.unconfirmed("rev1")) && (await d.clearAll("rev1")) === 0 && kv.entries() === 0, "an expired draft no longer blocks sign-out; clearAll empties the origin");
}

// the session marker (coordinator ruling at 0b01a3f0): sign-out deletes it first, and from then on no write of a draft
// or recovery copy is kept, not even one already queued; a signed-in notebook opening writes it again
{
  const { d, kv } = setup();
  const code = (p) => p.then(() => "kept", (e) => e.code);
  await d.writeDraft({ cells: [] }, "s", 1);
  ok(kv.entries() === 1, "signed in: a draft is kept");
  // (an autosave queued behind a slow operation of this tab, then sign-out from another tab)
  let release; const slow = d.run(() => new Promise((r) => (release = r)));
  const queued = code(d.writeDraft({ cells: [{ id: "q" }] }, "s", 2));
  const other = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "t2", now: () => 0 });
  await other.endSession();
  release(); await slow;
  ok((await queued) === "SIGNED_OUT" && (await kv.get(d.key)).editGen === 1, "an autosave queued before sign-out and run after it: refused (SIGNED_OUT), nothing new kept");
  ok((await code(other.writeDraft({ cells: [] }, "s", 1))) === "SIGNED_OUT" && (await code(other.saved({ cells: [] }, "s", "r1"))) === "SIGNED_OUT" && kv.entries() === 1, "…and another tab's draft or recovery copy after it: refused too");
  await d.startSession();
  ok((await code(d.writeDraft({ cells: [] }, "s", 3))) === "kept", "a signed-in notebook opening again: drafts kept again");
}
{
  // (with a store that checks and writes in one transaction, putIf, as idbKv: the guard read there, never apart)
  const { d, kv } = setup();
  let guarded = 0;
  kv.putIf = async (g, k, v, okFor) => { guarded++; if (!okFor(kv.m.get(g))) return false; kv.m.set(k, structuredClone(v)); return true; };
  await d.writeDraft({ cells: [] }, "s", 1);
  await d.endSession();
  const after = await d.writeDraft({ cells: [] }, "s", 2).then(() => "kept", (e) => e.code);
  ok(guarded === 2 && after === "SIGNED_OUT" && (await kv.get(d.key)).editGen === 1, "putIf: each write checks the marker in its own transaction");
}

// #6318: sign-out leaves its record in the marker; a notebook opening in another tab whose session began before it
// never writes the marker back (checked in the write's own transaction), so its drafts stay refused
{
  const { d, kv } = setup();
  const code = (p) => p.then(() => "kept", (e) => e.code);
  const other = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "t2", now: () => 50 });
  await other.endSession(); // (signed out at 50, by another tab)
  ok(kv.m.get(SESSION_MARKER)?.outBy?.unknown === 50, "sign-out leaves its record in the marker (outBy, by account)");
  const began = await d.startSession(40); // (a session begun at 40, before the sign-out: opening as it happens)
  ok(began === false && kv.m.get(SESSION_MARKER).outBy?.unknown === 50 && (await code(d.writeDraft({ cells: [] }, "s", 1))) === "SIGNED_OUT", "a notebook opening whose session began before the sign-out: the marker not written back, its draft refused");
  ok((await d.startSession(50)) === false, "…one begun at the sign-out's own moment too");
  ok((await d.startSession(60)) === true && (await code(d.writeDraft({ cells: [] }, "s", 2))) === "kept", "a session begun after it (signed in again): drafts kept");
  await other.endSession();
  ok((await d.startSession()) === true && (await code(d.writeDraft({ cells: [] }, "s", 3))) === "kept", "no `since` (a refused sign-out putting its marker back): written as it is");
}

// ---- the pre-flip SEC items
// paths isolated: "hw/a.ipynb" never sees "hw/a.ipynb:b.ipynb"'s drafts or copies (the path is encoded in the key)
{
  const clock = { now: 0 }, kv = memKv();
  const other = new Drafts({ kv, project: "p1", path: "hw/a.ipynb:b.ipynb", tab: "x", account: "a", now: () => clock.now });
  await other.writeDraft(doc("colon path"), "s", 1);
  await other.saved(doc("colon saved"), "sC", "rev1");
  await other.writeDraft(doc("colon path again"), "s", 2);
  const me = new Drafts({ kv, project: "p1", path: "hw/a.ipynb", tab: "y", account: "a", now: () => clock.now });
  ok((await me.offers()).length === 0 && (await me.observedRead("other", "rev1")).length === 0, "\"hw/a.ipynb\" isn't offered \"hw/a.ipynb:b.ipynb\"'s draft or recovery copy");
}
// accounts isolated: account b's draft isn't offered to account a on the same browser
{
  const kv = memKv();
  const b = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "x", account: "b" });
  await b.writeDraft(doc("b's work"), "s", 1);
  const a = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "y", account: "a" });
  ok((await a.offers()).length === 0 && (await b.offers()).length === 0, "account a isn't offered account b's draft");
}
// handled copies: Save as copy stops one blocking sign-out; Hide keeps it blocking; neither offers it again; kept() lists them
{
  const clock = { now: 0 }, kv = memKv();
  const w = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "w", account: "a", now: () => clock.now });
  await w.saved(doc("saved"), "sS", "rev1");
  const me = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "m", account: "a", now: () => clock.now });
  const [offer] = await me.observedRead("other", "rev1");
  ok(offer && (await me.unconfirmed("rev1")), "an unhandled recovery copy is offered and blocks sign-out");
  ok(!(await me.markHandled(offer.key, { savedAt: 999 }, "hide")), "an action on an entry that changed since the offer does nothing");
  ok(await me.markHandled(offer.key, { savedAt: offer.entry.savedAt, savedSha: offer.entry.savedSha }, "hide"), "Hide marks it");
  ok((await me.observedRead("other", "rev1")).length === 0 && (await me.unconfirmed("rev1")) && (await me.kept()).length === 1, "hidden: not offered again, still blocks sign-out (its work is only here), listed by kept()");
  ok(await me.markHandled(offer.key, { savedAt: offer.entry.savedAt, savedSha: offer.entry.savedSha }, "copy"), "Save as copy marks it");
  ok(!(await me.unconfirmed("rev1")) && (await kv.get(offer.key))?.kind === "recovery", "saved as a copy in the project: no longer blocks sign-out; still kept until confirmed or discarded");
  ok(!(await me.discardIf(offer.key, { savedAt: 1 })) && (await me.discardIf(offer.key, { savedAt: offer.entry.savedAt, savedSha: offer.entry.savedSha })) && !(await kv.get(offer.key)), "discardIf deletes only the entry that was offered");
}
// a closed tab's draft saved as a copy: not offered again, listed by kept(), still kept
{
  const kv = memKv();
  const dead = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "dead", account: "a", now: () => 0 });
  await dead.writeDraft(doc("lost"), "s", 3);
  const me = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "me", account: "a", now: () => 0 });
  const [o] = await me.offers();
  ok(o && (await me.markHandled(o.key, { time: o.entry.time, editGen: o.entry.editGen }, "copy")), "a closed tab's draft offered, then saved as a copy");
  ok((await me.offers()).length === 0 && (await me.kept()).length === 1 && (await kv.get(o.key))?.kind === "draft", "…not offered again; listed by kept(); the draft still kept");
}
// an earlier version's keys: offered for exactly this path, counted by sign-out, cleared like any entry, never migrated
{
  const kv = memKv();
  await kv.put(legacyDraftKey("p1", "hw/lab1.ipynb", "old"), { kind: "draft", doc: doc("old"), baseSha: "s", editGen: 1, time: 0 });
  await kv.put(legacyDraftKey("p1", "hw/lab1.ipynb:x.ipynb", "old"), { kind: "draft", doc: doc("other"), baseSha: "s", editGen: 1, time: 0 });
  const me = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "m", account: "a", now: () => 0 });
  const offers = await me.offers();
  ok(offers.length === 1 && offers[0].legacy && offers[0].entry.doc.cells[0].code === "old", "an earlier version's draft for exactly this path is offered, marked as such");
  ok(await me.unconfirmed("rev1"), "…and sign-out counts it (refused while it's there)");
  ok((await kv.get(legacyDraftKey("p1", "hw/lab1.ipynb", "old")))?.kind === "draft" && ![...kv.m.keys()].some((k) => k.startsWith("sb-cocalc-draft2:") && k.includes("old")), "…kept under its old key, not rewritten under a guessed account");
}

// SEC round 1: sign-out is scoped to the session's account: B is neither blocked by A's copy nor clears or discards it
{
  const kv = memKv();
  const a = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "x", account: "a" });
  await a.saved(doc("a's save"), "sA", "rev1");
  const b = new Drafts({ kv, project: "p1", path: "", tab: "", account: "b" });
  ok(!(await b.unconfirmed("rev1")) && (await b.othersKept()) === 1, "B's sign-out isn't blocked by A's unconfirmed copy (it's counted as another account's)");
  await b.clearAll("rev1"); await b.discardAll();
  ok((await kv.get(a.recoveryKey))?.kind === "recovery" && (await a.unconfirmed("rev1")), "…and B's clearing and discarding leave A's copy, which still blocks A's sign-out");
}
// the account is encoded in the key: "a" and "a:b" never share a prefix
{
  const kv = memKv();
  const ab = new Drafts({ kv, project: "p1", path: "x.ipynb", tab: "t", account: "a:b" });
  await ab.writeDraft(doc("a:b's"), "s", 1);
  const a = new Drafts({ kv, project: "p1", path: "x.ipynb", tab: "u", account: "a" });
  const odd = new Drafts({ kv, project: "p1", path: "b:x.ipynb", tab: "u", account: "a" });
  ok((await a.offers()).length === 0 && (await odd.offers()).length === 0 && !(await a.unconfirmed("r")), "account \"a\" sees nothing of account \"a:b\" (the account is encoded)");
}
// a draft saved as a copy in the project no longer blocks sign-out; an unhandled one does
{
  const kv = memKv();
  const dead = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "dead", account: "a", now: () => 0 });
  await dead.writeDraft(doc("lost"), "s", 3);
  const me = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "me", account: "a", now: () => 0 });
  ok(await me.unconfirmed("r"), "an unhandled draft blocks sign-out");
  const [o] = await me.offers();
  await me.markHandled(o.key, { time: o.entry.time, editGen: o.entry.editGen }, "copy");
  ok(!(await me.unconfirmed("r")), "saved as a copy in the project: it no longer blocks");
}

// ---- the Codex review's round 1 (#12264)
// 1: account B's sign-out, on a browser where account A has a tab open: A's drafts are still kept, B's refused
{
  const kv = memKv();
  const code = (p) => p.then(() => "kept", (e) => e.code);
  const a = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "x", account: "a", now: () => 10 });
  const b = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "y", account: "b", now: () => 20 });
  await a.writeDraft(doc("a1"), "s", 1);
  await b.endSession();
  ok((await code(a.writeDraft(doc("a2"), "s", 2))) === "kept" && (await kv.get(a.key)).editGen === 2, "B signs out: A's next draft is still kept");
  ok((await code(b.writeDraft(doc("b"), "s", 1))) === "SIGNED_OUT" && (await b.startSession(15)) === false, "…B's own is refused, and a B session begun before it doesn't put B back");
  ok((await a.startSession(15)) === true && kv.m.get(SESSION_MARKER).outBy?.b === 20, "an A session opening then: A's drafts kept, B's sign-out record left as it was");
  // (a putIf store (one transaction, as idbKv) checks by account too)
  kv.putIf = async (g, k, v, okFor) => { if (!okFor(kv.m.get(g))) return false; kv.m.set(k, structuredClone(v)); return true; };
  ok((await code(a.writeDraft(doc("a3"), "s", 3))) === "kept" && (await code(b.writeDraft(doc("b"), "s", 2))) === "SIGNED_OUT", "…the same through putIf");
}
// (a session with no account: its sign-out clears its own and an earlier version's entries, never an account's)
{
  const kv = memKv();
  const a = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "x", account: "a" });
  await a.writeDraft(doc("a's"), "s", 1);
  await kv.put(legacyDraftKey("p1", "hw/lab1.ipynb", "old"), { kind: "draft", doc: doc("old"), baseSha: "s", editGen: 1, time: Date.now() });
  const none = new Drafts({ kv, project: "p1", path: "", tab: "", account: "" });
  ok((await none.discardAll()) === 1 && (await kv.get(a.key))?.kind === "draft" && !(await kv.get(legacyDraftKey("p1", "hw/lab1.ipynb", "old"))), "an accountless sign-out and discard: the earlier version's draft goes, account A's stays");
}
// 2: a recovery copy replaced by a save of other content at the same millisecond: the old offer's Discard leaves it
{
  const kv = memKv();
  const w = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "w", account: "a", now: () => 5 });
  await w.saved(doc("first"), "s1", "rev1");
  const me = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "m", account: "a", now: () => 5 });
  const [o] = await me.observedRead("other", "rev1");
  await w.saved(doc("second"), "s2", "rev1");
  ok(!(await me.discardIf(o.key, { savedAt: o.entry.savedAt, savedSha: o.entry.savedSha })) && (await kv.get(o.key))?.doc.cells[0].code === "second", "the stale Discard (same savedAt, other savedSha): the replacement is kept");
  ok(!(await me.markHandled(o.key, { savedAt: o.entry.savedAt, savedSha: o.entry.savedSha }, "hide")) && !(await kv.get(o.key)).handled, "…and the stale Hide doesn't mark it");
}
// 5: saved as a copy in one tab, then a stale Hide in another: still "copy", still not blocking sign-out
{
  const kv = memKv();
  const w = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "w", account: "a", now: () => 0 });
  await w.saved(doc("s"), "sS", "rev1");
  const t1 = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "t1", account: "a", now: () => 0 });
  const [o] = await t1.observedRead("other", "rev1");
  const stamp = { savedAt: o.entry.savedAt, savedSha: o.entry.savedSha };
  await t1.markHandled(o.key, stamp, "copy");
  ok((await t1.markHandled(o.key, stamp, "hide")) && (await kv.get(o.key)).handled.how === "copy" && !(await t1.unconfirmed("rev1")), "a stale Hide after Save as copy elsewhere: it stays saved as a copy, sign-out not blocked");
}

// (the review's backlog: pinned) a draft written again within the same millisecond: the old stamp's Discard leaves it;
// an earlier version's handled entry isn't offered again, and kept() says it's an earlier version's
{
  const kv = memKv();
  const w = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "w", account: "a", now: () => 7 });
  await w.writeDraft(doc("v1"), "s", 1);
  const me = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "m", account: "a", now: () => 7 });
  const [o] = await me.offers();
  await w.writeDraft(doc("v2"), "s", 2);
  ok(!(await me.discardIf(o.key, { time: o.entry.time, editGen: o.entry.editGen })) && (await kv.get(o.key)).doc.cells[0].code === "v2", "same time, newer editGen: the stale Discard leaves the newer draft");
  const lk = legacyDraftKey("p1", "hw/lab1.ipynb", "old");
  await kv.put(lk, { kind: "draft", doc: doc("old"), baseSha: "s", editGen: 1, time: 3 });
  ok(await me.markHandled(lk, { time: 3, editGen: 1 }, "copy"), "an earlier version's draft saved as a copy");
  ok(!(await me.offers()).some((x) => x.key === lk) && (await me.kept()).find((x) => x.key === lk)?.legacy === true, "…not offered again; kept() lists it as an earlier version's");
}


// ---- the SEC review's pre-flip items (#12690)
// a malformed session marker refuses every write (it fails closed), and a well-formed one still lets drafts be kept
{
  const code = (p) => p.then(() => "kept", (e) => e.code);
  const bad = ["signed-in", ["at", 1], Object.assign([], { at: 1 }), { at: null }, { at: "1" }, { at: 1, outBy: "A" }, { at: 1, outBy: 7 }, { at: 1, outBy: null }, { at: 1, outBy: [] }];
  const results = [];
  for (const m of bad) {
    const kv = memKv(); kv.m.set(SESSION_MARKER, m);
    const d = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "t", account: "a", now: () => 5 });
    results.push(await code(d.writeDraft(doc("x"), "s", 1)));
  }
  ok(results.every((r) => r === "SIGNED_OUT"), `malformed markers (a string, arrays (one with a numeric at), {at: null}, a string at, and outBy "A", 7, null, []) all refuse the write: ${results.join(",")}`);
  const kv = memKv(); kv.m.set(SESSION_MARKER, { at: 1, outBy: { b: 2 } });
  const d = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "t", account: "a", now: () => 5 });
  ok((await code(d.writeDraft(doc("x"), "s", 1))) === "kept", "…while a well-formed marker (another account signed out) still lets account a keep its draft");
}
// outBy stays bounded: records older than DRAFT_EXPIRY_MS, and the oldest past OUT_BY_MAX, leave it for the outBefore
// watermark; a session begun before it keeps nothing, whatever its account, and a session begun after it is unaffected
{
  const clock = { now: 10 * DRAFT_EXPIRY_MS };
  const kv = memKv();
  const outBy = { old: clock.now - DRAFT_EXPIRY_MS - 1 };
  for (let i = 0; i < OUT_BY_MAX + 5; i++) outBy["acct" + i] = clock.now - 1000 + i;
  kv.m.set(SESSION_MARKER, { at: 1, outBy });
  const signer = new Drafts({ kv, project: "p1", path: "", tab: "", account: "z", now: () => clock.now });
  await signer.endSession();
  const m = kv.m.get(SESSION_MARKER);
  const names = Object.keys(m.outBy);
  ok(names.length === OUT_BY_MAX && names.includes("z") && !names.includes("old") && !names.includes("acct0") && names.includes("acct" + (OUT_BY_MAX + 4)), `endSession keeps at most ${OUT_BY_MAX} named sign-outs: the newest, this account's included; the aged-out and the oldest go (${names.length})`);
  ok(m.outBefore === outBy["acct5"], "…and the latest of those dropped becomes the outBefore watermark");
  const code = (p) => p.then(() => "kept", (e) => e.code);
  // (account acct0's tab from before its sign-out: its name is gone from outBy, but the watermark still refuses it)
  const oldTab = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "o", account: "acct0", now: () => clock.now });
  oldTab.since = clock.now - 2000;
  ok((await code(oldTab.writeDraft(doc("x"), "s", 1))) === "SIGNED_OUT", "an old tab of an account pruned from outBy (its session began before the watermark): still refused");
  // (a session begun after the watermark, of any account not signed out by name: kept as usual; startSession keeps the watermark)
  clock.now += 10;
  const fresh = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "f", account: "acct0", now: () => clock.now });
  ok((await fresh.startSession(clock.now)) === true && kv.m.get(SESSION_MARKER).outBefore === m.outBefore && (await code(fresh.writeDraft(doc("y"), "s", 1))) === "kept", "a session begun after the watermark opens and keeps drafts; opening it keeps the watermark");
  ok((await new Drafts({ kv, project: "p1", path: "", tab: "", account: "q", now: () => clock.now }).startSession(m.outBefore)) === false, "…while a session begun at or before the watermark doesn't open");
}

// (age alone: with only a few accounts, a sign-out older than DRAFT_EXPIRY_MS leaves outBy for the watermark)
{
  const clock = { now: 10 * DRAFT_EXPIRY_MS };
  const kv = memKv();
  kv.m.set(SESSION_MARKER, { at: 1, outBy: { stale: clock.now - DRAFT_EXPIRY_MS - 5, recent: clock.now - 5 } });
  await new Drafts({ kv, project: "p1", path: "", tab: "", account: "z", now: () => clock.now }).endSession();
  const m = kv.m.get(SESSION_MARKER);
  ok(!("stale" in m.outBy) && "recent" in m.outBy && "z" in m.outBy && m.outBefore === clock.now - DRAFT_EXPIRY_MS - 5, "a sign-out older than DRAFT_EXPIRY_MS leaves outBy (few accounts), its time becomes the watermark; recent ones stay");
  // (a page whose Drafts was made before the watermark but whose session began after it: startSession records that
  //  start, so its drafts are kept)
  const early = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "e", account: "w", now: () => m.outBefore - 100 });
  early.now = () => clock.now;
  const code = (p) => p.then(() => "kept", (e) => e.code);
  ok((await early.startSession(m.outBefore + 1)) === true && (await code(early.writeDraft(doc("e"), "s", 1))) === "kept", "a Drafts made before the watermark, its session begun after it: startSession records the start, and its drafts are kept");
}

// (a malformed outBy entry for account B (it refuses B today) is kept as a sign-out at the next sign-out's time, never
//  dropped silently, so B's old tab still keeps nothing)
{
  const kv = memKv();
  kv.m.set(SESSION_MARKER, { at: 1, outBy: { b: "garbage" } });
  await new Drafts({ kv, project: "p1", path: "", tab: "", account: "z", now: () => 500 }).endSession();
  const bTab = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "b", account: "b", now: () => 600 });
  bTab.since = 100;
  ok(kv.m.get(SESSION_MARKER).outBy.b === 500 && (await bTab.writeDraft(doc("b"), "s", 1).then(() => "kept", (e) => e.code)) === "SIGNED_OUT", "a malformed outBy entry is kept as a sign-out at the next sign-out's time: B's old tab still refused");
}

// (#13162: an outBy that isn't a plain object, or entries that can't be read, never let an old tab keep drafts after
//  another account's sign-out: the watermark is raised to that sign-out's time, or the entry kept as a sign-out then)
{
  const code = (p) => p.then(() => "kept", (e) => e.code);
  const outcomes = [];
  for (const outBy of [[1], "bad", 7, { x: "bad" }, { x: null }, { x: [1] }, { x: { y: 1 } }, { x: -1 }, { x: NaN }, { x: Infinity }]) {
    const kv = memKv();
    kv.m.set(SESSION_MARKER, { at: 1, outBy });
    // (at a realistic time, well past DRAFT_EXPIRY_MS, so an entry read as an old time would age out)
    const T = 10 * DRAFT_EXPIRY_MS;
    await new Drafts({ kv, project: "p1", path: "", tab: "", account: "z", now: () => T }).endSession();
    const xTab = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "x", account: "x", now: () => T + 100 });
    xTab.since = T - 100;
    outcomes.push(await code(xTab.writeDraft(doc("x"), "s", 1)));
  }
  ok(outcomes.every((r) => r === "SIGNED_OUT"), `an unreadable outBy or outBy entry, then another account signs out: X's old tab is still refused (${outcomes.join(",")})`);
  // (the watermark's own millisecond: a session that began exactly then keeps nothing)
  const kv = memKv(); kv.m.set(SESSION_MARKER, { at: 1, outBy: {}, outBefore: 300 });
  const same = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "s", account: "s", now: () => 600 });
  same.since = 300;
  const after = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "t", account: "t", now: () => 600 });
  after.since = 301;
  ok((await code(same.writeDraft(doc("s"), "s", 1))) === "SIGNED_OUT" && (await code(after.writeDraft(doc("t"), "s", 1))) === "kept", "a session begun at the watermark's own millisecond keeps nothing; one a millisecond after keeps drafts");
}

// ---- Codex final round at 80ff2499: no malformed marker is reopened by a session opening, and every malformed form
// refuses draft and recovery writes
{
  const code = (p) => p.then(() => "kept", (e) => e.code);
  const tab = (kv, account, since, now = 600) => { const d = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: account, account, now: () => now }); d.since = since; return d; };
  // 1. outBy an array with A's record, then B opens a session: A's record isn't dropped, and A's old tab stays refused
  {
    const kv = memKv(); kv.m.set(SESSION_MARKER, { at: 1, outBy: Object.assign([], { a: 6 }) });
    const b = new Drafts({ kv, project: "p1", path: "", tab: "", account: "b", now: () => 9 });
    await b.startSession(9);
    const a = tab(kv, "a", 5);
    ok((await code(a.writeDraft(doc("a"), "s", 1))) === "SIGNED_OUT" && (await code(a.saved(doc("a"), "s", "r"))) === "SIGNED_OUT", "an array outBy naming A, then B opens a session: A's draft and recovery writes are still refused");
  }
  // 2. a malformed watermark refuses writes, and an opening doesn't remove it
  {
    const kv = memKv(); kv.m.set(SESSION_MARKER, { at: 1, outBefore: "200" });
    const a = tab(kv, "a", 100);
    const before = await code(a.writeDraft(doc("a"), "s", 1));
    const opened = await new Drafts({ kv, project: "p1", path: "", tab: "", account: "a", now: () => 150 }).startSession(100);
    ok(before === "SIGNED_OUT" && (await code(a.saved(doc("a"), "s", "r"))) === "SIGNED_OUT" && opened === false && kv.m.get(SESSION_MARKER).outBefore === "200", `a malformed outBefore ("200") refuses draft and recovery writes, and startSession(100) doesn't open nor remove it`);
  }
  // 2b. …and a session begun after the watermark's value (since 300 > "200") is refused too: a malformed watermark
  //  fails closed whatever it would compare as (the review of #13161)
  {
    const kv = memKv(); kv.m.set(SESSION_MARKER, { at: 1, outBefore: "200" });
    // (through the real opening: startSession(300) doesn't open, the marker keeps "200" as it was, and neither write is
    //  stored)
    const late = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "a", account: "a", now: () => 600 });
    const opened = await late.startSession(300);
    const w1 = await code(late.writeDraft(doc("a"), "s", 1)), w2 = await code(late.saved(doc("a"), "s", "r"));
    ok(opened === false && kv.m.get(SESSION_MARKER).outBefore === "200" && w1 === "SIGNED_OUT" && w2 === "SIGNED_OUT" && kv.entries() === 0, `a malformed outBefore ("200"): startSession(300) doesn't open nor normalize it, and a session begun at 300 keeps no draft or recovery copy`, { opened, outBefore: kv.m.get(SESSION_MARKER).outBefore, w1, w2, entries: kv.entries() });
  }
  // 3. outBy a Map, or naming A with undefined: A refused
  {
    const results = [];
    for (const outBy of [new Map([["a", 6]]), { a: undefined }]) {
      const kv = memKv(); kv.m.set(SESSION_MARKER, { at: 1, outBy });
      const a = tab(kv, "a", 5);
      results.push(await code(a.writeDraft(doc("a"), "s", 1)), await code(a.saved(doc("a"), "s", "r")));
    }
    ok(results.every((r) => r === "SIGNED_OUT"), `outBy a Map, or {a: undefined}: A's draft and recovery writes refused (${results.join(",")})`);
  }
  // (a marker that isn't a plain object at all: an opening doesn't turn it into a live one for an older session)
  {
    const kv = memKv(); kv.m.set(SESSION_MARKER, "signed-in");
    const opened = await new Drafts({ kv, project: "p1", path: "", tab: "", account: "a", now: () => 150 }).startSession(100);
    ok(opened === false && kv.m.get(SESSION_MARKER) === "signed-in", "a marker that isn't an object: startSession for a session begun before now doesn't reopen it");
  }
  // (backlog) a malformed own record: startSession refuses and leaves the marker as it was
  {
    const kv = memKv(); const m0 = { at: 1, outBefore: 200, outBy: { a: "bad" } }; kv.m.set(SESSION_MARKER, m0);
    const opened = await new Drafts({ kv, project: "p1", path: "", tab: "", account: "a", now: () => 300 }).startSession(250);
    ok(opened === false && kv.m.get(SESSION_MARKER).outBy.a === "bad", "a malformed record of this account (\"bad\"): startSession refuses, the marker unchanged");
  }
  // (backlog) a time of exactly 0 is a valid (very old) sign-out: it ages out to the watermark, and a later session of that
  //  account keeps drafts
  {
    const T = 10 * DRAFT_EXPIRY_MS;
    const kv = memKv(); kv.m.set(SESSION_MARKER, { at: 1, outBy: { a: 0 } });
    await new Drafts({ kv, project: "p1", path: "", tab: "", account: "b", now: () => T }).endSession();
    const m = kv.m.get(SESSION_MARKER);
    const later = new Drafts({ kv, project: "p1", path: "hw/lab1.ipynb", tab: "l", account: "a", now: () => T + 10 });
    ok(!("a" in m.outBy) && m.outBefore === 0 && (await later.startSession(T + 5)) === true && (await code(later.writeDraft(doc("l"), "s", 1))) === "kept", "a sign-out at time 0 ages out to the watermark 0; a later session of that account keeps drafts");
  }
}

// #15979: old records lack the entry marker. Seed them directly in both key formats.
for (const id of ["cocalc-refused", "cocalc-refused-" + "ab".repeat(16)]) {
  const { kv, d } = setup();
  const other = new Drafts({ kv, project: d.project, path: d.path, tab: "dead", now: d.now });
  const legacy = legacyDraftKey(d.project, d.path, "old");
  const code = "**Can't open hw/lab1.ipynb: it couldn't be read from the project.**\n\nThe file is left as it is: nothing here is saved to it.";
  const cell = { id, type: "markdown", code };
  const ph = { name: "lab1", mode: "python", cells: [cell] };
  const draft = { kind: "draft", doc: ph, time: 0, editGen: 1 };
  const recovery = { kind: "recovery", doc: ph, savedSha: "s1", savedAt: 0 };
  for (const marker of [{}, { placeholder: true }]) {
    const label = marker.placeholder ? "marked" : "unmarked";
    await kv.put(other.key, { ...draft, ...marker });
    await kv.put(legacy, { ...draft, ...marker });
    ok(!(await d.offers()).length && !(await d.unconfirmed("rev1")) && await d.clearAll("rev1") === 0 && !kv.entries(),
      `${id}: ${label} refusal drafts in both formats are hidden and cleared`);
    await kv.put(other.recoveryKey, { ...recovery, ...marker });
    await kv.put(legacy, { ...recovery, ...marker });
    ok(!(await d.observedRead("other", "rev1")).length && !(await d.offers()).length, `${id}: neither current nor legacy ${label} placeholder recovery offered`);
    await d.markHandled(other.recoveryKey, recovery, "hide");
    ok(!(await d.kept()).length && !(await d.unconfirmed("rev1")) && await d.clearAll("rev1") === 0 && !kv.entries(), `${id}: ${label} placeholder copies neither listed nor retained at sign-out`);
    for (const text of ["**Can't open CSV files?**\n\nTry UTF-8.\nMy notes.", code + "!", code + "\n"]) {
      const user = { ...ph, cells: [{ ...cell, code: text }] };
      await kv.put(other.key, { ...draft, ...marker, doc: user });
      await kv.put(other.recoveryKey, { ...recovery, ...marker, doc: user });
      await kv.put(legacy, { ...recovery, ...marker, doc: user });
      ok(await d.unconfirmed("rev1") && await d.clearAll("rev1") === 3 && (await d.offers()).length === 2
        && (await d.observedRead("other", "rev1"))[0]?.entry.doc.cells[0].code === text,
        `${id}: ${label} user text kept and offered as drafts and recovery copies: ${JSON.stringify(text)}`);
      await d.discardAll();
    }
  }
  for (const cells of [[...doc("real").cells, cell], [cell, ...doc("real").cells], [{ ...cell, type: "code" }], [{ ...cell, code: "my notes" }],
    [{ ...cell, id: id + "0" }], [{ ...cell, attachments: { image: {} } }], [{ ...cell, code: "**Can't open hw/lab1.ipynb: …**" }],
    [{ ...cell, code: code.replace("lab1", "lab2") }], [{ ...cell, code: code.replace("project", "project today") }],
    // (ids the generator never makes: it writes 32 lowercase hex digits)
    [{ ...cell, id: "cocalc-refused-" + "AB".repeat(16) }], [{ ...cell, id: "cocalc-refused-" + "Ab".repeat(16) }],
    [{ ...cell, id: "cocalc-refused-" + "ab".repeat(15) }], [{ ...cell, id: "cocalc-refused-" + "ab".repeat(17) }]]) {
    await kv.put(other.key, { ...draft, doc: { cells } });
    await kv.put(legacy, await kv.get(other.key));
    const offers = await d.offers();
    ok(offers.some((o) => o.key === other.key) && offers.some((o) => o.legacy && o.key === legacy) && await d.unconfirmed("rev1"),
      `${id}: real notebook offered in both formats and protected at sign-out: ${JSON.stringify(cells)}`);
  }
  await kv.del(legacy);
  await other.writeDraft(ph, "s0", 1);
  ok((await d.offers())[0]?.entry.placeholder === false && await d.clearAll("rev1") === 1, `${id}: an explicit user draft wins over an exact text match`);
  await other.saved(ph, "s1", "rev1");
  ok((await d.observedRead("other", "rev1"))[0]?.entry.placeholder === false && await d.clearAll("rev1") === 1, `${id}: an explicit user recovery wins over an exact text match`);
}
// #16606 review: refuse() always writes the name and mode, so an exact cell without them is a user document
{
  const { kv, d } = setup();
  const other = new Drafts({ kv, project: d.project, path: d.path, tab: "dead", now: d.now });
  const cell = { id: "cocalc-refused", type: "markdown", code: "**Can't open hw/lab1.ipynb: it couldn't be read from the project.**\n\nThe file is left as it is: nothing here is saved to it." };
  for (const [what, doc] of [["no name", { mode: "python", cells: [cell] }], ["no mode", { name: "lab1", cells: [cell] }], ["neither", { cells: [cell] }]]) {
    await kv.put(other.key, { kind: "draft", time: 0, editGen: 1, doc });
    ok((await d.offers()).length === 1 && await d.unconfirmed("rev1") && await d.clearAll("rev1") === 1, `an exact refusal cell with ${what}: kept as the user's, offered and protected at sign-out`);
    await d.discardAll();
  }
}
// #16606 review: the size refusal only as the store formats it: (size / 2 ** 20).toFixed(0) for a file over 50 MiB,
// so whole numbers from 50 to 2 ** 33 (the largest safe file size), no leading zeros, no exponent
{
  const { kv, d } = setup();
  const other = new Drafts({ kv, project: d.project, path: d.path, tab: "dead", now: d.now });
  const sized = (mb) => ({ kind: "draft", time: 0, editGen: 1, doc: { name: "lab1", mode: "python", cells: [{ id: "cocalc-refused-" + "0f".repeat(16), type: "markdown",
    code: `**Can't open hw/lab1.ipynb: this notebook is ${mb} MB, too large for Sagebrush: open it in CoCalc.**\n\nThe file is left as it is: nothing here is saved to it.` }] } });
  for (const mb of ["50", "51", "1024", String(2 ** 33)]) {
    await kv.put(other.key, sized(mb));
    ok(!(await d.offers()).length && !(await d.unconfirmed("rev1")) && await d.clearAll("rev1") === 0 && !kv.entries(), `a ${mb} MB size refusal the store can generate: hidden and cleared at sign-out`);
  }
  for (const mb of ["49", "050", "0", String(2 ** 33 + 1), "1000000000000000000000", "1e+21", "50.5", "-50"]) {
    await kv.put(other.key, sized(mb));
    ok((await d.offers()).length === 1 && await d.unconfirmed("rev1") && await d.clearAll("rev1") === 1, `a "${mb} MB" size text the store never generates: kept as the user's, offered and protected at sign-out`);
    await d.discardAll();
  }
}
console.log(`${checks - fails.length}/${checks} passed`);
if (fails.length) process.exit(1);
