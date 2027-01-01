// What the account's own record holds (e2e/account-record.ts): the person's hosts, their order, the pinned chats on them,
// the vouchers by which one browser lets another in at a host (host/src/link/vouch.ts), and the key each browser signs with
// what the person says to all their agents (hostlink/sign-key.ts). Pure: its form and bounds, and how two browsers' changes
// become one.
//
// Every browser merges three ways: `base`, the version it took last; `mine`, what is here now; `theirs`, the version
// there now.
//   - In base and gone there: removed in another browser, so it goes here too, whatever was moved or renamed here
//     meanwhile. Unless it was paired again here since (another `at` than base's): then it stays. (Not there, and not said to
//     be gone, though that list says such things: it never had it, as when the server's store is from earlier. It stays.)
//   - Not in base, and only on one side: new, so it's added. Of one host paired in two browsers, theirs is kept, unless
//     that pairing is gone.
//   - A name or a place changed here is taken; else theirs. Each host has a place of its own, so two browsers moving
//     different hosts both get their way; for the same host, the write that comes last. No clock is asked. No two are at one
//     place (`spread`), so there's always room between them, and a move changes no other host's place.
//     A browser that never took a version takes the order there, unless no host is in it yet: then its own stands.
// The same merge again, or after a page that closed in the middle, gives the same.
//
// A host or a pin taken out stays out: the list says so (`gone`), and whoever merges leaves out what either side's list says is
// gone. A host is gone up to when it was paired: paired again, it's another entry, of a later time (account-local.ts sees to
// that whatever the clocks say). The list keeps the latest few hundred, and up to when there may be others (`hostsTo`): more
// than it keeps, or taken out by a browser that didn't say so.
// A host that is only in an earlier version than a browser has seen isn't used by that: it's in the list apart (`found`) till
// the person says whether it's theirs, or a browser that has it in use merges.
// A list written before there was any of this has no `gone`: it says nothing of either, and what the reader knows stays.
//
// Bounds, so that the record always fits: hosts, the length of each text, pins (the oldest go), and vouchers (the oldest
// go: whoever signed one makes it anew), and signing keys (a few of each browser's, which has a new one after a sign-out). A host too many isn't dropped in silence: `left` says which.
//
// Who added a host, and whose a signing key is, each entry says itself: its browser signs that with its own key in the
// account (`sig`, over hostEntryText or signerEntryText), and a reader checks it by the key chain (hostlink/
// account-hosts.ts). An entry without a good one is nobody's: it isn't lost, but nothing is done by its word.
/** An account, as what is signed names it (host/src/link/vouch.ts has the same). */
export type AccountNamed = { site: string; account: string; generation: string };

export const LIST = Object.freeze({ hosts: 40, name: 80, relay: 200, pins: 500, vouchers: 400, signers: 120, each: 8, gone: 200, unpinned: 100, found: 10, wrote: 200 });

export type ListedHost = { id: string; /** its channel key, pinned */ key: string; name: string; relay?: string; port?: number; /** where it stands in the order */ place: number; /** when it was paired */ at: number; /** the device that added it (its id in the key chain) */ by: string; /** …in its own word */ sig?: string };
export type Pin = { host: string; chat: string; at: number };
/** A voucher without what the reader knows already: the account, the host's key, and who the two browsers are. */
export type ListedVoucher = { host: string; to: string; by: string; at: number; sig: string };
/** A key the browser `by` signs with, or did before it was signed out. */
export type ListedSigner = { by: string; key: string; at: number; sig?: string };
/** A host taken out: everything of it up to the pairing at `at`; `pins`: the time of the last pin that went with it. */
export type GoneHost = { id: string; at: number; pins: number };
/** `hostsTo`: others may be gone too, all paired by then; `pinsTo`: likewise. */
export type Gone = { hosts: GoneHost[]; pins: Pin[]; hostsTo: number; pinsTo: number };
export type AccountList = { hosts: ListedHost[]; /** where the browser's own chats stand among them */ here: number; pins: Pin[]; vouchers: ListedVoucher[]; signers: ListedSigner[]; /** what was taken out; null: the list says nothing of it */ gone: Gone | null; /** hosts only an earlier version had, for the person to say */ found: ListedHost[];
  /** of each browser, the number of its last write that is in this list, or in one it was made from: by that a browser whose page
   *  closed as it wrote knows what became of it */ wrote: Record<string, number> };

