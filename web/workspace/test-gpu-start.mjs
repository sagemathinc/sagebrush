// ci: web-runner order=597 runner=bun
// "Run on a GPU" (gpu-start.ts) against a fake PageKeys with r12.1's auto-sign conditions: one click starts and
// auto-adds the first matching key; anything else is the approval card or a warning; a refused start spends the
// intent; token_used withdraws the notice; without E2E it just starts.
//   bun web/workspace/test-gpu-start.mjs
import { REMOVE_LEFT, CONSENT, GpuRefused, GpuStart, SECOND_KEY, UNSAFE_KEY, WHY_WORDS } from "./gpu-start.ts";

let failures = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
const tick = () => new Promise((r) => setTimeout(r, 0));

/** A fake PageKeys: page memory, the r12.1 conditions over plain objects. */
function fakeKeys() {
  const pendingCbs = new Set(), usedCbs = new Set();
  const intents = [];
  const devices = [];
  const k = {
    account: "acct", device: { id: "dev-page" }, intents, devices, signed: [], removed: [],
    startIntent() {
      const it = {
        id: "N" + (intents.length + 1), reservation: null, expires: Date.now() + 600_000, spent: false, firstSeen: false,
        bind(r) { if (it.reservation != null || it.spent) { it.spent = true; throw new Error("bind"); } it.reservation = r; },
        cancel() { it.spent = true; },
      };
      intents.push(it);
      return it;
    },
    async pending() { return []; },
    onPending(cb) { pendingCbs.add(cb); return () => pendingCbs.delete(cb); },
    async devices() { return devices; },
    async enrollAtStart(it, p) {
      if (k.refuseWith) return { ok: false, why: k.refuseWith };
      if (!intents.includes(it)) return { ok: false, why: "other-page" };
      if (p.intent == null) return { ok: false, why: "no-intent" };
      if (p.intent !== it.id) return { ok: false, why: "other-page" };
      if (it.spent) return { ok: false, why: "used" };
      if (Date.now() > it.expires) return { ok: false, why: "expired" };
      if (it.reservation == null) return { ok: false, why: "not-bound" };
      if (p.reservation !== it.reservation) return { ok: false, why: "other-reservation" };
      it.spent = true;
      const id = "dev-" + p.session;
      k.signed.push(id);
      k.chainAdd(id, p, k.signsAs);
      return { ok: true, device: id };
    },
    async approve(p) { const id = "dev-" + p.session; k.signed.push(id); k.chainAdd(id, p, "card"); return { device: id }; },
    // the replayed chain: kind, addedAtStart and reservation come only from the signed add's `provisioned` field
    signsAs: "start",
    chainAdd(id, p, approved) {
      const provisioned = { reservation: p.reservation, instance: p.instance, retire_on: approved === "start" ? "reservation-retired" : null, approved };
      devices.push({ id, name: p.name, kind: "provisioned", fingerprint: p.fingerprint, current: false, provisioned,
        get addedAtStart() { return this.provisioned?.approved === "start"; }, get reservation() { return this.provisioned?.reservation ?? null; } });
    },
    async removeDevice(id, opts) { if (k.old) throw Object.assign(new Error("x"), { code: k.old === true ? "sign_in" : k.old }); k.removed.push({ id, ...opts }); return k.left; },
    old: false, left: null,
    async finishRemoval() { return k.left; },
    onTokenUsed(cb) { usedCbs.add(cb); return () => usedCbs.delete(cb); },
    deliver(p) { for (const cb of pendingCbs) cb(p); },
    tokenUsed(w) { for (const cb of usedCbs) cb(w); },
    listeners: () => pendingCbs.size + usedCbs.size,
  };
  return k;
}
const pend = (o) => ({ session: "s1", intent: "N1", reservation: "res1", instance: null, kind: "provisioned", fingerprint: "ABCD-EFGH", name: "gpu-ab12", ...o });
const api = (answer = { machineId: "m1", reservation: "res1" }) => {
  const calls = [];
  return { calls, async start(body) { calls.push(body); if (answer instanceof Error) throw answer; return answer; } };
};

