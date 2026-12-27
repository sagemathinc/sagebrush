// This browser's side of the account's list of hosts (../account-list.ts): what it has now, as such a list, and the
// account's list put in its place here: the host records (hosts.ts), the order of the chat list's sections and the pinned
// chats. All in localStorage, and `settle` does it in one go, so nothing of another tab's or the person's comes between.
//
// - A host paired while nobody was signed in is this browser's own (HOSTS_ALONE), till the person puts it in the account.
// - So is one the account has no room for, and one whose key in the account isn't the key pinned here: that key is never
//   taken; this browser keeps its own, and says so.
// - `paired`, by which the page tells one pairing from the next, stays this browser's; when the account's list says the
//   host was paired (`at`) is kept beside it (HOSTS_ACCOUNT).
// - A host without a relay has its port in the list. For any other the port is this device's affair, and stays here.
import { goneIn, goneNone, goneTo, inOrder, listName, mergeLists, moveIn, takenOut, withGone, type AccountList, type GoneHost, type ListedHost, type Pin } from "../account-list";
import { forgetHostRecord, hostRecords, HOSTS_CHANGED, keepHost, type HostRecord } from "./hosts";
import { copyHidden, forgetKept, HOST_CHAT_LISTS, HOST_CHAT_PINS, HOSTS_ACCOUNT, HOSTS_ALONE, HOSTS_KEY, HOSTS_LET_IN, isHostChat, ownerNow, SIDE_ORDER_KEY, undoOnForget } from "./sign-out";

/** A host as this browser last found it in the account's list. */
type Known = { /** its record's here then */ paired: number; at: number; by: string;
  /** this browser has been let in there */
  in?: true;
  /** the account's key for it is another one */
  other?: true;
  /** the account's list had it, so when it isn't there any more, it was removed, not paired here just now: also when the page
   *  closed before the list was noted as taken */
  up?: true;
  /** its name and place in the list as they were put in place here, in the same step: whether the person has changed them
   *  since is told by these, not by the list noted as taken, which may be one from before (the page closed first) */
  name?: string; place?: number };
export type Followed = { account: string; hosts: Record<string, Known>; /** hosts in the list that this browser couldn't keep, or doesn't yet (added by a browser that waits for the person's word): never taken for removed here */ not: string[]; /** hosts only found in an earlier version of the list that the person doesn't want */ no?: string[]; /** (as it was kept before the list itself said what is gone: by when they were paired) */ over?: Record<string, number>; /** the keys the person's other browsers sign with (sign-key.ts), and those this one had */ signers?: string[];
  /** the pins as they were put in place here, each with the time the list gives it: also when the page closed before the list
   *  was noted as taken */ pins?: Pin[]; /** pins the person took off here, till the list says so: one that isn't here for any other reason was taken off by the list */ off?: Pin[]; /** likewise where this browser's own chats stand */ here?: number;
  /** what of this is still to be put in place here; there only while that is done, or if it was cut short */ doing?: Doing };
/** Each with what was there before, so that what the person changed since stays: the names by host, the order as it was
 *  written and is to be, the pins by chat (whether one stays or goes, `pins` says). */
type Doing = { names: Record<string, string>; order?: { was: string | null; now: string[] }; pins: Record<string, unknown> };

const json = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } };
const map = (k: string): Record<string, unknown> => { const v = json(k); return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}; };
/** Written only when it says something new; whether it did. */
const put = (k: string, v: unknown): boolean => { const s = JSON.stringify(v); if (localStorage.getItem(k) === s) return false; localStorage.setItem(k, s); return true; };

/** What this browser keeps of `account`'s list; null when it follows none: signed out since, or its records are gone (then
 *  what isn't here says nothing). */
export function followed(account: string): Followed | null {
  const v = json(HOSTS_ACCOUNT) as Partial<Followed> | null;
  if (!v || v.account !== account || typeof v.hosts !== "object" || !v.hosts || !Array.isArray(v.not)) return null;
  return Array.isArray(json(HOSTS_KEY)) || (!Object.keys(v.hosts).length && localStorage.getItem(HOSTS_KEY) === null) ? (v as Followed) : null;
}
const isAlone = (r: HostRecord) => map(HOSTS_ALONE)[r.id] === r.paired;
/** The hosts of this browser alone: paired while nobody was signed in. */
export const aloneHosts = (): HostRecord[] => hostRecords().filter(isAlone);
export function setAlone(r: HostRecord, on: boolean) {
  const v = map(HOSTS_ALONE);
  if (on) v[r.id] = r.paired; else delete v[r.id];
  put(HOSTS_ALONE, v);
}
export const letIn = (): string[] => { const v = json(HOSTS_LET_IN); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; };
export const setLetIn = (id: string) => put(HOSTS_LET_IN, [...letIn().filter((x) => x !== id), id].slice(-200));

