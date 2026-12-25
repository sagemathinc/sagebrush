// What a host's own window shows (host-page.ts) as this browser last heard it: its Claude Code and Codex sign-ins, the
// browsers it's paired with, its version, how it's deployed. Kept in this browser, so the window is whole the moment it opens, also while
// the host can't be reached; a sign-out forgets it with the rest of the hosts' (hostlink/sign-out.ts HOST_FACTS).
//   - One call for all of it (host.facts), which a host answers at once with what it last heard, asking the programs
//     behind that; when they say something else it tells every page (accounts.changed), and it's asked again.
//   - Asked as its connection opens, so it's mostly here before the window is. A host from before host.facts is asked by
//     accounts.list, for which it runs each program first: only while a window shows it.
import { hostRecords } from "../../workspace/hostlink/hosts";
import type { Reply } from "../../workspace/hostlink/host-client";
import { HOST_FACTS } from "../../workspace/hostlink/sign-out";
import type { HostLink } from "./host-live";
import { updatesOf } from "./host-update";

/** `asking`: the host hasn't heard yet from the program; `unknown`: the program didn't say. */
export type SignIn = { id: string; key: string; signedIn: boolean; who: string; removable: boolean; inUse: boolean; asking: boolean; unknown: boolean };
export type Program = { agent: "claude" | "codex"; name: string; installed: boolean; managed: boolean; asking: boolean; accounts: SignIn[] };
export type Device = { name: string; current: boolean; lastUsed: number; /** what names it to the host, its code (its key's fingerprint, as `sagebrush-host browsers` has it), when it was paired and by which one (that one's code): as the host says it, never kept here */ key?: string; code?: string; added?: number; addedBy?: string };
const UNKNOWN_METHOD = -32601;
/** (a host asked by accounts.list asks each program first) */
const ASK_MS = 45_000;

export const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\p{C}/gu, "").trim().slice(0, max) : "");
/** The host's answer, taken only as far as it has the shape expected. */
export function programsOf(v: unknown): Program[] {
  const list = (v as { agents?: unknown } | null | undefined)?.agents;
  return (Array.isArray(list) ? list : []).filter((a) => a && (a.agent === "claude" || a.agent === "codex")).map((a) => ({
    agent: a.agent, name: a.agent === "claude" ? "Claude Code" : "Codex", installed: a.installed === true, managed: a.managed === true, asking: a.asking === true,
    accounts: (Array.isArray(a.accounts) ? a.accounts : []).slice(0, 64).filter((s: any) => s && typeof s.id === "string" && s.id)
      .map((s: any) => ({ id: s.id, key: typeof s.key === "string" ? s.key : "", signedIn: s.signedIn === true, who: text(s.who, 120), removable: s.removable === true && s.id !== "default", inUse: s.inUse === true, asking: s.asking === true, unknown: s.unknown === true }))
      .sort((a: SignIn, b: SignIn) => Number(b.id === "default") - Number(a.id === "default")),
  }));
}
function devicesOf(v: unknown): Device[] | null {
  const l = (v as { devices?: unknown } | null | undefined)?.devices;
  return Array.isArray(l) ? l.slice(0, 200).filter((x) => x && typeof x === "object").map((x) => ({ name: text(x.name, 80), current: x.current === true, lastUsed: typeof x.lastUsed === "number" ? x.lastUsed : 0, ...(typeof x.key === "string" && x.key ? { key: x.key.slice(0, 64) } : {}), ...(text(x.fingerprint, 40) ? { code: text(x.fingerprint, 40) } : {}), ...(typeof x.added === "number" ? { added: x.added } : {}), ...(text(x.addedBy, 40) ? { addedBy: text(x.addedBy, 40) } : {}) })) : null;
}
/** What the host hasn't heard yet itself (it has just started) stays as it was last known here. */
function over(was: Program[], now: Program[]): Program[] {
  return now.map((p) => {
    const w = was.find((x) => x.agent === p.agent);
    if (!w || w.asking) return p;
    if (p.asking) return w;
    return { ...p, accounts: p.accounts.map((s) => { const o = s.asking ? w.accounts.find((x) => x.id === s.id && x.key === s.key && !x.asking) : undefined; return o ? { ...s, signedIn: o.signedIn, who: o.who, asking: false, unknown: o.unknown } : s; }) };
  });
}

