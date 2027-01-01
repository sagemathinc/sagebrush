// What a host's own window shows (host-page.ts) as this browser last heard it: its Claude Code and Codex sign-ins, the
// browsers it's paired with, its version, how it's deployed. Kept in this browser, so the window is whole the moment it opens, also while
// the host can't be reached; a sign-out forgets it with the rest of the hosts' (hostlink/sign-out.ts HOST_FACTS).
//   - One call for all of it (host.facts), which a host answers at once with what it last heard, asking the programs
//     behind that; when they say something else it tells every page (accounts.changed), and it's asked again.
//     How much of a sign-in is used comes with the notice itself (accounts.used).
//   - Asked as its connection opens, so it's mostly here before the window is. A host from before host.facts is asked by
//     accounts.list, for which it runs each program first: only while a window shows it.
//   - One question at a time on a connection: what changes there meanwhile (a turn begins or ends) is asked once that one is
//     answered, so on a slow line too an answer is always taken. No answer for long, or one with no sign-in in it to show, is
//     said (`why`); and stays said, whatever is asked meanwhile, till a better answer comes.
import { hostRecords } from "../../workspace/hostlink/hosts";
import type { HostClient, Reply } from "../../workspace/hostlink/host-client";
import { HOST_FACTS } from "../../workspace/hostlink/sign-out";
import type { HostLink } from "./host-live";
import { updatesOf } from "./host-update";
import { usedFrom, type Used } from "../usage/limits";

/** `asking`: the host hasn't heard yet from the program; `unknown`: the program didn't say. */
export type SignIn = { id: string; key: string; signedIn: boolean; who: string; removable: boolean; inUse: boolean; chats?: string[]; /** how much of it is used; not there: its host is too old to say */ usage?: Used; asking: boolean; unknown: boolean };
/** Claude Code's ways to sign in, by the host's names for them (host/src/agents/programs.ts SIGN_IN_WAYS). */
export const WAYS = { claudeai: "Claude subscription", console: "Anthropic Console, paid by use", sso: "Single sign-on (SSO)" } as const;
export type SignInWay = keyof typeof WAYS;
const waysOf = (v: unknown): { ways?: SignInWay[] } => { const l = (Array.isArray(v) ? v : []).filter((w): w is SignInWay => typeof w === "string" && Object.hasOwn(WAYS, w)); return l.length > 1 ? { ways: l } : {}; };
export type Program = { agent: "claude" | "codex"; name: string; installed: boolean; /** not installed: how many bytes installing it downloads (a host from before doesn't say) */ size?: number; managed: boolean; /** its ways to sign in, where it has more than one that this page knows (a host from before says none) */ ways?: SignInWay[]; asking: boolean; accounts: SignIn[] };
export type Device = { name: string; current: boolean; lastUsed: number; /** what names it to the host, its code (its key's fingerprint, as `sagebrush-host browsers` has it), when it was paired and by which one (that one's code): as the host says it, never kept here */ key?: string; code?: string; added?: number; addedBy?: string; /** the codes of those it let in, at any remove, that are still there */ letIn?: string[]; /** it has no way in any more: signed out then, or let go as it wasn't used */ out?: number; idle?: boolean; /** a browser that hasn't said to the host which one of the account's it is */ nameless?: true };
const UNKNOWN_METHOD = -32601;
/** (a host asked by accounts.list asks each program first) */
const ASK_MS = 45_000;
/** No answer for this long: said (one that comes after all is taken). */
const LATE_MS = 20_000;

