// Messages between agents on two of the person's hosts (messages.ts; docs/memory.md, On another host). The rules:
//   - A message has one id from this host's disk on, and is in one state: it waits here, it waits in its recipient's queue
//     there, or it's over: delivered, or not. Only an answer about that id changes this. Where an answer didn't come, the
//     other host is asked what became of the id before anything is said, or tried, about it.
//   - From one agent to another they go in the order they were sent, one after another: none passes one that waits, whatever
//     for. The other host is told which one it should have before this one, and takes no later one where that got lost.
//   - The same text again, while the first still waits, is that one. After that it's a new one.
//   - How long it's good for counts from the call. What waits for a host that's taken out is over at that moment.
//   - One that wasn't delivered is said once: as the answer to the call, or, if that's over, in the sender's conversation.
//     Then it's kept till that's said and on disk, so a host that's killed in between, or a full disk, loses no word of it.
//   - It's delivered when its agent is given it, not as its turn begins: a host killed between the two has it wait there.
//   - The recipient's host asks its conversations' logs what it has (chats.ts became). It keeps a list only of what a
//     conversation had that was removed.
import { createHmac, randomBytes } from "node:crypto";
import { placeOf } from "../address.ts";
import { ARCHIVED, type Priority, priorityOf } from "../chats/chats.ts";
import { AWAY_ID } from "../chats/log.ts";
import { HANDLE_RE } from "../memory/store.ts";
import { ERR } from "../protocol.ts";
import { hasCredential } from "../secrets.ts";
import { type AgentNow, stateOf, type Wants } from "./ends.ts";
import { byOf, isTask, nextWords } from "./messages.ts";
import type { Passed } from "../xchat/passed.ts";
import { type Word, WORDS_MAX } from "../xchat/word.ts";
import { type As, AWAY_MAX, type Core, type Held, HOST_MINUTE, HOST_SAID, MASKED, MAX_TAGS, type Named, thatOne, toHold } from "./messages.ts";

type Reply = { result?: any; error?: { code: number; message: string }; closed?: unknown };
/** The person's other hosts that work with this one. place: this one's name (address.ts placeOf); secret: what only that
 *  host and this one can know, for one use (peers/peers.ts). */
export type Others = { place: string; list(): { id: string; name: string; connected: boolean }[]; call(id: string, method: string, params: unknown, within?: number): Promise<Reply>; secret(id: string, use: string): Uint8Array | null };

/** Why another host doesn't take a message (receive), and what its sender is told of that. */
/** What the author of a message for a group is told where that host is from before a waiting message kept its group. */
export const LOOSE = "has an older Sagebrush", looseOn = (place: string, to: string) => `${place} ${LOOSE}: if @${to} leaves the group before it reads this, it's given it all the same.`;
const NO = { archived: `that agent was ${ARCHIVED}`, message: "it isn't one it reads", agent: "no agent of that name there shares a project or tag with you", several: "two agents there have that name for you: the person can give one another name", credential: "it contains what looks like a credential", words: "it names more of the person's messages than may go with one", repeat: "it's the same message again and again", room: "as much waits there already as is kept of messages that begin no turn. That agent reads them with its next turns. Send this one as normal only if it matters before that" };
/** …doesn't now. The first two hold for all that goes there; "order": it lacks the one that goes before. */
const LATER = { paused: "the person paused messages between agents", many: "this computer's agents have written as many as they may for now", rate: "you have written as many as you may for now", failed: "it couldn't be given to that agent", order: "one you sent before it goes first" };
const oneOf = (l: Record<string, string>, k: unknown) => (typeof k === "string" && Object.hasOwn(l, k) ? l[k] : undefined);
/** What became of a message at its recipient's host. starting: its turn has begun, and its agent isn't given it yet. ago: how long since its turn began, in ms, if that's known. */
export type Became = { state: "started" | "starting" | "queued" | "stopped" | "unknown"; ago?: number; /** (with "started", which is all that a host from before this knows) nobody can say whether its agent got it */ unsure?: true; /** "stopped", as its agent was archived before it got to it */ archived?: true; /** "stopped", as it was too old before its agent got to it (an older host says that the person stopped it) */ late?: true; /** it went into a turn, whose agent hasn't read it yet */ unread?: true; /** (queued) it was to begin a turn at a time, and doesn't any more: the person stopped its agent, or cleared its context */ untimed?: true };
/** ends: that host says how the turn that had it ends (ends.ts); an older one doesn't */
export type Told = Became & { ends?: true };
/** At this part of the day's limit it's said that it comes near. */
const NEAR = 0.8, more = (place: string) => `Only the person can have it take more: on the page of ${place}, under Details.`;
const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;
export type Received = Told & { /** it keeps the group that this is for */ group?: true; /** it lets this one begin no turn, or one at its time */ next?: true } | { no: keyof typeof NO } | { later: keyof typeof LATER; /** many: as many as in a day */ day?: true };
/** What became of one here: over (ok, no), there (and waiting: queued), or waiting here (why; all: so does all else that goes there). */
type Over = { ok: true; ago?: number } | { no: string; /** nor is that known */ unsure?: true };
type End = Over | { there: true; queued: boolean; /** for a group, on a host from before messages kept theirs */ loose?: true } | { later: string; all?: true; order?: true };

/** agents named in one answer */
export const PAGE = 200;
const ASKED_MS = 10_000, LIST_MS = 10_000, CALL_MS = 60_000, ASK_MAX = 100, SAME_MS = 20_000, SOON_MS = 2000, HOUR = 3_600_000, DAY = 24 * HOUR;

