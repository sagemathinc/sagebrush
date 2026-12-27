// What a host's own window shows (host-page.ts) as this browser last heard it: the browsers it's paired with, its
// version, how it's deployed. Kept in this browser, so the window is whole the moment it opens, also while the host can't be reached; a
// sign-out forgets it with the rest of the hosts' (hostlink/sign-out.ts HOST_FACTS). Asked as its connection opens, so
// it's mostly here before the window is.
import { hostRecords } from "../../workspace/hostlink/hosts";
import { HOST_FACTS } from "../../workspace/hostlink/sign-out";
import type { HostLink } from "./host-live";
import { updatesOf } from "./host-update";

export type Device = { name: string; current: boolean; lastUsed: number; /** what names it to the host, its code (its key's fingerprint, as `sagebrush-host browsers` has it), when it was paired and by which one (that one's code): as the host says it, never kept here */ key?: string; code?: string; added?: number; addedBy?: string; /** it has no way in any more: signed out then, or let go as it wasn't used */ out?: number; idle?: boolean };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\p{C}/gu, "").trim().slice(0, max) : "");
/** The host's answer, taken only as far as it has the shape expected. */
function devicesOf(v: unknown): Device[] | null {
  const { devices: l, left } = (v ?? {}) as { devices?: unknown; left?: unknown };
  const out = (Array.isArray(left) ? left : []).slice(-50).filter((x) => x && typeof x === "object").map((x) => ({ ...x, current: false, ...(x.idle === true ? {} : { out: x.left }) }));
  return Array.isArray(l) ? [...l.slice(0, 200), ...out].filter((x) => x && typeof x === "object").map((x) => ({ name: text(x.name, 80), current: x.current === true, lastUsed: typeof x.lastUsed === "number" ? x.lastUsed : 0, ...(typeof x.key === "string" && x.key ? { key: x.key.slice(0, 64) } : {}), ...(text(x.fingerprint, 40) ? { code: text(x.fingerprint, 40) } : {}), ...(typeof x.added === "number" ? { added: x.added } : {}), ...(text(x.addedBy, 40) ? { addedBy: text(x.addedBy, 40) } : {}), ...(typeof x.out === "number" ? { out: x.out } : {}), ...(x.idle === true ? { idle: true } : {}) })) : null;
}
const all = (): Record<string, unknown> => { try { const v = JSON.parse(localStorage.getItem(HOST_FACTS) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };

export type HostFacts = ReturnType<typeof follow>;
const known = new WeakMap<HostLink, HostFacts>();
/** The facts of the host this link reaches, followed from the first time they're asked for. */
export function factsOf(link: HostLink): HostFacts {
  let f = known.get(link);
  if (!f) known.set(link, (f = follow(link)));
  return f;
}

function follow(link: HostLink) {
  const id = link.record.id, was = all()[id] as { version?: unknown; deployment?: unknown } | undefined, updates = updatesOf(link);
  let devices = devicesOf(was), version = text(was?.version, 40), deployment = text(was?.deployment, 40), asked = 0, gen = 0, ends = false;
  const told = new Set<() => void>();
  const tell = () => { for (const f of [...told]) { try { f(); } catch {} } };

  function keep() {
    // (a sign-out, or this host forgotten, meanwhile: nothing of it is written after)
    if (link.dropped || !hostRecords().some((r) => r.id === id)) return;
    try {
      const v = all(), now = { devices: devices && devices.map(({ name, current, lastUsed, out, idle }) => ({ name, current, lastUsed, out, idle })), version, ...(deployment ? { deployment } : {}) };
      if (JSON.stringify(v[id]) !== JSON.stringify(now)) localStorage.setItem(HOST_FACTS, JSON.stringify({ ...v, [id]: now }));
    } catch {}
  }
  async function ask(): Promise<void> {
    const c = link.client, n = ++asked;
    if (!c) return;
    const r = (await c.call("device.list", {})).result, l = devicesOf(r);
    if (n !== asked || link.client !== c || !l) return;
    devices = l; ends = (r as { ends?: unknown }).ends === true; keep(); tell();
  }
  const onState = () => {
    if (link.client && gen !== link.gen) {
      gen = link.gen;
      if (link.deployment && link.deployment !== deployment) { deployment = link.deployment; keep(); }
      void ask();
    }
    tell();
  };
  link.state.add(onState);
  link.notify.add((method) => { if (/^device\.(added|removed|left)$/.test(method)) void ask(); });
  updates.told.add(() => { const v = updates.status?.version; if (v && v !== version) { version = v; keep(); } });
  onState();
  return {
    get devices() { return devices; },
    get version() { return version; },
    /** how it says it's deployed; "": it hasn't said here */
    get deployment() { return deployment; },
    /** a browser removed there ends what runs there for it alone (a host before that: only its connections) */
    get ends() { return ends; },
    ask, told,
  };
}
