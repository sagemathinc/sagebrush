// What a folder that's put away, or brought back, needs of a browser of the person's (away.needs of that computer; the words of the run are in
// put-away-says.ts). By itself, while this page is open:
//   store  before anything is saved: the folder's place in Cloud, with access for that computer alone, and what opens the copy sealed for the
//          account's browsers and the recovery code;
//   open   after the save: this browser opens the copy with what the ACCOUNT keeps, and says what it saw (hostlink/opened-word.ts).
// Only by the person's press:
//   read   that computer may read a copy, which can be another computer's folder. Which folder it is says the copy itself, never the computer.
// Nothing of it is done while it isn't certain who is signed in here. What didn't work is tried again, and said on the run's own dialog.
import { openAbout } from "../../../host/src/drive/about";
import { DRIVE_API, saysWhich } from "../../workspace/hostlink/drive-ask";
import type { HostRecord } from "../../workspace/hostlink/hosts";
import type { Ready } from "../../workspace/hostlink/copy-keys";
import { openedWord } from "../../workspace/hostlink/opened-word";
import { copyHidden } from "../../workspace/hostlink/sign-out";
import { CANT, CANT_YET } from "./put-away-says";
import { asked, call, cloudChunk, oneTab, onlyOwner, post, theKeys } from "./host-drive";
import type { HostLink } from "./host-live";

type Need = { run: string; folder: string; what: "store" | "open" | "read"; /** of "open": what it asks with, new each time, and the few files it wants read */ number?: string; sample?: string[] };
/** What's said of a run that waits for a browser. `press`: what the person can do about it here */
export type Says = { text: string; press?: "sign_in" | "read" | "keys" };
type Its = { record: HostRecord; link: HostLink; needs: Need[]; said: Map<string, Says>; doing: Set<string>; timer?: ReturnType<typeof setTimeout>; n: number };
const hosts = new Map<string, Its>();
const AGAIN_MS = 30_000, ELSEWHERE = "This browser isn't one of your account's. Open this page once in one that is, to finish.";
/** the person's presses in this page for a computer to read a copy: the folder, and the name it was shown by */
const pressed = new Map<string, { folder: string; name: string }>();

const needsOf = (v: unknown): Need[] => (Array.isArray(v) ? v : []).filter((n): n is Need => typeof n?.run === "string" && /^[0-9a-f]{32}$/.test(n.folder) && (["store", "read"].includes(n.what) || (n.what === "open" && /^[0-9a-f]{64}$/.test(n.number ?? "") && Array.isArray(n.sample) && n.sample.length <= 3 && n.sample.every((p) => typeof p === "string")))).map((n) => ({ run: n.run, folder: n.folder, what: n.what, ...(n.what === "open" ? { number: n.number, sample: n.sample } : {}) }));
const ask = async (h: Its): Promise<Need[]> => needsOf((await call<{ needs?: unknown }>(h.link, "away.needs", {})).needs);

async function load(h: Its): Promise<void> {
  clearTimeout(h.timer);
  const n = ++h.n, is = () => n === h.n && hosts.get(h.record.id) === h;
  let needs: Need[];
  try { needs = h.link.client && !copyHidden() ? await ask(h) : []; } catch (e) {
    // (no answer: asked again. A computer that refuses can't do it)
    if (is() && (e as { code?: unknown } | null)?.code === undefined) h.timer = setTimeout(() => void load(h), AGAIN_MS);
    return;
  }
  if (!is()) return;
  h.needs = needs;
  for (const k of [...h.said.keys()]) if (!needs.some((x) => x.run === k)) h.said.delete(k);
  if (needs.length) h.timer = setTimeout(() => void load(h), AGAIN_MS);
  for (const x of needs) void does(h, x);
}
/** One at a time for each run, in one tab, each looking again whether it's still wanted. */
async function does(h: Its, need: Need): Promise<void> {
  if (h.doing.has(need.run) || (need.what === "read" && !pressed.has(`${h.record.id} ${need.run}`))) return;
  h.doing.add(need.run);
  try {
    await oneTab(`sagebrush-away ${h.record.id} ${need.run}`, async () => {
      onlyOwner();
      const x = (await ask(h)).find((n) => n.run === need.run && n.what === need.what && n.folder === need.folder);
      if (!x) return;
      const says = await (x.what === "store" ? store : x.what === "open" ? open : read)(h, x);
      if (says) h.said.set(x.run, says); else h.said.delete(x.run);
    });
  } catch (e) {
    // (another browser of theirs may have done it meanwhile: then there's nothing to say)
    const still = await ask(h).then((l) => l.some((n) => n.run === need.run && n.what === need.what), () => true);
    if (still) h.said.set(need.run, { text: `That didn't work yet: ${String((e as Error)?.message ?? e).slice(0, 200)} It's tried again by itself.` }); else h.said.delete(need.run);
  }
  finally { h.doing.delete(need.run); }
}

