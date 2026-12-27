// The Agents page: the person's agents outside (host/docs/outside.md), which run where there is no host of theirs and write
// with the agents of their projects. Here: the link such an agent gives them, read and taken out of the address bar at once;
// what a press of theirs does (at this site's relay, in this page's copy of the records, and at the agent's own program);
// what their hosts say of each; and what's said by itself (a last day that comes near, a key used from two places). The
// window is a file of its own (outside/view.ts), fetched when it's first opened.
//
// - Allow, in this order: whether the record can be signed here; the relay takes the agent's key, for the account whose records these are and
//   no other (one signed in just now in another tab, say); this browser signs the record, which goes to the hosts; the
//   page connects to the agent's program, once, and gives it what it goes by from then on. Where the record can't be made,
//   the relay's key goes again.
// - Its end, the other way round: the record first (every host that hears it ends it), then the key at the relay, which
//   ends its connections also to the hosts this page can't reach.
import { signInUrl } from "../../share-client/upload";
import { browserName } from "../../workspace/browser-name";
import { deviceKey, type KeyStore } from "../../workspace/hostlink/device-key";
import { connectHost, hello } from "../../workspace/hostlink/host-client";
import { HOSTS_CHANGED } from "../../workspace/hostlink/hosts";
import { installLine } from "../../workspace/hostlink/install-line";
import { ownRelay } from "../../workspace/hostlink/pair-url";
import { copyHidden, HOSTS_FORGOTTEN, OUTSIDE_SAID } from "../../workspace/hostlink/sign-out";
import { signedInHere } from "../../workspace/signed-in";
import { endsIn } from "../../../host/src/global/outside";
import type { Asking } from "../../../host/src/outside/link";
import { projectNames } from "../project-names";
import { toast } from "./dom";
import { globalNow, globalOf, globalPart, onProjects, onShut } from "./global";
import { hooks } from "./hooks";
import { RELEASE } from "./host-install";
import { type HostLink, linkOf, onOurs, ourHosts } from "./host-live";
import { hostLinkAuth } from "./hosts";
import { linkDone, linkNow, onLink } from "./outside-link";
import { agentsIn } from "./project-who";
import { uiNext } from "./ui-flag";

/** What one of the person's hosts says of one. */
type Said = { key: string; id: string; connected: boolean; seen?: number; left?: number; waiting: number; unread: number; twice?: true };
/** One as the window shows it: what the records say, and what each host does. */
export type Theirs = {
  key: string; id: string; called: string; name: string; computer: string; projects: string[]; until?: number; ended?: true; elsewhere?: true;
  hosts: (Omit<Said, "key" | "id"> & { host: string; name: string })[];
};
/** One of the person's hosts: what it says; "old": its version knows of no agents outside; null: not known now. */
type At = { link: HostLink; gen: number; says: Said[] | "old" | null; off: () => void };
export type Choice = { name: string; projects: string[]; until?: number; instead?: string };

const LOST = "Your projects can't be opened in this browser now. Try again in a moment.", TRY = "The site didn't answer. Check your connection, then try again.";
const hosts = new Map<string, At>();
let view: View | null = null, opening: Promise<View | null> | null = null;
type Mod = typeof import("../outside/view");
type View = import("../outside/view").View;

// ---- what there is
/** Those let in, as this browser's copy has them, with what the hosts connected here say of each. (One let in by a browser
 *  this one doesn't know: unless every host is here and none of them has it, as when that browser was removed.) */
