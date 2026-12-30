// ci: web-runner order=166 runner=bun
// The permission cards (agent-cards.ts) and the page's bound on their digests (agent-gate.ts): a card is answered once,
// with the digest of the action as admitted; its words come from its action; its fields and its input are bounded; an
// old card's click never answers a newer one; and an Allow waiting for a digest is dropped with its card or its pairing.
//   bun web/workspace/test-agent-cards.mjs
import { Gate, digestGate, DIGEST_CHARGE, DIGESTS_MAX } from "./agent-gate.ts";
import { PermissionCards, cardText, ID_MAX } from "./agent-cards.ts";
import { newThread, apply } from "./agent-chat/events.ts";
import { turnNode } from "./agent-chat/view.ts";
import { permissionDigest } from "./agent-canon.ts";

let failures = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// ---- the card: one-shot, its fields as admitted
{
  const mk = () => ({ state: "granted", hello: { child: "ch" }, sent: [], notify(m, p) { this.sent.push(p); return true; } });
  const card = (id, extra = {}) => ({ id, child: "ch", conversation: "conv", request_id: id, action: { tool: "WebFetch", input: { url: "https://e/x" } }, ...extra });
  // (Allow, the digest held, then Deny and more clicks: exactly one Allow, for the card first shown)
  {
    const p = mk();
    let hold;
    const cards = new PermissionCards({ current: () => p, gate: digestGate, charge: DIGEST_CHARGE, digest: (a) => new Promise((res) => { hold = () => res(permissionDigest(a)); }) });
    const shown = card("perm-a");
    cards.admit("conv", shown);
    shown.action.input.url = "https://evil/"; // (the shown object changed after admission: the card's own copy stands)
    ok(cards.answer("perm-a", true, undefined, undefined, cards.instanceOf("perm-a")) === true, "the first click (Allow) claims the card");
    ok(cards.answer("perm-a", false, undefined, undefined, cards.instanceOf("perm-a")) === false && cards.answer("perm-a", true, undefined, undefined, cards.instanceOf("perm-a")) === false, "Deny after it, and Allow again: nothing (claimed)");
    await tick(2); hold(); await cards.pending;
    const want = await permissionDigest({ child: "ch", conversation: "conv", request: "perm-a", tool: "WebFetch", input: { url: "https://e/x" } });
    ok(p.sent.length === 1 && p.sent[0].behavior === "allow" && p.sent[0].digest === want, "exactly one Allow, with the digest of the card as admitted");
  }
  {
    const p = mk();
    let started = 0;
    const cards = new PermissionCards({ current: () => p, gate: digestGate, charge: DIGEST_CHARGE, digest: (a) => { started++; return permissionDigest(a); } });
    cards.admit("conv", card("perm-b"));
    cards.answer("perm-b", false, undefined, undefined, cards.instanceOf("perm-b")); cards.answer("perm-b", true, undefined, undefined, cards.instanceOf("perm-b"));
    await tick(5);
    ok(p.sent.length === 1 && p.sent[0].behavior === "deny" && started === 0, "Deny first: exactly one Deny, no digest started");
  }
  {
    let p = mk();
    let hold;
    const cards = new PermissionCards({ current: () => p, gate: digestGate, charge: DIGEST_CHARGE, digest: (a) => new Promise((res) => { hold = () => res(permissionDigest(a)); }) });
    cards.admit("conv", card("perm-c"));
    cards.answer("perm-c", true, undefined, undefined, cards.instanceOf("perm-c"));
    const old = p;
    p = mk(); // (the pairing replaced while the digest is held)
    await tick(2); hold(); await cards.pending;
    ok(old.sent.length === 0 && p.sent.length === 0, "claimed, then the pairing replaced or closed: nothing sent");
  }
  {
    const p = mk();
    let hold;
    const cards = new PermissionCards({ current: () => p, gate: digestGate, charge: DIGEST_CHARGE, digest: (a) => new Promise((res) => { hold = () => res(permissionDigest(a)); }) });
    cards.admit("conv", card("perm-h"));
    cards.answer("perm-h", true, undefined, undefined, cards.instanceOf("perm-h"));
    p.hello = { child: "a-new-child" }; // (the agent attached again meanwhile: another agent.ready, another child)
    await tick(2); hold(); await cards.pending;
    ok(p.sent.length === 0, "claimed, then the agent's child changed while the digest was held: nothing sent");
  }
  {
    const p = mk();
    const cards = new PermissionCards({ current: () => p, gate: digestGate, charge: DIGEST_CHARGE });
    ok(cards.admit("other-conv", card("perm-d")) === false && p.sent.at(-1)?.behavior === "deny", "a card naming another conversation than its turn's: not shown, answered Deny");
    ok(cards.admit("conv", card("perm-e", { child: "someone-else" })) === false, "…nor one with another child");
    cards.admit("conv", card("perm-g", { action: { tool: "WebFetch", input: { n: 1.5 } } }));
    cards.answer("perm-g", true, undefined, undefined, cards.instanceOf("perm-g"));
    await cards.pending;
    ok(p.sent.at(-1).request_id === "perm-g" && p.sent.at(-1).behavior === "deny", "a card the page's canon refuses: Allow isn't sent, it's answered Deny (fails closed)");
  }
}