/** `host` let this browser in, or (`on` false) doesn't. */
export function setIn(account: string, host: string, on: boolean) {
  const f = followed(account), k = f?.hosts[host];
  if (!f || !k || !!k.in === on) return;
  if (on) k.in = true; else delete k.in;
  put(HOSTS_ACCOUNT, f);
}

/** A host in the list that isn't kept here is to be forgotten: gone from here, as one that was kept is. */
export function setNot(account: string, host: string) { const f = followed(account); if (f?.not.includes(host)) put(HOSTS_ACCOUNT, { ...f, not: f.not.filter((x) => x !== host) }); }

/** What this browser remembers as gone from before the list itself said so. */
export const goneBefore = (account: string): GoneHost[] => Object.entries(followed(account)?.over ?? {}).flatMap(([id, at]) => (Number.isSafeInteger(at) ? [{ id, at, pins: 0 }] : []));
/** A host only found in an earlier version of the list: used here from now on, by this browser's word (`me`)… */
export function adopt(account: string, h: ListedHost, me: string): boolean {
  const f = followed(account), r: HostRecord = { id: h.id, name: h.name, key: h.key, ...(h.relay ? { relay: h.relay } : { port: h.port! }), paired: h.at };
  if (!f || hostRecords().some((x) => x.id === h.id) || !keepHost(r)) return false;
  put(HOSTS_ACCOUNT, { ...f, hosts: { ...f.hosts, [h.id]: { paired: r.paired, at: h.at, by: me } } });
  return true;
}
/** …or not wanted, in any of the person's browsers. */
export function setNo(account: string, host: string) { const f = followed(account); if (f) put(HOSTS_ACCOUNT, { ...f, no: [...(f.no ?? []).filter((x) => x !== host), host] }); }

/** Which of this browser's own changes to names and places a list was made with. */
export type Won = { names: Set<string>; places: Set<string> };
/** What the merge is to take for the earlier state of a name or a place, so that this browser's word counts where the person
 *  changed it here, and only there: `was` in the list taken last, `is` here now, `set` as it was put in place here, `its`
 *  there now. (Not changed here since it was put in place: what is there now counts, if that isn't what was; else it may be a
 *  change of this browser's that never went up.) `own`: known for the person's own change. */
const earlier = <T,>(was: T | undefined, is: T, set: T | undefined, its: T, own: boolean, none: T): T => (own ? none : set === undefined ? was ?? its : is !== set ? set : its !== was ? is : was);

const BROWSER = "browser", keyOf = (id: string) => (id === BROWSER ? BROWSER : `host:${id}`);
/** The sections in the order they're shown: what the person moved, else the hosts as they came, then this browser. */
function shown(hosts: HostRecord[]): string[] {
  const l = json(SIDE_ORDER_KEY), order = Array.isArray(l) ? l : [], at = (id: string) => { const i = order.indexOf(keyOf(id)); return i < 0 ? 1e9 : i; };
  return [...hosts.map((h) => h.id), BROWSER].sort((a, b) => at(a) - at(b));
}
/** `now`, the hosts and this browser's chats as they stand, with what else the person placed among them, which is this
 *  browser's alone (projects, My files in Files): the first and the last stay so, any other stays under what it was under. */