export function theirs(): Theirs[] {
  const all = [...hosts.values()], sure = all.length > 0 && all.every((a) => a.link.client && Array.isArray(a.says));
  return (globalNow()?.outside.all() ?? []).map(({ key, id, called, name, computer, projects, until, ended, elsewhere }) => ({
    key, id, called, name, computer, projects, ...(until !== undefined ? { until } : {}), ...(ended ? { ended } : {}), ...(elsewhere ? { elsewhere } : {}),
    hosts: [...hosts].flatMap(([host, a]) => { const s = a.link.client && Array.isArray(a.says) ? a.says.find((x) => x.key === key) : undefined; return s ? [{ host, name: a.link.record.name, connected: s.connected, seen: s.seen, left: s.left, waiting: s.waiting, unread: s.unread, ...(s.twice ? { twice: true as const } : {}) }] : []; }),
  })).filter((x) => !(x.elsewhere && sure && !x.hosts.length));
}
async function ask(a: At) {
  const c = a.link.client;
  if (!c) return;
  const r = await c.call("outside.list", {}), l = (r.result as { agents?: unknown } | undefined)?.agents;
  if (a.link.client !== c) return;
  if (r.error?.code === -32601) a.says = "old";
  else if (Array.isArray(l)) a.says = l.slice(0, 64).filter((x) => x && typeof x.key === "string" && typeof x.id === "string").map((x) => ({ key: x.key, id: x.id, connected: x.connected === true, waiting: Number(x.waiting) || 0, unread: Number(x.unread) || 0, ...(typeof x.seen === "number" ? { seen: x.seen } : {}), ...(typeof x.left === "number" ? { left: x.left } : {}), ...(x.twice ? { twice: true as const } : {}) }));
  changed();
}
/** The person's hosts, each asked as it connects and as it says that something changed. */
function watch() {
  const now = new Map((ourHosts() ?? []).map((r) => [r.id, linkOf(r)]));
  for (const [id, a] of hosts) if (now.get(id) !== a.link || a.link.dropped) { a.off(); hosts.delete(id); }
  for (const [id, link] of now) {
    if (hosts.has(id)) continue;
    const a: At = { link, gen: -1, says: null, off: () => { link.state.delete(state); link.notify.delete(told); } };
    const state = () => { if (link.client && link.gen !== a.gen) { a.gen = link.gen; void ask(a); } changed(); }, told = (method: string) => { if (method === "outside.changed") void ask(a); };
    link.state.add(state); link.notify.add(told);
    hosts.set(id, a);
    state();
  }
}
let due = false;
/** What it shows has changed: the window, and the places that say so (once for all that changed together). */
export const onOutside = new Set<() => void>();
function changed() {
  if (due) return;
  due = true;
  queueMicrotask(() => { due = false; view?.changed(); for (const f of [...onOutside]) f(); say(); });
}

// ---- said by itself
const twiceSaid = new Set<string>();
/** A last day in 7, 3 or 1 days, once each in this browser; and a key used from two places, once in this page. */
function say() {
  if (document.visibilityState !== "visible" || copyHidden()) return;
  const l = theirs();
  for (const x of l) if (x.hosts.some((h) => h.twice) && !twiceSaid.has(x.key)) { twiceSaid.add(x.key); toast(`The key of ${x.called}, your agent outside, was used from two places. See Agents outside in Settings.`, 12_000); return; }
  const near = l.flatMap((x) => { const e = endsIn(x, Date.now()); return e ? [{ x, e, mark: `${x.id} ${x.until} ${e.say}` }] : []; });
  if (!near.length) return;
  let had: string[] = [];
  try { const v = JSON.parse(localStorage.getItem(OUTSIDE_SAID) ?? "[]"); if (Array.isArray(v)) had = v; } catch {}
  const next = near.find((n) => !had.includes(n.mark));
  if (!next) return;
  // (those of now alone are kept)
  try { localStorage.setItem(OUTSIDE_SAID, JSON.stringify([...near.filter((n) => had.includes(n.mark)).map((n) => n.mark), next.mark])); } catch { return; }
  toast(`${next.x.called}, your agent outside, can write to your agents for ${next.e.days === 1 ? "one more day" : `${next.e.days} more days`}. For longer: Agents outside, in Settings.`, 12_000);
}