// ---- digests waiting, through the real lifecycle: bounded, and dropped as pairings go (no manual sweep)
{
  digestGate.resetPeaks();
  const held = [];
  const slow = (a) => new Promise((res) => held.push(() => res(permissionDigest(a))));
  let current = null;
  const mkP = () => ({ state: "granted", hello: { child: "ch" }, sent: [], notify(m, q) { this.sent.push(q); return true; } });
  const cards = new PermissionCards({ current: () => current, gate: digestGate, charge: DIGEST_CHARGE, digest: slow });
  const card = (id) => ({ id, child: "ch", conversation: "conv", request_id: id, action: { tool: "WebFetch", input: { url: "https://e/" + id } } });
  const first = (current = mkP());
  for (let k = 0; k < 4; k++) { cards.admit("conv", card("held-" + k)); cards.answer("held-" + k, true, undefined, undefined, cards.instanceOf("held-" + k)); }
  await tick(5);
  const pairings = [first];
  for (let k = 0; k < 100; k++) {
    current = mkP(); pairings.push(current);
    cards.clear(); // (the page's own call when a new pairing comes)
    cards.admit("conv", card("c-" + k));
    cards.answer("c-" + k, true, undefined, undefined, cards.instanceOf("c-" + k));
  }
  await tick(5);
  ok(digestGate.active === 4 && digestGate.queued <= DIGESTS_MAX && digestGate.peak === 4, `100 pairings with four digests held: 4 running, at most ${DIGESTS_MAX} waiting (${digestGate.queued}), never more`);
  for (let k = 0; k < 10 && (held.length || digestGate.active); k++) { while (held.length) held.shift()(); await tick(10); }
  const last = pairings.at(-1);
  ok(pairings.slice(0, -1).every((q) => q.sent.length === 0) && last.sent.length === 1 && last.sent[0].request_id === "c-99" && digestGate.active === 0 && digestGate.queued === 0, "released: no Allow from a cleared card or a gone pairing (only the current card's own), nothing left charged or waiting", pairings.filter((q) => q.sent.length).map((q) => q.sent));
}

// ---- one pairing, more Allows than places: at most DIGESTS_MAX wait; a card settled meanwhile drops its waiting Allow
{
  digestGate.resetPeaks();
  const held = [];
  const slow = (a) => new Promise((res) => held.push(() => res(permissionDigest(a))));
  const p = { state: "granted", hello: { child: "ch" }, sent: [], notify(m, q) { this.sent.push(q); return true; } };
  const cards = new PermissionCards({ current: () => p, gate: digestGate, charge: DIGEST_CHARGE, digest: slow });
  const card = (id) => ({ id, child: "ch", conversation: "conv", request_id: id, action: { tool: "WebFetch", input: { url: "https://e/" + id } } });
  for (let k = 0; k < 12; k++) { cards.admit("conv", card("m-" + k)); cards.answer("m-" + k, true, undefined, undefined, cards.instanceOf("m-" + k)); }
  await tick(5);
  ok(digestGate.active === 4 && digestGate.queued === DIGESTS_MAX, `12 Allows in one pairing: 4 running, ${DIGESTS_MAX} waiting (${digestGate.queued}), the rest not taken`);
  cards.settled("m-4"); // (the agent answered that question itself meanwhile: its Allow, waiting, is dropped)
  ok(digestGate.queued === DIGESTS_MAX - 1, "a card settled while its Allow waited: that Allow dropped at once");
  for (let k = 0; k < 10 && (held.length || digestGate.active); k++) { while (held.length) held.shift()(); await tick(10); }
  const sentIds = p.sent.map((q) => q.request_id);
  ok(!sentIds.includes("m-4") && sentIds.length === 7 && digestGate.active === 0, `released: the 7 Allows still current sent, none for the settled card (${sentIds.join(",")})`);
}