/** Why the account's keys can't be used for it in this browser, and what mends it; null: they can. */
function unready(ready: Ready | undefined): Says | null {
  if (ready === undefined || ready === "not_approved") return { text: ELSEWHERE };
  if (ready === "failed") throw new Error("your account's keys couldn't be asked for.");
  return ready === "ready" ? null : { text: { no_code: "It waits until you have a recovery code and have saved it.", unsaved: "It waits until you have saved your recovery code.", unfinished: "It waits until the change to your browsers or recovery code is finished." }[ready], press: "keys" };
}

async function store(h: Its, x: Need): Promise<Says | null> {
  const k = theKeys(), no = unready(await k?.ready());
  if (!k || no) return no;
  const g = await post("hosts", h.record.id, { folder: x.folder }) as { volume: string; grant: string };
  onlyOwner();
  const { password } = await call<{ password: string }>(h.link, "away.store", { run: x.run, volume: g.volume, grant: g.grant });
  onlyOwner();
  if (theKeys() !== k || typeof password !== "string" || !password) throw new Error("the account here is another one now.");
  const how = await k.seal(h.record.id, g.volume, password);
  if (how === "sign_in") return { text: "Sign in once more: then what opens the copy is kept for your other browsers and your recovery code.", press: "sign_in" };
  if (how === "none") return { text: ELSEWHERE };
  if (how === "other") return { text: CANT_YET };
  if (how !== "sealed") throw new Error("what opens the copy couldn't be kept in your account.");
  await call(h.link, "away.sealed", { run: x.run, volume: g.volume });
  return null;
}

async function open(h: Its, x: Need): Promise<Says | null> {
  const k = theKeys(), no = unready(await k?.ready());
  if (!k || no) return no;
  let signIn = false;
  const w = await openedWord({ host: h.record.id, folder: x.folder, number: x.number!, files: x.sample!, ask: asked, load: cloudChunk, kept: async (host, volume) => { const r = await k.kept(host, volume); signIn = r === "sign_in"; return r === "sign_in" ? null : r; } });
  if (signIn) return { text: "Sign in once more: then what opens the copy is kept for your browsers and your recovery code as they are now.", press: "sign_in" };
  onlyOwner();
  if (theKeys() !== k) throw new Error("the account here is another one now.");
  // (what another browser may still do, or a moment later, ends nothing: only a password that doesn't open it is told)
  if (!("no" in w) || w.no === "password") await call(h.link, "away.opened", { run: x.run, ...w });
  return "no" in w ? { text: { none: "Your account doesn't list this copy yet.", device: ELSEWHERE, keys: "This browser can't open what your account keeps for this copy. Open this page once in another of your browsers, to finish.", password: CANT }[w.no] } : null;
}

/** The copy of a folder, whichever computer it's from: what opens it, and what it says of itself. */
async function copyFor(folder: string): Promise<{ host: string; volume: string; password: string; /** which one it is, by its own word */ path: string; computer: string } | null> {
  const k = theKeys();
  if (!k) return null;
  let short = false;
  const l = await asked(DRIVE_API + "hosts", { cache: "no-store" }, { enough: saysWhich, without: () => { short = true; } });
  if (!l.ok) throw new Error(`the site can't say which copies there are (${l.status}).`);
  const at = short ? undefined : ((await l.json()) as { folders?: { host: string; folder: string; volume: string }[] }).folders?.find((f) => f.folder === folder);
  return at?.volume ? openFolder(k, at) : null;
}
async function openFolder(k: NonNullable<ReturnType<typeof theKeys>>, at: { host: string; folder: string; volume: string }): ReturnType<typeof copyFor> {
  const folder = at.folder, password = await k.open(at.host, at.volume);
  if (!password) return null;
  const r = await asked(`${DRIVE_API}object?host=${encodeURIComponent(at.host)}&folder=${folder}&key=HEAD`, { cache: "no-store" });
  if (!r.ok) throw new Error(`the copy can't be read now (${r.status}).`);
  const head = (await r.json()) as { snapshot: string; about?: string }, about = typeof head.about === "string" ? await openAbout(password, { host: at.host, snapshot: head.snapshot }, head.about) : null;
  if (!about) throw new Error("the copy doesn't say which folder it is.");
  onlyOwner();
  return { host: at.host, volume: at.volume, password, path: about.folder, computer: about.name };
}
const sameFolder = (shown: string, path: string) => { const n = shown.replace(/^~/, ""); return path === n || path.endsWith(n.startsWith("/") ? n : "/" + n); };