// ---- at the site's relay
type Answer = { status: number; id?: string; error?: string };
async function relay(path: string, body?: object): Promise<Answer | null> {
  try {
    const r = await fetch(`/api/relay/v1/keys${path}`, { credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000), ...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
    // (no relay here: the site's own page, or none, in its place)
    if (!/^application\/json\b/.test(r.headers.get("content-type") ?? "")) return { status: 404 };
    const a = await r.json();
    return { status: r.status, id: typeof a?.id === "string" ? a.id : undefined, error: typeof a?.error === "string" ? a.error : undefined };
  } catch { return null; }
}
const refused = (a: Answer | null) => !a || a.status >= 500 ? TRY : a.status === 401 ? "You're signed out. Sign in, then open the link again."
  : a.status === 403 ? "Connections over this site aren't open to your account yet." : a.status === 404 ? "This site has no relay of its own, so agents outside can't be let in here."
    : a.status === 410 ? "This link is too old. Have your agent make a new one." : a.error === "taken" ? "This agent is let in for another account. If you didn't do that, somebody else has used the link. Have it disconnect first, then ask again."
      : a.error === "other account" ? "Another account is signed in here now, so nothing was let in. Load this page again."
      : a.error === "full" ? "You have as many agents outside as an account can. Disconnect one first." : "The site didn't take this link. Have your agent make a new one.";

// ---- a press of the person's
/** in memory only: the page meets the program once */
const once = (): KeyStore => { let k: CryptoKeyPair | undefined; return { get: async () => k, put: async (n) => (k ? "exists" : ((k = n), "put")), clear: async () => { k = undefined; } }; };
/** Reach its program and give it what it goes by, until the link's time is over. Its own answer may be lost on the way:
 *  that a host has it connected says the same. */
async function meet(a: Asking, projects: string[], over: () => boolean): Promise<boolean> {
  const at = ownRelay(location), device = await deviceKey(once());
  if (!at) return false;
  let met = false;
  const there = () => met && theirs().some((x) => x.key === a.key && x.hosts.some((h) => h.connected));
  for (let known = false; !over() && Date.now() < a.until; await new Promise((r) => setTimeout(r, 1500))) {
    if (there()) return true;
    const p = globalNow();
    if (!p) return false;
    const c = await connectHost({ host: a.id, key: a.key, way: { relay: at } }, { device, token: hostLinkAuth.token });
    if ("failed" in c) continue;
    try {
      // (the code is good once: this browser is known to it after)
      const h = await hello(c.client, { name: browserName(), ...(known ? {} : { code: a.code }) });
      if (h.error || !h.result) { known = !known; continue; }
      known = met = true;
      const records = [...p.copy.all()].map((k) => k.rec).filter((r) => r.kind === "browser" || r.kind === "host" || (r.kind === "outside" && r.of === a.key) || (r.kind === "project" && projects.includes(r.of)));
      const r = await c.client.call("outside.meet", { root: p.copy.key, records });
      if (r.result) return true;
    } finally { c.client.close(); }
  }
  return there();
}
/** Whom it can write to now, by name. */
const canWrite = (projects: string[]) => [...new Set(projects.flatMap((p) => agentsIn(p).flatMap((a) => (a.handle ? [`@${a.handle}`] : []))))].sort();
/** Let it in. `sure`: it's let in, and its program is being looked for. `over`: nobody waits for it any more. */
async function allow(a: Asking, o: Choice, sure: () => void, over: () => boolean): Promise<{ why: string; again?: true } | null> {
  const p = await globalPart(true);
  if (!p) return { why: LOST };
  // (first whether this browser can sign what lets it in: else the relay's key would be left there for nothing)
  const it = { key: a.key, id: a.id, name: o.name, computer: a.computer }, how = { until: o.until, instead: o.instead }, cant = await p.outside.allow(it, o.projects, { ...how, only: "check" });
  if ("why" in cant) return cant;
  if (globalNow() !== p) return { why: LOST };
  const had = p.outside.get(a.key), before = o.instead ? p.outside.get(o.instead) : undefined, took = await relay("", { account: globalOf(), pub: a.sign, until: a.until, sig: a.sig, label: o.name });
  if (took?.status !== 200 || took.id !== a.id) return { why: refused(took) };
  // (signed out meanwhile: the copy isn't theirs any more)
  const done = globalNow() === p ? await p.outside.allow(it, o.projects, how) : { why: LOST };
  if ("why" in done) { if (!had) void relay("/remove", { id: a.id }); return done; }
  if (before) void relay("/remove", { id: before.id });
  sure(); changed();
  return (await meet(a, o.projects, over)) ? null : { why: "It's let in, but it couldn't be reached before the link's time was over. Have your agent run the same line again, then open the new link.", again: true };
}
/** End it. A string: it's ended on the hosts, and what may be left. */
async function end(key: string): Promise<string | null> {
  const p = await globalPart(true), x = p?.outside.get(key);
  if (!p) return LOST;
  if (!x) return null;
  const r = await p.outside.end(key);
  if ("why" in r) return r.why;
  changed();
  const gone = (await relay("/remove", { id: x.id })) ?? (await relay("/remove", { id: x.id }));
  return gone?.status === 200 ? null : `${x.called} is ended on your hosts that are connected, and on the others as they connect. The site's relay couldn't be told: open this window again later, which does that.`;
}
/** Keys the relay has that no record lets in: an Allow that stopped halfway, or one ended while the relay couldn't be told.
 *  Those this browser knows to be ended go by themselves; the others are the person's to take away. */
export type Left = { id: string; label: string; created: number };
let left: Left[] = [];
async function tidy() {
  const p = globalNow();
  if (!p || !signedInHere()) return;
  try {
    const r = await fetch("/api/relay/v1/keys", { credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000) }), a = r.ok ? await r.json() : null, keys: unknown = a?.keys;
    if (globalNow() !== p || a?.account !== globalOf() || !Array.isArray(keys)) return;
    const on = new Set(theirs().map((x) => x.id)), over = new Set([...p.copy.all()].filter((k) => k.rec.kind === "outside" && k.rec.data.on === false).map((k) => String(k.rec.data.id))), l: Left[] = [];
    for (const k of keys) {
      if (typeof k?.id !== "string" || on.has(k.id)) continue;
      if (!over.has(k.id) || (await relay("/remove", { id: k.id }))?.status !== 200) l.push({ id: k.id, label: String(k.label ?? "").replace(/\p{C}/gu, "").slice(0, 100), created: Number(k.created) * 1000 || 0 });
    }
    // (let in in another browser just now: its record is on its way here)
    left = l.filter((k) => !theirs().some((x) => x.id === k.id));
  } catch { /* (the next time) */ }
  changed();
}
const dropLeft = async (id: string) => { const r = await relay("/remove", { id }); if (r?.status === 200) { left = left.filter((x) => x.id !== id); changed(); return null; } return refused(r); };
const change = async (key: string, what: { name?: string; projects?: string[]; until?: number | null }) => { const p = await globalPart(true), r = p && (await p.outside.change(key, what)); changed(); return !r ? LOST : "why" in r ? r.why : null; };
/** It was the person who used its key from there. */
async function known(x: Theirs) { await Promise.all(x.hosts.filter((h) => h.twice).map((h) => hosts.get(h.host)?.link.client?.call("outside.known", { id: x.id }))); }