export const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\p{C}/gu, "").trim().slice(0, max) : "");
/** The host's answer, taken only as far as it has the shape expected. */
export function programsOf(v: unknown): Program[] {
  const list = (v as { agents?: unknown } | null | undefined)?.agents;
  return (Array.isArray(list) ? list : []).filter((a) => a && (a.agent === "claude" || a.agent === "codex")).map((a) => ({
    agent: a.agent, name: a.agent === "claude" ? "Claude Code" : "Codex", installed: a.installed === true, ...(a.installed !== true && typeof a.size === "number" && a.size > 0 && a.size < 1e12 ? { size: a.size } : {}), ...waysOf(a.ways), managed: a.managed === true, asking: a.asking === true,
    accounts: (Array.isArray(a.accounts) ? a.accounts : []).slice(0, 64).filter((s: any) => s && typeof s.id === "string" && s.id)
      .map((s: any) => ({ id: s.id, key: typeof s.key === "string" ? s.key : "", signedIn: s.signedIn === true, who: text(s.who, 120), removable: s.removable === true && s.id !== "default", inUse: s.inUse === true, chats: Array.isArray(s.chats) ? s.chats.filter((id: unknown) => typeof id === "string") : undefined, usage: usedFrom(s.usage), asking: s.asking === true, unknown: s.unknown === true && s.signedIn !== true }))
      .sort((a: SignIn, b: SignIn) => Number(b.id === "default") - Number(a.id === "default")),
  }));
}
/** What a host knows from the site of which of the account's browsers were removed, where that's not as it should be: no answer
 *  since then, an answer for another account than these browsers', or nothing it can go by (host/src/link/account-chain.ts). */
