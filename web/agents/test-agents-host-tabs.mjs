// ci: web-sync.1 order=69 runner=bun
// A host's saved copy in two tabs of one browser (page/host-drive.ts, over the real hostlink/copy-access.ts and
// host-copy.ts), for a host that isn't paired here: the newest version either tab has seen, and its time, count in both,
// at each look, also where the site says nothing changed. IndexedDB, the site and the account's keys are stand-ins.
//   bun web/agents/test-agents-host-tabs.mjs
import { check } from "../../host/test/kit.mjs";
import { sealAbout } from "../../host/src/drive/about.ts";
import "../workspace/hostlink/idb-stand-in.mjs";

class Store { m = new Map(); getItem(k) { return this.m.get(k) ?? null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
globalThis.localStorage = new Store(); globalThis.sessionStorage = new Store();
globalThis.location = new URL("https://page.example/agents/");
globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible" });
globalThis.window = new EventTarget();
const STUBS = {
  "agents/page/dom": `export const toast = () => {};`,
  "agents/page/hosts": ``,
  "agents/page/host-live": `export const linkOf = () => null, openLink = async () => false;`,
  "workspace/cloud-device": `export const pageDevice = async () => globalThis.device;`,
  "workspace/hostlink/copy-keys": `export const copyKeys = () => ({ seal: async () => "sealed", open: async () => "made-up" });`,
};
Bun.plugin({ name: "page", setup(b) {
  b.onLoad({ filter: new RegExp(`/web/(${Object.keys(STUBS).join("|")})\\.ts$`) }, (f) => ({ contents: STUBS[f.path.match(/\/web\/(.+)\.ts$/)[1]], loader: "js" }));
} });

const J = JSON.stringify, { ok, done } = check("agents-host-tabs"), V = "v_aaaaaaaaaaaaaaaaaaaaaa", W = "v_bbbbbbbbbbbbbbbbbbbbbb";
let hosts = [], head = null, said = [];
/** the account has a key chain: the token that its devices are given; "": it has none */
let chain = "", got = [];
let offs = [];
globalThis.fetch = async (url, init) => {
  if (String(url).endsWith("/hosts/off")) { offs.push(init?.headers?.authorization ?? "none"); return Response.json({ ok: true }); }
  if (chain && String(url).endsWith("/device")) { got.push(init?.method ?? "GET"); return Response.json(init?.method === "POST" ? { token: chain } : { challenge: "c" }); }
  if (chain && init?.headers?.authorization !== "Bearer " + chain) return String(url).endsWith("/hosts") ? Response.json({ limit: 5, hosts: hosts.map(({ volume: _, ...h }) => h) }) : Response.json({ code: "device" }, { status: 401 });
  if (!String(url).includes("/object?")) return Response.json({ limit: 5, hosts });
  const etag = `"${head.snapshot.slice(0, 4)}"`, same = init?.headers?.["if-none-match"] === etag;
  said.push(same ? 304 : 200);
  return same ? new Response(null, { status: 304 }) : new Response(JSON.stringify(head), { headers: { etag } });
};
/** Version `generation` of the host's copy, saved at `at` seconds. */
const version = async (host, generation, at) => {
  const snapshot = String(generation).repeat(64);
  return { snapshot, generation, time: at, index: ["b".repeat(64)], about: await sealAbout("made-up", { host, snapshot }, { name: "Far box", folder: "/home/a/far", home: "/home/a", generation, at: at * 1000 }) };
};
const { HOSTS_FORGOTTEN, HOSTS_KEY, OWNER_KEY } = await import("../workspace/hostlink/sign-out.ts"), { SIGNED_IN_KEY } = await import("../workspace/signed-in.ts");
const { accessStore } = await import("../workspace/hostlink/copy-access.ts"), { setAccountHere } = await import("./page/account-here.ts");
localStorage.setItem(OWNER_KEY, "a"); localStorage.setItem(SIGNED_IN_KEY, "a"); setAccountHere("a");
const tab = (name) => import(`./page/host-drive.ts?tab=${name}`), S = accessStore();
const A = await tab("a"), B = await tab("b");
ok(A.savedElsewhere !== B.savedElsewhere, "two tabs, each with a page of its own");
/** A host whose version 1 is open in tab A, and the copy as A's Files holds it. */
const start = async (host) => { window.dispatchEvent(new Event(HOSTS_FORGOTTEN)); hosts = [{ host, volume: V, on: true }]; head = await version(host, 1, 1000); await A.savedElsewhere(); const c = A.copyOf(host); await c.look(); said = []; return c; };

{
  const H = "f".repeat(26), a = await start(H);
  const one = head; head = await version(H, 2, 2000);
  await B.savedElsewhere();
  ok((await S.marked(H))?.generation === 2, "the other tab opens version 2, and it's remembered in this browser", await S.marked(H));
  head = one; const b = B.copyOf(H);
  ok((await b.look()) === null && b.older(), "the site gives version 1 again: older, in the tab that saw 2");
  said = []; const l = await a.look();
  ok(said.join() === "304" && l === null && a.older(), "…and in the one that only ever saw 1, where the site says nothing changed", [said, l]);
  const c = A.copyOf(H), l2 = await c.look();
  ok(l2 === null && c.older(), "…also asked anew", l2);
  await A.savedElsewhere(); const m = await S.marked(H);
  ok(m.generation === 2 && m.at === 2_000_000, "what is remembered stays", m);
  const d = A.copyOf(H); await d.look();
  ok(d.older(), "after the places were looked up again: still older");
  head = await version(H, 3, 3000);
  ok((await a.look())?.time === 3_000_000 && !a.older(), "a newer one opens there");
}
{
  // (what another tab remembered has the same time as this tab's: the same version by its name, or another one)
  const H = "g".repeat(26); await start(H);
  await S.mark(H, { volume: V, generation: 5, at: 1_000_000, name: "Far box" });
  await A.savedElsewhere(); const c = A.copyOf(H);
  ok((await c.look())?.time === 1_000_000 && !c.older(), "a tab that looks its places up: the newest one is shown, also where another tab has seen it under a greater number");
  const O = "o".repeat(26); window.dispatchEvent(new Event(HOSTS_FORGOTTEN)); hosts = [{ host: O, volume: V, on: true }]; head = await version(O, 1, 1000);
  await S.mark(O, { volume: V, generation: 1, at: 1_000_000, snapshot: { id: "e".repeat(64), at: 1_000_000 }, name: "Far box" });
  await A.savedElsewhere(); const o = A.copyOf(O);
  ok((await o.look()) === null && o.older() === "older", "…another one of the same time than the other tab has seen: asked about");
}
{
  const H = "h".repeat(26), a = await start(H);
  await S.mark(H, { volume: V, generation: 1, at: 1_500_000, name: "Far box" });
  ok((await a.look()) === null && a.older() && said.join() === "304", "a later time of the same number: older too, nothing changed or not", said);
}
{
  const H = "j".repeat(26);
  await S.mark(H, { volume: V, generation: 7, at: 7, name: "Far box" }); await S.mark(H, { volume: V, generation: 4, at: 9, name: "Far box" });
  const m = await S.marked(H);
  ok(m.generation === 4 && m.at === 9, "the newest by its own time is remembered, whatever its number", m);
  await S.mark(H, { volume: V, generation: 8, at: 8, name: "Far box" }); const last = await S.marked(H);
  ok(last.generation === 4 && last.at === 9, "…and an earlier one after it changes nothing", last);
  await Promise.all([S.mark(H, { volume: V, generation: 9, at: 20, name: "Far box" }), accessStore().mark(H, { volume: V, generation: 8, at: 10, name: "Far box" })]);
  const n = await S.marked(H);
  ok(n.generation === 9 && n.at === 20, "…nor where two tabs write at once", n);
  await S.mark(H, { volume: W, generation: 1, at: 30, name: "Far box" });
  ok((await S.marked(H)).generation === 1, "(another copy of that host's counts from its own)");
}
{
  // (paired since: the host's own word is kept here, and an older one than another tab has seen of that very copy)
  const H = "k".repeat(26); hosts = [{ host: H, volume: V, on: true }];
  localStorage.setItem(HOSTS_KEY, JSON.stringify([{ id: H, name: "Far box", key: "K".repeat(43), port: 7000, paired: 1 }]));
  await S.put(H, { volume: V, password: "made-up", folder: "/home/a/far", home: "/home/a", generation: 1, at: 1_000_000 });
  head = await version(H, 1, 1000); const c = A.copyOf(H), first = await c.look();
  await S.mark(H, { volume: V, generation: 2, at: 2_000_000, name: "Far box" }); const l = await c.look();
  ok(first?.time === 1_000_000 && l === null && c.older(), "a paired host's copy: what a tab without the host saw of it counts too", [first, l]);
}
{
  // (an account with a key chain: the list says which copies there are only to one of its devices)
  const H = "p".repeat(26), ask = async () => { window.dispatchEvent(new Event(HOSTS_FORGOTTEN)); said = []; got = []; const l = await A.savedElsewhere(); return { places: l?.map((x) => x.name), key: A.keyedCopy(H), got: got.join() }; };
  hosts = [{ host: H, volume: V, on: true }]; head = await version(H, 1, 1000); chain = "t1"; globalThis.device = { cloudProof: async () => ({ device: "d", sig: "s" }) };
  const one = await ask();
  ok(J(one) === J({ places: ["Far box"], key: V, got: "GET,POST" }), "a browser that opens copies with the account's keys: it gets its token before it goes by the list, and the copy is there", one);
  chain = "t2"; const two = await ask();
  ok(J(two) === J(one), "…with a token that has lapsed: a new one, once", two);
  chain = "t3"; globalThis.device = null; const no = await ask();
  ok(J(no) === J({ places: [], key: "", got: "GET" }) && A.driveKept(H), "a browser that isn't one of the account's devices: no copy opens, and the page still knows that there is one, to turn it off", no);
  globalThis.device = { cloudProof: async () => ({ device: "d", sig: "s" }) }; const then = await A.savedElsewhere();
  ok(J(then?.map((x) => x.name)) === J(["Far box"]) && A.keyedCopy(H) === V, "…and once it is one, in the same page: that short list wasn't kept, the site is asked again, and the copy is there", then);
  // (a browser whose keys can't be used, or a site that can't check them now: nothing is concluded, and "Turn off" is there)
  chain = "t4"; globalThis.device = { cloudProof: async () => ({ device: "d", sig: "s" }) }; await ask();
  for (const code of ["forked", "chain_reset", "unavailable"]) {
    globalThis.device = { cloudProof: async () => { throw Object.assign(new Error(code), { code }); } }; chain += "x";
    const places = await A.savedElsewhere().then((l) => l === null || l.map((x) => x.name).join()), again = await A.offAtSite(H).then(() => "sent", String);
    ok((places === true || places === "Far box") && A.keyedCopy(H) === V && A.driveKept(H) && again === "sent" && offs.pop() === "none", `no token now (${code}): what is open stays in its place, and "Turn off" reaches the site by the sign-in alone`, [places, A.keyedCopy(H), again, offs]);
  }
  window.dispatchEvent(new Event(HOSTS_FORGOTTEN)); const first = await A.savedElsewhere();
  ok(first === null && A.driveKept(H) && A.sitesHosts() === H, "…also in a page that has just been opened: that there's a copy is known", [first, A.sitesHosts()]);
  chain = "";
}
{
  const H = "n".repeat(26); hosts = []; window.dispatchEvent(new Event(HOSTS_FORGOTTEN)); await A.savedElsewhere(); said = [];
  const c = A.copyOf(H), l = await c.look();
  ok(l === null && !c.older() && said.length === 0, "a host with no copy here: none, and the site isn't asked for one", [l, said]);
}
done();
process.exit(process.exitCode ?? 0);