function withOthers(now: string[]): string[] {
  const l = json(SIDE_ORDER_KEY), old = (Array.isArray(l) ? l : []).filter((k): k is string => typeof k === "string"), other = (k: string) => k !== BROWSER && !k.startsWith("host:");
  const out = [...now], last = old.findLastIndex((k) => !other(k));
  old.forEach((k, i) => { if (!other(k) || out.includes(k)) return; const under = old.slice(0, i).findLast((x) => out.includes(x)); if (i > last) out.push(k); else out.splice(under === undefined ? 0 : out.indexOf(under) + 1, 0, k); });
  return out;
}
/** `l` with its sections in this order: only those that were moved get another place. */
function arranged(l: AccountList, order: string[]): AccountList {
  const place = new Map(l.hosts.map((h) => [h.id, h.place]).concat([[BROWSER, l.here]] as never) as [string, number][]);
  // (the most that stand in order as they are stay: the longest rising run)
  const best: number[] = [], from: number[] = [];
  let end = -1;
  const before = (a: string, b: string) => place.get(a)! < place.get(b)! || (place.get(a) === place.get(b) && a < b);
  order.forEach((id, i) => {
    best[i] = 1; from[i] = -1;
    for (let j = 0; j < i; j++) if (before(order[j], id) && best[j] + 1 > best[i]) { best[i] = best[j] + 1; from[i] = j; }
    if (end < 0 || best[i] > best[end]) end = i;
  });
  const stay = new Set<string>();
  for (let i = end; i >= 0; i = from[i]) stay.add(order[i]);
  for (let i = order.length - 1; i >= 0; i--) if (!stay.has(order[i])) l = moveIn(l, order[i], order[i + 1] ?? null);
  return l;
}

/** The hosts this browser has now that are the account's, their order and the pinned chats, as a list, told from the one it
 *  took last (`base`; null: none). `me`: this browser in the account. */
export function localList(account: string, base: AccountList | null, me: string, now: number, gone: AccountList["gone"] = base?.gone ?? null): AccountList {
  // (what was paired or pinned here since is later than what is gone, whatever the clocks of the person's browsers say; the
  //  very pairing that is gone stays that)
  const to = goneTo(gone), later = (r: HostRecord, b?: ListedHost, k?: Known) => { const g = to.host(r.id), l = Math.max(b?.at ?? 0, k?.at ?? 0); return Math.max(r.paired, r.paired < g ? g + 1 : 0, r.paired < l ? l + 1 : 0); };
  const f = followed(account), B = new Map(base?.hosts.map((h) => [h.id, h])), recs = hostRecords().filter((r) => !isAlone(r));
  const put = (id: string) => (id === BROWSER ? f?.here ?? base?.here : f?.hosts[id]?.place ?? B.get(id)?.place);
  const most = Math.max(put(BROWSER) ?? -1, ...[...B.keys(), ...Object.keys(f?.hosts ?? {})].map((id) => put(id) ?? -1));
  const hosts = recs.map((r, i): ListedHost => {
    const b = B.get(r.id), k = f?.hosts[r.id], same = k?.paired === r.paired;
    if (b && same && k!.other) return { ...b, place: put(r.id)! };
    return { id: r.id, key: r.key, name: listName(r.name), ...(r.relay ? { relay: r.relay } : { port: r.port! }), place: put(r.id) ?? most + 1 + i, at: same ? k!.at : later(r, b, k), by: same ? k!.by : me, ...(b?.sig && same && b.by === k!.by && b.at === k!.at && b.key === r.key ? { sig: b.sig } : {}) };
  });
  const not = (f?.not ?? []).flatMap((id) => (hosts.some((h) => h.id === id) ? [] : B.get(id) ?? []));
  const list = arranged({ hosts: [...hosts, ...not], here: put(BROWSER) ?? most + 1 + recs.length, pins: [], vouchers: base?.vouchers ?? [], signers: base?.signers ?? [], gone: base?.gone ?? null, found: (base?.found ?? []).filter((h) => !f?.no?.includes(h.id) && !hosts.some((x) => x.id === h.id)) }, shown(recs));
  // (a pinned chat's host: as the page last listed it, else as the list had it)
  const of = new Map<string, string>(), was = new Map(base?.pins.map((p) => [p.chat, p])), have = new Set(list.hosts.map((h) => h.id));
  for (const p of base?.pins ?? []) of.set(p.chat, p.host);
  for (const [h, l] of Object.entries(map(HOST_CHAT_LISTS))) if (Array.isArray(l)) for (const c of l) if (typeof c?.id === "string") of.set(c.id, h);
  for (const p of f?.pins ?? []) { of.has(p.chat) || of.set(p.chat, p.host); was.set(p.chat, p); }
  for (const [chat, on] of Object.entries(map(HOST_CHAT_PINS))) {
    const host = of.get(chat), p = was.get(chat);
    // ("new": pinned by the person since, so of now, whatever was there before)
    if (on && host && have.has(host) && isHostChat(chat)) list.pins.push({ host, chat, at: on !== "new" && p?.host === host ? p.at : Math.max(now, to.pin({ host, chat }) + 1) });
  }
  for (const p of base?.pins ?? []) if (not.some((h) => h.id === p.host)) list.pins.push(p);
  return list;
}

