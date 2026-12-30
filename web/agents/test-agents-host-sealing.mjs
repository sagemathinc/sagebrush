// ci: web-sync.1 order=68 runner=bun
// When the Agents page seals what opens a host's saved folder under the account's keys (page/host-drive.ts), without a
// browser: the host's connection, the site, this browser's store and the keys themselves (hostlink/copy-keys.ts, which has
// a suite of its own) are stand-ins.
//   - as the host gives it, if the site has that very copy for that host; not otherwise, nor when the site doesn't answer;
//   - not while nobody is known to be signed in; then as soon as the account is;
//   - once it's sealed, or something else is, it isn't tried again; after a sign-in that was too old, or a failure, it is;
//   - for another account, anew; and nothing of it while signed out.
// And the copies whose host isn't paired here, opened with those keys: shown by the name the copy says, not a paired
// host's, not one that isn't opened, and none once the person signed out or another came in meanwhile.
//   bun web/agents/test-agents-host-sealing.mjs
import { check } from "../../host/test/kit.mjs";

class Store { m = new Map(); getItem(k) { return this.m.get(k) ?? null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
globalThis.localStorage = new Store(); globalThis.sessionStorage = new Store();
globalThis.location = new URL("https://page.example/agents/");
globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible" });
globalThis.window = new EventTarget();
globalThis.indexedDB = { open() { const r = {}; queueMicrotask(() => r.onerror?.({ preventDefault() {} })); return r; } };
const LAB = "l".repeat(26), V = "v_aaaaaaaaaaaaaaaaaaaaaa", W = "v_bbbbbbbbbbbbbbbbbbbbbb";
const page = (globalThis.page = { sealed: [], how: "sealed", opens: {}, about: {}, onLook: null, marks: new Map(), kept: new Map(), L: null });
const STUBS = {
  "agents/page/dom": `export const toast = () => {};`,
  "workspace/hostlink/host-copy": `export const DRIVE_API = "/api/drive/v1/", hostCopy = (host) => ({ home: () => null, look: async () => { await page.onLook?.(); return page.about[host] ? { time: 1 } : null; }, about: () => page.about[host] ?? null, older: () => false, forget() {} });`,
  "agents/page/hosts": ``,
  "agents/page/host-live": `export const linkOf = () => page.L, openLink = async () => false;`,
  "workspace/hostlink/copy-access": `export const accessStore = () => ({ get: async (h) => page.kept.get(h) ?? null, put: async (h, a) => void page.kept.set(h, a), saw: async () => {}, mark: async (h, m) => void page.marks.set(h, m), marked: async (h) => page.marks.get(h) ?? null, drop: async (h) => void page.kept.delete(h), keepOnly: async () => {} });`,
  "workspace/hostlink/copy-keys": `export const copyKeys = ({ account }) => ({ seal: async (...a) => { page.sealed.push([account, ...a]); return page.how; }, open: async (h) => { if (page.opens[h] === "waits") throw Object.assign(new Error("no"), { why: "older_epoch_unseen" }); return page.opens[h] ?? null; } });`,
};
Bun.plugin({ name: "page", setup(b) {
  b.onLoad({ filter: new RegExp(`/web/(${Object.keys(STUBS).join("|")})\\.ts$`) }, (f) => ({ contents: STUBS[f.path.match(/\/web\/(.+)\.ts$/)[1]], loader: "js" }));
} });
let hosts = [{ host: LAB, volume: V, on: true }], answers = true;
globalThis.fetch = async () => { if (!answers) throw new Error("no answer"); return Response.json({ limit: 5, hosts }); };

const { ok, done } = check("agents-host-sealing"), soon = () => new Promise((r) => setTimeout(r, 25));
const { HOSTS_FORGOTTEN, HOSTS_KEY, OWNER_KEY } = await import("../workspace/hostlink/sign-out.ts"), { SIGNED_IN_KEY } = await import("../workspace/signed-in.ts");
const { copyOf, followDrive, savedElsewhere, savedHost, keyedCopy } = await import("./page/host-drive.ts"), { setAccountHere, accountChanged } = await import("./page/account-here.ts");
const record = { id: LAB, name: "Lab", key: "L".repeat(43), port: 7000, paired: 1 };
localStorage.setItem(HOSTS_KEY, JSON.stringify([record]));
const signIn = (who) => { localStorage.setItem(OWNER_KEY, who); localStorage.setItem(SIGNED_IN_KEY, who); };
let gives = V, off = null;
/** The host connected anew; what was sealed by that. */
const connect = async () => {
  off?.(); page.sealed = [];
  const result = { "drive.status": () => ({ on: true, state: "saved", site: location.origin, volume: gives, folder: "/home/a/work" }), "fs.home": () => ({ home: "/home/a" }), "drive.access": () => ({ volume: gives, password: "made-up", folder: "/home/a/work", generation: 1 }) };
  page.L = { record, gen: Math.random(), state: new Set(), notify: new Set(), client: { call: async (m) => ({ result: result[m]() }) } };
  off = followDrive(record); await soon();
  return page.sealed;
};
/** The page's record of the site and of what was sealed, gone, as at a sign-out. */
const anew = () => window.dispatchEvent(new Event(HOSTS_FORGOTTEN));

signIn("a");
ok((await connect()).length === 0 && page.kept.get(LAB)?.password === "made-up", "the account isn't known on this page yet: the host's word is kept here, and nothing is sealed", page.sealed);
page.how = "sign_in"; setAccountHere("a"); await soon();
ok(JSON.stringify(page.sealed) === JSON.stringify([["a", LAB, V, "made-up"]]), "once it is: sealed for that account, that host and that copy", page.sealed);
page.sealed = []; page.how = "failed"; accountChanged(); await soon();
ok(page.sealed.length === 1, "a sign-in that was too old: tried again as the account's keys change", page.sealed);
page.how = "sealed"; ok((await connect()).length === 1, "it failed: tried again as the host is connected anew", page.sealed);
accountChanged(); ok((await connect()).length === 0, "sealed: not again", page.sealed);
anew(); gives = W; ok((await connect()).length === 0, "another copy than the site has for that host: not sealed", page.sealed);
hosts = []; anew(); gives = V; ok((await connect()).length === 0, "a host the site has no copy of: not sealed", page.sealed);
answers = false; anew(); ok((await connect()).length === 0, "the site doesn't answer: not sealed", page.sealed);
answers = true; hosts = [{ host: LAB, volume: V, on: true }]; page.how = "other"; anew();
ok((await connect()).length === 1 && (await connect()).length === 0, "something else is sealed for it: left so, and not tried again", page.sealed);
signIn("b"); page.how = "sealed"; page.sealed = []; setAccountHere("b"); await soon();
ok(page.sealed.length === 1 && page.sealed[0][0] === "b", "another account: under its own keys", page.sealed);
anew(); localStorage.setItem(SIGNED_IN_KEY, ""); page.sealed = []; accountChanged(); await soon();
ok(page.sealed.length === 0 && (await connect()).length === 0, "signed out: nothing is sealed", page.sealed);

// ---- the copies of hosts that aren't paired here
const FAR = "f".repeat(26), SHUT = "s".repeat(26);
const fresh = async (who) => { anew(); signIn(who); setAccountHere(who); await soon(); };
hosts = [{ host: LAB, volume: V, on: true }, { host: FAR, volume: W, on: true }, { host: SHUT, volume: V, on: true }];
page.opens = { [LAB]: "made-up", [FAR]: "made-up too" };
page.about = { [FAR]: { name: "Far box", folder: "/home/a/far", home: "/home/a", generation: 3, at: 9 } };
await fresh("a");
const l = await savedElsewhere();
ok(JSON.stringify(l) === JSON.stringify([{ id: FAR, name: "Far box", key: "", paired: 0 }]) && savedHost(FAR)?.name === "Far box" && savedHost(LAB) === null && savedHost(SHUT) === null, "a copy whose host isn't paired here, opened with the account's keys: shown, by the name it says", l);
const own = page.kept.get(LAB); page.kept.set(LAB, { ...own, volume: W }); page.about[LAB] = { ...page.about[FAR], name: "Lab" };
const l2 = await savedElsewhere();
ok(l2.map((r) => r.id).join() === FAR && keyedCopy(LAB) === V && savedHost(LAB) === null, "a paired host with a later copy than the one it gave this browser: opened with the account's keys, in its own place", [l2, keyedCopy(LAB)]);
page.kept.set(LAB, own); delete page.about[LAB];
for (const [what, leave] of [["signed out", () => localStorage.setItem(SIGNED_IN_KEY, "")], ["another account in", () => { signIn("b"); setAccountHere("b"); }]]) {
  await fresh("a"); page.onLook = () => { page.onLook = null; leave(); };
  const l = await savedElsewhere(); await soon();
  ok(JSON.stringify(l) === "[]" && (what === "signed out" || keyedCopy(FAR) === ""), `${what} while they're looked at: none is shown`, l);
}
{
  page.onLook = null; page.opens[SHUT] = "waits"; await fresh("a");
  const l = await savedElsewhere();
  ok(l.map((r) => r.id).sort().join() === [FAR, SHUT].sort().join() && copyOf(SHUT).older() === "waits" && copyOf(FAR).older() !== "waits" && savedHost(SHUT) === null, "a copy whose key isn't sealed again since a browser was removed: a place that says so, and opens nothing", l);
  delete page.opens[SHUT]; await savedElsewhere();
  ok(copyOf(SHUT).older() !== "waits", "(…and no more once it is)");
}
answers = false; await fresh("a");
ok((await savedElsewhere()) === null, "the site doesn't say: not known, never none");
done();