export const HOST_ENTRY_LABEL = "sagebrush.e2e.account-host.v1", SIGNER_ENTRY_LABEL = "sagebrush.e2e.account-signer.v1";
/** What a browser signs for a host it adds (a name, an address and a place may change without it), and for the key it signs
 *  with what the person says to their agents. */
export const hostEntryText = (of: AccountNamed, h: Pick<ListedHost, "by" | "id" | "key" | "at">) => `${HOST_ENTRY_LABEL}\n${JSON.stringify([of.site, of.account, of.generation, h.by, h.id, h.key, h.at])}`;
export const signerEntryText = (of: AccountNamed, s: Pick<ListedSigner, "by" | "key" | "at">) => `${SIGNER_ENTRY_LABEL}\n${JSON.stringify([of.site, of.account, of.generation, s.by, s.key, s.at])}`;

const HOST = /^[a-z2-7]{26}$/, KEY = /^[A-Za-z0-9_-]{43}$/, DEVICE = HOST, SIG = /^[A-Za-z0-9_-]{86}$/, SIGNER = /^[A-Za-z0-9_-]{87}$/, CHAT = /^[\x21-\x7e]{1,80}$/, RELAY = /^wss?:\/\/[\x21-\x7e]+$/;
// (a name is shown: no line breaks, no hidden or turning characters, no half of a pair)
const NAME = /^[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+$/u;
const time = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
const place = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && Math.abs(x) < 1e15;
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

/** Nothing is gone, as far as the list knows up to `to`. */
export const goneNone = (to = 0): Gone => ({ hosts: [], pins: [], hostsTo: to, pinsTo: to });
export const emptyList = (): AccountList => ({ hosts: [], here: 0, pins: [], vouchers: [], signers: [], gone: null, found: [], wrote: {} });
/** A name as the list keeps it. */
export const listName = (s: string) => [...s.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+/gu, " ").trim()].slice(0, LIST.name).join("") || "a computer";