export function openAway(c: Core, others: Others | undefined) {
  const { log, now, chats } = c, list = () => others?.list() ?? [];
  const isOther = (id: string) => list().some((h) => h.id === id), connected = (id: string) => list().some((h) => h.id === id && h.connected);

  // ---- hosts by name
  /** Each host with the names it may go by, the shortest first; what it's called is the first that can mean no other. Its id
   *  always means it. */
  function places() {
    const l = list().map((h) => { const place = placeOf(h.name); return { ...h, names: [place, `${place}-${h.id.slice(0, 4)}`] }; });
    return l.map((h) => ({ ...h, place: h.names.find((n) => n !== others!.place && !l.some((x) => x.id !== h.id && (x.id === n || x.names.includes(n)))) ?? h.id }));
  }
  const placeNow = (id: string) => places().find((h) => h.id === id)?.place;
  /** The one a name means; or, where it could mean several, what each is called. */
  function hostBy(name: string) {
    const l = places(), its = l.filter((h) => h.id === name), by = its.length ? its : l.filter((h) => h.names.includes(name));
    return by.length === 1 ? by[0] : by.map((h) => h.place);
  }

  // ---- who's there
  /** A tag as it goes to another host: which one it is, only a host that has it too can tell. */
  const tagAs = (id: string, tag: string) => { const k = others?.secret(id, "tags"); return k ? createHmac("sha256", k).update(tag).digest("hex").slice(0, 32) : null; };
  const asked = new Map<string, number>(), askKey = (id: string, tags: string[], handle = "") => `${id} ${handle} ${[...tags].sort().join()}`;
  const fresh = (key: string) => Math.abs(now() - (asked.get(key) ?? -Infinity)) < ASKED_MS;
  /** Those that said they left out none that shares a tag (a host from before every agent had a name says nothing). */
  const whole = new Set<string>();
  /** What isn't known of the agents on other hosts, a line for each such host: said, so that nobody is left out unseen. */
  function unsure(conversation: string): string[] {
    const mine = c.entry(conversation)?.tags ?? [];
    if (!mine.length) return [];
    return places().flatMap((h) => {
      const has = asked.has(askKey(h.id, mine));
      const two = [...new Set((c.state().away?.[h.id] ?? []).map((e) => e.handle))].filter((x) => isTwo(h.id, x, mine)).map((x) => `${twoThere(x, h.place).replace(/^t/, "T")}. Till then you can't write to either.`);
      return [...two, ...(!has && !c.state().away?.[h.id]?.some((e) => e.tags.some((t) => mine.includes(t))) ? [`${h.place} ${h.connected ? "didn't say" : "isn't connected now, so it isn't known"} which agents there share a project or tag with you.`] : has && !whole.has(h.id) ? [`${h.place} may have others it doesn't list: an older version there leaves out an agent without a name.`] : [])];
    });
  }
  /** what those agents do now, as their hosts last said, and when: by which agent it is */
  const does = new Map<string, Map<string, { at: number; s: AgentNow }>>(), DOES_MS = 60_000;
  const doing = (id: string, e: Named): AgentNow | undefined => {
    const x = e.is ? does.get(id)?.get(e.is) : undefined;
    return x && Math.abs(now() - x.at) < DOES_MS ? { ...x.s, owes: [...(c.ends?.debts(thatOne(id, e.handle, e.is)) ?? []), ...(x.s.owes ?? [])] } : undefined;
  };
  const keyIs = (e: Named) => `${e.handle} ${e.is ?? ""}`;
  /** Ask a host which agents there have one of these tags (handle: only of that one), and keep it. False: it can't say now. */
  async function askAway(id: string, tags: string[], handle?: string): Promise<boolean> {
    const by = new Map(tags.flatMap((t) => { const h = tagAs(id, t); return h ? [[h, t] as const] : []; })), found = new Map<string, Named>(), all = [...by.keys()], off: Named[] = [];
    for (let i = 0; i < all.length; i += ASK_MAX) for (let after = "", pages = 1; ; pages++) {
      const r = (await others!.call(id, "peer.agents", { tags: all.slice(i, i + ASK_MAX), ...(handle ? { to: handle } : {}), ...(after ? { after } : {}) }, CALL_MS)).result, l = r?.agents;
      if (!Array.isArray(l)) return false;
      if (r.all === true) whole.add(id); else whole.delete(id);
      for (const e of l.slice(0, PAGE)) if (typeof e?.handle === "string" && HANDLE_RE.test(e.handle) && (!handle || e.handle === handle) && Array.isArray(e.tags)) {
        const is = typeof e.is === "string" && /^[0-9a-f]{16}$/.test(e.is) ? e.is : undefined, one: Named = { handle: e.handle, tags: [], ...(is ? { is } : {}), ...(e.taken === true ? { taken: true } : {}) }, key = keyIs(one);
        const its = [...new Set([...(found.get(key)?.tags ?? []), ...e.tags.flatMap((t: unknown) => by.get(t as string) ?? [])])];
        const s = is && e.does !== undefined ? stateOf(e.does, id) : undefined;
        if (s) { const l = does.get(id) ?? new Map<string, { at: number; s: AgentNow }>(); l.set(is!, { at: now(), s: { ...s, ...(s.owes ? { owes: s.owes.map((x) => ({ ...x, tags: x.tags.flatMap((t) => by.get(t) ?? []) })).filter((x) => x.tags.length) } : {}) } }); while (l.size > AWAY_MAX) l.delete(l.keys().next().value!); does.set(id, l); }
        if (its.length && (found.size < AWAY_MAX || found.has(key))) found.set(key, { ...one, tags: its });
      }
      if (handle && Array.isArray(r.archived)) for (const e of r.archived.slice(0, PAGE)) if (e?.handle === handle && Array.isArray(e.tags)) off.push({ handle, tags: e.tags.flatMap((t: unknown) => by.get(t as string) ?? []), ...(typeof e.is === "string" ? { is: e.is } : {}) });
      const last = l.at(-1)?.handle;
      if (r.more !== true || typeof last !== "string" || last <= after || handle || pages >= AWAY_MAX / PAGE || found.size >= AWAY_MAX) break;
      after = last;
    }
    if (!isOther(id)) return false;
    if (handle) { if (offThere.size > 5000) offThere.clear(); if (off.length) offThere.set(`${id} ${handle}`, off); else offThere.delete(`${id} ${handle}`); }
    // (of the tags asked for, as it says now; of others, as it said before. Two of one name, each with tags of its own, are two)
    const st = c.state(), had = new Map((st.away?.[id] ?? []).map((e) => [keyIs(e), !handle || e.handle === handle ? { ...e, tags: e.tags.filter((t) => !tags.includes(t)) } : e]));
    const its: Named[] = [...new Set([...found.keys(), ...had.keys()])].map((k) => { const e = found.get(k) ?? had.get(k)!; return { ...e, tags: [...new Set([...(found.get(k)?.tags ?? []), ...(had.get(k)?.tags ?? [])])].slice(0, MAX_TAGS) }; }).filter((e) => e.tags.length).slice(0, AWAY_MAX);
    if (JSON.stringify(st.away?.[id] ?? []) !== JSON.stringify(its)) try { c.commit({ ...st, away: Object.fromEntries(Object.entries({ ...st.away, [id]: its }).filter(([h]) => isOther(h))) }); } catch (e) { log(`[messages] another computer's agents weren't kept: ${(e as Error).message}`); return false; }
    if (asked.size > 5000) asked.clear();
    asked.set(askKey(id, tags, handle), now());
    return true;
  }
  /** Those of a name there that have one of these tags, as their host last said. */
  /** …and those of them that it says are archived: which, by a name asked for. */
  const offThere = new Map<string, Named[]>();
  const isOff = (id: string, handle: string, tags: string[], is?: string) => !!offThere.get(`${id} ${handle}`)?.some((e) => e.tags.some((t) => tags.includes(t)) && (!is || !e.is || e.is === is));
  const those = (id: string, handle: string, tags: string[]) => (c.state().away?.[id] ?? []).filter((e) => e.handle === handle && e.tags.some((t) => tags.includes(t)));
  const inGroup = (tags: string[], tag?: string) => (tag === undefined ? tags : tags.filter((t) => t === tag));
  /** The tags an agent there has too. is: of that one only, where its host says which is which. */
  const shared = (id: string, handle: string, tags: string[], is?: string) => tags.filter((t) => those(id, handle, tags).some((e) => e.tags.includes(t) && (!is || !e.is || e.is === is)));
  /** Which one that name is, for an agent with these tags. */
  const isTwo = (id: string, handle: string, tags: string[]) => those(id, handle, tags).length > 1;
  const twoThere = (handle: string, place: string) => `two agents on ${place} are called @${handle} for you: the person can give one of them another name`;
  const theOne = (id: string, handle: string, tags: string[]) => { const l = those(id, handle, tags); return l.length === 1 ? l[0] : undefined; };
  const whoIs = (id: string, handle: string, tags: string[]) => theOne(id, handle, tags)?.is;
  /** …asked now, if that's a while ago. False: it can't say now. */
  const look = async (id: string, handle: string, tags: string[], anew = false) => !tags.length || (!anew && fresh(askKey(id, tags, handle))) || (await askAway(id, tags, handle));
  /** …and, where they share none as that was said a while ago, asked again: before it's said to anyone. False: it can't say now. */
  async function agreed(id: string, handle: string, tags: () => string[]): Promise<boolean> {
    const known = fresh(askKey(id, tags(), handle));
    return (await look(id, handle, tags())) && (!known || shared(id, handle, tags()).length > 0 || (await look(id, handle, tags(), true)));
  }
  /** The lists asked for now. One that takes long is waited for a while only: who's there is as its host last said, and what
   *  it says is kept when it comes. */
  const asking = new Map<string, Promise<boolean>>();
  function listOf(id: string, tags: string[], handle?: string): Promise<unknown> {
    const key = askKey(id, tags, handle), on = asking.get(key) ?? askAway(id, tags, handle).catch((e) => (log(`[messages] ${(e as Error).message}`), false)).finally(() => asking.delete(key));
    asking.set(key, on);
    return new Promise<void>((done) => { const t = setTimeout(done, c.listMs ?? LIST_MS); (t as any).unref?.(); void on.then(() => { clearTimeout(t); done(); }); });
  }
  /** Ask the connected hosts for agents of one name that share a tag with this conversation's (tag: that one only; host: only that one), for as
   *  long as a list is waited for: a name written without its host may be one there that nobody listed yet. */
  async function seek(conversation: string, handle: string, tag?: string, host?: string): Promise<void> {
    const tags = inGroup(c.entry(conversation)?.tags ?? [], tag);
    if (!tags.length || !HANDLE_RE.test(handle)) return;
    await Promise.all(places().filter((h) => h.connected && (host === undefined || h.id === host || h.names.includes(host)) && !fresh(askKey(h.id, tags, handle))).map((h) => listOf(h.id, tags, handle)));
  }
  /** Which agent a name on another host (handle@host) is to this conversation's (tag: in that group), as its host last said: thatOne. */
  function which(conversation: string, name: string, tag?: string): string | undefined {
    const [handle, at] = name.split("@"), h = hostBy(at ?? "");
    const is = Array.isArray(h) ? undefined : whoIs(h.id, handle, inGroup(c.entry(conversation)?.tags ?? [], tag));
    return is && thatOne((h as { id: string }).id, handle, is);
  }
  /** …and what that one is called now, asked of its host if that's a while ago. */
  async function calledNow(conversation: string, one: string, tag?: string): Promise<string | undefined> {
    const [is, id] = one.split("@"), tags = () => inGroup(c.entry(conversation)?.tags ?? [], tag);
    if (tags().length && connected(id) && !fresh(askKey(id, tags()))) await listOf(id, tags());
    const e = (c.state().away?.[id] ?? []).find((x) => x.is === is && x.tags.some((t) => tags().includes(t)));
    return e && `${e.handle}@${placeNow(id) ?? id}`;
  }
  /** Who on other hosts a conversation's agent may write to, each host asked now: one may have been archived there, or come, a
   *  moment ago. */
  async function reachable(conversation: string) {
    const tags = () => c.entry(conversation)?.tags ?? [], mine = tags();
    if (mine.length) await Promise.all(places().filter((h) => h.connected).map((h) => listOf(h.id, mine)));
    return places().flatMap((h) => (c.state().away?.[h.id] ?? []).map((e) => ({ to: `${e.handle}@${h.place}`, tags: e.tags.filter((t) => tags().includes(t)), connected: h.connected, state: h.connected ? c.words(conversation, doing(h.id, e)) : undefined, two: isTwo(h.id, e.handle, tags()) })).filter((e) => e.tags.length && !e.two).map(({ two: _, ...e }) => e));
  }

  // ---- what waits
  /** Those whose host was taken out, or that were stopped there, which couldn't be written yet: over all the same, also if
   *  that host is let in again. */
  const cut = new Map<string, Over & { no: string }>(), parted = (m: Held) => cut.has(m.id) || !isOther(m.host!);
  const held = (id: string) => c.state().held.filter((m) => m.host === id && !m.over && !cut.has(m.id)), still = (m: Held) => c.state().held.find((x) => x.id === m.id && !x.over), pairOf = (m: Held) => `${m.fromConversation}>${thatOne(m.host!, m.to, m.is)}`;
  /** Those that went and aren't there, by an answer since this host started: known to wait here only. */
  const back = new Set<string>();
  /** A retry may ask about the same message as a reconnect. An answer that it isn't there must be about the latest attempt. */
  const attempts = new Map<string, { pending: boolean }>();
  /** It may be there: its answer didn't come. */
  const maybe = (m: Held) => !!m.went && !m.there && !back.has(m.id);
  const change = (ids: Set<string>, to: Partial<Held>) => { const st = c.state(); c.commit({ ...st, held: st.held.map((m) => (ids.has(m.id) ? { ...m, ...to } : m)) }); };
  /** The calls that wait to hear what became of theirs. */
  const ends = new Map<string, (r: End) => void>();
  /** Why one waits here. */
  const waitsFor = (m: Held) => { const place = placeNow(m.host!) ?? m.place ?? "its computer"; return c.rests(m) ? m.round ? "the same words have gone round between these agents over and over, so these wait a while" : "the two sent each other the same words over and over, so these wait a while" : !connected(m.host!) ? `${place} isn't connected now` : maybe(m) ? `${place} hasn't said yet whether it came` : !c.ready(m.fromConversation, thatOne(m.host!, m.to, m.is)) ? "it waits its turn: many were sent in a minute" : "it hasn't been taken there yet"; };
  const tell = (id: string, r: End) => { const f = ends.get(id); ends.delete(id); f?.(r); return !!f; };
  /** One is over. False: that can't be written, so it isn't yet. */
  function over(m: Held, r: Over): boolean {
    if (!still(m)) return true;
    const st = { ...c.state() }, at = `@${m.to}@${placeNow(m.host!) ?? m.place ?? "a computer that's gone"}`, how = "no" in r && r.unsure ? "may not have been delivered" : "wasn't delivered";
    // (its sender went on: the person is told, in its conversation, and it's kept till they are)
    const t = c.mask(m).text.replace(/\s+/g, " ").trim(), line = "ok" in r || ends.has(m.id) ? "" : `The message from @${m.from} to ${at} ${how}: ${r.no} It began: ${JSON.stringify(t.length > 80 ? `${t.slice(0, 80)}…` : t)}`;
    // (known as sent before it's no longer held: a retry never finds neither)
    if ("ok" in r && r.ago !== undefined && r.ago < SAME_MS) {
      const key = c.keyOf(m), sent = { id: m.id, at: now() - r.ago, state: "delivered" as const, n: 0 };
      c.sends.set(key, sent);
      // If only the history write failed, keep the receipt in the same write that removes the message.
      // keepRates also forgets expired receipts; once it succeeds it has them all.
      if (c.keepRates()) delete st.sentAway;
      else st.sentAway = { ...Object.fromEntries(Object.entries(st.sentAway ?? {}).filter(([k]) => c.sends.has(k))), [key]: sent };
    }
    try { c.commit({ ...st, held: line ? st.held.map((x) => (x.id === m.id ? { ...x, over: line, why: (r as { no: string }).no, ...("unsure" in r && r.unsure ? { unsure: true as const } : {}) } : x)) : st.held.filter((x) => x.id !== m.id) }); } catch (e) { log(`[messages] what became of ${m.id} couldn't be recorded (${(e as Error).message})`); if ("ok" in r) tell(m.id, r); return false; }
    back.delete(m.id); soon.delete(m.id); attempts.delete(m.id);
    if ("ok" in r) { tell(m.id, r); return true; }
    c.never(m.id, r.no);
    log(`[messages] ${m.id} from @${m.from} to ${at} ${how}: ${r.no}`);
    if (line) say(m.id, false); else { c.ends?.gone(m.id); tell(m.id, r); }
    return true;
  }
  /** The person is told of one that's over, and its sender, and then it's gone. again: they may have been. */
  function say(id: string, again: boolean) {
    const m = c.state().held.find((x) => x.id === id && x.over);
    if (!m) return;
    try { if (!c.alert(m.fromConversation, m.over!, m.id, again) || c.ends?.never(m.id, m.why ?? "it couldn't be given to it.", m.unsure) === false) return; const st = c.state(); c.commit({ ...st, held: st.held.filter((x) => x.id !== id) }); } catch (e) { log(`[messages] ${id}: that it's over is told again (${(e as Error).message})`); }
  }
  /** One whose turn just began there: whether its agent has it is asked in a moment, once; after that with all the others. */
  const soon = new Set<string>();
  function askSoon(m: Held) {
    if (soon.has(m.id)) return;
    soon.add(m.id);
    (setTimeout(() => { if (still(m)) void go(m.host!, true); }, SOON_MS) as any).unref?.();
  }
  /** What its host says became of one that it has, or had. */
  /** the hosts that let a message marked low begin no turn, as they last said (one before 0.1.40 has it begin one) */
  const lets = new Set<string>();
  function settle(m: Held, x: any): End | null {
    const st = x?.state;
    if ((st === "started" || st === "queued" || st === "starting") && x.ends !== true && !x.unsure) c.ends?.old(m.id, !ends.has(m.id));
    if (st === "started" && x.unsure === true) { const r = { no: `Sagebrush there stopped as it was being given to @${m.to}, and it isn't given again by itself. Send it again if it still matters.`, unsure: true as const }; over(m, r); return r; }
    if (st === "started" && x.unread !== true) c.ends?.begun(m.id);
    if (st === "started") { const r = { ok: true as const, ...(Number.isFinite(x.ago) && x.ago >= 0 ? { ago: x.ago as number } : {}) }; over(m, r); return r; }
    if (st === "stopped") { const r = { no: x.archived === true ? `@${m.to} was ${ARCHIVED} before it got to it.` : x.late === true ? late(m) ? "its deadline passed." : `it waited there for more than a day before @${m.to} got to it.` : `the person stopped @${m.to} before it got to it.` }; cut.set(m.id, r); discard(m); return r; }
    if (st !== "queued" && st !== "starting") return null;
    if (st === "starting") askSoon(m);
    if (x.untimed === true && m.wakeAt !== undefined) try { change(new Set([m.id]), { wakeAt: undefined }); c.untimed(m.fromConversation, `@${m.to}@${placeNow(m.host!) ?? m.place}`, m.at); } catch (e) { log(`[messages] ${m.id}: ${(e as Error).message}`); }
    if (!still(m)?.there) try { change(new Set([m.id]), { there: true }); } catch (e) { log(`[messages] ${m.id}: ${(e as Error).message}`); }
    return { there: true, queued: st === "queued" };
  }
  /** Ask a host what became of these. False: it can't say now. */
  async function ask(id: string, l: Held[]): Promise<boolean> {
    for (let i = 0; i < l.length; i += ASK_MAX) {
      const part = l.slice(i, i + ASK_MAX);
      // "It isn't here" counts only if we asked after the latest send finished. A send in progress
      // when we asked (null) may have arrived since, even if its answer has come by now.
      const sent = part.map((m) => { const a = attempts.get(m.id); return a?.pending ? null : a; });
      const got = (await others!.call(id, "peer.became", { messages: part.map((m) => ({ id: m.id, to: m.to })) }, CALL_MS)).result?.states;
      if (!Array.isArray(got) || got.length !== part.length) return false;
      const lost = part.filter((m, k) => got[k] === null && sent[k] === attempts.get(m.id) && still(m));
      if (lost.length) { try { if (lost.some((m) => still(m)!.there)) change(new Set(lost.map((m) => m.id)), { there: undefined }); } catch (e) { log(`[messages] ${(e as Error).message}`); return false; } for (const m of lost) back.add(m.id); }
      part.forEach((m, k) => { if (got[k] && still(m)) settle(still(m)!, got[k]); });
    }
    return true;
  }
  const late = (m: Held) => !!m.expires && m.expires < now();
  /** Give one to its host. again: that said it has no such agent for the tags it was told of. */
  async function give(id: string, m0: Held, again = false): Promise<End> {
    // (one for a group is given by that tag alone, so its host too gives it only to an agent in that group)
    const place = placeNow(id) ?? m0.place ?? "it", tags = () => inGroup(c.entry(m0.fromConversation)?.tags ?? [], m0.tag), away = { later: `${place} isn't connected now`, all: true as const };
    // (the text stays here till that host has said, not long ago, that the two share a tag)
    if (!(await agreed(id, m0.to, tags))) return connected(id) ? { later: `${place} couldn't say now who's there` } : away;
    // (whether it can take the person's words is asked before all that's looked at below: from there on nothing waits till
    //  the message goes, so a pause, or something new in the chat it names, counts)
    const can = m0.word?.length ? await others!.call(id, "peer.can", {}, ASKED_MS) : null;
    // (none of that name is the one it's for: it may be called something else there now)
    if (m0.is && tags().length && !shared(id, m0.to, tags(), m0.is).length) {
      if (!(await askAway(id, tags()))) return connected(id) ? { later: `${place} couldn't say now who's there` } : away;
      const now = (c.state().away?.[id] ?? []).find((e) => e.is === m0.is && e.tags.some((t) => tags().includes(t))), x = still(m0);
      if (now && x && now.handle !== x.to) try { change(new Set([x.id]), { to: now.handle, sent: c.keyOf(x) }); } catch (e) { return { later: `it couldn't be kept on this computer (${(e as Error).message})`, all: true }; }
    }
    // (one written down by the name alone, as by a host from before it could change: it's for the one that has it, if no
    //  other had it before. All of them at once, so that they stay in their order)
    const its = m0.is ? undefined : theOne(id, m0.to, tags());
    if (its?.is && !its.taken) try { change(new Set(c.state().held.filter((x) => x.host === id && !x.is && !x.over && x.to === m0.to && x.fromConversation === m0.fromConversation).map((x) => x.id)), { is: its.is }); } catch (e) { return { later: `it couldn't be kept on this computer (${(e as Error).message})`, all: true }; }
    let m = still(m0);
    if (!m || cut.has(m.id)) return { no: "it isn't held any more." };
    if (c.waits()) return { later: c.waits(), all: true };
    const end = (r: { no: string }) => (over(m!, r) ? r : { later: "what became of it can't be written on this computer now" });
    if (late(m)) return end({ no: "its deadline passed." });
    if (!c.entry(m.fromConversation)?.handle) return end({ no: "its sender has no name for agents any more." });
    if (its?.taken) return end({ no: `another agent had the name @${m.to} there before, and it isn't known which of the two it was for. Send it again if you mean the one that has it now.` });
    const both = shared(id, m.to, tags(), m.is);
    if (!both.length && isOff(id, m.to, tags(), m.is)) return end({ no: `@${m.to} was ${ARCHIVED}.` });
    if (!both.length && shared(id, m.to, tags()).length) return end({ no: `another agent has the name @${m.to} there now.` });
    if (!both.length) return end({ no: `no agent @${m.to} there ${m.tag ? `is in ${c.group(m.tag)}` : "shares a project or tag"} with @${m.from} any more.` });
    // (in the order they were sent)
    const first = held(id).find((x) => !x.there && !c.rests(x) && pairOf(x) === pairOf(m!));
    if (first && first.id !== m.id) return { later: LATER.order, order: true };
    // (the person's words it names, as they stand now: that host checks them for itself, and one that can't is never sent
    //  the message without them)
    const words: Passed[] = [];
    for (const x of m.word ?? []) {
      const w = wordFor(id, m, x);
      if ("no" in w) return end({ no: `${x.slice(0, 200)} can't be shown there as the person's word: ${w.no}.` });
      words.push(w);
    }
    if (can) {
      // (only a host that doesn't know the question is too old: any other error may pass)
      if (can.error?.code === ERR.UNKNOWN_METHOD) return end({ no: old(place) });
      if (can.closed || !connected(id)) return away;
      if (can.error) return { later: `${place} couldn't take it now` };
      if (can.result?.words !== 1) return end({ no: old(place) });
    }
    // (…and on disk that it went, before it does)
    if (!m.went) try { change(new Set([m.id]), { went: true }); m = still(m)!; } catch (e) { return { later: `it couldn't be kept on this computer (${(e as Error).message})`, all: true }; }
    const pair = pairOf(m), before = held(id).filter((x) => x.there && pairOf(x) === pair).at(-1);
    back.delete(m.id);
    const attempt = { pending: true };
    attempts.set(m.id, attempt);
    let r: Reply;
    try { r = await others!.call(id, "peer.message", { id: m.id, from: m.from, by: isOf(id, m.fromConversation), tags: both.map((t) => tagAs(id, t)), to: m.to, ...(m.is ? { is: m.is } : {}), ...(m.tag !== undefined ? { group: true } : {}), ...(m.wakeAt !== undefined ? { wake: Math.max(0, m.wakeAt - now()) } : m.priority ? { priority: m.priority } : {}), ...(m.task !== undefined ? { task: m.task } : {}), text: c.mask(m).text, ...(words.length ? { words } : {}), ...(before ? { after: before.id } : {}), ago: Math.max(0, now() - m.at), ...(m.expires ? { left: Math.max(0, m.expires - now()) } : {}) }, Math.min(CALL_MS, (m.expires ?? Infinity) - now())); }
    finally { attempt.pending = false; }
    const x = r.result;
    if (typeof x?.state === "string" && m.priority === "low") { if (x.next === true) lets.add(id); else lets.delete(id); }
    if (!still(m)) return { no: "it isn't held any more." };
    const is = settle(m, x);
    if (is) return "there" in is && m.tag !== undefined && x.group !== true ? { ...is, loose: true } : is;
    // (in this host's words: what another one says isn't an agent's to read here)
    // (what the two share may have changed since it was asked: asked now, before it's said that they share nothing)
    if (x?.no === "agent" && !again) {
      back.add(m.id);
      if (!(await look(id, m.to, tags(), true))) return connected(id) ? { later: `${place} couldn't say now who's there` } : away;
      if (m.is || shared(id, m.to, tags()).length) return give(id, m, true);
      if (!still(m)) return { no: "it isn't held any more." };
    }
    if (typeof x?.no === "string") { back.add(m.id); return end({ no: `${place} didn't take it: ${oneOf(NO, x.no) ?? "it gave no reason"}.` }); }
    if (x?.later === "many" && x.day === true) c.limit({ key: `there:@${id}`, tags: tags(), text: `Messages from the agents on ${others!.place} to ${place} wait on ${others!.place} now: ${place} has taken as many from it as it may in 24 hours. They aren't lost, and go on by themselves as room comes free there. ${more(place)}` });
    if (typeof x?.later === "string") { back.add(m.id); return { later: `on ${place}, ${oneOf(LATER, x.later) ?? "it can't be taken now"}`, ...(x.later === "paused" || x.later === "many" ? { all: true as const } : {}), ...(x.later === "order" ? { order: true as const } : {}) }; }
    if (r.error?.code === ERR.LATE) { back.add(m.id); if (late(m)) return end({ no: "its deadline passed." }); }
    return r.closed || !connected(id) ? away : { later: `${place} couldn't take it now` };
  }
  /** One go through what waits for a host. first: ask what became of those in a queue there too. */
  async function pass(id: string, first: boolean) {
    const place = placeNow(id) ?? "that computer", off = new Map<string, string>();
    let all = c.waits();
    const known = !connected(id) ? false : await ask(id, held(id).filter((m) => maybe(m) || (first && m.there)));
    if (!known) all ||= connected(id) ? `${place} can't say now what became of those before it` : `${place} isn't connected now`;
    for (const m of held(id)) if (!m.there && !maybe(m) && late(m)) over(m, { no: "its deadline passed." });
    let went = false;
    for (const again = new Set<string>(); !all; ) {
      const m = held(id).find((x) => !x.there && !off.has(pairOf(x)) && !c.rests(x));
      if (!m) break;
      // (one of which it can't say whether it has it)
      const to = thatOne(id, m.to, m.is), r: End = maybe(m) ? { later: `${place} can't say now whether it has it` } : !c.ready(m.fromConversation, to) ? { later: c.slow(m) } : await give(id, m);
      if ("ok" in r || "there" in r) { c.went(m.fromConversation, to); went = true; }
      // (one before it is gone from the queue there: that one goes first)
      if ("later" in r && r.order && !again.has(m.id)) { again.add(m.id); if (await ask(id, held(id).filter((x) => x.there && pairOf(x) === pairOf(m)))) continue; }
      if ("later" in r) { if (r.all) all = r.later; else off.set(pairOf(m), r.later); }
      const heard = (!("no" in r) || !still(m)) && tell(m.id, r);
      // (its author was told before that it's held)
      if (!heard && "there" in r && r.loose) c.alert(m.fromConversation, `The message from @${m.from} to @${m.to}@${place} is there now. ${looseOn(place, m.to)}`, `${m.id} loose`, false);
    }
    if (went) c.keepRates();
    if (!all) c.refill();
    for (const m of held(id)) if (ends.has(m.id)) tell(m.id, m.there ? { there: true, queued: false } : { later: (c.rests(m) && c.restWhy(m)) || all || off.get(pairOf(m)) || "it's on its way" });
  }
  /** One go at a time for each host; whatever comes during one has another. */
  const runs = new Map<string, { again: boolean; first: boolean; run: Promise<void> }>();
  function go(id: string, first = false): Promise<void> {
    const on = runs.get(id);
    if (on) { on.again = true; on.first ||= first; return on.run; }
    const w = { again: true, first, run: Promise.resolve() };
    runs.set(id, w);
    w.run = (async () => { try { while (w.again) { const f = w.first; w.again = w.first = false; await pass(id, f); } } catch (e) { log(`[messages] ${(e as Error).message}`); for (const m of held(id)) tell(m.id, { later: "it couldn't be sent now" }); } finally { runs.delete(id); } })();
    return w.run;
  }
  const goAll = (first: boolean) => { if (c.state().held.some((m) => m.over || (m.host && parted(m)))) hostsChanged(); return Promise.all([...new Set(c.state().held.flatMap((m) => m.host ?? []))].filter(isOther).map((id) => go(id, first))); };
  function discard(m: Held) {
    const r = cut.get(m.id) ?? { no: "that computer doesn't work with this one any more.", ...(m.there || maybe(m) ? { unsure: true as const } : {}) };
    cut.set(m.id, r);
    if (over(m, r)) cut.delete(m.id);
  }
  /** The first chance to record an unlink may be a reconnect, or shutdown while still offline. */
  function retryCuts() {
    if (cut.size) for (const m of c.state().held) if (!m.over && cut.has(m.id)) discard(m);
  }
  /** Which hosts work with this one may have changed: what waits for one that doesn't is over. (And at the start, and now and
   *  then: what couldn't be written, or said, before.) */
  function hostsChanged() {
    c.dropBeside((w) => !!w.host && !isOther(w.host), "that computer doesn't work with this one any more");
    for (const m of c.state().held) if (m.over) say(m.id, true);
    for (const m of c.state().held) if (m.host && !m.over && parted(m)) discard(m);
    const st = c.state(), gone = Object.keys(st.away ?? {}).filter((id) => !isOther(id));
    if (gone.length) try { c.commit({ ...st, away: Object.fromEntries(Object.entries(st.away!).filter(([id]) => !gone.includes(id))) }); } catch (e) { log(`[messages] ${(e as Error).message}`); }
  }

  // ---- the person's own words with it (person_said)
  const old = (place: string) => `${place} has an older Sagebrush, which can't check the person's words for itself: the person can update it. Or send it without person_said, and say that it's your word.`;
  /** One of the person's messages as that agent there may have it. Its sender must be able to read that chat, and the chat
   *  must share a project or tag with the agent it goes to: that's how the person lets the two know of each other. */
  function wordFor(id: string, m: { to: string; is?: string; fromConversation: string }, link: string): Passed | { no: string } {
    const w = c.pass?.(link, m.fromConversation) ?? { no: "Sagebrush here can't do that" };
    if ("no" in w || w.where.chat === m.fromConversation) return w;
    return shared(id, m.to, c.entry(w.where.chat)?.tags ?? [], m.is).length ? w : { no: "the chat it's in shares no project or tag with that agent" };
  }

  // ---- an agent here sends
  /** Those from one agent to another are taken in the order of the calls, though one may wait for an answer first. */
  const lines = new Map<string, Promise<unknown>>();
  function inLine<T>(key: string, f: () => Promise<T>): Promise<T> {
    const p = (lines.get(key) ?? Promise.resolve()).then(f, f), q = p.catch(() => {});
    lines.set(key, q);
    void q.then(() => { if (lines.get(key) === q) lines.delete(key); });
    return p;
  }
  /** at: when it was called. */
  async function send(fromConversation: string, handle: string, name: string, text: string, at: number, mins?: number, as?: As, wants: Wants = {}, word: string[] = []): Promise<string> {
    const host = hostBy(name);
    if (Array.isArray(host)) return host.length ? `Not sent: "${name}" could be any of ${host.map((p) => `"${p}"`).join(", ")}: write @${handle}@ and one of those.` : `There's no computer "${name.slice(0, 70)}" that works with this one (list_agents shows who you can write to).`;
    const wake = byOf(wants, at), { id, place } = host, to = `@${handle}@${place}`, expires = mins ? at + mins * 60_000 : undefined;
    let end!: Promise<End>;
    const m = await inLine(`${fromConversation}>${handle}@${id}`, async (): Promise<Held | string> => {
      const tags = () => inGroup(c.entry(fromConversation)?.tags ?? [], as?.tag);
      const knew = whoIs(id, handle, tags());
      if (connected(id)) await agreed(id, handle, tags);
      if (isTwo(id, handle, tags())) return `Not sent: ${twoThere(handle, place)}.`;
      // (nobody has told its agent yet)
      const is = whoIs(id, handle, tags()) ?? as?.one?.split("@")[0];
      if (as?.one && as.one !== thatOne(id, handle, is)) return `Not sent: another agent on ${place} is called @${handle} now, and the one this was for shares no tag with you any more, as far as Sagebrush knows.`;
      if (knew && is && knew !== is) return `Not sent: @${handle} on ${place} is another agent now than it was (list_agents shows who's there). Send it again if you mean that one.`;
      const me = c.entry(fromConversation);
      if (!me?.handle) return "Not sent: this conversation is gone, or has no name now.";
      if (!isOther(id)) return `Not sent: ${place} doesn't work with this computer any more.`;
      if (!shared(id, handle, me.tags).length && isOff(id, handle, me.tags)) return `Not sent: @${handle} on ${place} was ${ARCHIVED}. It reads nothing till it's taken back out.`;
      if (as?.tag && !shared(id, handle, tags()).length) return `Not sent: as far as Sagebrush knows, @${handle} on ${place} isn't in the group this thread is for.`;
      if (!shared(id, handle, me.tags).length) return `There's no agent @${handle} on ${place} that shares a project or tag with you${connected(id) ? "" : `, as far as Sagebrush knows (${place} isn't connected now)`}. The person decides that (each conversation's project and tags).`;
      for (const x of word) { const w = wordFor(id, { to: handle, is, fromConversation }, x); if ("no" in w) return `Not sent: ${x.slice(0, 200)} can't be shown there as the person's word: ${w.no}. Say what you know in your own words, or ask the person where it matters.`; }
      // (a retried send is one message: while it waits, here or there, or within 20 s of its turn, unless that failed)
      // (what was written down by the name alone is this one's only if no other had that name before)
      const its = [...new Set([thatOne(id, handle, is), ...(is && theOne(id, handle, tags())?.taken ? [] : [thatOne(id, handle)])])], keys = c.keysOf(fromConversation, its, word.length ? `${text}\0${word.join("\0")}` : text), find = () => c.state().held.find((x) => !x.over && x.host === id && (!x.is || !is || x.is === is) && keys.includes(c.keyOf(x)) && !cut.has(x.id));
      const was = find();
      if (was && (was.there || maybe(was)) && connected(id)) await ask(id, [was]);
      let same = find();
      if (same && !same.there && !maybe(same) && late(same)) { over(same, { no: "its deadline passed." }); same = find(); }
      if (same) c.ends?.wants(same.id, wants);
      if (same) return same.there ? `This same message to ${to} already waits in its queue; it goes once.` : `This same message to ${to} is already held; it goes once.`;
      c.settleSends(now());
      const prev = keys.map((k) => c.sends.get(k)).find((x) => x && !c.ends?.failed(x.id));
      if (prev) { prev.n++; c.ends?.wants(prev.id, wants); return `Delivered to ${to} ${Math.round((now() - prev.at) / 1000)} s ago already: the same message isn't sent twice.`; }
      const beside = c.beside((w) => w.host === id && w.from === fromConversation && keys.includes(w.key));
      if (beside) { c.ends?.wants(beside.id, wants); return `This same message to ${to} is already held; it goes once.`; }
      if (expires !== undefined && expires < now()) return `Not sent: the ${mins} minutes it's good for were over before ${place} said who's there.`;
      c.countAs(fromConversation, its.at(-1)!, its[0]);
      const g = c.guard({ key: fromConversation, shown: me.handle }, { key: its[0], shown: to.slice(1) }, as?.words ?? text, fromConversation);
      if ("no" in g) return `Not sent: ${g.no}`;
      // (what's over is on disk as that before a later one is: else a restart would send it after that one)
      retryCuts();
      const st = c.state();
      if (st.held.some((x) => x.host === id && cut.has(x.id))) return "Not sent: it couldn't be held (this computer's disk can't be written now).";
      const full = c.full(fromConversation, text, id);
      if (full) return `Not sent: ${full}. They go by themselves${connected(id) ? "" : ` once ${place} is connected`}. Go on with your work, and send it once some have gone.`;
      const m = c.mask({ id: as?.id ?? `am-${randomBytes(8).toString("hex")}`, from: me.handle, to: handle, text, at, fromConversation, toConversation: "", host: id, place, ...(is ? { is } : {}), ...(word.length ? { word, sent: keys[0] } : {}), ...(as?.tag ? { tag: as.tag } : {}), ...(priorityOf(wants.priority) ? { priority: priorityOf(wants.priority) } : {}), ...(typeof wake === "number" ? { wakeAt: wake } : {}), ...(isTask(wants.task) ? { task: wants.task } : {}), ...(expires !== undefined ? { expires } : {}), ...(g.rest ? { notBefore: g.rest.until, ...(g.rest.round ? { round: g.rest.round } : {}) } : {}), ...(connected(id) && !c.waits() && !g.rest ? { went: true as const } : {}) });
      // (on disk before it goes: whatever stops this host now, it goes on from there)
      back.add(m.id);
      end = new Promise<End>((done) => {
        const t = setTimeout(() => tell(m.id, { later: "it's on its way" }), CALL_MS);
        (t as any).unref?.();
        ends.set(m.id, (x) => { clearTimeout(t); done(x); });
      });
      let listed = false;
      try { c.noted(m, wants); listed = c.keep(m); } catch (e) { c.ends?.gone(m.id); back.delete(m.id); tell(m.id, { later: "" }); return `Not sent: it couldn't be held (${(e as Error).message}).`; }
      g.count(); c.ends?.answered(fromConversation, { host: id, name: handle, ...(is ? { is } : {}) }, m.id);
      // (many before it wait: it's beside them on the disk, and goes after them)
      if (!listed) { back.delete(m.id); tell(m.id, { later: "" }); return `Held: others that wait go first${connected(id) ? "" : `, once ${place} is connected`}. It goes by itself after them.${m.text === text ? "" : MASKED}`; }
      return m;
    });
    if (typeof m === "string") return m;
    void go(id);
    const r = await end, told = `${(wants.expects === true && c.ends?.isOld(m.id)) ? ` ${place} has an older Sagebrush, which can't say when a turn ends: expect_reply does nothing there.` : ""}${m.text === text ? "" : MASKED}`;
    if ("no" in r) return r.unsure ? `It isn't known whether ${to} had it: ${r.no}` : `Not delivered: ${r.no}`;
    const next = m.priority !== "low" ? "" : lets.has(id) ? nextWords(m.wakeAt) : ` ${place} has an older Sagebrush: there it ${m.wakeAt === undefined ? "may begin" : "begins"} a turn all the same.`;
    if ("ok" in r) return `Delivered to ${to}.${next}${told}`;
    const loose = "there" in r && r.loose ? ` ${looseOn(place, handle)}` : "";
    if ("there" in r && (!r.queued || next)) return `Delivered to ${to}.${next}${loose}${told}`;
    if ("there" in r) return `Delivered to ${to}: it waits there till that agent is done with what it's doing.${loose}${told}`;
    return `Held: ${r.later}. It goes as soon as it can.${m.expires ? ` If that isn't by ${new Date(m.expires).toISOString().slice(0, 16).replace("T", " ")} UTC, it's discarded.` : ""}${told}`;
  }

  // ---- another host asks. Everything it says is its word; which host it is (its id) is sure, by its key
  /** An agent's tags of those another host names, as it names them. */
  const theirs = (host: string, tags: readonly string[], asked: readonly string[]) => tags.flatMap((t) => { const h = tagAs(host, t); return h && asked.includes(h) ? [h] : []; });
  /** Which agent one is, as that host is told: nothing it can use here but to say whom it means. */
  const isOf = (host: string, chat: string) => c.hash(`agent\0${host}\0${chat}`).slice(0, 16);
  /** Who here has one of those tags: of theirs, only those; in the order of their handles, so many at a time. Two of one name
   *  are two here, each with its own of those tags: whether both are meant depends on who asks.
   *  all: none with one of those tags is left out for want of a name. */
  function sharing(host: string, p: { tags: string[]; to?: string; after?: string }): { agents: (Named & { /** what it does now (ends.ts AgentNow) */ does?: Record<string, unknown> })[]; more?: true; all: boolean; /** (asked for one name) those that have it and are archived */ archived?: Named[] } {
    const l: (Named & { is: string; chat: string })[] = [], off: Named[] = [];
    let all = true;
    for (const [chat, e] of Object.entries(c.state().agents)) {
      const its = theirs(host, e.tags, p.tags);
      if (c.off(chat)) { if (its.length && e.handle && e.handle === p.to) off.push({ handle: e.handle, tags: its, is: isOf(host, chat) }); continue; }
      if (its.length && !e.handle) all = false;
      if (!its.length || !e.handle || (p.to !== undefined && e.handle !== p.to) || (p.after !== undefined && e.handle <= p.after)) continue;
      c.known1(chat);
      l.push({ handle: e.handle, tags: its, is: isOf(host, chat), chat, ...(c.takenOver(chat, e.handle) ? { taken: true as const } : {}) });
    }
    l.sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : a.is < b.is ? -1 : 1));
    // (those of one name go together: the next ones are asked for by the last name)
    let n = Math.min(l.length, PAGE);
    if (n < l.length && l[n].handle === l[n - 1].handle) n = l.findIndex((x) => x.handle === l[n].handle) || n;
    // (…and what each does, where all are listed: of those it hasn't answered, only who shares one of those tags)
    const its = l.slice(0, n).map(({ chat, ...e }) => {
      const s = p.to === undefined ? c.ends?.now(chat) : null;
      if (!s) return e;
      const { owes, ...is } = s, o = (owes ?? []).flatMap((x) => { const both = theirs(host, x.tags, p.tags); return both.length ? [{ ...x, tags: both }] : []; });
      return { ...e, does: { ...is, ...(o.length ? { owes: o } : {}) } };
    });
    return { agents: its, ...(l.length > n ? { more: true as const } : {}), all, ...(off.length ? { archived: off } : {}) };
  }
  /** A message is known by its host's own id for it, under that host: no other's can stand in its way. */
  const idHere = (host: string, id: string) => `${AWAY_ID}${c.hash(`${host}\0${id}`).slice(0, 32)}`;
  /** Where one it brought is: in the conversation of the agent that has that name, or had it (it was renamed since). */
  function wasHere(host: string, id: string, to: string): { x: ReturnType<typeof chats.became>; at?: string } {
    const its = idHere(host, id), l = HANDLE_RE.test(to) ? c.hadName(to).map((at) => ({ at, x: chats.became(at, its) })) : [];
    return l.find((y) => y.x) ?? l.find((y) => y.x === undefined) ?? { x: c.state().had?.includes(its) ? "had" : null };
  }
  /** Whether a conversation had a message with one of these ids from another host, or has it waiting. */
  function brought(conversation: string, ids: readonly string[]): "had" | "waits" | undefined {
    const its = places().flatMap((h) => ids.map((id) => chats.became(conversation, idHere(h.id, id))));
    return its.includes("had") ? "had" : its.some((x) => x === "queued" || x === "starting") ? "waits" : undefined;
  }
  /** What became of one it brought; null: it isn't here, and it may bring it (again). */
  function became(host: string, m: { id: string; to: string }): Became | null {
    const { x, at } = wasHere(host, m.id, m.to);
    if (x === null || x === "dropped") return null;
    if (x === undefined) return { state: "unknown" };
    if (x === "unsure") return { state: "started", unsure: true };
    if (x === "late") return { state: "stopped", late: true };
    if (x === "archived") return { state: "stopped", archived: true };
    if (x !== "had") return { state: x, ...(x === "queued" && at && chats.untimed?.(at, idHere(host, m.id)) ? { untimed: true as const } : {}) };
    const t = at && chats.messageState(at, idHere(host, m.id))?.at;
    const f = at ? chats.fateOf?.(at, idHere(host, m.id)) : null;
    return { state: "started", ...(typeof t === "number" ? { ago: Math.max(0, now() - t) } : {}), ...(f?.is === "queued" && !f.soon ? { unread: true as const } : {}) };
  }
  /** (group: as it's kept here, not as it came: it may have been here before, brought without its group) */
  function receive(host: string, p: Parameters<typeof take>[1]): Received {
    const r = take(host, p), its = idHere(host, p.id);
    const said = "state" in r ? { ...r, ends: true as const, ...(p.wake !== undefined || p.priority === "low" ? { next: true as const } : {}) } : r;
    return p.group && "state" in r && c.hadName(p.to).some((chat) => chats.groupOf?.(chat, its) !== undefined) ? { ...said, group: true } as Received : said;
  }
  function take(host: string, p: { id: string; from: string; /** which agent of its that is, as it names them for this host */ by?: string; tags: string[]; to: string; is?: string; /** it's for those in the group its tag names, and for nobody who left that */ group?: true; text: string; /** the person's own messages it names (xchat/passed.ts), not checked yet */ words?: unknown[]; after?: string; left?: number; /** how long ago it was written, by its host's clock */ ago?: number; priority?: Priority; /** marked low: in how many ms it begins a turn all the same */ wake?: number; task?: number }): Received {
    if ((p.words?.length ?? 0) > WORDS_MAX) return { no: "words" };
    if (!HANDLE_RE.test(p.from) || !p.id || !p.text.trim()) return { no: "message" };
    // (first what became of it, if it came before: whatever changed here since, that stays so)
    const had = became(host, p);
    if (had) return had;
    // (that host's agent may share a tag with each of two that have one name here: then neither is meant)
    const place = placeNow(host) ?? "a computer that's gone", from = `${p.from}@${place}`, those = HANDLE_RE.test(p.to) ? c.named(p.to).filter((x) => theirs(host, c.entry(x)!.tags, p.tags).length && (!p.is || isOf(host, x) === p.is)) : [], to = those[0];
    if (!to) return { no: HANDLE_RE.test(p.to) && c.hadName(p.to).some((x) => c.off(x) && theirs(host, c.entry(x)!.tags, p.tags).length && (!p.is || isOf(host, x) === p.is)) ? "archived" : "agent" };
    if (those.length > 1) return { no: "several" };
    if (hasCredential(p.text, c.known())) return { no: "credential" };
    if (p.after !== undefined && became(host, { id: p.after, to: p.to }) === null) return { later: "order" };
    if (c.waits()) return { later: "paused" };
    const id = idHere(host, p.id), t = now(), key = `@${host}`, all = (c.sentAt.get(key) ?? []).filter((x) => Math.abs(t - x) < DAY), minute = all.filter((x) => Math.abs(t - x) < 60_000).length;
    // (one let in before, that never ran as this host stopped, isn't counted again)
    const again = chats.became(to, id) === "dropped";
    let count = () => {};
    // (no more of them than any number needs that is looked at)
    const took = () => [...all, t].slice(-Math.max(HOST_SAID, c.hostDay() ?? 0));
    if (!again) {
      const max = c.hostDay() ?? Infinity, tags = c.entry(to)!.tags;
      if (all.length >= max) {
        // (the time at which the next is taken: the one that is `max` back is a day old then)
        const from = [...all].sort((a, b) => a - b)[all.length - max] + DAY;
        c.limit({ key: `day${max}:${key}`, tags, chat: to, text: `Messages from the agents on ${place} wait there now: ${others!.place} has taken ${max.toLocaleString("en")} from it in 24 hours, as many as it may. They aren't lost, and go on by themselves from ${utc(from)} on, as room comes free. ${more(others!.place)}` });
        return { later: "many", day: true };
      }
      if (minute >= HOST_MINUTE) {
        const over = c.lasting(`min:${key}`);
        if (over.begins) log(`[messages] ${place} waits: more than ${HOST_MINUTE} messages in a minute`);
        if (over.long) c.alertOnce(`min:${key}`, HOUR, to, `Messages from the agents on ${place} have had to wait there for ten minutes now: more than ${HOST_MINUTE} messages in a minute came from that computer. None is lost: they go on by themselves.`);
        return { later: "many" };
      }
      const g = c.guard({ key: `${p.from}@${host}`, shown: from, both: thatOne(host, p.from, p.by) }, { key: to, shown: p.to }, p.text, to);
      if ("no" in g) {
        // (refused, and one of that host's all the same)
        c.sentAt.set(key, took()); c.keepRates();
        return { no: "repeat" };
      }
      if (!c.ready(`${p.from}@${host}`, to)) { if (c.lasting(`min:${p.from}@${host}>${to}`).begins) log(`[messages] those from @${from} wait there: more than it may write in a minute`); return { later: "rate" }; }
      count = () => {
        c.went(`${p.from}@${host}`, to);
        c.sentAt.set(key, took()); g.count();
        const n = all.length + 1;
        if (n >= HOST_SAID && n < max * NEAR) c.alertOnce(`many:${key}`, DAY, to, `${HOST_SAID.toLocaleString("en")} messages from the agents on ${place} in a day. ${toHold(others!.place)}`);
        if (n >= max * NEAR) c.limit({ key: `near${max}:${key}`, tags, chat: to, text: `The agents on ${place} have sent ${others!.place} ${n.toLocaleString("en")} of the ${max.toLocaleString("en")} messages that it takes from one other computer in 24 hours. Once that's full, their messages wait there. ${more(others!.place)}` });
      };
    }
    try { c.ends?.took({ id, host, orig: p.id, from: p.from, ...(p.by ? { by: p.by } : {}), chat: to }); } catch (e) { log(`[messages] one from ${from} couldn't be written down: ${(e as Error).message}`); return { later: "failed" }; }
    // (what can't be checked is said to be so: the message itself still comes)
    const words = (p.words ?? []).map((x): Word => c.passed?.(host, x, to) ?? { link: "a message", no: "Sagebrush here can't check it" });
    const r = c.deliver({ id, from, to: p.to, text: p.text, at: p.ago === undefined ? t : t - p.ago, fromConversation: "", toConversation: to, ...(p.wake !== undefined ? { priority: "low" as const, wakeAt: t + p.wake } : p.priority ? { priority: p.priority } : {}), ...(p.task !== undefined ? { task: p.task } : {}), ...(p.group ? { tag: c.entry(to)!.tags.find((x) => theirs(host, [x], p.tags).length) } : {}) }, { host, ...(p.left !== undefined ? { until: t + p.left } : {}), ...(words.length ? { words } : {}) });
    if (!r.ok && r.room) { c.ends?.untook(id); return { no: "room" }; }
    if (!r.ok) { c.ends?.untook(id); log(`[messages] one from ${from} couldn't be given to @${p.to}: ${r.why}`); return { later: "failed" }; }
    count(); c.ends?.paid(thatOne(host, p.from, p.by), to);
    return became(host, p) ?? { later: "failed" };
  }

  /** Of which of the tags here each has said who's there, since that was last to be asked anew (askAgain counts it). */
  const said = new Map<string, { at: number; tags: Set<string> }>();
  let anew = 0;
  const saidOf = (id: string) => { const s = said.get(id); return s?.at === anew ? s.tags : undefined; }, tagsHere = () => [...new Set(Object.values(c.state().agents).flatMap((e) => e.tags))];
  async function askAll(id: string, tags = tagsHere()) {
    const at = anew;
    if (tags.length && (await askAway(id, tags)) && at === anew) said.set(id, { at, tags: new Set([...(saidOf(id) ?? []), ...tags]) });
  }

  return {
    /** How many messages each other host's agents sent here in the last day. */
    taken: () => places().map((h) => ({ place: h.place, sent: (c.sentAt.get(`@${h.id}`) ?? []).filter((x) => Math.abs(now() - x) < DAY).length, ...((s) => (s === undefined ? {} : { slow: s }))(c.slowSince(`min:@${h.id}`)) })),
    /** Whether a host works with this one: by its id; or by whom an agent of its is called here. */
    works: (id: string | undefined, from: string) => id !== undefined ? isOther(id) : places().some((h) => h.id === from.split("@").at(-1) || h.names.includes(from.split("@").at(-1)!)),
    /** An agent here has a tag that none had: the others say who has it there, before its next turn is told of them. */
    tagged() { for (const h of places()) if (h.connected) { const has = saidOf(h.id), news = tagsHere().filter((t) => !has?.has(t)); if (news.length) void askAll(h.id, news).catch((e) => log(`[messages] ${(e as Error).message}`)); } },
    /** Something of the person's has changed that other hosts' agents have a part in: those hosts say anew who's there. */
    askAgain() { anew++; asked.clear(); for (const h of places()) if (h.connected) void askAll(h.id).catch((e) => log(`[messages] ${(e as Error).message}`)); },
    /** How an agent on another host is written to, if one there has that name and tag; null: none has; undefined: that host
     *  doesn't work with this one, or hasn't said who has that tag since it was to be asked. two: another there with one of `tags` has that name. */
    awayNamed(host: string, handle: string, tag: string, tags: readonly string[] = [tag]): string | { two: string } | null | undefined {
      const h = places().find((x) => x.id === host), n = h ? those(host, handle, [tag]).length : 0;
      if (!h) return undefined;
      if (n > 1 || (n && isTwo(host, handle, [...tags]))) return { two: `${handle}@${h.place}` };
      if (n) return `${handle}@${h.place}`;
      return saidOf(host)?.has(tag) ? null : undefined;
    },
    /** what that host is called here now, by any name it goes by */
    called: (name: string) => { const h = hostBy(name); return Array.isArray(h) ? undefined : h.place; },
    reachable, seek, which, calledNow, unsure, send, sharing, receive, became: (host: string, m: { id: string; to: string }): Told | null => { const x = became(host, m); return x && { ...x, ends: true }; }, waitsFor, hostsChanged, retryCuts, placeNow, brought,
    /** connected to another host (again): who's there, and what's held for it goes */
    async met(id: string) {
      c.ends?.met(id);
      retryCuts();
      for (const k of [...asked.keys()]) if (k.startsWith(`${id} `)) asked.delete(k);
      await askAll(id);
      await go(id, true);
    },
    /** what's held goes; first: and what waits there is asked about */
    flush: (first = false) => goAll(first),
    /** the person drops one that waits here */
    drop: (m: Held, why: string) => over(m, { no: why, ...(maybe(m) ? { unsure: true as const } : {}) }),
  };
}
