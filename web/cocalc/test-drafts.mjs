// ci: web-runner order=471 runner=bun
// web/cocalc/drafts.js against an in-memory store and a fake clock: the annex's draft and recovery-copy rows (S-45,
// S-52, S-54, and Codex's final-round F3 interleaving), so a copy dropped before it's confirmed fails here.
//   bun web/cocalc/test-drafts.mjs
import { Drafts, RECOVERY_KEEP_MS, DRAFT_EXPIRY_MS, draftKey } from "./drafts.js";

let checks = 0;
const fails = [];
const ok = (cond, what) => {
  checks++;
  if (!cond) { fails.push(what); console.log("FAIL " + what); }
};
function memKv() {
  const m = new Map();
  return {
    m,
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
  ok((await d.clearAll("rev1")) === 1 && kv.m.size === 1, "clearAll keeps an unsaved draft (and says so)");
  clock.now += DRAFT_EXPIRY_MS + 1;
  ok(!(await d.unconfirmed("rev1")) && (await d.clearAll("rev1")) === 0 && kv.m.size === 0, "an expired draft no longer blocks sign-out; clearAll empties the origin");
}

console.log(`${checks - fails.length}/${checks} passed`);
if (fails.length) process.exit(1);
