// ci: web-sync.1 order=70 runner=bun
// The places in Files of hosts' copies saved in Cloud (page/host-files.ts and page/host-drive.ts, over the real
// hostlink/host-location.ts, host-copy.ts, copy-access.ts and sign-out.ts), in a tab that isn't the one the person
// signs out in:
//   - with no host paired, a sign-out or another account's sign-in in another tab: the place goes at once, with its open
//     files, its names and what opens it; a read on its way gives nothing, and nothing brings it back;
//   - a copy named as a paired host is: the host's address stays the host's, and the copy has one of its own.
// IndexedDB, the site, the reader of a copy and the account's keys are stand-ins.
//   bun web/agents/test-agents-host-places.mjs
import { check } from "../../host/test/kit.mjs";
import { sealAbout } from "../../host/src/drive/about.ts";
import { dbs } from "../workspace/hostlink/idb-stand-in.mjs";

class Store { m = new Map(); getItem(k) { return this.m.get(k) ?? null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } }
globalThis.localStorage = new Store(); globalThis.sessionStorage = new Store();
globalThis.location = new URL("https://page.example/agents/");
globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible" });
globalThis.window = new EventTarget();
const page = (globalThis.page = { dropped: [], reading: null });
const STUBS = {
  "agents/page/dom": `export const toast = () => {};`,
  "agents/page/ui-flag": `export const uiNext = () => true;`,
  "agents/page/hosts": ``,
  "agents/page/place-views": `export const keepTexReady = () => {};`,
  "agents/page/home": `export const dropTabsOf = (of, all) => void page.dropped.push(["tabs", of("machine:x"), all]), dropFilesBeside = (of) => void page.dropped.push(["beside", of("machine:x")]), unnameHosts = () => void page.dropped.push(["names"]);`,
  "agents/page/host-live": `import { hostRecords } from "../../workspace/hostlink/hosts";
    export const onOurs = new Set(), ourHosts = () => hostRecords(), dropLink = () => {}, openLink = async () => false;
    export const linkOf = (r) => ({ record: r, letGo: new Set(), state: new Set(), notify: new Set(), client: null });
    export const hostConn = () => ({ online: () => false, ensure: async () => { throw new Error("offline"); }, call: async () => ({ closed: { code: 1000, reason: "" } }), onNotify: () => () => {}, onState: () => () => {} });`,
  "workspace/hostlink/copy-keys": `export const copyKeys = () => ({ seal: async () => "sealed", open: async () => "made-up" });`,
};
Bun.plugin({ name: "page", setup(b) {
  b.onLoad({ filter: new RegExp(`/web/(${Object.keys(STUBS).join("|")})\\.ts$`) }, (f) => ({ contents: STUBS[f.path.match(/\/web\/(.+)\.ts$/)[1]], loader: "js" }));
  b.onLoad({ filter: /\/web\/workspace\/hostlink\/host-copy\.ts$/ }, async (f) => ({ loader: "ts", contents: (await Bun.file(f.path).text()).replace("load().then((m) => m.openCopy(", "Promise.resolve(page).then((m) => m.openCopy(") }));
} });
page.openCopy = async () => ({
  at: async () => page.at, past: async () => null,
  list: async (dir) => (dir ? [] : [{ name: "secret.txt", type: "file", size: 3, mtime_ms: 1 }]),
  read: async () => { await page.reading; return new Uint8Array([1, 2, 3]); },
});

const { ok, done } = check("agents-host-places"), soon = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const V = "v_aaaaaaaaaaaaaaaaaaaaaa", FAR = "f".repeat(26), NEW = "n".repeat(26);
let hosts = [], head = null, reads = 0;
globalThis.fetch = async (url) => { if (!String(url).includes("/object?")) return Response.json({ limit: 5, hosts }); reads++; return new Response(JSON.stringify(head)); };
const snapshot = "a".repeat(64);
page.at = 1_000_000;
head = { snapshot, generation: 1, time: 1000, index: ["b".repeat(64)], about: await sealAbout("made-up", { host: FAR, snapshot }, { name: "lab", folder: "/home/a/far", home: "/home/a", generation: 1, at: page.at }) };
const { HOSTS_CHANGED } = await import("../workspace/hostlink/hosts.ts"), { HOSTS_FORGOTTEN, HOSTS_KEY, OWNER_KEY } = await import("../workspace/hostlink/sign-out.ts");
const { SIGNED_IN_KEY } = await import("../workspace/signed-in.ts"), { setAccountHere, accountHere } = await import("./page/account-here.ts");
const { locations } = await import("../workspace/locations.ts"), { addressable } = await import("../workspace/address.ts");
const { savedHost, copyOf } = await import("./page/host-drive.ts");
const { syncSaved } = await import("./page/host-files.ts");
const machines = () => locations().filter((l) => l.id.startsWith("machine:"));
const signIn = async (who) => { localStorage.setItem(OWNER_KEY, who); localStorage.setItem(SIGNED_IN_KEY, who); setAccountHere(who); await syncSaved(); await soon(); };
/** What this tab does as another tab's word comes: that one took the hosts, their database and the owner's mark away. */
const heard = (detail, owner) => {
  for (const k of [HOSTS_KEY, OWNER_KEY]) localStorage.removeItem(k);
  localStorage.setItem(SIGNED_IN_KEY, owner ?? ""); if (owner) localStorage.setItem(OWNER_KEY, owner);
  dbs.clear(); window.dispatchEvent(new CustomEvent(HOSTS_FORGOTTEN, { detail }));
};
hosts = [{ host: FAR, volume: V, on: true }];