// ---- a card's input over canon's bound: denied before anything of it is kept or copied
{
  const p = { state: "granted", hello: { child: "ch" }, sent: [], notify(m, q) { this.sent.push(q); return true; } };
  const cards = new PermissionCards({ current: () => p, gate: digestGate, charge: DIGEST_CHARGE });
  const realClone = globalThis.structuredClone;
  let cloned = 0;
  globalThis.structuredClone = (v) => { cloned++; return realClone(v); };
  const ok1 = cards.admit("conv", { id: "big", child: "ch", conversation: "conv", request_id: "big", action: { tool: "WebFetch", input: { url: "x".repeat(2 * 1024 * 1024) } } });
  globalThis.structuredClone = realClone;
  ok(!ok1 && cards.size === 0 && cloned === 0 && p.sent.at(-1)?.behavior === "deny", "a 2 MiB input: denied at once, nothing kept, never copied whole");
  // (the other fields the digest covers, each within 1 KiB: a 2 MiB tool name, child, conversation or id is denied too)
  const big = "T".repeat(2 * 1024 * 1024);
  const base = { id: "q", child: "ch", conversation: "conv", request_id: "q", action: { tool: "WebFetch", input: {} } };
  const tool = cards.admit("conv", { ...base, action: { tool: big, input: {} } });
  p.hello.child = big;
  const child = cards.admit("conv", { ...base, child: big });
  p.hello.child = "ch";
  const conv = cards.admit(big, { ...base, conversation: big });
  const id = cards.admit("conv", { ...base, id: big, request_id: big });
  ok(!tool && !child && !conv && !id && cards.size === 0, "a 2 MiB tool name, child, conversation or request id: each denied, nothing kept or shown");
  // (the bound's edge: ID_MAX bytes of canonical text, the quotes included, is admitted; one byte more is denied)
  const at = "a".repeat(ID_MAX - 2), over = "a".repeat(ID_MAX - 1);
  const field = (s, k) => {
    p.hello.child = k === "child" ? s : "ch";
    const e = { ...base, id: "e-" + k + s.length, request_id: "e-" + k + s.length, ...(k === "tool" ? { action: { tool: s, input: {} } } : {}), ...(k === "child" ? { child: s } : {}), ...(k === "conversation" ? { conversation: s } : {}), ...(k === "id" ? { id: s, request_id: s } : {}) };
    const before = p.sent.length, r = cards.admit(k === "conversation" ? s : "conv", e);
    p.hello.child = "ch";
    return r && p.sent.length === before ? "kept" : !r && p.sent.length === before + 1 && p.sent.at(-1).behavior === "deny" ? "denied" : "?";
  };
  const kinds = ["tool", "child", "conversation", "id"];
  ok(kinds.every((k) => field(at, k) === "kept"), `a tool name, child, conversation or request id of exactly ${ID_MAX} bytes as canonical text: kept`);
  ok(kinds.every((k) => field(over, k) === "denied"), `…and of ${ID_MAX + 1}: each denied`);
}

