// ci: web-sync.1 order=69 runner=bun
// What the Agents page says of a host that said no to this browser, without a browser (page/host-live.ts, host-follow.ts,
// host-state.ts, missing.ts as they are; the dialing, the account's list and the rest of the page are stand-ins):
//   - till the account's list is here, or it's known that none comes: "connecting", never "offline";
//   - too old to let this browser in: "needs an update", with the way to how; never "offline", also while it's asked again;
//   - one that only didn't answer: "offline", at once;
//   - a browser with no host, while another of the person's hasn't said whether it has any: how they come, till put away.
//   bun web/agents/test-agents-host-needs.mjs
import { readFileSync } from "node:fs";
import { check } from "../../host/test/kit.mjs";

class Store { m = new Map(); getItem(k) { return this.m.get(k) ?? null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }
globalThis.localStorage = new Store(); globalThis.sessionStorage = new Store();
globalThis.location = new URL("https://page.example/agents/");
globalThis.window = new EventTarget();
globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible", hidden: false, body: { classList: { toggle() {} } } });
/** how a host answers a dial, by its id; the timers of the page's own, run by hand */
const page = (globalThis.page = { dial: {}, updates: [] }), every = [];
globalThis.setInterval = (f, ms) => { every.push([f, ms]); return every.length; };
const STUBS = {
  hosts: `export const hostLinkAuth = {}, relaysFor = async () => [];`,
  global: `export const globalNow = () => null;`,
  memory: `export const openMemoryWindow = async () => {};`,
  state: `export const hostAgents = { panel: (id, view) => page.updates.push([id, view]) };`,
};
Bun.plugin({ name: "page", setup(b) {
  b.onLoad({ filter: new RegExp(`/web/agents/page/(${Object.keys(STUBS).join("|")})\\.ts$`) }, (f) => ({ contents: STUBS[f.path.match(/([^/]+)\.ts$/)[1]], loader: "js" }));
  b.onLoad({ filter: /\/web\/workspace\/hostlink\/hosts\.ts$/ }, (f) => ({ contents: readFileSync(f.path, "utf8").replace("export async function openHost(", "export const openHost = (r: any) => (globalThis as any).page.dial[r.id]();\nasync function dialed("), loader: "ts" }));
  b.onLoad({ filter: /\/web\/workspace\/hostlink\/sign-out\.ts$/ }, (f) => ({ contents: readFileSync(f.path, "utf8").replace(/export const ownerSettled = [^\n]*/, "export const ownerSettled = (): boolean => true;"), loader: "ts" }));
} });
const { ok, done } = check("agents-host-needs");
const { linkOf, openLink, placeNeeds } = await import("./page/host-live.ts");
const { follow, noAccountHosts, onAccountHosts } = await import("./page/host-follow.ts");
const { comingWords, connecting, filesAway, hostState, needsUpdate } = await import("./page/host-state.ts");
const { missing } = await import("./page/missing.ts"), { hideUntold, untold, UNTOLD } = await import("./page/untold.ts");
const { openBoards } = await import("./board/data.ts");
const { openMemory } = await import("./memory/data.ts");
const { HOSTS_KEY, OWNER_KEY } = await import("../workspace/hostlink/sign-out.ts");
const { SIGNED_IN_KEY } = await import("../workspace/signed-in.ts");
const pause = (ms = 0) => new Promise((r) => setTimeout(r, ms));
await pause();

localStorage.setItem(OWNER_KEY, "acct"); localStorage.setItem(SIGNED_IN_KEY, "acct");
const rec = (c, name) => ({ id: c.repeat(26), name, key: c.toUpperCase().repeat(43), relay: "wss://relay.example", paired: 1 });
const old = rec("a", "Lab"), away = rec("b", "Studio"), alone = rec("c", "Attic");
const keep = (...l) => localStorage.setItem(HOSTS_KEY, JSON.stringify(l));
keep(old, away, alone);
const NO = async () => ({ failed: "not paired", refused: true, reason: "unknown", takes: false });
page.dial = { [old.id]: NO, [away.id]: async () => ({ failed: "the host didn't answer" }), [alone.id]: NO };
const L = linkOf(old), S = linkOf(away), C = linkOf(alone), says = (l) => [hostState(l).word, comingWords(l), l.down ?? null];
const redrawn = { board: 0, memory: 0 };
const boards = openBoards({ hosts: () => [old], link: linkOf, open: async () => false, hide: { thread: () => false, note: () => false }, changed: () => redrawn.board++ });
const memory = openMemory({ hosts: () => [old], link: linkOf, open: async () => false, changed: () => redrawn.memory++, shown: () => true, hide: () => false });
boards.sync(); memory.sync();

// ---- before the account's list is here
await Promise.all([openLink(old, L, true), openLink(away, S, true), openLink(alone, C, true)]);
ok(L.refused && connecting(L) && says(L).join() === "connecting…,connecting…,", "a host said no, and the account's list isn't here yet: it's connecting", says(L));
ok(says(S)[0] === "offline" && says(S)[1] === "", "one that didn't answer is offline, at once", says(S));
ok(missing().some((m) => m.text === "Connecting to Lab…") && !missing().some((m) => /Lab isn't connected/.test(m.text)), "…and the bookmarks wait for it", missing());
ok(boards.get(old.id).coming === "connecting…" && memory.get(old.id).coming === "connecting…" && !boards.get(old.id).needs, "…the board and the notes too");

// ---- it is here: that host is too old for it
const F = {
  follows: true, ready: false, older: new Set(), left: [], otherKey: [], list: { hosts: [old] }, untold: false,
  identity: async () => null, accepted() {}, unheard() {}, heard() {}, voucherFor: () => null, adder: () => "Safari on Mac", alone: () => [], removedKeys: () => [], onChange(f) { this.tell = f; }, connect() {},
};
let drawn = 0; L.tried.add(() => drawn++);
await pause(300); // (the notes are drawn a moment later)
const before = { ...redrawn };
follow(F); await pause(300);
const WORDS = "Lab needs an update before this browser can use it. You can update it in “Safari on Mac”.";
ok(needsUpdate(L) && says(L).join("|") === `needs an update||${WORDS}` && L.no.by === "Safari on Mac" && drawn > 0, "the list came: it needs an update, said at once, and where", [says(L), L.no, drawn]);
ok(boards.get(old.id).needs === WORDS && memory.get(old.id).needs === WORDS && redrawn.board > before.board && redrawn.memory > before.memory, "…on the board and in the notes, drawn anew", [redrawn, before]);
const line = missing().find((m) => m.text === WORDS);
ok(!!line?.do && line.how?.says === "How to update", "…and in the bookmarks, with the way to how", missing());
line?.how?.run();
ok(JSON.stringify(page.updates) === JSON.stringify([[old.id, "updates"]]), "…which opens its window at its version", page.updates);
ok(placeNeeds(`machine:${old.id}`) === WORDS && !placeNeeds(`machine:${away.id}`) && !placeNeeds("browser"), "…and where a file of its is opened");
ok(says(C)[0] === "offline" && says(C)[2] === "not paired" && !needsUpdate(C), "one that isn't in the account's list: the host's own words then", says(C));

// ---- asked again by itself: updated meanwhile, it's no longer said to need it
let answer; page.dial[old.id] = () => new Promise((r) => { answer = r; });
const again = every.find(([, ms]) => ms === 30_000)?.[0];
again?.(); await pause(20);
ok(!!answer && !!L.opening && says(L)[0] === "needs an update" && says(L)[1] === "", "asked again now and then; meanwhile it still needs it", says(L));
const had = redrawn.board;
answer?.({ failed: "not paired", refused: true, reason: "unknown", takes: true }); await pause(20);
ok(!needsUpdate(L) && L.no?.short === "Doesn't know this browser yet", "…updated since: it doesn't know this browser yet", L.no);
ok(redrawn.board > had && boards.get(old.id).needs === "", "…and the board is drawn anew", [redrawn.board, had]);

// ---- nothing is known to come
F.follows = false; const late = rec("d", "Cellar"), D = linkOf(late); keep(late); page.dial[late.id] = NO;
await openLink(late, D, true);
ok(connecting(D), "said no with no list here: connecting");
noAccountHosts();
ok(!connecting(D) && says(D)[0] === "offline" && D.down === "not paired", "it's known that no list comes: the host's own words", says(D));

// ---- a browser with no host
F.follows = true; F.untold = true; keep();
let told = 0; onAccountHosts(() => told++);
ok(untold() && missing().some((m) => m.text === UNTOLD && m.do), "no host here, and another browser hasn't said: how they come", missing());
hideUntold();
ok(!untold() && told > 0 && !missing().some((m) => m.text === UNTOLD), "…put away: nowhere on the page any more", [untold(), told]);
localStorage.setItem(SIGNED_IN_KEY, "other");
ok(untold(), "…for that account: another one in this browser is told");
F.follows = false;
ok(untold() && missing().some((m) => m.text === UNTOLD), "the first list isn't here yet, and is long in coming: told too", missing());

// ---- a host's files while it isn't connected
{
  const copy = { time: Date.now() - 5 * 60_000 }, w = [[true, copy, false], [false, copy, false], [true, null, "older"], [true, null, false], [false, null, false], [false, null, "unsaid"], [false, null, "waits"]].map((x) => filesAway(...x));
  ok(/^needs an update · read only copy, 5 min/.test(w[0]) && /^offline · read only copy, 5 min/.test(w[1]) && /^needs an update · Cloud has an older copy/.test(w[2]) && w[3] === "needs an update" && w[4] === "offline", "it needs an update: said beside its saved copy too, with when that was saved", w);
  ok(/^offline · its copy in Cloud opens here once .* paired with it\. If there is none: “Look and copy…” in its menu$/.test(w[6]), "a copy whose key waits since a browser was removed: said, and what puts it right", w[6]);
  ok(/^offline · its copy in Cloud was saved by an older version of Sagebrush.*“Look and copy…” in its menu$/.test(w[5]), "a copy that doesn't say whose it is: why it isn't shown, and what to do", w[5]);
}
done();
