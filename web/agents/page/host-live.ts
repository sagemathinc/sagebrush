// One connection per paired host, shared by everything on the page that talks to it (its chats, host-chats.ts; its
// files, host-files.ts): opened when first needed, opened again by whatever needs it next after it drops. Each user of
// it is told the host's notifications and when the connection opens or closes; `gen` counts the openings, so a user
// that missed one (it was opened by another) knows to catch up.
import { HOSTS_CHANGED, hostRecords, openHost, type HostRecord } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, HOSTS_KEY } from "../../workspace/hostlink/sign-out";
import type { HostClient, Reply } from "../../workspace/hostlink/host-client";
import type { HostConn } from "../../workspace/hostlink/host-location";
import { hostLinkAuth, relaysFor } from "./hosts";

export type HostLink = {
  readonly record: HostRecord;
  client: HostClient | null;
  /** why it isn't connected (the last attempt's or the close's words) */
  down?: string;
  /** the openings so far */
  gen: number;
  readonly notify: Set<(method: string, params: unknown) => void>;
  readonly state: Set<() => void>;
  /** told as an attempt to open it begins, and as it ends, opened or not (`state` only says that it opened or closed) */
  readonly tried: Set<() => void>;
  opening: Promise<void> | null;
  /** forgotten (dropLink): never opened again; a host paired again gets a new link */
  dropped: boolean;
};
const links = new Map<string, HostLink>();

const each = <A extends unknown[]>(fs: Set<(...a: A) => void>, ...a: A) => { for (const f of [...fs]) { try { f(...a); } catch {} } };

/** The host's link (not opened by this). */
export function linkOf(record: HostRecord): HostLink {
  let l = links.get(record.id);
  if (!l) { l = { record, client: null, gen: 0, notify: new Set(), state: new Set(), tried: new Set(), opening: null, dropped: false }; links.set(record.id, l); }
  return l;
}

/** Open the host's link if it isn't open (one attempt at a time, shared): true when it's open. */
export async function openLink(record: HostRecord, link?: HostLink): Promise<boolean> {
  const L = link ?? linkOf(record);
  if (L.dropped) return false;
  if (L.client) return true;
  const first = !L.opening;
  L.opening ??= (async () => {
    // (a way tried and dropped while opening closes a client this link never took: only its own client's close counts)
    let c2: HostClient | null = null;
    const relays = await relaysFor(record.relay);
    if (L.dropped) return;
    const h = await openHost(record, {
      relays, token: hostLinkAuth.token,
      onNotify: (method, params) => each(L.notify, method, params),
      onClose: (c) => {
        if (!c2 || L.client !== c2) return;
        L.client = null; L.down = c.reason || `closed (${c.code})`;
        each(L.state);
      },
    });
    if ("failed" in h) { L.down = h.failed; return; }
    // (forgotten while it was opening: the new connection closed at once, never kept)
    if (L.dropped) { try { h.client.close(1000, "forgotten"); } catch {} return; }
    c2 = h.client;
    L.client = h.client; L.down = undefined; L.gen++;
    each(L.state);
  })().finally(() => { L.opening = null; each(L.tried); });
  if (first) each(L.tried);
  await L.opening;
  return !!L.client;
}

/** Forget a host's link (its record was forgotten): closed, and its users dropped. */
export function dropLink(id: string) {
  const L = links.get(id);
  if (!L) return;
  links.delete(id);
  L.dropped = true;
  const c = L.client;
  L.client = null; L.down = "forgotten";
  each(L.state);
  L.notify.clear(); L.state.clear(); L.tried.clear();
  try { c?.close(1000, "forgotten"); } catch {}
}

// (a host whose record is gone, forgotten or signed out, here or in another tab, in either UI: its link goes with it, so
//  nothing left on the page dials it again)
if (typeof window !== "undefined") {
  const gone = () => { const now = new Set(hostRecords().map((r) => r.id)); for (const id of [...links.keys()]) if (!now.has(id)) dropLink(id); };
  window.addEventListener(HOSTS_CHANGED, gone);
  window.addEventListener(HOSTS_FORGOTTEN, gone);
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) gone(); });
}

/** The link as a Files location needs it (host-location.ts). */
export function hostConn(record: HostRecord): HostConn {
  const L = linkOf(record);
  return {
    call: (m, p, ms): Promise<Reply> => (L.client ? L.client.call(m, p, ms) : Promise.resolve({ closed: { code: 1006, reason: L.down ?? "not connected" } })),
    online: () => !!L.client,
    // (this link only: one dropped (the host forgotten) is never opened again from here)
    ensure: () => openLink(record, L),
    onNotify(cb) { L.notify.add(cb); return () => void L.notify.delete(cb); },
    onState(cb) { L.state.add(cb); return () => void L.state.delete(cb); },
  };
}