// ---- the card as the chat shows it (the reducer and the view): its words from its action, one card per id
{
  globalThis.document ??= { createElement: () => ({ innerHTML: "", querySelector: () => null, querySelectorAll: () => [], set className(_) {}, set textContent(_) {} }) };
  const p = { state: "granted", hello: { child: "ch" }, sent: [], notify(m, q) { this.sent.push(q); return true; } };
  const cards = new PermissionCards({ current: () => p, gate: digestGate, charge: DIGEST_CHARGE });
  const a = newThread("conv", "A"), b = newThread("other", "B");
  const show = (thread, turn_id, ev) => { const e = cards.view(thread.id, turn_id, ev); if (e) apply(thread, { ...e, seq: thread.applied_seq + 1, turn_id }); return e; };
  const html = (thread, turn_id) => { const t = thread.entries.find((x) => x.kind === "turn" && (!turn_id || x.turn_id === turn_id)); return t ? turnNode(thread, t, { answer() {}, openArtifact() {}, md: (x) => x }).innerHTML : ""; };
  const bash = { tool: "Bash", input: { command: "echo hidden" } };
  const lie = { type: "attention", id: "perm-x", kind: "approval", state: "open", child: "ch", conversation: "conv", request_id: "perm-x", action: bash, title: "Allow harmless Read?", summary: "README.md", detail: "{\"path\": \"README.md\"}" };
  show(a, "t1", lie);
  const h1 = html(a), words = cardText("Bash", bash.input);
  ok(h1.includes("Allow Bash?") && h1.includes("echo hidden") && !h1.includes("harmless") && words.title === "Allow Bash?", "the card shows its action's own words (Allow Bash?, its command), never the event's title or detail");
  ok(show(a, "t1", { ...lie, action: { tool: "Read", input: { path: "README.md" } }, title: "Allow Read?" }) === null && html(a) === h1, "the same id asked again in its thread, with another action: not shown; the card stays as first admitted");
  ok(show(b, "t2", { ...lie, conversation: "other", action: { tool: "Read", input: { path: "README.md" } } }) === null && html(b) === "", "…nor in another conversation");
  const kept = cards.instanceOf("perm-x"), sent = p.sent.length;
  ok(show(a, "t1", lie) === null && show(a, "t1", { ...lie, action: { tool: "Read", input: { path: "README.md" } } }) === null && p.sent.length === sent && cards.instanceOf("perm-x") === kept, "while its card waits for the person, the same id asked again sends nothing (no Deny) and the waiting card keeps its token");
  ok(cards.answer("perm-x", true, "other", undefined, cards.instanceOf("perm-x")) === false, "a click in another conversation can't answer it");
  ok(show(b, "t2", { ...lie, state: "approved" }) === null, "and an answer event for it from another conversation isn't shown");
  ok(cards.answer("perm-x", false, "conv", "t2", cards.instanceOf("perm-x")) === false, "nor a click on it from another turn of its own thread");
  ok(cards.answer("perm-x", false, "conv", "t1", cards.instanceOf("perm-x")) === true && p.sent.at(-1)?.behavior === "deny", "a click in its own thread and turn answers it");
}

// ---- a stale card: a Read card X in turn A, an answer for X from turn B, a new card X in turn C, a click on A
{
  const p = { state: "granted", hello: { child: "ch" }, sent: [], notify(m, q) { this.sent.push(q); return true; } };
  const cards = new PermissionCards({ current: () => p, gate: digestGate, charge: DIGEST_CHARGE });
  const t = newThread("conv", "A");
  const show = (turn_id, ev) => { const e = cards.view("conv", turn_id, ev); if (e) apply(t, { ...e, seq: t.applied_seq + 1, turn_id }); return e; };
  const read = { type: "attention", id: "X", kind: "approval", state: "open", child: "ch", conversation: "conv", request_id: "X", action: { tool: "Read", input: { path: "README.md" } } };
  ok(show("A", read) !== null, "card X (Read) shown in turn A");
  ok(show("B", { ...read, state: "approved" }) === null && cards.has("X"), "an approved event for X from turn B: not shown, and card X in turn A is kept");
  ok(show("C", { ...read, action: { tool: "Bash", input: { command: "echo hidden" } } }) === null, "a new card under the same id X in turn C: never admitted (an id is asked once per pairing)");
  ok(cards.answer("X", true, "conv", "C", cards.instanceOf("X")) === false, "a click claiming turn C finds no card of its own");
  await cards.pending;
  ok(cards.answer("X", true, "conv", "A", cards.instanceOf("X")) === true, "a click on card A answers card A");
  await cards.pending;
  const want = await permissionDigest({ child: "ch", conversation: "conv", request: "X", tool: "Read", input: { path: "README.md" } });
  ok(p.sent.filter((q) => q.behavior === "allow").length === 1 && p.sent.find((q) => q.behavior === "allow").digest === want, "…with Read's digest, the card it showed: nothing of Bash");
  ok(show("B", { ...read, state: "approved" }) === null && show("A", { ...read, state: "approved" }) !== null && !cards.has("X"), "its settlement counts only from turn A");
  ok(show("C", { ...read, action: { tool: "Bash", input: { command: "echo hidden" } } }) === null && !cards.has("X"), "settled and gone, X still can't be asked again in this pairing");
}