/** Put in place here what `f` says is still to be: the names, the order and the pins. Noted first, so where there's no room
 *  for it, or the page closes in the middle, the rest is done the next time, and isn't taken for the person's change. */
function finish(f: Followed): boolean {
  const { doing: d, ...done } = f;
  if (!d) return false;
  for (const r of hostRecords()) { const k = f.hosts[r.id]; if (k?.paired === r.paired && k.name !== undefined && d.names[r.id] === r.name) keepHost({ ...r, name: k.name }); }
  if (d.order && localStorage.getItem(SIDE_ORDER_KEY) === d.order.was) put(SIDE_ORDER_KEY, d.order.now);
  const pins = map(HOST_CHAT_PINS), stay = new Set(f.pins?.map((p) => p.chat));
  for (const [chat, was] of Object.entries(d.pins)) if ((pins[chat] ?? null) === was) { if (stay.has(chat)) pins[chat] = true; else delete pins[chat]; }
  put(HOST_CHAT_PINS, pins);
  put(HOSTS_ACCOUNT, done);
  return true;
}

const signing = (l: AccountList, by: string, at: number, key?: string): AccountList => (!key || l.signers.some((s) => s.key === key && s.by === by) ? l : { ...l, signers: [...l.signers.filter((s) => s.key !== key), { by, key, at }] });
/** The keys whose word is the person's here because their browser is one of the account's; none unless the account is signed
 *  in here for certain. */
export function accountSigners(): string[] {
  const o = ownerNow(), l = o === null || copyHidden() ? null : followed(o)?.signers;
  return Array.isArray(l) ? l.filter((x) => typeof x === "string") : [];
}

export type Settled = { /** the account's list, with what changed here */ list: AccountList; won: Won; /** hosts it has no room for */ left: string[]; /** hosts it has another key for */ otherKey: string[] };
/** What `theirs` says is there now, and what changed here since `base`, made one, and put in place here. `key`: what this
 *  browser signs with; `counts`: whether a browser's word is the person's here; `adder`: who truly added a host, null when
 *  that isn't known; `mayAdopt`: whether this browser may put its own word in the place of one that doesn't count here;
 *  `silent`: the list there is by a browser that doesn't say what it takes out; `gone`: what the list this browser took last
 *  said is gone, also when that is no `base` (signed out since). */