function hostOf(x: unknown): ListedHost | null {
  const h = obj(x);
  const ok = typeof h.id === "string" && HOST.test(h.id) && typeof h.key === "string" && KEY.test(h.key) && typeof h.name === "string" && NAME.test(h.name) && [...h.name].length <= LIST.name
    && (h.relay === undefined || (typeof h.relay === "string" && h.relay.length <= LIST.relay && RELAY.test(h.relay))) && (h.port === undefined || (Number.isInteger(h.port) && (h.port as number) > 0 && (h.port as number) < 65536))
    && (h.relay !== undefined || h.port !== undefined) && place(h.place) && time(h.at) && typeof h.by === "string" && DEVICE.test(h.by);
  return ok ? { id: h.id as string, key: h.key as string, name: h.name as string, ...(h.relay !== undefined ? { relay: h.relay as string } : {}), ...(h.port !== undefined ? { port: h.port as number } : {}), place: h.place as number, at: h.at as number, by: h.by as string, ...signed(h) } : null;
}
const pinOf = (x: unknown): Pin | null => { const p = obj(x); return typeof p.host === "string" && HOST.test(p.host) && typeof p.chat === "string" && CHAT.test(p.chat) && time(p.at) ? { host: p.host, chat: p.chat, at: p.at } : null; };
const voucherOf = (x: unknown): ListedVoucher | null => {
  const v = obj(x);
  return typeof v.host === "string" && HOST.test(v.host) && typeof v.to === "string" && DEVICE.test(v.to) && typeof v.by === "string" && DEVICE.test(v.by) && time(v.at) && typeof v.sig === "string" && SIG.test(v.sig)
    ? { host: v.host, to: v.to, by: v.by, at: v.at, sig: v.sig } : null;
};
const signerOf = (x: unknown): ListedSigner | null => { const s = obj(x); return typeof s.by === "string" && DEVICE.test(s.by) && typeof s.key === "string" && SIGNER.test(s.key) && time(s.at) ? { by: s.by, key: s.key, at: s.at, ...signed(s) } : null; };
const goneOf = (x: unknown): GoneHost | null => (Array.isArray(x) && x.length === 3 && typeof x[0] === "string" && HOST.test(x[0]) && time(x[1]) && time(x[2]) ? { id: x[0], at: x[1], pins: x[2] } : null);
const unpinnedOf = (x: unknown): Pin | null => (Array.isArray(x) && x.length === 3 ? pinOf({ host: x[0], chat: x[1], at: x[2] }) : null);
const wroteOf = (x: unknown): Record<string, number> => Object.fromEntries(Object.entries(obj(x)).filter((e): e is [string, number] => DEVICE.test(e[0]) && time(e[1])).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, LIST.wrote));
const signed = (x: unknown): { sig?: string } => { const s = obj(x).sig; return typeof s === "string" && SIG.test(s) ? { sig: s } : {}; };
const byId = (h: ListedHost) => h.id, pinKey = (p: Pin) => `${p.host} ${p.chat}`, vKey = (v: ListedVoucher) => `${v.host} ${v.to}`, sKey = (s: ListedSigner) => s.key;
const mapOf = <T>(l: T[], key: (x: T) => string) => new Map(l.map((x) => [key(x), x]));
const lastOf = <T extends { at: number }>(l: T[], key: (x: T) => string, max: number) => {
  // (the newest `max`, in one order whatever order they came in)
  const m = new Map<string, T>();
  for (const x of l) { const had = m.get(key(x)); if (!had || had.at < x.at) m.set(key(x), x); }
  const all = [...m.values()].sort((a, b) => b.at - a.at || (key(a) < key(b) ? -1 : 1)).slice(0, max);
  return all.sort((a, b) => (key(a) < key(b) ? -1 : 1));
};
/** …of them the newest few of each browser. */
const fewOf = (l: ListedSigner[]) => [...new Set(l.map((s) => s.by))].flatMap((by) => lastOf(l.filter((s) => s.by === by), sKey, LIST.each));
/** The hosts in order: by place, and of two at one place, by id. */
export const inOrder = (l: AccountList): ListedHost[] => [...l.hosts].sort((a, b) => a.place - b.place || (a.id < b.id ? -1 : 1));

type Placed = { id: string; place: number };
/** The sections by place, the browser's own among them; of two at one place, by id. */
const placed = (l: AccountList): Placed[] => [...l.hosts.map((h) => ({ id: h.id, place: h.place })), { id: "browser", place: l.here }].sort((a, b) => a.place - b.place || (a.id < b.id ? -1 : 1));
const at = (l: AccountList, p: Placed[]): AccountList => { const m = new Map(p.map((x) => [x.id, x.place])); return { ...l, here: m.get("browser") ?? l.here, hosts: l.hosts.map((h) => (m.has(h.id) ? { ...h, place: m.get(h.id)! } : h)) }; };
/** `n` places in order between two others (undefined: no other on that side), or null where there's no room. */
function between(lo: number | undefined, hi: number | undefined, n: number): number[] | null {
  const from = lo ?? (hi === undefined ? -1 : hi - n - 1), to = hi ?? from + n + 1;
  const l = Array.from({ length: n }, (_, i) => from + ((to - from) * (i + 1)) / (n + 1));
  return l.every((x, i) => place(x) && x > (i ? l[i - 1] : lo ?? -Infinity)) && (hi === undefined || l[n - 1] < hi) ? l : null;
}
/** `l` with no two at one place, as two added at once are: the first stays, the others come between it and the next. In the
 *  same order, and the same in every browser. */