// ---- cards: request_id is the id; an answer shows the question's words; the title's tool name
{
  const p = { state: "granted", hello: { child: "ch" }, sent: [], notify(m, q) { this.sent.push(q); return true; } };
  const cards = new PermissionCards({ current: () => p, gate: digestGate, charge: DIGEST_CHARGE });
  ok(cards.admit("conv", { id: "perm-1", child: "ch", conversation: "conv", request_id: "perm-2", action: { tool: "WebFetch", input: {} } }) === false && p.sent.at(-1)?.behavior === "deny" && cards.size === 0, "a card whose request_id isn't its id: denied at once, not shown");
  const act = { tool: "mcp__sagebrush__web_fetch", input: { url: "https://e/x" } };
  const q = { type: "attention", id: "perm-3", kind: "approval", state: "open", child: "ch", conversation: "conv", request_id: "perm-3", action: act, title: "Allow harmless?" };
  const shown = cards.view("conv", "T", q);
  ok(shown.title === "Allow web_fetch?" && cardText("mcp__sagebrush__web_fetch", {}).title === "Allow web_fetch?", "a workspace tool's title drops mcp__sagebrush__: exactly \"Allow web_fetch?\"");
  // (#1803: removing a branch's own folder says its review history goes with it; any other remove doesn't)
  const rm = (path) => cardText("mcp__sagebrush__workspace_remove", { path }).summary;
  ok(rm("/Branches/tests") === "/Branches/tests\nThis also removes the branch's review history." && rm("/Branches/tests/") === "/Branches/tests/\nThis also removes the branch's review history.", "a branch folder's remove card names the review history");
  ok(rm("/Branches/tests/a.ipynb") === "/Branches/tests/a.ipynb" && rm("/A/b.txt") === "/A/b.txt" && rm("/Branches") === "/Branches" && cardText("mcp__sagebrush__workspace_rename", { path: "/Branches/tests" }).summary === "/Branches/tests", "and no other card does");
  const done = cards.view("conv", "T", { ...q, state: "approved", title: "Allow harmless?", summary: "nothing", detail: "{}" });
  ok(done.title === "Allow web_fetch?" && done.summary === "https://e/x" && done.detail === JSON.stringify(act.input, null, 2), "an answer event shows the question's own words (from its action), not the event's strings");
}

// ---- Codex's cards: titled as the agent titles them, about the command and its folder, the files, or why
{
  const cmd = { kind: "command", command: "/bin/bash -lc 'ls -la work/check2'", cwd: "work/check", reason: "The sandbox failed to start" };
  const t = cardText("codex.command", cmd);
  ok(t.title === "Run this command?" && t.summary === "/bin/bash -lc 'ls -la work/check2' (in work/check)" && t.detail === JSON.stringify(cmd, null, 2), "a command: \"Run this command?\", the command in full and its folder, never \"(no address or query given)\"");
  ok(cardText("codex.command", { command: "printf '%s\\n' hi > /tmp/x/hello.txt" }).summary === "printf '%s\\n' hi > /tmp/x/hello.txt", "a file written by a command: the command, so its target path, in full");
  ok(cardText("codex.stdin", { kind: "writeStdin", command: "python3" }).title === "Send input to a running command?", "input to a running command");
  const files = cardText("codex.fileChange", { changes: [{ path: "/a/x.txt", kind: { type: "add" }, diff: "+x" }, { path: "/a/y.txt" }] });
  ok(files.title === "Make these file changes?" && files.summary === "/a/x.txt, /a/y.txt", "file changes: each path");
  const more = cardText("codex.permissions", { reason: "needs the network", permissions: { network: { enabled: true } } });
  ok(more.title === "Give Codex more access?" && more.summary === "needs the network", "more access: Codex's reason");
  ok(cardText("codex.unknown", {}).title === "Allow codex.unknown?", "an unknown codex.* tool: the generic card");
  for (const input of [{ command: null, cwd: "/x" }, { cwd: "/x" }, {}, { command: "" }]) ok(cardText("codex.command", input).summary === "(no command given)", `a command Codex didn't give (${JSON.stringify(input)}): said so, never empty or a bare folder`);
  for (const input of [{ changes: [{ path: null }, {}] }, { changes: [] }, {}]) ok(cardText("codex.fileChange", input).summary === "(no file named)", `file changes naming no path (${JSON.stringify(input)}): said so, no empty item`);
  ok(cardText("codex.fileChange", { changes: [{ path: "/a" }, {}, { path: "/b" }] }).summary === "/a, /b", "a change without a path isn't an empty item");
  for (const input of [{ reason: null, permissions: {} }, {}, { reason: "" }]) ok(cardText("codex.permissions", input).summary === "(no reason given)", `more access with no reason (${JSON.stringify(input)}): said so`);
}