for (const [what, detail, owner] of [["signed out in another tab", "signed out", null], ["another account signed in in another tab", "taken over", "b"]]) {
  await signIn("a");
  const [loc] = machines(), names = (await loc.list("/far")).map((e) => e.path).join(), copy = copyOf(FAR); await copy.look();
  ok(machines().length === 1 && names === "/far/secret.txt" && (await loc.read("/far/secret.txt")).bytes.length === 3 && savedHost(FAR)?.name === "lab", `${what}: the copy was open here, its host never paired`, [names]);
  let go; page.reading = new Promise((r) => (go = r)); page.dropped = [];
  const late = loc.read("/far/secret.txt").then((b) => b.bytes.length, (e) => String(e.message)); await soon();
  heard(detail, owner);
  ok(machines().length === 0 && savedHost(FAR) === null, "…its place and its name are gone at once", machines().map((l) => l.label));
  ok(JSON.stringify(page.dropped) === JSON.stringify([["tabs", true, true], ["beside", true], ["names"]]), "…with its open files", page.dropped);
  go(); page.reading = null; const l = await late;
  ok(typeof l === "string", "…a read that was on its way gives nothing", l);
  ok(copy.home() === null && copy.about() === null && typeof (await copy.list("/home/a/far").then((x) => x ?? "none", (e) => e.message)) === "string", "…a copy open elsewhere on the page holds nothing any more");
  const again = await Promise.all([loc.list("/far"), loc.read("/far/secret.txt")].map((p) => p.then((x) => x, (e) => String(e.message)))); reads = 0;
  ok(again.every((x) => typeof x === "string"), "…and what still has the place gets neither a list nor a file", again);
  await syncSaved(); await soon();
  ok(accountHere() === null && machines().length === 0 && reads === 0, "…looked up again before the page knows its account: nothing", [accountHere(), reads]);
}
{
  heard("signed out"); await signIn("a");
  ok(machines().length === 1, "signed in again on this page: it's there again");
  // (the page is the new account's own already, and the hosts go for that)
  window.dispatchEvent(new CustomEvent(HOSTS_FORGOTTEN, { detail: "other" })); await soon(120);
  ok(accountHere() === "a" && machines().length === 1, "the hosts of the one before gone: this account's copies stay", [accountHere(), machines().length]);
}

// ---- a host put back to a version that doesn't write whose copy it is
{
  const was = head; head = { ...was, generation: 2, about: undefined }; await syncSaved(); await soon();
  const [loc] = machines();
  ok(machines().length === 1 && loc.label === "lab" && loc.notShown() === "unsaid" && loc.copied() === null, "its copy isn't opened, and its place stays, to say why", [machines().map((l) => l.label), loc?.notShown()]);
  heard("signed out"); await signIn("a"); const [n] = machines(); await n?.list("/far").catch(() => {});
  ok(machines().length === 1 && n.label === "A computer" && n.notShown() === "unsaid", "…also in a browser that never met that host or its copy", machines().map((l) => l.label));
  head = was; heard("signed out"); await signIn("a"); for (let i = 0; i < 50 && machines()[0]?.label !== "lab"; i++) await soon(); ok(machines()[0]?.label === "lab" && !machines()[0].notShown(), "(one that says it again: open)");
}

// ---- the same name
const pair = (...l) => { localStorage.setItem(HOSTS_KEY, JSON.stringify(l.map(([id, name]) => ({ id, name, key: id[0].repeat(43), port: 7000, paired: 1 })))); window.dispatchEvent(new Event(HOSTS_CHANGED)); };
/** the place an address's name leads to */
const at = (a) => addressable(machines()).ok.find((x) => x.loc.place.name === a.split(":")[0])?.loc.id ?? "none", clashes = () => addressable(machines()).clashes.length;
ok(at("lab:/x") === `machine:${FAR}`, "a copy whose name no paired host has: reached by it", at("lab:/x"));
pair([NEW, "Lab"]);
ok(at("lab:/x") === `machine:${NEW}` && clashes() === 0, "a host of that name paired: its links open the host, at once", [at("lab:/x"), clashes()]);
await soon(120);
ok(at("lab-copy:/x") === `machine:${FAR}` && at("lab:/x") === `machine:${NEW}`, "…and the copy has a name of its own", at("lab-copy:/x"));
pair([NEW, "Lab"], ["m".repeat(26), "lab copy"]); await soon(120);
ok(at("lab-copy2:/x") === `machine:${FAR}` && at("lab-copy:/x") === `machine:${"m".repeat(26)}` && clashes() === 0, "that one taken too: the next", at("lab-copy2:/x"));
pair(); await soon(120);
ok(at("lab:/x") === `machine:${FAR}`, "no such host any more: the copy has its name again", at("lab:/x"));
const long = "l".repeat(80); pair([NEW, long]); await soon();
ok(clashes() === 0, "a long name: no clash");
done();
process.exit(process.exitCode ?? 0);