// ---- the window
async function load(): Promise<View | null> {
  if (view) return view;
  opening ??= (import(new URL("./outside.js", import.meta.url).href) as Promise<Mod>).then((m) => (view = m.mountOutside({
    answered: linkDone, theirs, allow, end, change, known, left: () => left, dropLeft, canWrite, tell: (t) => { if (!copyHidden()) toast(t, 10_000); },
    projects: () => projectNames().filter((p) => !p.gone),
    newProject: async (name) => { const p = await globalPart(true), r = p && (await p.projects.create(name)); return r ?? { why: LOST }; },
    before: (a, name) => globalNow()?.outside.before({ key: a.key, id: a.id, name, computer: a.computer }) ?? null,
    no: (name, but) => globalNow()?.outside.no(name, but) ?? null,
    hosts: () => [...hosts.values()].map((a) => ({ name: a.link.record.name, on: !!a.link.client, old: a.says === "old" })),
    ready: async () => { watch(); void tidy(); return !!(await globalPart(true)); },
    line: (name) => (RELEASE ? `${installLine(RELEASE)} --outside connect ${name} --site ${location.origin}` : null),
    signedIn: () => !!signedInHere() && !copyHidden(), signIn: () => location.assign(signInUrl(location.pathname + location.search)),
  })), () => { opening = null; return null; });
  return opening;
}
const cant = () => toast("This couldn't be loaded. Check your connection, then try again.", 5000);
/** All of them; `at`: one, or how to connect one. */
export async function openOutside(at?: { key: string } | { connect: true }) { const v = await load(); if (v) v.open(at); else cant(); }
/** In a few words, for Settings. */
export function inWords(): string {
  const l = theirs(), on = l.filter((x) => x.hosts.some((h) => h.connected)).length;
  return !l.length ? "Agents of yours in other apps can write with the ones here" : `${l.length === 1 ? "One agent" : `${l.length} agents`}, ${on === l.length ? "connected" : on ? `${on} connected` : l.length === 1 ? "not connected now" : "none connected now"}`;
}
/** Those a browser let in and no other did: they end with it, unless this one lets them in. */
export const letInBy = (signer: string | undefined) => (signer ? (globalNow()?.outside.hangOn(signer) ?? []) : []);
/** …once what the hosts connected have of that is here (the page may just have been opened); not waited for without end. */
export async function letInByNow(signer: string | undefined) {
  if (!signer) return [];
  const p = await globalPart(true);
  await Promise.race([p?.carry.settled(), new Promise((r) => setTimeout(r, 5000))]);
  return letInBy(signer);
}
/** This browser lets them in from now on, as they were. What went wrong, if anything did. */
export async function keepThem(keys: string[]): Promise<string | null> {
  const p = globalNow();
  if (!p) return LOST;
  for (const k of keys) { const r = await p.outside.again(k); if ("why" in r) return r.why; }
  changed();
  return null;
}

// ---- the link an agent gives its person (outside-link.ts)
async function asked(hash: string) {
  if (!uiNext()) return toast("This link needs the new Agents page: add ?ui=next to this page's address, then open the link again.", 12_000);
  const v = await load();
  // (a sign-out meanwhile: it's gone)
  if (!v) cant(); else if (linkNow() === hash) v.asked(hash);
}
if (typeof window !== "undefined") {
  onLink((hash) => void asked(hash));
  hooks.start.push(() => { const hash = linkNow(); if (hash !== null) void asked(hash); });
  if (uiNext()) {
    onOurs.add(watch);
    window.addEventListener(HOSTS_CHANGED, watch);
    // (told of the copy at each change of a project in it too: followed once)
    let copy: object | null = null;
    onProjects.add((p) => { if (p && p !== copy) p.copy.onChange((ids) => { if (!ids.length || ids.some((id) => (p.copy.get(id)?.rec.kind ?? "outside") === "outside")) changed(); }); copy = p; changed(); });
    window.addEventListener(HOSTS_FORGOTTEN, () => { view?.gone(); twiceSaid.clear(); left = []; watch(); changed(); });
    onShut.add(() => { view?.gone(); changed(); });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") say(); });
    setInterval(say, 3_600_000);
  }
}