export type Chain = { state: "silent" | "bad" | "anew" | "other"; since: number; /** the site refuses the host's token, or its answer can't be read */ fault?: "token" | "answer"; /** when the host last heard from the site; none: never, or not said */ heard?: number };
export const chainOf = (v: unknown): Chain | null => {
  const c = (v as { chain?: { state?: unknown; why?: unknown; since?: unknown; fault?: unknown; heard?: unknown } } | null | undefined)?.chain, since = typeof c?.since === "number" && c.since > 0 ? c.since : 0;
  const more = { ...(c?.fault === "token" || c?.fault === "answer" ? { fault: c.fault } as const : {}), ...(typeof c?.heard === "number" && c.heard > 0 ? { heard: c.heard } : {}) };
  return c?.state === "silent" || c?.state === "other" ? { state: c.state, since, ...more } : c?.state === "shut" ? { state: c.why === "anew" ? "anew" : "bad", since } : null;
};
export const asksOf = (v: unknown): boolean => { const s = (v as { chain?: { state?: unknown } } | null | undefined)?.chain?.state; return typeof s === "string" && s !== "off"; };
/** Those that one which was removed had let in, as device.remove answers. */
export const letInOf = (r: unknown, field: "letIn" | "also" = "letIn"): Device[] => {
  const l = (r as Record<string, unknown> | null)?.[field];
  return (Array.isArray(l) ? l : []).slice(0, 100).filter((x) => x && typeof x === "object" && text(x.fingerprint, 40)).map((x) => ({ name: text(x.name, 80), current: false, lastUsed: typeof x.lastUsed === "number" ? x.lastUsed : 0, code: text(x.fingerprint, 40), ...(typeof x.out === "number" ? { out: x.out } : {}), ...(x.idle === true ? { idle: true } : {}) }));
};
function devicesOf(v: unknown): Device[] | null {
  const { devices: l, left } = (v ?? {}) as { devices?: unknown; left?: unknown };
  const out = (Array.isArray(left) ? left : []).slice(-50).filter((x) => x && typeof x === "object").map((x) => ({ ...x, current: false, ...(x.idle === true ? {} : { out: x.left }) }));
  return Array.isArray(l) ? [...l.slice(0, 200), ...out].filter((x) => x && typeof x === "object").map((x) => ({ name: text(x.name, 80), current: x.current === true, lastUsed: typeof x.lastUsed === "number" ? x.lastUsed : 0, ...(typeof x.key === "string" && x.key ? { key: x.key.slice(0, 64) } : {}), ...(text(x.fingerprint, 40) ? { code: text(x.fingerprint, 40) } : {}), ...(Array.isArray(x.letIn) && x.letIn.length ? { letIn: x.letIn.slice(0, 100).map((c: unknown) => text(c, 40)).filter(Boolean) } : {}), ...(typeof x.added === "number" ? { added: x.added } : {}), ...(text(x.addedBy, 40) ? { addedBy: text(x.addedBy, 40) } : {}), ...(typeof x.out === "number" ? { out: x.out } : {}), ...(x.idle === true ? { idle: true } : {}), ...(typeof x.identity !== "string" && (x.kind === "browser" || x.kind === "app") ? { nameless: true as const } : {}) })) : null;
}
/** What the host hasn't heard yet itself (it has just started) stays as it was last known here. */
function over(was: Program[], now: Program[]): Program[] {
  return now.map((p) => {
    const w = was.find((x) => x.agent === p.agent);
    // (nor of one not installed then, whose sign-ins were none)
    if (!w || w.asking || (p.installed && !w.installed)) return p;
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
  /** `why`: the last asking failed, or (`slow`) isn't answered yet; `old`: a host from before its sign-ins could be seen here */
  let why = "", slow = false, old = false, ends = false, withIts = false, chain: Chain | null = null, asks = false, gen = 0, running: string | null = null, timer = 0;
  /** the turn each chat is in, as the list's changes have said on this connection; "": none. One they haven't told of may be
   *  in one, so whatever they say of it first is news. */
  const turns = new Map<string, string>();
  const told = new Set<() => void>(), heard = new Set<() => void>();
  const tell = () => { for (const f of [...told, ...heard]) { try { f(); } catch {} } };

  function keep() {
    // (a sign-out, or this host forgotten, meanwhile: nothing of it is written after)
    if (link.dropped || link.removed || !hostRecords().some((r) => r.id === id)) return;
    try {
      const v = all(), now = { agents: programs.filter((p) => !p.asking).map((p) => ({ ...p, accounts: p.accounts.filter((s) => !s.asking).map((s) => ({ ...s, inUse: false, chats: undefined })) })), devices: devices && devices.map(({ name, current, lastUsed, out, idle }) => ({ name, current, lastUsed, out, idle })), version, ...(deployment ? { deployment } : {}) };
      if (JSON.stringify(v[id]) !== JSON.stringify(now)) localStorage.setItem(HOST_FACTS, JSON.stringify({ ...v, [id]: now }));
    } catch {}
  }
  const failed = (r: Reply) => (r.error ? text(r.error.message, 300) || "it refused" : r.timeout ? `${link.record.name} didn't answer in time` : `${link.record.name} isn't connected`);
  /** `from`: answers to those asked before this one aren't taken any more; `under`: the question under way, `more`: ask again
   *  after it; `trying`: the person asked again, and nothing came of it yet. */
  let asked = 0, from = 0, under: { c: HostClient; more: boolean } | null = null, wait = 0, trying = false;
  const still = () => { clearTimeout(wait); wait = 0; trying = false; };
  /** Ask the host: after the question under way; `now`: beside it. `check`: its programs are run first. */
  async function ask(now = false, check = false): Promise<void> {
    const c = link.client;
    if (!c) return;
    if (now) still();
    wait ||= window.setTimeout(() => {
      // (what's said already stays said, unless it was asked again for that)
      const says = !old && (!why || trying || !!programs.length);
      still();
      if (says) { why = `${link.record.name} hasn't answered yet`; slow = true; }
      tell();
    }, LATE_MS);
    if (!now && under?.c === c) { under.more = true; return; }
    const n = ++asked, me = (under = { c, more: false });
    await one(c, n, check);
    if (under === me) { under = null; if (me.more) void ask(); }
  }
  async function one(c: HostClient, n: number, check: boolean) {
    const late = () => n < from || link.client !== c;
    const took = (v: unknown) => { devices = devicesOf(v) ?? devices; ends = (v as { ends?: unknown } | null)?.ends === true; withIts = (v as { its?: unknown } | null)?.its === true; chain = chainOf(v); asks = asksOf(v); };
    const take = (r: Reply, what: "all" | "programs") => {
      if (late()) return;
      const gone = r.error?.code === UNKNOWN_METHOD;
      // (asked again since: that one may be answered)
      if (r.result === undefined && !gone && n !== asked) return;
      still(); slow = false; old = gone; why = "";
      if (r.result === undefined && !gone) why = failed(r);
      else {
        from = n;
        const got = gone ? [] : programsOf(r.result);
        // (a line for one of them at least)
        if (got.some((p) => !p.installed || p.accounts.length)) programs = over(programs, got);
        else { programs = []; if (!gone) why = `${link.record.name} answered in a way this page doesn't know`; }
        if (what === "all") took(r.result);
        keep();
      }
      tell();
    };
    if (check) return take(await c.call("accounts.list", {}, ASK_MS), "programs");
    const r = await c.call("host.facts", {}, ASK_MS);
    if (r.error?.code !== UNKNOWN_METHOD) return take(r, "all");
    if (late()) return;
    if (!told.size) { if (n === asked) still(); return; }
    await Promise.all([c.call("accounts.list", {}, ASK_MS).then((x) => take(x, "programs")), c.call("device.list", {}).then((x) => { if (!late() && x.result !== undefined) { took(x.result); keep(); tell(); } })]);
  }
  /** Asked for one that begins to look, or on a new connection: what the last asking came to is no matter now. */
  const afresh = () => { why = ""; slow = false; return ask(); };
  /** Something was changed there from here: what was asked before that is from before it. */
  const changed = () => { from = asked + 1; return ask(true); };
  /** The person asks again. (Pressed again before anything came of it: that one is still being asked.) */
  const again = () => { if (trying || !link.client) return; void ask(true); trying = true; tell(); };
  const soon = () => { clearTimeout(timer); timer = window.setTimeout(() => { if (told.size) void ask(); }, 300); };
  link.state.add(() => {
    if (link.client && gen !== link.gen) {
      gen = link.gen;
      // (what the chats did meanwhile wasn't told here)
      turns.clear();
      if (link.deployment && link.deployment !== deployment) { deployment = link.deployment; keep(); }
      void afresh();
    }
    if (!link.client) still();
    tell();
  });
  // (it let this browser go: what it said of itself goes, here and in the storage (sign-out.ts forgetSeen))
  link.letGo.add(() => { asked++; programs = []; devices = null; version = deployment = why = ""; old = false; tell(); });
  link.notify.add((method, p) => {
    // (how much of a sign-in is used: all that changed is in the notice, so nothing is asked)
    if (method === "accounts.used") {
      const l = (p as { accounts?: unknown } | null)?.accounts, by = new Map((Array.isArray(l) ? l : []).filter((x) => x && typeof x.id === "string").map((x) => [`${x.agent} ${x.id} ${x.key}`, usedFrom(x.usage)]));
      let news = false;
      programs = programs.map((g) => ({ ...g, accounts: g.accounts.map((s) => { const u = by.get(`${g.agent} ${s.id} ${s.key}`); if (!u) return s; news = true; return { ...s, usage: u }; }) }));
      if (news) { keep(); tell(); }
      return;
    }
    if (method === "accounts.changed" || /^device\.(added|removed|left)$/.test(method)) void ask();
    // (which chats work now: their start and end change which sign-in is in use. And the next turn of the same chat, a
    //  message that waited, may run on another one, with the chat at work throughout)
    else if (method === "chat.list") {
      const chats = (p as { chats?: unknown } | null)?.chats, now = Array.isArray(chats) ? chats.filter((x) => x?.running === true).map((x) => x.id).sort().join() : running;
      if (now !== running) { running = now; soon(); }
    } else if (method === "chat.changed") {
      // (the same from the list's changes: with them this browser isn't told the events of chats that aren't open here)
      const x = p as { chats?: { id?: string; running?: boolean; turn?: string }[]; gone?: string[] } | null;
      let other = false;
      for (const c of Array.isArray(x?.chats) ? x.chats : []) { const turn = c.running ? c.turn ?? "one" : ""; if (typeof c.id === "string" && turns.get(c.id) !== turn) { turns.set(c.id, turn); other = true; } }
      for (const id of Array.isArray(x?.gone) ? x.gone : []) if (turns.get(id) !== "") other = true;
      for (const id of Array.isArray(x?.gone) ? x.gone : []) turns.delete(id);
      if (other) soon();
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
    get slow() { return slow; },
    get trying() { return trying; },
    get old() { return old; },
    /** a browser removed there ends what runs there for it alone (a host before that: only its connections) */
    get ends() { return ends; },
    /** one there can be removed with all that it let in, at once (a host before that: each by itself) */
    get withIts() { return withIts; },
    /** what's not as it should be with the account's list of browsers there, or null */
    get chain() { return chain; },
    /** it asks the site which of the account's browsers were removed (a host before that, or with a relay of its own: not) */
    get asks() { return asks; },
    afresh, again, changed, check: () => ask(true, true), failed, told,
    /** told the same things, by one that shows none of it: nothing is asked for its sake */
    heard,
  };
}