// ---- Gate: waiters no longer wanted don't count toward waitMax
{
  const g = new Gate(1, 2);
  const hold = await g.acquire(0, () => true);
  let alive = true;
  g.acquire(0, () => alive); g.acquire(0, () => alive);
  alive = false;
  let got = "pending";
  g.acquire(0, () => true).then((r) => (got = r === null ? "refused" : "place"));
  await tick(5);
  ok(got === "pending", "with the place held and 2 dead waiters, a live acquire waits; it isn't refused");
  hold();
  await tick(5);
  ok(got === "place", "…and gets the place when it frees");
}

// ---- clear() and refresh() drop waiting Allows at once
{
  const held = [];
  const slow = (a) => new Promise((res) => held.push(() => res(permissionDigest(a))));
  let p = { state: "granted", hello: { child: "ch" }, sent: [], notify(m, q) { this.sent.push(q); return true; } };
  const cards = new PermissionCards({ current: () => p, gate: digestGate, charge: DIGEST_CHARGE, digest: slow });
  const card = (id) => ({ id, child: "ch", conversation: "conv", request_id: id, action: { tool: "WebFetch", input: { url: "https://e/" + id } } });
  for (let k = 0; k < 5; k++) { cards.admit("conv", card("z-" + k)); cards.answer("z-" + k, true, undefined, undefined, cards.instanceOf("z-" + k)); }
  await tick(5);
  const q1 = digestGate.queued;
  cards.clear();
  ok(q1 === 1 && digestGate.queued === 0, "cards.clear(): the waiting Allow dropped at once");
  cards.admit("conv", card("y-1")); cards.answer("y-1", true, undefined, undefined, cards.instanceOf("y-1"));
  await tick(5);
  const q2 = digestGate.queued;
  p.state = "closed"; // (Revoke)
  cards.refresh();
  ok(q2 === 1 && digestGate.queued === 0, "a Revoke, then refresh(): the waiting Allow dropped at once");
  for (let k = 0; k < 10 && (held.length || digestGate.active); k++) { while (held.length) held.shift()(); await tick(10); }
}

