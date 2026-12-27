// What the account's own record holds (e2e/account-record.ts): the person's hosts, their order, the pinned chats on them,
// the vouchers by which one browser lets another in at a host (host/src/link/vouch.ts), and the key each browser signs with
// what the person says to all their agents (hostlink/sign-key.ts). Pure: its form and bounds, and how two browsers' changes
// become one.
//
// Every browser merges three ways: `base`, the version it took last; `mine`, what is here now; `theirs`, the version
// there now.
//   - In base and gone there: removed in another browser, so it goes here too, whatever was moved or renamed here
//     meanwhile. Unless it was paired again here since (another `at` than base's): then it stays.
//   - Not in base, and only on one side: new, so it's added. Of one host paired in two browsers, theirs is kept.
//   - A name or a place changed here is taken; else theirs. Each host has a place of its own, so two browsers moving
//     different hosts both get their way; for the same host, the write that comes last. No clock is asked.
//     A browser that never took a version takes the order there, unless no host is in it yet: then its own stands.
// The same merge again, or after a page that closed in the middle, gives the same.
//
// Bounds, so that the record always fits: hosts, the length of each text, pins (the oldest go), and vouchers (the oldest
// go: whoever signed one makes it anew), and signing keys (a few of each browser's, which has a new one after a sign-out). A host too many isn't dropped in silence: `left` says which.
//
// Who added a host, and whose a signing key is, each entry says itself: its browser signs that with its own key in the
// account (`sig`, over hostEntryText or signerEntryText), and a reader checks it by the key chain (hostlink/
// account-hosts.ts). An entry without a good one is nobody's: it isn't lost, but nothing is done by its word.
import type { AccountNamed } from "../../host/src/link/vouch.ts";

export const LIST = Object.freeze({ hosts: 40, name: 80, relay: 200, pins: 500, vouchers: 400, signers: 120, each: 8 });

export type ListedHost = { id: string; /** its channel key, pinned */ key: string; name: string; relay?: string; port?: number; /** where it stands in the order */ place: number; /** when it was paired */ at: number; /** the device that added it (its id in the key chain) */ by: string; /** …in its own word */ sig?: string };
export type Pin = { host: string; chat: string; at: number };
/** A voucher without what the reader knows already: the account, the host's key, and who the two browsers are. */
export type ListedVoucher = { host: string; to: string; by: string; at: number; sig: string };
/** A key the browser `by` signs with, or did before it was signed out. */
export type ListedSigner = { by: string; key: string; at: number; sig?: string };
export type AccountList = { hosts: ListedHost[]; /** where the browser's own chats stand among them */ here: number; pins: Pin[]; vouchers: ListedVoucher[]; signers: ListedSigner[] };

export const HOST_ENTRY_LABEL = "sagebrush.e2e.account-host.v1", SIGNER_ENTRY_LABEL = "sagebrush.e2e.account-signer.v1";
/** What a browser signs for a host it adds (a name, an address and a place may change without it), and for the key it signs
 *  with what the person says to their agents. */
export const hostEntryText = (of: AccountNamed, h: Pick<ListedHost, "by" | "id" | "key" | "at">) => `${HOST_ENTRY_LABEL}\n${JSON.stringify([of.site, of.account, of.generation, h.by, h.id, h.key, h.at])}`;
export const signerEntryText = (of: AccountNamed, s: Pick<ListedSigner, "by" | "key" | "at">) => `${SIGNER_ENTRY_LABEL}\n${JSON.stringify([of.site, of.account, of.generation, s.by, s.key, s.at])}`;

const HOST = /^[a-z2-7]{26}$/, KEY = /^[A-Za-z0-9_-]{43}$/, DEVICE = HOST, SIG = /^[A-Za-z0-9_-]{86}$/, SIGNER = /^[A-Za-z0-9_-]{87}$/, CHAT = /^[\x21-\x7e]{1,80}$/, RELAY = /^wss?:\/\/[\x21-\x7e]+$/;
// (a name is shown: no line breaks, no hidden or turning characters, no half of a pair)
const NAME = /^[^\p{Cc}\p{Cf}\p{Cs}]+$/u;
const time = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
const place = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && Math.abs(x) < 1e15;
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

export const emptyList = (): AccountList => ({ hosts: [], here: 0, pins: [], vouchers: [], signers: [] });
/** A name as the list keeps it. */
export const listName = (s: string) => [...s.replace(/[\p{Cc}\p{Cf}\p{Cs}]+/gu, " ").trim()].slice(0, LIST.name).join("") || "a host";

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

/** In its one form: within the bounds, each thing once, and nothing of a host that isn't there. `left`: hosts too many. */
function whole(l: AccountList, first: ReadonlySet<string> = new Set()): { list: AccountList; left: ListedHost[] } {
  const all = [...mapOf(l.hosts, byId).values()].sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || a.at - b.at || (a.id < b.id ? -1 : 1));
  const hosts = all.slice(0, LIST.hosts).sort((a, b) => (a.id < b.id ? -1 : 1)), here = new Set(hosts.map(byId));
  return {
    list: { hosts, here: l.here, pins: lastOf(l.pins.filter((p) => here.has(p.host)), pinKey, LIST.pins), vouchers: lastOf(l.vouchers.filter((v) => here.has(v.host)), vKey, LIST.vouchers), signers: lastOf(fewOf(l.signers), sKey, LIST.signers) },
    left: all.slice(LIST.hosts),
  };
}

/** A version a newer Sagebrush wrote, which this one can't read, and must not write over. */
export class NewerList extends Error { constructor() { super("Your hosts were saved by a newer version of Sagebrush. Reload this page to get it."); } }