function spread(l: AccountList): AccountList {
  const all = placed(l), moved: Placed[] = [];
  for (let i = 0, j; i < all.length; i = j) {
    for (j = i + 1; j < all.length && all[j].place === all[i].place;) j++;
    if (j - i < 2) continue;
    const p = between(all[i].place, all[j]?.place, j - i - 1);
    if (!p) return at(l, all.map((x, n) => ({ id: x.id, place: n })));
    p.forEach((place, n) => moved.push({ id: all[i + 1 + n].id, place }));
  }
  return moved.length ? at(l, moved) : l;
}

/** What any of these says is gone, in its one form; null: none says anything. Past the bound, the ones paired first are
 *  joined into one time. */
export function goneIn(...l: (Gone | null)[]): Gone | null {
  const all = l.filter((x): x is Gone => x !== null);
  if (!all.length) return null;
  const H = new Map<string, GoneHost>();
  for (const h of all.flatMap((x) => x.hosts)) { const had = H.get(h.id); H.set(h.id, { id: h.id, at: Math.max(h.at, had?.at ?? 0), pins: Math.max(h.pins, had?.pins ?? 0) }); }
  let hostsTo = Math.max(...all.map((x) => x.hostsTo)), pinsTo = Math.max(...all.map((x) => x.pinsTo));
  const hosts = [...H.values()].sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
  for (const h of hosts.splice(LIST.gone)) { hostsTo = Math.max(hostsTo, h.at); pinsTo = Math.max(pinsTo, h.pins); }
  const every = lastOf(all.flatMap((x) => x.pins), pinKey, Infinity), pins = lastOf(every, pinKey, LIST.unpinned), kept = new Set(pins);
  for (const p of every) if (!kept.has(p)) pinsTo = Math.max(pinsTo, p.at);
  return { hosts: hosts.sort((a, b) => (a.id < b.id ? -1 : 1)), pins, hostsTo, pinsTo };
}
/** The time up to which a host, or a pin, is gone; -1: it isn't. */
export function goneTo(g: Gone | null) {
  const H = new Map(g?.hosts.map((h) => [h.id, h])), P = new Map(g?.pins.map((p) => [pinKey(p), p.at]));
  return { host: (id: string) => H.get(id)?.at ?? -1, pin: (p: { host: string; chat: string }) => Math.max(P.get(`${p.host} ${p.chat}`) ?? -1, H.has(p.host) ? H.get(p.host)!.pins : -1) };
}
/** Whether `h`, which isn't in `l`, was taken out there: by its word, or by its absence where it has none (a list from
 *  before, or it doesn't know of all that is gone). */
export const takenOut = (l: AccountList, h: { id: string; at: number }) => !l.gone || h.at <= Math.max(goneTo(l.gone).host(h.id), l.gone.hostsTo);
/** `l`, which also says that these hosts are gone. */
export const withGone = (l: AccountList, hosts: GoneHost[]): AccountList => (hosts.length ? { ...l, gone: goneIn(l.gone, { ...goneNone(), hosts }) } : l);

/** In its one form: within the bounds, each at a place of its own, each thing once, and nothing of a host that isn't there or of what is gone. `left`: hosts too many. */
function whole(l: AccountList, first: ReadonlySet<string> = new Set()): { list: AccountList; left: ListedHost[] } {
  const gone = goneIn(l.gone), to = goneTo(gone), stays = (h: ListedHost) => h.at > to.host(h.id);
  const all = [...mapOf(l.hosts, byId).values()].filter(stays).sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || a.at - b.at || (a.id < b.id ? -1 : 1));
  const hosts = all.slice(0, LIST.hosts).sort((a, b) => (a.id < b.id ? -1 : 1)), here = new Set(hosts.map(byId)), any = new Set(all.map(byId));
  return {
    list: { ...spread({ ...l, hosts }), gone, found: lastOf(l.found.filter((h) => !any.has(h.id) && stays(h)), byId, LIST.found + LIST.hosts - hosts.length), pins: lastOf(l.pins.filter((p) => here.has(p.host) && p.at > to.pin(p)), pinKey, LIST.pins), vouchers: lastOf(l.vouchers.filter((v) => here.has(v.host)), vKey, LIST.vouchers), signers: lastOf(fewOf(l.signers), sKey, LIST.signers), wrote: wroteOf(l.wrote) },
    left: all.slice(LIST.hosts),
  };
}