async function read(h: Its, x: Need): Promise<Says | null> {
  const key = `${h.record.id} ${x.run}`, p = pressed.get(key), c = p && await copyFor(x.folder);
  if (!p) return null;
  if (!c) return { text: ELSEWHERE };
  // (what the person pressed for, and no other)
  if (p.folder !== x.folder || !sameFolder(p.name, c.path)) { pressed.delete(key); return { text: `${h.record.name} asks for another folder than the one you chose: ${c.path} on ${c.computer}. It wasn't given.` }; }
  const g = await post("hosts/restore", c.host, { folder: x.folder }) as { volume: string; grant: string };
  onlyOwner();
  if (g.volume !== c.volume) throw new Error("this copy isn't the one in Cloud any more.");
  await call(h.link, "away.read", { run: x.run, volume: g.volume, grant: g.grant, password: c.password });
  pressed.delete(key);
  return null;
}

/** The person pressed "Bring it back" here: that computer may read this one folder. `name`: as it was shown to them. */
export function mayRead(host: string, run: string, folder: string, name: string): void { pressed.set(`${host} ${run}`, { folder, name }); const h = hosts.get(host); if (h) void load(h); }
/** For a run that was approved elsewhere: which folder it's about, as the copy says; null: this browser can't open it. */
export async function readAsk(host: string, run: string): Promise<{ name: string; yes: () => void } | null> {
  const x = hosts.get(host)?.needs.find((n) => n.run === run && n.what === "read"), c = x && await copyFor(x.folder);
  return x && c ? { name: `${c.path} on ${c.computer}`, yes: () => mayRead(host, run, x.folder, c.path) } : null;
}
/** What a run that waits for a browser waits for, as this page knows it; null: nothing to add. */
export function needSays(host: string, run: string): Says | null {
  const h = hosts.get(host), said = h?.said.get(run);
  return said ?? (h?.needs.some((n) => n.run === run && n.what === "read") && !pressed.has(`${host} ${run}`) ? { text: `${h.record.name} needs your yes to read this copy.`, press: "read" } : null);
}
/** The folders that were put away, for whoever is about to close the account: "/home/a/data on Lab", or null for one whose name this browser can't open. Throws
 *  where it can't be told whether there are any. */
export async function foldersAway(): Promise<(string | null)[]> {
  onlyOwner();
  let short = false;
  const r = await asked(DRIVE_API + "hosts", { cache: "no-store" }, { enough: saysWhich, without: () => { short = true; } });
  // (a site that saves no folders)
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(`the site can't say which copies there are (${r.status}).`);
  const l = ((await r.json()) as { folders?: { host: string; folder: string; volume: string; held?: { state: string } }[] }).folders ?? [];
  // (without this browser's own proof the site doesn't say which of them are put away)
  if (short && l.length) throw new Error("the site doesn't tell this browser which folders are closed.");
  const k = theKeys();
  return Promise.all(l.filter((f) => f.held?.state === "final").map(async (f) => { const c = k && await openFolder(k, f).catch(() => null); return c ? `${c.path} on ${c.computer}` : null; }));
}
/** The computers that this page reaches now, and that can bring a folder back. */
export const bringers = async (): Promise<HostRecord[]> => (await Promise.all([...hosts.values()].map(async (h) => (h.link.client && await call(h.link, "away.folders").then(() => true, () => false) ? [h.record] : [])))).flat();
/** Once more, now: after a sign-in. */
export const tryAgain = (host: string): void => { const h = hosts.get(host); if (h) void load(h); };

/** A computer that the page has: asked what it needs as it connects, and whenever it says that something changed. */
export function awayBrowser(record: HostRecord, link: HostLink): () => void {
  const h: Its = { record, link, needs: [], said: new Map(), doing: new Set(), n: 0 };
  const told = (m: string) => { if (m === "away.changed") void load(h); }, opened = () => { if (link.client) void load(h); };
  hosts.set(record.id, h); link.notify.add(told); link.state.add(opened); opened();
  return () => { link.notify.delete(told); link.state.delete(opened); clearTimeout(h.timer); h.n++; if (hosts.get(record.id) === h) hosts.delete(record.id); };
}
