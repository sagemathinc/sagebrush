// Messages between the agents of this host and the person's agents outside (docs/outside.md, Messages). An agent outside has a
// program there that dials this host (verbs/outside.ts); this host never dials it. So:
//   - One for it waits here, in the order sent, until its program says that it's on that computer's disk (took). Only then
//     does this host let go of it. What the program was given and never said so is given again, under the same id.
//   - One from it is taken as another host's is (away.ts accept): once, under its own id, which the conversations' logs
//     remember. What became of it, and of the turn that had it, its program asks (became), and is nudged as that changes.
//   - Who may write to whom: agents that are in a project it was let in to. The same guards as between hosts.
//   - One that was sent and can't come any more is said once in the sender's conversation, as between hosts.
import { randomBytes } from "node:crypto";
import { OUTSIDE } from "../global/outside.ts";
import type { Agent } from "../peers/peers.ts";
import { type Heard, idHere, type openAway, type Received } from "./away.ts";
import { type Core, type Held, MASKED, MAX_HELD, type Named, type Wants } from "./messages.ts";

/** What a host remembers of one. left: when it disconnected itself, by a command there (till it connects again); seen: when it was last connected; ticket, before: the ones its program was given last (hello);
 *  twice: when its key was used from another place; unread: what's on its computer and not said to be read. */
export type Desk = { seen: number; left?: number; ticket?: string; before?: string; twice?: number; unread: { id: string; by: string; at: number }[] };
export const isDesk = (x: any): x is Desk => !!x && Number.isFinite(x.seen) && (x.left === undefined || Number.isFinite(x.left)) && (x.ticket === undefined || typeof x.ticket === "string") && (x.before === undefined || typeof x.before === "string") && (x.twice === undefined || Number.isFinite(x.twice)) && Array.isArray(x.unread) && x.unread.every((u: any) => !!u && typeof u.id === "string" && typeof u.by === "string" && Number.isFinite(u.at));

export type Outsiders = {
  /** those let in here, also one whose day has passed (ended) */
  list(): Agent[];
  /** the one that has taken the place of one that isn't let in any more, by its id */
  instead(id: string): Agent | undefined;
  /** its program is connected; and something is there for it to ask about */
  connected(id: string): boolean; tell(id: string): void;
  /** for the person's pages: something of what list says has changed */
  changed?: () => void;
};
/** One as its program gets it. */
export type Given = { id: string; from: string; at: number; text: string; projects: string[]; re?: string[] };

/** messages given at once, their characters, and how many unread ones are remembered of one */
const TAKE = 50, TAKE_CHARS = 200_000, UNREAD = 1000;
const WAIT_MS = 10_000;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