/** A version a newer Sagebrush wrote, which this one can't read, and must not write over. */
export class NewerList extends Error { constructor() { super("Your computers were saved by a newer version of Sagebrush. Reload this page to get it."); } }

/** The record's data as a list; no data is an empty one. An entry that isn't one is left out: it came from a browser of
 *  the account all the same, so what is good in the rest stays. */
export function readList(data: Uint8Array | null): AccountList {
  if (!data || !data.length) return emptyList();
  let x: Record<string, unknown>;
  try { x = obj(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data))); } catch { throw new Error("The account's list of computers can't be read."); }
  if (typeof x.v !== "number") throw new Error("The account's list of computers can't be read.");
  if (x.v !== 1) throw new NewerList();
  const l = <T>(k: string, f: (x: unknown) => T | null): T[] => (Array.isArray(x[k]) ? (x[k] as unknown[]).map(f).filter((y): y is T => y !== null) : []);
  const g = obj(x.gone), each = <T>(y: unknown, f: (x: unknown) => T | null): T[] => (Array.isArray(y) ? y.map(f).filter((z): z is T => z !== null) : []), to = (y: unknown) => (time(y) ? y : 0);
  const gone = x.gone === undefined ? null : { hosts: each(g.hosts, goneOf), pins: each(g.pins, unpinnedOf), hostsTo: to(g.hostsTo), pinsTo: to(g.pinsTo) };
  return whole({ hosts: l("hosts", hostOf), here: place(x.here) ? x.here : 0, pins: l("pins", pinOf), vouchers: l("vouchers", voucherOf), signers: l("signers", signerOf), gone, found: l("found", hostOf), wrote: wroteOf(x.wrote) }).list;
}
/** A list as the record's data: the same list always gives the same bytes. */
export function writeList(l: AccountList): Uint8Array {
  // (each entry in its one form, checked as a reader does: one it would leave out is an error here, not a loss there)
  const good = <T>(x: T | null, what: string): T => { if (!x) throw new Error(`the account's list can't keep that ${what}`); return x; };
  if (!place(l.here)) throw new Error("the account's list can't keep that place");
  const { hosts, here, pins, vouchers, signers, gone, found, wrote } = whole(l).list, g = gone ?? goneNone();
  const taken = { hosts: g.hosts.map((h) => [h.id, h.at, h.pins]), pins: g.pins.map((p) => [p.host, p.chat, p.at]), hostsTo: g.hostsTo, pinsTo: g.pinsTo };
  for (const h of taken.hosts) good(goneOf(h), "computer that is gone");
  for (const p of taken.pins) good(unpinnedOf(p), "pin that is gone");
  return new TextEncoder().encode(JSON.stringify({ v: 1, hosts: hosts.map((h) => good(hostOf(h), "computer")), here, pins: pins.map((p) => good(pinOf(p), "pin")), vouchers: vouchers.map((v) => good(voucherOf(v), "voucher")), signers: signers.map((s) => good(signerOf(s), "signing key")), gone: taken, found: found.map((h) => good(hostOf(h), "computer")), wrote }));
}
export const sameList = (a: AccountList, b: AccountList) => { const x = writeList(a), y = writeList(b); return x.length === y.length && x.every((c, i) => c === y[i]); };