/** The record's data as a list; no data is an empty one. An entry that isn't one is left out: it came from a browser of
 *  the account all the same, so what is good in the rest stays. */
export function readList(data: Uint8Array | null): AccountList {
  if (!data || !data.length) return emptyList();
  let x: Record<string, unknown>;
  try { x = obj(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data))); } catch { throw new Error("The account's list of hosts can't be read."); }
  if (typeof x.v !== "number") throw new Error("The account's list of hosts can't be read.");
  if (x.v !== 1) throw new NewerList();
  const l = <T>(k: string, f: (x: unknown) => T | null): T[] => (Array.isArray(x[k]) ? (x[k] as unknown[]).map(f).filter((y): y is T => y !== null) : []);
  return whole({ hosts: l("hosts", hostOf), here: place(x.here) ? x.here : 0, pins: l("pins", pinOf), vouchers: l("vouchers", voucherOf), signers: l("signers", signerOf) }).list;
}
/** A list as the record's data: the same list always gives the same bytes. */
export function writeList(l: AccountList): Uint8Array {
  // (each entry in its one form, checked as a reader does: one it would leave out is an error here, not a loss there)
  const good = <T>(x: T | null, what: string): T => { if (!x) throw new Error(`the account's list can't keep that ${what}`); return x; };
  const { hosts, here, pins, vouchers, signers } = whole(l).list;
  return new TextEncoder().encode(JSON.stringify({ v: 1, hosts: hosts.map((h) => good(hostOf(h), "host")), here, pins: pins.map((p) => good(pinOf(p), "pin")), vouchers: vouchers.map((v) => good(voucherOf(v), "voucher")), signers: signers.map((s) => good(signerOf(s), "signing key")) }));
}
export const sameList = (a: AccountList, b: AccountList) => { const x = writeList(a), y = writeList(b); return x.length === y.length && x.every((c, i) => c === y[i]); };

export type Merged = { list: AccountList;
  /** hosts paired here that the account has no room for: they stay this browser's own */
  left: ListedHost[];
  /** hosts whose key there isn't the one pinned here: the browser keeps its own, and says so */
  otherKey: string[] };

/** `mine` and `theirs`, each changed since `base` (null: this browser never took one), as one. */
export function mergeLists(base: AccountList | null, mine: AccountList, theirs: AccountList): Merged {
  const b = base ?? emptyList(), otherKey: string[] = [];
  const B = mapOf(b.hosts, byId), M = mapOf(mine.hosts, byId), T = mapOf(theirs.hosts, byId), hosts: ListedHost[] = [];
  for (const id of new Set([...M.keys(), ...T.keys()])) {
    const was = B.get(id), m = M.get(id), t = T.get(id), again = (h: ListedHost) => !was || h.at !== was.at;
    if (m && t) {
      // (paired again here since, and not there: what this browser has now is right, its key too)
      const h = was && again(m) && !again(t) ? m : t;
      if (h === t && m.key !== t.key) otherKey.push(id);
      hosts.push({ ...h, name: was && m.name !== was.name ? m.name : t.name, place: was && m.place !== was.place ? m.place : t.place });
    } else if (t && (!was || again(t))) hosts.push(t);
    else if (m && again(m)) hosts.push(m);
  }
  const three = <X>(key: (x: X) => string, l: (a: AccountList) => X[]): X[] => {
    const W = mapOf(l(b), key), X_ = mapOf(l(mine), key), Y = mapOf(l(theirs), key);
    return [...[...Y].filter(([k]) => X_.has(k) || !W.has(k)).map(([, x]) => x), ...[...X_].filter(([k, x]) => !Y.has(k) ? !W.has(k) : JSON.stringify(x) !== JSON.stringify(W.get(k))).map(([, x]) => x)];
  };
  const { list, left } = whole({ hosts, here: (base ? mine.here !== b.here : !theirs.hosts.length) ? mine.here : theirs.here, pins: three(pinKey, (a) => a.pins), vouchers: three(vKey, (a) => a.vouchers), signers: three(sKey, (a) => a.signers) }, new Set(T.keys()));
  return { list, left, otherKey };
}

/** The list with one section (a host's id, or "browser": the browser's own chats) moved before another (null: to the end).
 *  Only the moved one's place changes, unless there's no number left between its new neighbours. */
export function moveIn(l: AccountList, what: string, before: string | null): AccountList {
  const all = [...l.hosts.map((h) => ({ id: h.id, place: h.place })), { id: "browser", place: l.here }].sort((a, b) => a.place - b.place || (a.id < b.id ? -1 : 1));
  if (what === before || !all.some((x) => x.id === what)) return l;
  const rest = all.filter((x) => x.id !== what), i = before === null ? rest.length : rest.findIndex((x) => x.id === before);
  if (i < 0) return l;
  const set = (places: Map<string, number>): AccountList => ({ ...l, here: places.get("browser") ?? l.here, hosts: l.hosts.map((h) => (places.has(h.id) ? { ...h, place: places.get(h.id)! } : h)) });
  const lo = rest[i - 1]?.place, hi = rest[i]?.place, at = lo === undefined ? (hi === undefined ? 0 : hi - 1) : hi === undefined ? lo + 1 : (lo + hi) / 2;
  if (place(at) && (lo === undefined || at > lo) && (hi === undefined || at < hi)) return set(new Map([[what, at]]));
  return set(new Map([...rest.slice(0, i), { id: what }, ...rest.slice(i)].map((x, n) => [x.id, n])));
}