export function settle(account: string, base: AccountList | null, theirs: AccountList, me: string, now: number, o: { key?: string; counts?: (browser: string) => boolean; adder?: (h: ListedHost) => { id: string; removed: boolean } | null; mayAdopt?: boolean; silent?: boolean; gone?: AccountList["gone"]; /** this browser's own changes that didn't go up yet, as the settling before this one said */ won?: Won } = {}): Settled {
  let f = followed(account), changed = false;
  if (f && finish(f)) { changed = true; f = followed(account); }
  // (paired here while signed out, and in the account all the same: it's the account's)
  for (const r of aloneHosts()) if (theirs.hosts.some((h) => h.id === r.id)) setAlone(r, false);
  const said = goneIn(base?.gone ?? null, o.gone ?? null), here = signing(localList(account, base, me, now, goneIn(said, theirs.gone)), me, now, o.key), recs = hostRecords(), was = shown(recs), pinned = map(HOST_CHAT_PINS);
  // (what was put in place here and isn't any more, the person took out here, also when the list it came with was never
  //  noted as taken: the page closed first)
  const its = goneTo(theirs.gone), off = { hosts: Object.entries(f?.hosts ?? {}).flatMap(([id, k]) => (recs.some((r) => r.id === id) ? [] : [{ id, at: k.at, pins: 0 }])), pins: [...(f?.off ?? []), ...(f?.pins ?? [])].filter((p) => !pinned[p.chat]) };
  const mine = said || off.hosts.length || off.pins.length ? { ...here, gone: goneIn(said, { ...goneNone(), ...off }) } : here;
  const has = new Set(theirs.hosts.map((h) => `${h.id} ${h.at}`)), up = (h: { id: string; at: number }) => (has.has(`${h.id} ${h.at}`) || (f?.hosts[h.id]?.up && f.hosts[h.id].at === h.at) ? { up: true as const } : {});
  const taken = mine.hosts.filter((h) => up(h).up && takenOut(theirs, h) && ![...theirs.hosts, ...theirs.found, ...(base?.hosts ?? [])].some((x) => x.id === h.id));
  const T = new Map(theirs.hosts.map((h) => [h.id, h])), M = new Map(mine.hosts.map((h) => [h.id, h])), won: Won = { names: new Set(), places: new Set() };
  const own = <T,>(l: Set<string>, id: string, was: T | undefined, is: T, set: T | undefined) => { const y = !!(o.won && (l === won.names ? o.won.names : o.won.places).has(id)) || is !== (set ?? was ?? is); if (y) l.add(id); return y; };
  const as = (h: ListedHost, was?: ListedHost): ListedHost => {
    const m = M.get(h.id), t = T.get(h.id), k = f?.hosts[h.id];
    return !m || !t ? h : { ...h, name: earlier(was?.name, m.name, k?.name, t.name, own(won.names, h.id, was?.name, m.name, k?.name), ""), place: earlier(was?.place, m.place, k?.place, t.place, own(won.places, h.id, was?.place, m.place, k?.place), NaN) };
  };
  // (a host that was put in place here, though the list it came with was never noted as taken, was there before too)
  const seen = base && { ...base, hosts: [...base.hosts.map((h) => as(h, h)), ...theirs.hosts.flatMap((h) => (f?.hosts[h.id]?.place !== undefined && !base.hosts.some((x) => x.id === h.id) ? [as({ ...h, at: f.hosts[h.id].at })] : []))], here: earlier(base.here, mine.here, f?.here, theirs.here, own(won.places, BROWSER, base.here, mine.here, f?.here), NaN) };
  // (a pin of the earlier list that was taken off here by a later one, not by the person, may be there again since)
  if (seen && f?.pins) { const by = new Set([...f.pins, ...off.pins, ...mine.pins].map((p) => p.chat)); seen.pins = seen.pins.filter((p) => by.has(p.chat)); }
  const m = mergeLists(seen, withGone(mine, taken.map((h) => ({ id: h.id, at: h.at, pins: 0 }))), theirs);
  if (o.silent ?? !theirs.gone) m.list.gone = goneIn(m.list.gone, goneNone(now));
  // (a host kept here whose adder was removed, isn't known, or doesn't count here: this browser's word takes that one's
  //  place, so the others go on having it, and a browser that comes later gets it)
  const held = new Map(recs.filter((r) => !isAlone(r)).map((r) => [r.id, r.key])), adder = (h: ListedHost) => (o.adder ? o.adder(h) : { id: h.by, removed: false }) ?? (h.by === me && held.get(h.id) === h.key ? { id: me, removed: false } : null);
  const good = (h: ListedHost) => { const a = adder(h); return !!a && !a.removed && (a.id === me || !o.counts || o.counts(a.id)); };
  m.list.hosts = m.list.hosts.map((h) => { if (held.get(h.id) !== h.key || good(h)) return h; const a = adder(h); return !a || a.removed || o.mayAdopt ? { ...h, by: me, sig: undefined } : h; });
  const L = new Map(m.list.hosts.map((h) => [h.id, h]));
  const next: Followed = { account, hosts: {}, not: [] }, left = m.left.map((h) => h.id), otherKey: string[] = [];
  next.signers = m.list.signers.filter((s) => s.key !== o.key && (s.by === me || o.counts?.(s.by) === true)).map((s) => s.key);
  // (paired here by its link: it has let this browser in)
  const known = (r: HostRecord, h: ListedHost, other: boolean): Known => ({ paired: r.paired, at: h.at, by: h.by, ...(f?.hosts[r.id]?.paired !== r.paired || f.hosts[r.id].in ? { in: true as const } : {}), ...up(h), ...(other ? { other: true as const } : {}), name: h.name, place: h.place });
  const gone: string[] = [];
  const doing: Doing = { names: {}, pins: {} };
  for (const r of recs) {
    const h = L.get(r.id);
    if (isAlone(r) || left.includes(r.id)) continue;
    if (!h) { gone.push(r.id); continue; }
    if (h.key !== r.key) { otherKey.push(r.id); next.hosts[r.id] = known(r, h, true); continue; }
    next.hosts[r.id] = known(r, h, false);
    if (h.name !== r.name) doing.names[r.id] = r.name;
    const now2: HostRecord = { id: r.id, name: r.name, key: r.key, ...(h.relay ? { relay: h.relay } : {}), ...(h.relay ? (r.port ? { port: r.port } : {}) : { port: h.port! }), paired: r.paired };
    if (["relay", "port"].some((k) => now2[k as "name"] !== r[k as "name"])) { keepHost(now2); changed = true; }
  }
  // (in the list's order: the hosts' own lists show them as they were kept)
  for (const h of inOrder(m.list)) {
    if (recs.some((r) => r.id === h.id)) continue;
    // (added by a browser that waits for the person's word, or by nobody known: in the list, and nothing is done with it)
    if (!good(h)) { next.not.push(h.id); continue; }
    const r: HostRecord = { id: h.id, name: h.name, key: h.key, ...(h.relay ? { relay: h.relay } : { port: h.port! }), paired: h.at };
    if (!keepHost(r)) { next.not.push(h.id); continue; }
    changed = true;
    next.hosts[h.id] = { paired: r.paired, at: h.at, by: h.by, ...up(h), name: h.name, place: h.place };
    // (another tab's sign-out heard late: this write came after it)
    undoOnForget(() => { if (hostRecords().some((x) => x.id === r.id && x.paired === r.paired)) forgetHostRecord(r.id); });
  }
  next.pins = m.list.pins;
  const waits = off.pins.filter((p, i, l) => Math.max(its.pin(p), theirs.gone?.pinsTo ?? -1) < p.at && !m.list.pins.some((x) => x.chat === p.chat) && l.findIndex((x) => x.chat === p.chat) === i);
  if (waits.length) next.off = waits;
  next.here = m.list.here;
  // (pins before the hosts that go: a host's go with it)
  const pins = map(HOST_CHAT_PINS), want = new Set(m.list.pins.map((p) => p.chat));
  for (const p of [...(base?.pins ?? []), ...mine.pins]) if (!want.has(p.chat) && p.chat in pins) doing.pins[p.chat] = pins[p.chat];
  for (const c of want) if (pins[c] !== true) doing.pins[c] = pins[c] ?? null;
  for (const id of gone) { forgetKept(id); forgetHostRecord(id); changed = true; }
  // (the order: the list's, with this browser's own hosts where they stood, each after the one it was under)
  const order = [...inOrder(m.list).filter((h) => next.hosts[h.id]).map((h) => ({ id: h.id, place: h.place })), { id: BROWSER, place: m.list.here }].sort((a, b) => a.place - b.place || (a.id < b.id ? -1 : 1)).map((x) => x.id);
  was.forEach((id, i) => { if (order.includes(id) || gone.includes(id)) return; const j = i ? order.indexOf(was[i - 1]) : -1; order.splice(j + 1, 0, id); });
  // (one that gets another name is kept anew, after the others)
  const kept = hostRecords(), named = (r: HostRecord) => Number(r.id in doing.names);
  if (order.join() !== shown(kept.sort((a, b) => named(a) - named(b))).join()) doing.order = { was: localStorage.getItem(SIDE_ORDER_KEY), now: withOthers(order.map(keyOf)) };
  // (said here till the list says so)
  if (goneBefore(account).some((h) => goneTo(base?.gone ?? null).host(h.id) < h.at)) next.over = f!.over;
  const no = (f?.no ?? []).filter((id) => base?.found.some((h) => h.id === id));
  if (no.length) next.no = no;
  if (doing.order || Object.keys({ ...doing.names, ...doing.pins }).length) { next.doing = doing; changed = true; }
  put(HOSTS_ACCOUNT, next);
  finish(next);
  if (changed) try { window.dispatchEvent(new Event(HOSTS_CHANGED)); } catch {}
  return { list: m.list, won, left, otherKey };
}
/** This browser isn't one of the account's any more: the hosts it had from its list go, with what was kept of them; those of
 *  this browser alone stay. How many stay. */
export function leaveAccount(account: string): number {
  const f = followed(account);
  for (const id of Object.keys(f?.hosts ?? {})) { forgetKept(id); forgetHostRecord(id); }
  if ((json(HOSTS_ACCOUNT) as Partial<Followed> | null)?.account === account) try { localStorage.removeItem(HOSTS_ACCOUNT); localStorage.removeItem(HOSTS_LET_IN); } catch {}
  return hostRecords().length;
}