export type Merged = { list: AccountList;
  /** hosts paired here that the account has no room for: they stay this browser's own */
  left: ListedHost[];
  /** hosts whose key there isn't the one pinned here: the browser keeps its own, and says so */
  otherKey: string[] };

/** `mine` and `theirs`, each changed since `base` (null: this browser never took one), as one. */
export function mergeLists(base: AccountList | null, mine: AccountList, theirs: AccountList): Merged {
  // (`base` as it is: it's only compared with)
  const b = base ?? emptyList(), otherKey: string[] = [];
  mine = spread(mine); theirs = spread(theirs);
  // (a list from before there was `found` says nothing of it)
  const foundIn = (l: AccountList) => (l.gone ? l.found : b.found), Fm = mapOf(foundIn(mine), byId), Ft = mapOf(foundIn(theirs), byId);
  const B = mapOf(b.hosts, byId), M = mapOf(mine.hosts, byId), T = mapOf(theirs.hosts, byId), hosts: ListedHost[] = [];
  const went = goneTo(goneIn(b.gone, mine.gone, theirs.gone)), isGone = (h: ListedHost) => h.at <= went.host(h.id);
  for (const id of new Set([...M.keys(), ...T.keys()])) {
    const was = B.get(id), m = M.get(id), t = T.get(id), again = (h: ListedHost) => !was || h.at !== was.at;
    // (what is there is a pairing that is gone, and here it's a later one: here's, all of it)
    if (m && t && isGone(t) && !isGone(m)) hosts.push(m);
    else if (m && t) {
      // (paired again here since, and not there: what this browser has now is right, its key too)
      const h = was && again(m) && !again(t) ? m : t;
      if (h === t && m.key !== t.key) otherKey.push(id);
      hosts.push({ ...h, name: was && m.name !== was.name ? m.name : t.name, place: was && m.place !== was.place ? m.place : t.place });
    // (in use in one, and to the other only found in an earlier version: it's in use)
    } else if (t && (!was || again(t) || Fm.has(id))) hosts.push(t);
    else if (m && (again(m) || Ft.has(id) || !takenOut(theirs, m))) hosts.push(m);
  }
  // (changed in one: that one's; in both: the newer, and of one time the same one whoever merges)
  const three = <X extends { at: number }>(key: (x: X) => string, l: (a: AccountList) => X[], kept: (x: X) => boolean = () => false): X[] => {
    // (`kept`: whether one that is in base and not there was never known there)
    const W = mapOf(l(b), key), X_ = mapOf(l(mine), key), Y = mapOf(l(theirs), key), same = (x: X, y?: X) => JSON.stringify(x) === JSON.stringify(y);
    return [...new Set([...X_.keys(), ...Y.keys()])].flatMap((k) => {
      const w = W.get(k), x = X_.get(k), y = Y.get(k);
      if (!x || !y) return !w || (x && kept(x)) ? [(x ?? y)!] : [];
      return [same(x, w) ? y : same(y, w) ? x : y.at !== x.at ? (y.at > x.at ? y : x) : JSON.stringify(y) < JSON.stringify(x) ? y : x];
    });
  };
  const its = goneTo(theirs.gone), pins = three(pinKey, (a) => a.pins, (p) => !!theirs.gone && hosts.some((h) => h.id === p.host) && p.at > Math.max(its.pin(p), theirs.gone.pinsTo)), found = three(byId, foundIn, (h) => !T.has(h.id) && !takenOut(theirs, h))
    // (in use before, and taken out in one, while the other only found it: that pairing is taken out)
    .filter((h) => { const w = B.get(h.id); return !w || h.at > w.at || ((M.has(h.id) || Fm.has(h.id)) && (T.has(h.id) || Ft.has(h.id))); });
  // (what was there, and isn't in one of the two, was taken out there: said from now on)
  const now = mapOf(hosts, byId), still = mapOf(pins, pinKey), waits = new Set(found.map(byId)), every = [b, mine, theirs].flatMap((l) => l.pins), last = (l: Pin[]) => Math.max(0, ...l.map((p) => p.at));
  const out = [...b.hosts, ...b.found].filter((h) => (now.has(h.id) ? now.get(h.id)!.at > h.at : !waits.has(h.id))).map((h): GoneHost => ({ id: h.id, at: h.at, pins: now.has(h.id) ? 0 : last(every.filter((p) => p.host === h.id)) }));
  const off = b.pins.filter((p) => now.has(p.host) && !still.has(pinKey(p))).map((p): Pin => ({ ...p, at: last(every.filter((x) => pinKey(x) === pinKey(p))) }));
  const gone = goneIn(b.gone, mine.gone, theirs.gone, out.length || off.length ? { ...goneNone(), hosts: out, pins: off } : null);
  const { list, left } = whole({ hosts, gone, found, here: (base ? mine.here !== b.here : !theirs.hosts.length) ? mine.here : theirs.here, pins, vouchers: three(vKey, (a) => a.vouchers), signers: three(sKey, (a) => a.signers), wrote: theirs.wrote }, new Set(T.keys()));
  return { list, left, otherKey };
}

