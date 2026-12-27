// The person's hosts in all their browsers, on the page: what the account's list (web/workspace/hostlink/account-hosts.ts,
// in the Cloud chunk) needs of the connections here (host-live.ts), and what those need of it.
// - As a host lets this browser in, it's told who this browser is in the account, if it hasn't been, then which browsers the
//   account has removed; and it says which ones it knows.
// - A host that refused this browser is tried again once there is something new to show it: this browser's keys, or a voucher.
//   One that is too old for that is asked again now and then, while the page is looked at: it may have been updated.
import type { AccountHosts, Told } from "../../workspace/hostlink/account-hosts";
import type { ListedHost } from "../../workspace/account-list";
import { allLinks, linkOf, nowSure, onRefused, openings, openLink, sayRefused, tryAgain, type HostLink } from "./host-live";
import { hostKey } from "../../workspace/hostlink/device-key";
import { hostRecords, metAs, saysWho } from "../../workspace/hostlink/hosts";
import { ownerNow } from "../../workspace/hostlink/sign-out";

let F: AccountHosts | null = null;
/** The account's hosts; null while this browser follows none. */
export const accountHosts = (): AccountHosts | null => (F?.follows ? F : null);
const subs = new Set<() => void>();
/** `f` whenever they change. */
export const onAccountHosts = (f: () => void) => { subs.add(f); return () => void subs.delete(f); };

type Listed = { key?: unknown; kind?: unknown; identity?: unknown; current?: unknown; idle?: unknown };
type Open = { client: object; takes: boolean; said: boolean; /** the browsers it was told are removed */ told: string };
const opens = new Map<string, Open>();
/** what a host that refused this browser was shown */
const shown = new Map<string, string>();
/** Refusals that something new to show may end: this browser isn't known there (yet), or its voucher isn't good. */
const MAY_CHANGE = new Set(["unknown", "voucher", "voucher-old", "removed"]);

/** The list comes with the Cloud chunk, a while after the page's first try of its hosts: a host's no isn't spoken of till
 *  then, or till it's known that none comes (`noAccountHosts`), or for so long after the first no. */
const LIST_MS = 20_000;
let none = false, firstNo = 0;
const listSoon = () => {
  if (F?.follows || none || ownerNow() === null) return false;
  if (!firstNo) { firstNo = Date.now(); setTimeout(allSure, LIST_MS); }
  return Date.now() - firstNo < LIST_MS;
};
const allSure = () => { for (const L of allLinks()) nowSure(L); };
/** This account has no such list here. */
export function noAccountHosts() { none = true; allSure(); }

const openOf = (L: HostLink) => { const o = opens.get(L.record.id); return o && o.client === L.client ? o : null; };
/** Say to the host what it doesn't know yet: who this browser is, who was removed; and hear whom it knows. */
async function say(L: HostLink): Promise<Told> {
  const f = F, o = openOf(L), c = L.client;
  if (!f || !o || !c) return "away";
  if (!o.takes) return "older";
  if (!f.ready) return "away";
  if (!o.said) {
    const identity = await f.identity(L.record, metAs.get(c)?.channel ?? (await hostKey(L.record.id, true)).publicRaw);
    if (!identity) return "away";
    const r = await c.call("device.identify", { identity: { of: identity.of, key: identity.key, sig: identity.sig } });
    if (!r.result) { if (r.error) console.warn("hosts:", L.record.name, r.error.message); return "away"; }
    o.said = true;
  }
  f.accepted(L.record.id, true);
  const removed = f.removedKeys(), text = removed.join();
  if (removed.length && o.told !== text) {
    const r = await c.call("device.refuse", { identities: removed });
    if (!r.result) return "away";
    o.told = text;
  }
  const l = (await c.call("device.list", {})).result as { devices?: Listed[]; left?: Listed[] } | undefined;
  // (one that signed out there comes back by itself: it's known)
  if (Array.isArray(l?.devices)) f.heard(L.record.id, [...l.devices, ...(Array.isArray(l.left) ? l.left.filter((x) => x?.idle !== true) : [])].flatMap((x) => (typeof x?.identity === "string" ? [x.identity] : [])));
  // (one paired before browsers said who they are, and not opened since: it may be one that was removed)
  return l?.devices?.every((x) => x?.current === true || typeof x?.identity === "string" || (x?.kind !== "browser" && x?.kind !== "app")) ? "told" : "unsure";
}
/** A connection that's gone: what its host said counts no more. */
const ended = () => { for (const [id, o] of opens) if (!allLinks().some((L) => L.record.id === id && L.client === o.client)) { opens.delete(id); F?.unheard(id); } };
const again = () => {
  if (!F) return;
  for (const L of allLinks()) {
    if (L.client) { const o = openOf(L); if (o && F.ready && o.takes && (!o.said || o.told !== F.removedKeys().join())) void say(L).catch((e) => console.warn("hosts:", e)); continue; }
    // (what it would be shown now: another than what it refused)
    const now = `${F.ready} ${F.follows} ${F.voucherFor(L.record.id)}`;
    const anew = L.refused && F.ready && MAY_CHANGE.has(L.why ?? "") && shown.get(L.record.id) !== now;
    // (one that may let this browser in now is still being connected)
    if (F.follows && !(anew && L.takes)) nowSure(L);
    if (anew) { shown.set(L.record.id, now); tryAgain(L); }
  }
  tellHosts();
};
/** …told now: what's said of them changed here. */
export const tellHosts = () => { for (const f of [...subs]) try { f(); } catch {} };

