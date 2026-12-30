// ci: web-sync.1 order=67 runner=bun
// What a host answers when a browser of the account's was removed, or the host is forgotten, as the Agents page takes it
// (page/host-follow.ts, page/hosts.ts), without a browser: the hosts' connections, the page around it and its elements are
// stand-ins.
//   - a host that answers with an error to the removal still lets that browser in: "stays", never told or away;
//   - only the removed browsers' keys are sent, never the account's list; all of them, however many, in as many calls as the
//     host takes; and a host has done it only when its own list says so;
//   - a host forgotten that refuses, or gives no answer: a dialog in red, with what to type on that computer; one that did
//     it: a line at the page's foot, and no dialog; signed out meanwhile, the dialog goes.
//   - signed out: this browser's records of the account's hosts (sb-hosts-account, -alone, -let-in, -told) go too.
//   bun web/agents/test-agents-host-refusals.mjs
import { check } from "../../host/test/kit.mjs";

class Store { m = new Map(); getItem(k) { return this.m.get(k) ?? null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
globalThis.localStorage = new Store(); globalThis.sessionStorage = new Store();
globalThis.location = new URL("https://page.example/agents/");
globalThis.indexedDB = { open() { const r = {}; queueMicrotask(() => r.onerror?.({ preventDefault() {} })); return r; } };
globalThis.window = new EventTarget();
/** the page's connections, and what was said at its foot */
const page = (globalThis.page = { links: [], toasts: [] });
const STUBS = {
  "host-live": `export const allLinks = () => page.links, linkOf = (r) => page.links.find((L) => L.record.id === r.id) ?? {}, openLink = async () => false, tryAgain = () => {}, openings = new Set(), onRefused = new Set(), sayRefused = {};`,
  dom: `export const esc = (s) => s, toast = (t) => page.toasts.push(t);`,
  "by-invitation": `export const asWhom = "", HOSTS_INVITATION = "", invitation = () => null, whileThem = () => "";`,
  hooks: `export const hooks = { headerRender: [] };`,
  "host-install": `export const commandLine = () => "", RELEASE = "", tokenRoom = () => null;`,
  global: `export const justPaired = () => {}, sayApart = async () => true;`,
  "host-update": `export const versionLine = () => null;`,
  "ui-flag": `export const chooseNext = () => {}, uiNext = () => false;`,
  state: `export const hostAgents = null;`,
  "kept-files": `export const leftSaid = () => "";`,
};
Bun.plugin({ name: "page", setup(b) {
  b.onLoad({ filter: new RegExp(`/web/agents/page/(${Object.keys(STUBS).join("|")})\\.ts$`) }, (f) => ({ contents: STUBS[f.path.match(/([^/]+)\.ts$/)[1]], loader: "js" }));
} });
const { ok, done } = check("agents-host-refusals");
const { follow } = await import("./page/host-follow.ts");
const { forget } = await import("./page/hosts.ts");
const { openings } = await import("./page/host-live.ts");
const { metAs } = await import("../workspace/hostlink/hosts.ts");
const { forgetHosts, HOSTS_FORGOTTEN } = await import("../workspace/hostlink/sign-out.ts");
await new Promise((r) => setTimeout(r));

const key = (c) => c.repeat(43), ME = key("m"), GONE = key("g"), OTHER = key("o");
const lab = { id: "l".repeat(26), name: "Lab", key: key("L"), relay: undefined, paired: 1 };
let went = "done", conns = null, gone = [GONE];
follow({
  follows: true, ready: true, older: new Set(), left: [], otherKey: [], list: { hosts: [lab] },
  identity: async () => ({ of: "acct", key: ME, sig: "s" }), accepted() {}, unheard() {}, heard() {}, voucherFor: () => null, adder: () => null, alone: () => [],
  removedKeys: () => gone, onChange() {}, connect(c) { conns = c; }, forget: async (ids) => new Map(ids.map((i) => [i, went])),
});
/** What the page makes of a host's answers, and what it was sent. */
const told = async (answer, these = [GONE]) => {
  const sent = [], L = { record: lab, identities: true, notify: new Set(), state: new Set(), client: { call: async (m, p) => { sent.push([m, p]); return answer[m] ?? { result: {} }; } } };
  metAs.set(L.client, { channel: new Uint8Array(32), said: false });
  page.links = [L]; for (const f of openings) f(L);
  await new Promise((r) => setTimeout(r, 20));
  return { said: (await conns.tell(these)).get(lab.id), sent };
};
const dev = (identity, current = false) => ({ key: `k${identity[0]}`, kind: "browser", identity, current });
const warn = console.warn; console.warn = () => {};
const list = { result: { devices: [dev(ME, true), dev(OTHER)] } }, still = { result: { devices: [dev(ME, true), dev(GONE)] } };
const no = await told({ "device.refuse": { error: { code: 1, message: "only a device this host knows can do that" } }, "device.list": list });
ok(no.said === "stays", "a host that answers with an error to the removal: it still lets the browser in", no.said);
const kept = await told({ "device.refuse": { result: { removed: 0 } }, "device.list": still });
ok(kept.said === "stays", "…and so does one that took it, and lists the browser all the same", kept.said);
const lost = await told({ "device.refuse": { timeout: true }, "device.list": list });
ok(lost.said === "away", "no answer to it: not told", lost.said);
const early = await told({ "device.identify": { error: { code: 1, message: "no" } }, "device.list": list });
ok(early.said === "failed" && !early.sent.some(([m]) => m === "device.refuse"), "an error before it could be told: said to be that", early);
const did = await told({ "device.refuse": { result: { removed: 1 } }, "device.list": list });
ok(did.said === "told", "a host that did it: told", did.said);
const asked = [no, kept, lost, did].flatMap((x) => x.sent.filter(([m]) => m === "device.refuse").map(([, p]) => p));
ok(asked.length >= 4 && asked.every((p) => JSON.stringify(p) === JSON.stringify({ identities: [GONE] })), "only the removed browser's key is sent, and no list", asked);
// (one that was removed long after many others; the most a host takes at once: host/src/defaults.ts)
const { DEFAULTS } = await import("../../host/src/defaults.ts");
gone = [...Array.from({ length: 450 }, (_, i) => String(i).padStart(43, "x")), GONE];
const many = await told({ "device.refuse": { result: { removed: 0 } }, "device.list": still }), calls = many.sent.filter(([m]) => m === "device.refuse").map(([, p]) => p.identities);
ok(many.said === "stays" && calls.flat().join() === gone.join() && calls.every((l) => l.length <= DEFAULTS.maxRefused), "many removed: the host is told of every one, no more at once than it takes; one it still lists isn't said to be gone", [many.said, calls.map((l) => l.length)]);
gone = [];
const alone = await told({ "device.refuse": { result: { removed: 0 } }, "device.list": still });
ok(alone.said === "stays" && alone.sent.some(([m, p]) => m === "device.refuse" && p.identities.join() === GONE), "the browser that's asked about is told of and looked for, whatever else is known", alone);
gone = [GONE];
const mute = await told({ "device.refuse": { result: { removed: 1 } }, "device.list": { timeout: true } });
ok(mute.said === "away", "a host that doesn't say whom it knows: not said to have done it", mute.said);
console.warn = warn;

// ---- a host forgotten on this page
class El extends EventTarget {
  constructor(tag) { super(); this.tag = tag; this.kids = []; this.attrs = {}; this.open = false; }
  append(...k) { this.kids.push(...k); } setAttribute(k, v) { this.attrs[k] = v; } remove() { this.gone = true; }
  showModal() { this.open = true; } close() { if (this.open) { this.open = false; this.dispatchEvent(new Event("close")); } }
}
const body = new El("body");
globalThis.document = { createElement: (t) => new El(t), body, querySelectorAll: () => [] };
const forgot = async (how) => { went = how; body.kids = []; page.toasts = []; const r = await forget(lab), d = body.kids.find((k) => k.tag === "dialog"); return { r, d, red: d?.kids.find((k) => k.className === "bad")?.textContent, run: d?.kids.find((k) => k.tag === "pre")?.textContent, toasts: page.toasts }; };
const show = ({ d, ...x }) => ({ ...x, open: d?.open });
const refused = await forgot("refused");
ok(refused.r === true && refused.d?.open && /^Forgot Lab in your browsers, but it refused to remove one or more of them/.test(refused.red) && /current browsers\n.*current browsers remove CODE$/.test(refused.run) && !refused.toasts.length, "a host forgotten that refuses: a dialog in red, with what to type on that computer", show(refused));
refused.d?.kids.at(-1).kids[0].onclick();
ok(refused.d?.open === false && refused.d.gone, "…closed by Done");
const away = await forgot("away");
ok(away.d?.open && /It gave no answer/.test(away.red) && /remove CODE/.test(away.run), "…and one that gives no answer", show(away));
const unsure = await forgot("unsure");
ok(unsure.d?.open && /never said whose it is/.test(unsure.red) && /remove CODE/.test(unsure.run) && !unsure.toasts.length, "…and one that still accepts a browser it can't name", show(unsure));
window.dispatchEvent(new Event(HOSTS_FORGOTTEN));
ok(away.d?.open === false && away.d.gone, "signed out meanwhile: the dialog goes, with the host's name");
const yes = await forgot("done");
ok(!yes.d && yes.toasts.length === 1 && /^Forgot Lab: it answered that it no longer accepts your browsers\./.test(yes.toasts[0]), "a host that did it: a line at the foot, no dialog", show(yes));

// ---- chats of computers that haven't said what they have: each by its id, as two may have one name
{
  const S = await import("./page/host-state.ts"), down = { client: null, down: "no answer" }, old = { ...down, no: { text: "Lab needs an update before this browser can use it.", short: "Needs an update", update: true } };
  const on = { l1: down, l2: old, d: down, n: { client: null } }, of = (...l) => S.unheardOf?.(l.map((id) => ({ id, name: { l1: "Lab", l2: "Lab", d: "Desk", n: "New" }[id] })), (id) => on[id]);
  const u = of("l1", "l2", "n"), why = ["l1", "l2", "n", "other"].map((id) => u && S.whyUnheard(u, id)?.gone);
  ok(why.join() === "Lab is offline,Lab needs an update,," && u && S.whyUnheard(u, "n") && S.whyUnheard(u, "other") === null, "a bookmark on one of two computers with the same name, one offline, one that needs an update: what's so of its own", why);
  const said = [["l2", "d"], ["d"], ["l2"], ["n"]].map((l) => u && S.mayHave(of(...l)));
  ok(said.join("|") === "Lab needs an update, and Desk is offline. The chat may be there.|Desk is offline. The chat may be there.|Lab needs an update. The chat may be there.|", "a link to a chat that isn't here: every computer it may be on, the offline one too", said);
  const U = await import("./page/untold.ts"); let is = false, n = 0; U.onUntold.add(() => n++); const tell = U.untoldBy(() => is); tell(); is = true; tell(); tell(); is = false; tell(); tell();
  ok(n === 2 && U.untold() === "", "what a browser that hasn't been told of its computers says: told as it comes and as it goes, not each time it's looked at", n);
}

// ---- signed out: by the keys' own names, as a browser has them
const KEPT = ["sb-hosts-account-v1", "sb-hosts-alone-v1", "sb-hosts-let-in-v1", "sb-hosts-told-v1"];
localStorage.setItem(KEPT[0], JSON.stringify({ account: "acct", hosts: { [lab.id]: { paired: 1, at: 1, by: "b" } }, not: [] }));
localStorage.setItem(KEPT[1], JSON.stringify({ [lab.id]: 1 })); localStorage.setItem(KEPT[2], JSON.stringify(["b"])); localStorage.setItem(KEPT[3], JSON.stringify(["b"]));
void Promise.resolve(forgetHosts()).catch(() => {});
await new Promise((r) => setTimeout(r, 50));
ok(KEPT.every((k) => localStorage.getItem(k) === null), "signed out: nothing of the account's hosts stays in this browser", KEPT.filter((k) => localStorage.getItem(k) !== null));
done();