const all = (): Record<string, any> => { try { const v = JSON.parse(localStorage.getItem(HOST_FACTS) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };

export type HostFacts = ReturnType<typeof follow>;
const known = new WeakMap<HostLink, HostFacts>();
/** The facts of the host this link reaches, followed from the first time they're asked for. */
export function factsOf(link: HostLink): HostFacts {
  let f = known.get(link);
  if (!f) known.set(link, (f = follow(link)));
  return f;
}

function follow(link: HostLink) {
  const id = link.record.id, was = all()[id], updates = updatesOf(link);
  let programs = programsOf(was), devices = devicesOf(was), version = text(was?.version, 40), deployment = text(was?.deployment, 40);
  /** `why`: the last asking failed; `old`: a host from before its sign-ins could be seen here */
  let why = "", old = false, ends = false, asked = 0, gen = 0, running: string | null = null, timer = 0;
  const told = new Set<() => void>();
  const tell = () => { for (const f of [...told]) { try { f(); } catch {} } };

  function keep() {
    // (a sign-out, or this host forgotten, meanwhile: nothing of it is written after)
    if (link.dropped || !hostRecords().some((r) => r.id === id)) return;
    try {
      const v = all(), now = { agents: programs.filter((p) => !p.asking).map((p) => ({ ...p, accounts: p.accounts.filter((s) => !s.asking).map((s) => ({ ...s, inUse: false })) })), devices: devices && devices.map(({ name, current, lastUsed }) => ({ name, current, lastUsed })), version, ...(deployment ? { deployment } : {}) };
      if (JSON.stringify(v[id]) !== JSON.stringify(now)) localStorage.setItem(HOST_FACTS, JSON.stringify({ ...v, [id]: now }));
    } catch {}
  }
  const failed = (r: Reply) => (r.error ? text(r.error.message, 300) || "the host refused" : r.timeout ? `${link.record.name} didn't answer in time` : `${link.record.name} isn't connected`);
  async function ask(): Promise<void> {
    const c = link.client, n = ++asked;
    if (!c) return;
    const late = () => n !== asked || link.client !== c;
    const take = (r: Reply, what: "all" | "programs" | "devices") => {
      if (late()) return;
      if (r.result !== undefined) {
        if (what !== "devices") { programs = over(programs, programsOf(r.result)); why = ""; old = false; }
        if (what !== "programs") { devices = devicesOf(r.result) ?? devices; ends = (r.result as { ends?: unknown } | null)?.ends === true; }
        keep();
      } else if (what !== "devices") {
        old = r.error?.code === UNKNOWN_METHOD; why = old ? "" : failed(r);
        if (old) { programs = []; keep(); }
      }
      tell();
    };
    const r = await c.call("host.facts", {}, ASK_MS);
    if (r.error?.code !== UNKNOWN_METHOD) return take(r, "all");
    if (late() || !told.size) return;
    await Promise.all([c.call("accounts.list", {}, ASK_MS).then((x) => take(x, "programs")), c.call("device.list", {}).then((x) => take(x, "devices"))]);
  }
  const soon = () => { clearTimeout(timer); timer = window.setTimeout(() => { if (told.size) void ask(); }, 300); };
  link.state.add(() => {
    if (link.client && gen !== link.gen) {
      gen = link.gen;
      if (link.deployment && link.deployment !== deployment) { deployment = link.deployment; keep(); }
      void ask();
    }
    tell();
  });
  link.notify.add((method, p) => {
    if (method === "accounts.changed" || method === "device.added" || method === "device.removed") void ask();
    // (which chats work now: their start and end change which sign-in is in use. And the next turn of the same chat, a
    //  message that waited, may run on another one, with the chat at work throughout)
    else if (method === "chat.list") {
      const chats = (p as { chats?: unknown } | null)?.chats, now = Array.isArray(chats) ? chats.filter((x) => x?.running === true).map((x) => x.id).sort().join() : running;
      if (now !== running) { running = now; soon(); }
    } else if (method === "chat.event") {
      const e = (p as { event?: { method?: unknown; params?: { event?: { type?: unknown } } } } | null)?.event, type = e?.method === "turn.event" ? e.params?.event?.type : null;
      if (type === "turn_started" || type === "turn_finished") soon();
    }
  });
  updates.told.add(() => { const v = updates.status?.version; if (v && v !== version) { version = v; keep(); } });
  if (link.client) { gen = link.gen; void ask(); }
  return {
    /** null: nothing heard yet, ever */
    program: (agent: Program["agent"]): Program | null => programs.find((p) => p.agent === agent) ?? null,
    get programs() { return programs; },
    get devices() { return devices; },
    get version() { return version; },
    /** how it says it's deployed; "": it hasn't said here */
    get deployment() { return deployment; },
    get why() { return why; },
    get old() { return old; },
    /** a browser removed there ends what runs there for it alone (a host before that: only its connections) */
    get ends() { return ends; },
    ask, failed, told,
  };
}