// (once every module is here: host-live.ts and this one need each other)
queueMicrotask(() => {
  openings.add((L) => {
    const takes = !!L.identities;
    opens.set(L.record.id, { client: L.client!, takes, said: takes && !!metAs.get(L.client!)?.said, told: "" });
    shown.delete(L.record.id);
    if (F) { if (takes) F.older.delete(L.record.id); else F.older.add(L.record.id); }
    L.notify.delete(heard); L.notify.add(heard);
    L.state.delete(ended); L.state.add(ended);
    void say(L).catch((e) => console.warn("hosts:", e));
  });
  onRefused.add((L, takes) => {
    if (F) { if (takes) F.older.delete(L.record.id); else F.older.add(L.record.id); }
    F?.accepted(L.record.id, false); again();
  });
  sayRefused.soon = (L) => MAY_CHANGE.has(L.why ?? "") && listSoon();
  sayRefused.of = (L) => {
    const f = accountHosts();
    if (!f || !MAY_CHANGE.has(L.why ?? "") || !f.list?.hosts.some((h) => h.id === L.record.id && h.key === L.record.key) || f.alone().includes(L.record.id)) return undefined;
    const by = f.adder(L.record.id), where = by ? `“${by}”` : "a browser that uses it";
    return f.older.has(L.record.id) ? { text: `${L.record.name} needs an update before this browser can use it. You can update it in ${where}.`, short: "Needs an update", update: true, ...(by ? { by } : {}) }
      : { text: `${L.record.name} doesn't know this browser yet. Open Sagebrush in ${where}: that lets this one in.`, short: "Doesn't know this browser yet" };
  };
});
// (a browser came in at a host: which one, by its list)
const heard = (method: string) => { if (method === "device.added") for (const L of allLinks()) if (L.client) void say(L).catch(() => {}); };

async function drop(h: ListedHost, identities: string[], forget: boolean) {
  const r = hostRecords().find((x) => x.id === h.id);
  if (!r) return;
  const L = linkOf(r);
  if (!L.client && !(await openLink(r, L, true))) return;
  const c = L.client!, l = (await c.call("device.list", {})).result as { devices?: Listed[]; left?: Listed[] } | undefined;
  const its = [...(l?.devices ?? []), ...(l?.left ?? [])].filter((x) => typeof x?.key === "string" && (x.current === true ? identities.length > 0 : identities.includes(x.identity as string)));
  // (this one last: its connection ends with it)
  for (const x of its.sort((a, b) => Number(a.current === true) - Number(b.current === true))) await c.call("device.remove", { key: x.key, ...(forget ? { forget } : {}) });
}

/** how often a host that is too old is asked again */
const OLDER_MS = 30_000;
/** The account's hosts are here (page/my-files.ts). */
export function follow(f: AccountHosts) {
  if (!F) setInterval(() => { if (document.visibilityState === "visible") for (const L of allLinks()) if (L.no?.update) tryAgain(L); }, OLDER_MS);
  F = f;
  saysWho.of = (h, channel) => f.identity(h, channel);
  f.connect({
    drop,
    async tell() {
      const out = new Map<string, Told>();
      await Promise.all(allLinks().map(async (L) => { if (L.client) out.set(L.record.id, await say(L).catch((): Told => "away")); }));
      return out;
    },
  });
  for (const [id, o] of opens) if (!o.takes) f.older.add(id);
  for (const L of allLinks()) if (L.refused && L.takes === false) f.older.add(L.record.id);
  f.onChange(again);
  again();
}