/** What to go on from where an earlier version is there than this browser has seen: what it took `last`, and of what only
 *  that version has, `its`, the hosts to be asked about. What either says is gone stays so. */
export function fromEarlier(last: AccountList, its: AccountList): AccountList {
  const has = new Set(last.hosts.map(byId)), to = last.gone?.pinsTo ?? 0, pinned = new Set(last.pins.map(pinKey));
  const there = { ...its, gone: goneIn(its.gone, goneNone()), hosts: its.hosts.filter((h) => has.has(h.id)), found: [...its.found, ...its.hosts.filter((h) => !has.has(h.id))], pins: its.pins.filter((p) => pinned.has(pinKey(p)) || p.at > to) };
  return mergeLists(null, there, last).list;
}

/** …where the version there is by a browser that was removed since: of `its`, the hosts that `last` doesn't have, to be asked about, and
 *  nothing else. What it says is gone, whom it lets in and what it says of a host known here has no weight. `stays`: whether a browser that
 *  stays signed for one: where there's no room for all, those come first. */
export function fromRemoved(last: AccountList, its: AccountList, stays: (h: ListedHost) => boolean = () => false): AccountList {
  const has = new Set([...last.hosts, ...last.found].map(byId));
  // (what was there to be asked about before isn't put out by what it has)
  const room = Math.max(0, LIST.found + LIST.hosts - last.hosts.length - last.found.length), all = lastOf([...its.found, ...its.hosts].filter((h) => !has.has(h.id) && h.at > goneTo(last.gone).host(h.id)), byId, Infinity);
  const first = lastOf(all.filter(stays), byId, room), more = [...first, ...lastOf(all.filter((h) => !stays(h)), byId, room - first.length)];
  return whole({ ...last, found: [...last.found, ...more] }).list;
}

/** The list with one section (a host's id, or "browser": the browser's own chats) moved before another (null: to the end).
 *  Only the moved one's place changes, unless there's no number left between its new neighbours: then the fewest around it. */
export function moveIn(l: AccountList, what: string, before: string | null): AccountList {
  const was = l, all = placed((l = spread(l)));
  if (what === before || !all.some((x) => x.id === what)) return was;
  const rest = all.filter((x) => x.id !== what), i = before === null ? rest.length : rest.findIndex((x) => x.id === before);
  if (i < 0) return was;
  for (let n = 0; ; n++) {
    const a = Math.max(0, i - n), b = Math.min(rest.length, i + n), ids = [...rest.slice(a, i), { id: what }, ...rest.slice(i, b)].map((x) => x.id), p = between(rest[a - 1]?.place, rest[b]?.place, ids.length);
    if (p) return at(l, ids.map((id, k) => ({ id, place: p[k] })));
  }
}