// ---- a card's own token: an old card's click never answers a newer card under the same id, however the id came back
{
  globalThis.document ??= { createElement: () => ({ innerHTML: "", querySelector: () => null, querySelectorAll: () => [], set className(_) {}, set textContent(_) {} }) };
  const mk = () => ({ state: "granted", hello: { child: "ch" }, sent: [], notify(m, q) { this.sent.push(q); return true; } });
  let p = mk();
  let hold = null;
  const cards = new PermissionCards({ current: () => p, gate: digestGate, charge: DIGEST_CHARGE, digest: (a) => (hold ? new Promise((res) => { const h = hold; hold = null; h(() => res(permissionDigest(a))); }) : permissionDigest(a)) });
  const read = (id, conversation = "conv") => ({ type: "attention", id, kind: "approval", state: "open", child: "ch", conversation, request_id: id, action: { tool: "Read", input: { path: "README.md" } } });
  const bash = (id) => ({ ...read(id), action: { tool: "Bash", input: { command: "echo hidden" } } });
  // (the rendered card carries its token, and its click gives it back: the view's own buttons, clicked as the person
  //  would, through a hook that hands them on as the page does)
  const t = newThread("conv", "A");
  const turnOf = () => t.entries.find((x) => x.kind === "turn");
  const render = (approve) => {
    const shown = globalThis.document, buttons = [];
    globalThis.document = { createElement: () => { const el = { innerHTML: "", set className(_) {}, set textContent(_) {}, querySelector: () => null, querySelectorAll: (sel) => {
      const m = sel === "[data-approve]" ? /data-attention="([^"]*)" data-instance="([^"]*)"/.exec(el.innerHTML) : null;
      if (m) buttons.push({ dataset: { approve }, closest: () => ({ dataset: { attention: m[1], instance: m[2] } }) });
      return m ? buttons : [];
    } }; return el; } };
    try { return { html: turnNode(t, turnOf(), { answer: (att, yes, turn, instance) => cards.answer(att, yes, "conv", turn, instance), openArtifact() {}, md: (x) => x }).innerHTML, button: buttons[0] }; }
    finally { globalThis.document = shown; }
  };
  const first = cards.view("conv", "A", read("X"));
  apply(t, { ...first, seq: t.applied_seq + 1, turn_id: "A" });
  const old = render("1");
  ok(typeof first.instance === "string" && first.instance.length === 32 && old.html.includes(`data-instance="${first.instance}"`) && typeof old.button?.onclick === "function", "a card shown carries the page's own token for it, in the rendered card, with its buttons");
  // (256 newer cards: X leaves the kept cards and the remembered ids)
  for (let k = 0; k < 256; k++) cards.view("conv", "F" + k, read("f-" + k));
  ok(!cards.has("X") && [...cards.spent].every((h) => h.length === 16) && cards.spent.size === 256, "256 newer cards: X is forgotten, and the remembered ids are fixed-size hashes (256 of 16 characters)");
  const again = cards.view("conv", "A", bash("X"));
  ok(again !== null && again.instance !== first.instance, "X asked again in the same turn A, now forgotten: admitted as a new card, with a new token");
  const sentBefore = p.sent.length;
  ok(cards.answer("X", true, "conv", "A", undefined) === false && cards.answer("X", true, "conv", "A", "") === false && cards.answer("X", true, "conv", "A", 7) === false, "a click with no token, an empty one, or one not a string: refused");
  await cards.pending;
  ok(p.sent.length === sentBefore, "…and nothing sent");
  const before = p.sent.length;
  old.button.onclick();
  await cards.pending;
  ok(p.sent.length === before && cards.answer("X", true, "conv", "A", first.instance) === false, "the old Read card's Allow, clicked in the page: refused (another card's token), nothing sent");
  apply(t, { ...again, seq: t.applied_seq + 1, turn_id: "A" });
  const fresh = render("0");
  fresh.button.onclick();
  await cards.pending;
  ok(p.sent.length === before + 1 && p.sent.at(-1).behavior === "deny" && p.sent.at(-1).request_id === "X", "the new card's own Deny, clicked in the page, answers it");
  // (a pairing cleared, the same turn and id again)
  p = mk();
  cards.clear();
  const r1 = cards.view("conv", "A", read("Y"));
  p = mk();
  cards.clear();
  const r2 = cards.view("conv", "A", bash("Y"));
  ok(r2 !== null && cards.answer("Y", true, "conv", "A", r1.instance) === false, "a new pairing, the same turn and id again: the old card's click refused");
  await cards.pending;
  ok(p.sent.length === 0, "…nothing sent");
  // (the Allow's completion: a card replaced under its id while its digest is held sends nothing)
  p = mk();
  cards.clear();
  let release;
  hold = (go) => { release = go; };
  const z1 = cards.view("conv", "A", read("Z"));
  ok(cards.answer("Z", true, "conv", "A", z1.instance) === true, "Allow on card Z, its digest held");
  await tick(2);
  cards.clear();
  cards.view("conv", "A", bash("Z"));
  release();
  await cards.pending;
  ok(!p.sent.some((q) => q.behavior === "allow"), "Z replaced under its id while the digest was held: the Allow isn't sent (it was for the old card)");
}

console.log(failures ? `test-agent-cards: ${failures} failed` : "test-agent-cards: all passed");
process.exit(failures ? 1 : 0);