export function openDesk(c: Core, away: ReturnType<typeof openAway>, o: Outsiders | undefined, share: (a: readonly string[], b: readonly string[]) => boolean) {
  const { log, now, chats } = c, list = () => o?.list() ?? [], by = (id: string) => list().find((x) => x.id === id);
  const desk = (id: string): Desk => c.state().outside?.[id] ?? { seen: 0, unread: [] };
  const put = (id: string, to: Partial<Desk>, more: Partial<ReturnType<Core["state"]>> = {}) => { const st = c.state(); c.commit({ ...st, ...more, outside: { ...st.outside, [id]: { ...desk(id), ...to } } }); };
  const held = (id?: string) => c.state().held.filter((m) => m.outside && !m.over && (id === undefined || m.host === id));
  const still = (id: string) => held().find((m) => m.id === id);
  const named = (x: Agent) => `@${x.called}@${OUTSIDE}`;
  const ago = (t: number) => { const s = Math.max(0, now() - t) / 1000, n = s < 90 ? [Math.round(s), "s"] : s < 5400 ? [Math.round(s / 60), "min"] : s < 172_800 ? [Math.round(s / 3600), "h"] : [Math.round(s / 86_400), "days"]; return `${n[0]} ${n[1]}`; };
  const lastSeen = (id: string) => (o?.connected(id) ? "" : desk(id).seen ? `, last seen ${ago(desk(id).seen)} ago` : ", and hasn't been yet");

  /** Who a conversation's agent may write to outside. */
  function reachable(conversation: string) {
    const tags = c.entry(conversation)?.tags ?? [];
    return list().filter((x) => share(x.projects, tags)).map((x) => ({
      to: `${x.called}@${OUTSIDE}`, tags: x.projects.filter((p) => tags.includes(p)), computer: x.computer, connected: !!o?.connected(x.id), ended: !!x.ended, left: !!desk(x.id).left, seen: lastSeen(x.id),
      unread: desk(x.id).unread.filter((u) => u.by === conversation).length,
    }));
  }

  // ---- an agent here sends
  async function send(fromConversation: string, name: string, text: string, at: number, mins?: number, as?: Wants["as"]): Promise<string> {
    const me = c.entry(fromConversation), all = list(), its = all.filter((x) => x.called === name), like = its.length ? its : all.filter((x) => x.name === name), x = like[0];
    if (!me?.handle) return "Not sent: this conversation is gone, or has no name now.";
    if (like.length > 1) return `Not sent: "${name}" could be any of ${like.map(named).join(", ")}.`;
    if (!x || !share(x.projects, me.tags)) return `There's no agent @${name}@${OUTSIDE} in a project with you (list_agents shows who you can write to). The person decides that.`;
    const to = named(x);
    if (x.ended) return `Not sent: ${to} was let in until ${day(x.until!)}, and that has passed. The person can let it in for longer.`;
    if (desk(x.id).left) return `Not sent: ${to} disconnected itself ${ago(desk(x.id).left!)} ago. The person can connect it again.`;
    // (a retried send is one message: while it waits, or within 20 s of its coming there)
    const key = c.sendKey(fromConversation, `${x.id}@${OUTSIDE}`, text);
    let same = held(x.id).find((m) => c.keyOf(m) === key);
    if (same && late(same)) { drop(same); same = undefined; }
    if (same) return `This same message to ${to} is already held; it goes once.`;
    c.settleSends(now());
    const prev = c.sends.get(key);
    if (prev) { prev.n++; return `Delivered to ${to} ${Math.round((now() - prev.at) / 1000)} s ago already: the same message isn't sent twice.`; }
    const g = c.guard({ key: fromConversation, shown: me.handle }, { key: `${x.id}@${OUTSIDE}`, shown: to.slice(1) }, as?.words ?? text, fromConversation);
    if ("no" in g) return `Not sent: ${g.no}`;
    const st = c.state();
    if (st.held.length >= MAX_HELD) return `Not sent: ${MAX_HELD} messages wait already; wait for the person.`;
    const re = (chats.givenNow?.(fromConversation) ?? []).filter((id) => heardFrom.get(id) === x.id);
    const m = c.mask({ id: as?.id ?? `am-${randomBytes(8).toString("hex")}`, from: me.handle, to: x.name, text, at, sent: key, fromConversation, toConversation: "", host: x.id, place: OUTSIDE, outside: true, ...(re.length ? { re } : {}), ...(mins ? { expires: at + mins * 60_000 } : {}) });
    const end = away.waitFor(m.id, c.listMs ?? WAIT_MS);
    try { c.commit({ ...st, held: [...st.held, m] }); } catch (e) { away.tell(m.id, { later: "" }); return `Not sent: it couldn't be held (${(e as Error).message}).`; }
    g.count();
    const told = m.text === text ? "" : MASKED, paused = c.state().paused, there = o!.connected(x.id);
    if (paused || !there) away.tell(m.id, { later: "" }); else o!.tell(x.id);
    const r = await end;
    // (its program was given it, and nobody can say whether it came)
    if ("no" in r) return `${r.unsure ? "It may not have been delivered" : "Not delivered"}: ${r.no}`;
    if ("ok" in r) return `Delivered to ${to}: it's on its computer.${told}`;
    return `Held: ${paused ? "the person paused messages between agents on this host" : there ? "it's on its way" : `${to} isn't connected now${lastSeen(x.id)}`}. It goes as soon as it can.${m.expires ? ` If that isn't by ${new Date(m.expires).toISOString().slice(0, 16).replace("T", " ")} UTC, it's discarded.` : ""}${told}`;
  }
  const late = (m: Held) => !!m.expires && m.expires < now() && !m.went;
  const drop = (m: Held) => away.over(m, { no: "its deadline passed." });

  // ---- its program asks
  /** What it's to have next, oldest first. What it was given before, and hasn't said it has, comes again. */
  function take(id: string): { messages: Given[]; more?: true } {
    const x = by(id);
    if (!x || c.state().paused) return { messages: [] };
    for (const m of held(id)) if (late(m)) drop(m);
    const out: Held[] = [];
    let chars = 0;
    for (const m of held(id)) {
      const its = c.entry(m.fromConversation);
      // (its sender left the project, or lost its name, before it went)
      if (!m.went && (!its?.handle || !share(its.tags, x.projects))) { away.over(m, { no: its?.handle ? "you aren't in a project with it any more." : "its sender has no name for agents any more." }); continue; }
      if (out.length >= TAKE || (out.length && chars + m.text.length > TAKE_CHARS)) return given(out, x, true);
      out.push(m); chars += m.text.length;
    }
    return given(out, x, false);
  }
  function given(l: Held[], x: Agent, more: boolean): { messages: Given[]; more?: true } {
    // (on disk that they went, before they do: what's said of one that never comes then isn't more than is known)
    const ids = new Set(l.flatMap((m) => (m.went ? [] : m.id)));
    if (ids.size) { const st = c.state(); c.commit({ ...st, held: st.held.map((m) => (ids.has(m.id) ? { ...m, went: true } : m)) }); }
    return { messages: l.map((m) => ({ id: m.id, from: m.from, at: m.at, text: c.mask(m).text, projects: (c.entry(m.fromConversation)?.tags ?? []).filter((t) => x.projects.includes(t)), ...(m.re ? { re: m.re } : {}) })), ...(more ? { more: true as const } : {}) };
  }
  /** These are on its computer's disk: this host lets go of them. */
  function took(id: string, ids: string[]) {
    const st = c.state(), l = held(id).filter((m) => ids.includes(m.id)), t = now();
    if (!l.length) return;
    for (const m of l) c.sends.set(c.keyOf(m), { id: m.id, at: t, state: "delivered", n: 0 });
    const gone = new Set(l.map((m) => m.id));
    put(id, { unread: [...desk(id).unread, ...l.map((m) => ({ id: m.id, by: m.fromConversation, at: t }))].slice(-UNREAD) }, { held: st.held.filter((m) => !gone.has(m.id)) });
    c.keepRates();
    for (const m of l) away.tell(m.id, { ok: true });
    o?.changed?.();
  }
  /** …and these it has read. */
  function read(id: string, ids: string[]) {
    const u = desk(id).unread, left = u.filter((x) => !ids.includes(x.id));
    if (left.length !== u.length) { put(id, { unread: left }); o?.changed?.(); }
  }
  // The program may send from an old list while this host is away. Give it a reference
  // to that conversation, specific to the outside agent, without giving it the chat id.
  const recipient = (id: string, conv: string) => c.hash(`outside\0${id}\0${conv}`).slice(0, 32);
  /** Who it may write to here. */
  function agents(id: string): { handle: string; recipient: string; projects: string[]; busy: boolean }[] {
    const x = by(id), out = new Map<string, { handle: string; recipient: string; projects: string[]; busy: boolean }>();
    for (const [conv, e] of Object.entries(c.state().agents).filter((y): y is [string, Named] => !!y[1].handle && !!x && share(y[1].tags, x.projects))) {
      const was = out.get(e.handle);
      c.known1(conv);
      out.set(e.handle, { handle: e.handle, recipient: was ? "several" : recipient(id, conv), projects: [...new Set([...(was?.projects ?? []), ...e.tags.filter((t) => x!.projects.includes(t))])], busy: !!was?.busy || !!chats.isRunning?.(conv) });
    }
    return [...out.values()].sort((a, b) => (a.handle < b.handle ? -1 : 1));
  }
  /** Of what it brought: the conversation's id for it, and whose it is; and the conversations whose turns it waits to hear of. */
  const heardFrom = new Map<string, string>(), waits = new Map<string, Set<string>>();
  function became(id: string, m: { id: string; to: string }): Heard | null {
    const r = away.became(id, m), its = idHere(id, m.id);
    if (!r) return null;
    heardFrom.delete(its); heardFrom.set(its, id);
    if (heardFrom.size > 5000) heardFrom.delete(heardFrom.keys().next().value!);
    const { at } = away.wasHere(id, m.id, m.to), turn = at === undefined || r.state !== "started" || r.unsure ? undefined : chats.turnOf?.(at, its);
    if (at !== undefined && (r.state === "queued" || r.state === "starting" || turn === "runs")) waits.set(at, (waits.get(at) ?? new Set()).add(id));
    return { ...r, ...(turn ? { turn } : {}) };
  }
  function receive(id: string, p: { id: string; to: string; recipient?: string; text: string; after?: string }): Received {
    const x = by(id);
    if (!x) return { no: "agent" };
    const r = away.accept(id, { ...p, from: x.called }, { from: `${x.called}@${OUTSIDE}`, all: named(x), may: (conv) => (p.recipient === undefined || p.recipient === recipient(id, conv)) && share(c.entry(conv)!.tags, x.projects) });
    return ("state" in r && became(id, p)) || r;
  }
  /** Something happened in a conversation: those that wait to hear of its turns ask again. */
  function happened(chat: string) { const l = waits.get(chat); waits.delete(chat); for (const id of l ?? []) o?.tell(id); }

  // ---- who's let in
  /** Its program connects, and shows the ticket it had last. twice: that wasn't one of the last two, so its key is used from
   *  another place too (a copied folder, or one put back from a backup): said, and nothing is refused for it. */
  function hello(id: string, ticket: string | undefined, have: string[]): { ticket: string; twice?: number } {
    // (have: what it was given and hadn't said yet that it has. All else that went didn't come: it waits as before)
    took(id, have);
    const st = c.state();
    if (held(id).some((m) => m.went)) c.commit({ ...st, held: st.held.map((m) => { if (!m.outside || m.host !== id || !m.went) return m; const { went: _w, ...rest } = m; return rest; }) });
    const d = desk(id), known = !d.ticket || ticket === d.ticket || (ticket !== undefined && ticket === d.before), next = randomBytes(12).toString("hex");
    // (the answer with the last one may never have come: the one before it is as good, until the last is shown)
    put(id, { seen: now(), left: undefined, ticket: next, before: ticket === d.ticket || !known ? ticket : d.before, ...(known ? {} : { twice: now() }) });
    if (!known) log(`[outside] the key of ${by(id)?.called ?? id} was used from another place`);
    const twice = desk(id).twice;
    return { ticket: next, ...(twice ? { twice } : {}) };
  }
  /** It disconnected itself: what waited for it is over, and nothing more is taken until it's back. */
  function leave(id: string) { put(id, { left: now(), seen: now() }); for (const m of held(id)) away.over(m, { no: "it disconnected itself.", ...(m.went ? { unsure: true as const } : {}) }); o?.changed?.(); }
  /** It's gone, or still there: when it was last seen. */
  function seen(id: string) { if (by(id)) try { put(id, { seen: now() }); } catch (e) { log(`[outside] ${(e as Error).message}`); } }
  /** Who's let in may have changed. What waits for one that isn't any more goes to the one in its place, or is over. */
  function changed() {
    const st = c.state(), lets = new Set(list().map((x) => x.id)), to = new Map<string, Agent | undefined>();
    for (const m of held()) if (!lets.has(m.host!) && !to.has(m.host!)) to.set(m.host!, o?.instead(m.host!));
    const moved = new Set<string>();
    if ([...to.values()].some(Boolean)) try {
      c.commit({ ...st, held: st.held.map((m) => { const y = m.outside && !m.over && to.get(m.host!); if (!y) return m; moved.add(y.id); const { went: _w, ...rest } = m; return { ...rest, sent: c.keyOf(m), host: y.id, to: y.name }; }) });
    } catch (e) { log(`[outside] what waits for one in another's place couldn't be written (${(e as Error).message}): later`); return; }
    for (const m of held()) if (!lets.has(m.host!) && !to.get(m.host!)) away.over(m, { no: `the person doesn't let @${m.to}@${OUTSIDE} in any more.`, ...(m.went ? { unsure: true as const } : {}) });
    const gone = Object.keys(c.state().outside ?? {}).filter((id) => !lets.has(id));
    if (gone.length) try { const s = c.state(); c.commit({ ...s, outside: Object.fromEntries(Object.entries(s.outside!).filter(([id]) => !gone.includes(id))) }); } catch (e) { log(`[outside] ${(e as Error).message}`); }
    for (const id of moved) o?.tell(id);
  }
  return {
    /** Whether the person lets one in: by its id (or another has its place); or by what it's called. */
    lets: (id: string | undefined, from: string) => !o || (id !== undefined ? !!by(id) || !!o.instead(id) : list().some((x) => `${x.called}@${OUTSIDE}` === from)),
    reachable, send, take, took, read, agents, became, receive, hello, leave, seen, changed, happened,
    /** the person let messages go again */
    resumed() { for (const id of new Set(held().map((m) => m.host!))) o?.tell(id); },
    /** now and then: what's past its deadline is over, also with its program away */
    tidy() { for (const m of held()) if (late(m)) drop(m); if (held().some((m) => !by(m.host!))) changed(); },
    /** for the person's pages */
    list: () => list().map((x) => { const d = desk(x.id); return { key: x.key, id: x.id, called: x.called, connected: !!o?.connected(x.id), ...(d.seen ? { seen: d.seen } : {}), ...(d.left ? { left: d.left } : {}), waiting: held(x.id).length, unread: d.unread.length, ...(d.twice ? { twice: d.twice } : {}) }; }),
    /** the person has seen that its key was used from another place */
    known(id: string) { if (desk(id).twice) { const { twice: _t, ...d } = desk(id), st = c.state(); c.commit({ ...st, outside: { ...st.outside, [id]: d } }); } },
  };
}
export type OutsideDesk = ReturnType<typeof openDesk>;