{ // the one-click path
  const keys = fakeKeys(), a = api();
  let t = 1000;
  const g = new GpuStart(keys, a, () => t);
  ok(g.consentShown, "E2E on: the consent words show under Start");
  ok(CONSENT === "This machine will be able to read and change everything in your end-to-end workspace until it's removed " +
    "(and anything written before then, for as long as it keeps a copy). It can't add or remove devices or change your recovery. " +
    "The machine's administrators, the provider's and Sagebrush's, can read your keys and your files while you use it. " +
    "Sagebrush's service will set it up and add it for you.", "the consent is r12.1 §1's Start dialog text, verbatim");
  await g.start("A40");
  ok(a.calls[0].intent === "N1" && a.calls[0].gpuType === "A40", "the start carries the intent's id, only its id");
  ok(keys.intents[0].reservation === "res1" && g.state.phase === "connecting", "the reservation from the answer is bound; connecting");
  t = 28_000;
  keys.deliver(pend());
  await tick();
  ok(g.state.phase === "ready" && g.state.added?.atStart === true && g.state.added.fingerprint === "ABCD-EFGH", "the first matching key is added at Start");
  ok(g.startupMs === 27_000, "the startup time is measured from the click");
  keys.deliver(pend({ session: "s2" }));
  await tick();
  ok(g.state.phase === "warning" && g.state.text === SECOND_KEY && keys.signed.length === 1, "a second key for the machine: a warning, nothing signed");
}
{ // the notice reads the replayed chain, not the enroll answer
  const keys = fakeKeys(), g = new GpuStart(keys, api());
  keys.signsAs = "card";
  await g.start("A40");
  keys.deliver(pend());
  await tick();
  ok(g.state.phase === "ready" && g.state.added?.atStart === false, "a chain add not approved at Start: no \"added at Start\" notice");
}
{ // a key that lands before Start's answer is held, then added
  const keys = fakeKeys();
  let release;
  const slow = { calls: [], start: (b) => new Promise((r) => { slow.calls.push(b); release = () => r({ machineId: "m1", reservation: "res1" }); }) };
  const g = new GpuStart(keys, slow);
  const p = g.start("A40");
  await tick();
  keys.deliver(pend());
  await tick();
  ok(g.state.phase === "starting" && keys.signed.length === 0, "a key before the answer is held, not signed");
  release();
  await p;
  await tick();
  ok(g.state.phase === "ready" && keys.signed.length === 1, "after bind the held key is added");
}
{ // refused start spends the intent
  const keys = fakeKeys(), g = new GpuStart(keys, api(new GpuRefused("No GPU of that kind is free right now.")));
  await g.start("A40");
  ok(g.state.phase === "refused" && g.state.text === "No GPU of that kind is free right now." && keys.intents[0].spent, "a refused start shows its words and spends N at once");
}
{ // refusals become the card, in words
  for (const [p, why] of [[pend({ intent: null }), "no-intent"], [pend({ intent: "N9" }), "other-page"], [pend(), "expired"]]) {
    const keys = fakeKeys(), g = new GpuStart(keys, api());
    await g.start("A40");
    if (why === "expired") keys.intents[0].expires = 0;
    keys.deliver(p);
    await tick();
    ok(g.state.phase === "approve" && g.state.why === WHY_WORDS[why] && keys.signed.length === 0, `${why}: the card with its reason, nothing signed`);
    await g.approve();
    ok(g.state.phase === "ready" && g.state.added?.atStart === false && keys.signed.length === 1, `${why}: Approve signs exactly that key`);
  }
}
{ // a key not over the H1 channel, or not a provisioned machine's: a warning, never the card
  for (const why of ["not-h1", "not-provisioned"]) {
    const keys = fakeKeys(), g = new GpuStart(keys, api());
    await g.start("A40");
    keys.refuseWith = why;
    keys.deliver(pend());
    await tick();
    ok(g.state.phase === "warning" && g.state.text === UNSAFE_KEY && keys.signed.length === 0, `${why}: the warning, nothing signed`);
    let threw = false;
    try { await g.approve(); } catch { threw = true; }
    ok(threw && keys.signed.length === 0, `${why}: approve() throws`);
    keys.refuseWith = null;
    keys.deliver(pend({ session: "s2" }));
    await tick();
    ok(g.state.phase === "warning" && g.state.text === UNSAFE_KEY && keys.signed.length === 0, `${why}: a later key changes nothing`);
  }
}
{ // not-bound after the bind (PageKeys' anomaly): the card, not stranded
  const keys = fakeKeys(), g = new GpuStart(keys, api());
  await g.start("A40");
  keys.refuseWith = "not-bound";
  keys.deliver(pend());
  await tick();
  ok(g.state.phase === "approve" && g.state.why === WHY_WORDS["not-bound"], "not-bound after the bind: the card with its reason");
}
{ // a failed bind's warning is final: a later key doesn't turn it into the card
  const keys = fakeKeys();
  keys.startIntent = ((orig) => () => { const it = orig(); it.bind = () => { it.spent = true; throw new Error("bind"); }; return it; })(keys.startIntent);
  const g = new GpuStart(keys, api());
  await g.start("A40");
  ok(g.state.phase === "warning", "a failed bind: the warning");
  keys.deliver(pend());
  await tick();
  ok(g.state.phase === "warning" && keys.signed.length === 0, "a failed bind: a later key leaves the warning, nothing signed");
}
{ // another machine's key is ignored
  const keys = fakeKeys(), g = new GpuStart(keys, api());
  await g.start("A40");
  keys.deliver(pend({ reservation: "res-other" }));
  await tick();
  ok(g.state.phase === "connecting" && keys.signed.length === 0, "a key for another reservation is not this card's: still connecting");
}
{ // Approve it myself
  const keys = fakeKeys(), a = api(), g = new GpuStart(keys, a);
  await g.start("A40", { manual: true });
  ok(a.calls[0].intent === null && keys.intents.length === 0, "Approve it myself: no intent is made or sent");
  keys.deliver(pend({ intent: null }));
  await tick();
  ok(g.state.phase === "approve" && g.state.why === null && keys.signed.length === 0, "the card, no auto-sign");
}
{ // Remove and token_used
  const keys = fakeKeys(), g = new GpuStart(keys, api());
  await g.start("A40");
  keys.deliver(pend());
  await tick();
  await g.remove();
  ok(keys.removed[0]?.rotate === true && keys.removed[0].reason === "person" && g.state.phase === "ready" && g.state.added === null, "Remove: rotated, and the notice goes");
  const g2 = new GpuStart(fakeKeys(), api());
  const k2 = fakeKeys(), g3 = new GpuStart(k2, api());
  await g3.start("A40");
  k2.deliver(pend());
  await tick();
  k2.tokenUsed({ reservation: "res-other", removed: null, text: "x" });
  ok(g3.state.phase === "ready", "token_used for another machine: nothing changes");
  k2.tokenUsed({ reservation: "res1", removed: "dev-s1", text: "Another machine used this machine's setup first." });
  ok(g3.state.phase === "warning" && g3.state.text.startsWith("Another machine"), "token_used: the warning replaces the notice");
  g2.dispose();
}
{ // Remove without a recent sign-in, and one that isn't finished
  const keys = fakeKeys(), g = new GpuStart(keys, api());
  await g.start("A40");
  keys.deliver(pend());
  await tick();
  keys.old = true;
  await g.remove();
  ok(g.state.phase === "ready" && g.state.added !== null && g.state.left === "sign_in" && keys.removed.length === 0 && /confirm that it's you/.test(REMOVE_LEFT.sign_in), "Remove without a recent sign-in: the machine is still there, and what to do is said");
  keys.old = "keys_left"; await g.remove();
  ok(g.state.phase === "ready" && g.state.added !== null && g.state.left === "keys_left" && keys.removed.length === 0 && /nothing was changed/.test(REMOVE_LEFT.keys_left), "…and where the files' keys can't be brought along: the same");
  keys.old = true;
  keys.old = false; keys.left = "failed";
  await g.finish();
  ok(g.state.added === null && g.state.left === "failed" && keys.removed.length === 1, "then removed, its last step not done: not finished");
  keys.left = null;
  await g.finish();
  ok(g.state.added === null && g.state.left === undefined && keys.removed.length === 1, "tried again: finished, nothing removed twice");
  keys.tokenUsed({ reservation: "res1", removed: null, text: "still there", left: "sign_in" });
  ok(g.state.phase === "warning" && g.state.left === "sign_in", "a warning whose removal waits for the sign-in says so");
  const again = [];
  keys.tokenUsed = async (r) => { again.push(r); };
  await g.finish();
  ok(again.join() === "res1", "and goes on with the same report");
}
{ // without E2E
  const a = api(), g = new GpuStart(null, a);
  ok(!g.consentShown, "no E2E: no consent words");
  await g.start("A40");
  ok(a.calls[0].intent === null && g.state.phase === "ready" && g.state.added === null, "no E2E: it just starts");
}
{ // dispose spends an unfinished intent and unsubscribes
  const keys = fakeKeys(), g = new GpuStart(keys, api());
  await g.start("A40");
  g.dispose();
  ok(keys.intents[0].spent && keys.listeners() === 0, "leaving while connecting spends N and stops listening");
}

if (failures > 0) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
