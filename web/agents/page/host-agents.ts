// The person's hosts under Agents (the next UI): each paired host is a section of the chat list, with its chats, and a
// chat there is shown and answered in the page as this browser's own are. The host keeps and runs them (its chat.*
// verbs, workspace/hostlink/host-chats.ts, over its one connection, host-live.ts), with or without this page.
//
// - A host's chats are never among this browser's (the session's threads, the chats' store): state.ts's hostAgents gives
//   the page a chat by its id, and the session how it's run (session.ts RemoteChat).
// - Shown first, asked after: each host's list and its chats as last seen are kept in this browser, so the list and a
//   chat are there at once, also while the host can't be reached; the host is then asked for what's new. A host that
//   says this browser isn't one of its own any more has all that go (letKeptGo), but for what the person hasn't sent.
// - A new chat is made on the host by its first message: until then it's only here (a chat never written in leaves
//   nothing on the host). Its agent, model and thinking level are chosen before it, or later.
// - A file the agent wrote is the host's: it opens from the host's place in Files, never from this browser's files.
import type { Thread } from "../../workspace/agent-chat/events";
import { type Artifact, installOf, newThread, runningTurn, type UserEntry } from "../../workspace/agent-chat/events";
import type { RemoteChat } from "../../workspace/agent-chat/session";
import { authorOf } from "../../workspace/author";
import { personName } from "./account";
import type { EndKind } from "../../workspace/agent-chat/turn-end";
import { AGENT_NAMES, approvalsOf, HELD_ASKS_MS, HostChats, inShort, keptList, questionsOf, stoppedOf, toldWords, why, type AgentKind, type ChatSummary, type Models } from "../../workspace/hostlink/host-chats";
import { chatCache, keepOnlyHosts } from "../../workspace/hostlink/chat-cache";
import { hostRecords, HOSTS_CHANGED, type HostRecord } from "../../workspace/hostlink/hosts";
import { IMAGE_NAME } from "../../workspace/image-store";
import { claim, dropSent, fates, hasSent, keepGoing, keepHeld, notAlone, notGoing, readSent, shareFate, takenAlone, writeSent, type Fate, type KeptSent } from "../../workspace/hostlink/sent-record";
import { forgetKept, forgetSeen, HOST_CHAT_CHOICE, HOST_CHAT_LISTS, HOST_CHAT_PINS, HOST_DRAFT, HOST_MODELS, HOST_NEW, HOST_SENT, HOSTS_ARRANGED, HOSTS_FORGOTTEN, hostsHidden, ownerSettled, isHostChat, isNewHostChat, linkEpoch, newHostChat } from "../../workspace/hostlink/sign-out";
import { $, esc, toast } from "./dom";
import { finish } from "../moves";
import { following } from "./files";
import { addressOf } from "../../workspace/address";
import { locations } from "../../workspace/locations";
import { NOT_SENT, unsentShown } from "./first-paint";
import { kindOf } from "../../workspace/paths";
import { hooks, saysWaits } from "./hooks";
import { bringChat, fileMode, leaveFiles, placeMoves, shownFile, syncPlaceUrl, toHomeUnsaved } from "./home";
import { over, ran } from "./left";
import { callerOf, linkOf, onOurs, openLink, ourHosts, type HostLink, awayLine } from "./host-live";
import { factsOf } from "./host-facts";
import { addModel, type Call, type Done, type May, modelLine, modelPart, readModels, saveMay, type OpenModels } from "./host-models";
import { openHostPage, panels, type HostAt } from "./host-page";
import { updatesOf } from "./host-update";
import { forget as forgetIt, forgetAsks, openHostsDialog } from "./hosts";
import { chatMade, closedOf, hostKey, lastOpen, mayEndThread, mayLeaveThread, moveHost } from "./pane";
import { submit as sendNow } from "./send";
import { forgetPlace, placeCame, toPlace } from "./read-place";
import { copyText, renderAll, renderComposer, renderThread, schedule, scrollToEnd } from "./render";
import { current, save, session, state } from "./session";
import { afterReload, before, cameBack, flushDrafts, forgetWay, notStored, onceStored, staysTill, storedIn, draftsPending, dropDraft, moveDraft, dropOwnEarly, earlyDrafts, hasDraft, holdNew, left as closed, notOpened, openedDraft, page, putDraft, setUnlisted, setUnsent, addUnsent, changeUnsent, showDraft, typedAt, unsentIn, wordsKept } from "./drafts";
import { coordinatorAfter } from "./projects";
import { listPlace, renderSidebar } from "./sidebar";
import { betterTitle, titleFrom } from "../../workspace/agent-chat/title";
import { answersIn, bar, forgetAnswers, mountQuestions, openOf, show as showQuestions, sync as syncQuestions } from "./questions";
import { LINUX_PROTO, delegateUi, draftOf, editor, hosts, openArtifact, setHostAgents, setOpenArtifact } from "./state";
import type { TabArt } from "./tabs";
import { renderHeader } from "./header";
import { openHostShell } from "./host-term";
import { newProject } from "./projects";
import { calledTag } from "../project-names";
import { sayAsks, sayWhileReading } from "./say";
import { uiNext } from "./ui-flag";
import { bare, modeWords, mountApprovals, syncApprovals, syncUse, useOf } from "./host-may";
import { codexDefault, defaultLevel, modelsFrom, type Row, rowOf, rows, runsOn } from "./runs-on";
import { drawLine, lineMenu, lineOf, stepRows, STEPS_NOTE, stepWords, temperatureRows, TEMPERATURE_NOTE } from "../om/settings";
import { importAgent, mountAgentFiles } from "./host-agent-file";
import { type Cloner, cloneHost, clonesWaiting, mountClones } from "./host-clone";
import { clearDialog } from "../chat-clear";
import { headFor, whoWords } from "../dialog-head";
import { freeName } from "../../workspace/agent-name";
import { aboutChat } from "./chat-about";
import { openBeside } from "./open-beside";
import { forgetReads } from "./host-reads";
import { movePane, paneShut } from "./pane-shut";
import { hostState, needsUpdate, stateMark } from "./host-state";
import { hostSearch, type HostToSearch } from "./host-search";
import { hostPast } from "./host-past";

/** The pinned chats. "new": pinned here since the account's list was looked at (hostlink/account-local.ts). */
type Pinned = Record<string, true | "new">;
const LISTS = HOST_CHAT_LISTS, PINS = HOST_CHAT_PINS, LAST = HOST_CHAT_CHOICE, DRAFT = HOST_DRAFT;
const readJson = <T>(k: string, def: T): T => { try { const v = JSON.parse(localStorage.getItem(k) ?? "null"); return v && typeof v === "object" ? (v as T) : def; } catch { return def; } };
const writeJson = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

type Choice = { agent: AgentKind; model?: string; effort?: string; /** an open model's (none: its host's) */ temperature?: number; maxSteps?: number; /** its agent goes back by itself after two refusals (none: its host is from before that) */ goBack?: boolean; /** what it may do (none: its agent's default), and the folder it works in then (none: the host's) */ mode?: string; folder?: string; /** the mode chosen for its last agent, this one having none: that agent's again, and for another, one that asks */ kept?: { agent: AgentKind; mode: string } };
type Live = { record: HostRecord; link: HostLink; chats: HostChats; models: Models | null; /** its open models (null: not known, or it has none to offer) */ open: OpenModels | null; call: Call; forgotten: AbortController; gen: number; catching: Promise<void> | null; asking: Promise<void> | null; again?: boolean; listed: boolean; known: Set<string>; doubted: Map<string, ChatSummary | null>; off: () => void };
/** a new chat, until its first message has made it on its host. `key`: its own name for it, so asked twice (an answer
 *  lost on the way) the host makes it once; `sent`: its first message as last tried, with its id; `named`: by the person;
 *  `made`: its chat there, once the host has made it (it refused what was chosen, or its answer was lost): still this one
 *  until it's written in */
type Waits = { id: string; text: string; at: number; /** (of a chat made since: it was on its way there) */ went?: 1; /** (…: the person took it back, and its words are for the box, whose draft had no room) */ taken?: 1 };
type Draft = { host: string; thread: Thread; choice: Choice; making: boolean; key: string; named?: boolean; sent?: { id: string; text: string }; /** what waits for its host, in the order it was written: each till it goes itself, or is taken back */ queue?: Waits[]; /** the one that goes now, no longer among them; `waited`: it was */ going?: Waits; /** words of its that came back to its box, till they're stored there */ words?: string[]; made?: string; /** when it was last typed in, or begun */ typed?: number; /** the project it was begun in and whatever else the person said (projects.ts), given with its first message */ tags?: string[]; handle?: string };

const live = new Map<string, Live>();
const drafts = new Map<string, Draft>();
const cache = chatCache();
// (the files moved that a page before didn't get to in every kept chat)
if (typeof window !== "undefined") cache.first((change) => finish("chats", (from, to) => change(from.path, (t) => following(from, to)(t, true))));
const searcher = hostSearch(cache);
const placesChanged = new Set<() => void>();
const toSearch = (): HostToSearch[] => [...live.values()].sort((a, b) => a.record.name.localeCompare(b.record.name)).map((l) => ({
  id: l.record.id, name: l.record.name, chats: l.chats.chats,
  open: (id) => (l.chats.kept(id)?.last || l.chats.thread(id)?.entries.length ? l.chats.thread(id) : undefined),
  away: () => !l.link.client && !!l.link.down,
  connect: () => openLink(l.record, l.link), call: callerOf(l.link).call,
}));
/** whether all its host has of a chat is here; or what's here goes to its end */
const wholeHere = (id: string) => endHere(id) && !hostOf(id)?.chats.part(id);
const endHere = (id: string) => { const l = hostOf(id), n = l?.chats.lastOf(id); return !!l?.link.client && !!n && !loads.has(id) && !l.chats.problem(id) && n >= (summaryOf(id)?.last ?? 0); };
/** a chat there looked at far back, without the rest of it loaded */
const past = hostPast({
  async call(id, m, p) {
    const l = hostOf(id);
    if (!l) return { closed: { code: 1000, reason: "that chat is no longer here" } };
    // (asked again and again as the person scrolls)
    if (!l.link.client) await openLink(l.record, l.link, true);
    return callerOf(l.link).call(m, p);
  },
  about(id) { const l = hostOf(id), c = summaryOf(id); return l && c ? { title: titleOf(c), agent: c.agent, last: c.last ?? 0 } : null; },
  place(id, t) { const l = hostOf(id); if (l) placed(l, t); },
  async have(id) {
    const l = hostOf(id), last = l?.chats.lastOf(id), k = l && !last ? await cache.get(l.record.id, id) : null;
    return last ? { from: l!.chats.part(id)?.from ?? 0, last } : { from: k?.from ?? 0, last: k?.last ?? 0 };
  },
  whole: (id) => endHere(id),
  brief: (id) => hostOf(id)?.chats.brief === true,
  async fill(id, seq) {
    const l = hostOf(id);
    if (!l) return "that chat is no longer here";
    if (!l.link.client && !(await openLink(l.record, l.link, true))) return `${l.record.name} can't be reached now`;
    return l.chats.fill(id, seq);
  },
  part: (id) => hostOf(id)?.chats.part(id) ?? null,
  events: (id) => hostOf(id)?.chats.eventsOf(id) ?? null,
  thread: (id) => hostOf(id)?.chats.thread(id) ?? null,
  async earlier(id, bytes) {
    const l = hostOf(id);
    if (!l) return "that chat is no longer here";
    if (!l.link.client && !(await openLink(l.record, l.link, true))) return "not connected";
    return l.chats.earlier(id, putIn(l, id), bytes);
  },
  take(id, blank, from, events) {
    const l = hostOf(id);
    if (!l) return;
    if (!l.chats.thread(id)) l.chats.seed(id, { thread: blank, last: 0, turnSeq: 0 });
    l.chats.reached(id, from, events);
  },
  begun: (id) => !!hostOf(id)?.chats.thread(id),
  async load(id, blank) {
    const l = hostOf(id);
    if (!l) return;
    if (!l.chats.thread(id)) l.chats.seed(id, { thread: blank, last: 0, turnSeq: 0 });
    if (!looked.has(id)) return load(l, id);
    if (loads.has(id)) return loads.get(id);
    if (await openLink(l.record, l.link, true)) { await catchUp(l); await l.chats.catchUp(id); }
  },
  sending: (id) => hostOf(id)?.chats.sending(id) ?? [],
});
/** new chats, by the id of the chat each is since its host made it: what was begun for one (words typed, a file being
 *  attached) is that chat's */
const became = new Map<string, string>();
const nowId = (id: string) => became.get(id) ?? id;
/** new chats put back after a reload or from a tab closed since, or just made and about to be shown: not let go until they've been shown */
const restored = new Set<string>();
/** chats files are being attached to, and how many times over */
const attaching = new Map<string, number>();
/** The new chats not made on their hosts yet, kept in this tab across a reload of the page: their choices and the files
 *  open beside them (what the person typed in the box is the composer's to keep, and in a file the pane's); and in the
 *  storage all tabs share, with this page's name, so one with words in it outlives its tab (takeLeft). `all`: those being
 *  made too, as the page goes. */
/** What waits in a new chat, as it's kept. One on its way is still among them, however long, so none is lost if the browser
 *  dies then (it has its id, and runs once); as the page goes (`all`) it's in the box instead (keepSent), if it's stored there. */
const waiting = (d: Draft, all: boolean): Waits[] | undefined => (d.going && !(all && storedIn(d.thread.id, d.going.text)) ? [d.going, ...(d.queue ?? [])] : d.queue);
/** …and what came back from there to the box, whose draft isn't stored. */
const homeless = (d: Draft): string[] | undefined => { const l = d.words?.filter((t) => !storedIn(d.thread.id, t) && unsentIn(d.thread.id).includes(t)); d.words = l?.length ? l : undefined; return d.words; };
/** New chats made on their hosts since, with the messages of theirs that the record of those on their way had no room for:
 *  kept as they were, with the chat they're for (`to`), till it has, or their host does. */
const handed = new Map<string, { host: string; chat: string; rest: Waits[]; typed?: number }>();
/** the messages something became of, as this page knows: nothing keeps their words any more */
const ended = new Set<string>();
const keptGoing = (x: { id: string; text: string }) => ended.has(x.id) || hasSent(x.id, x.text);
const keptNew = (x: { id: string }) => readNew().some((k) => !k.only && !!k.queue?.some((q) => q.id === x.id));
const newRow = (d: Draft, at: number, queue: Waits[] | undefined) => ({ id: d.thread.id, host: d.host, key: d.key, choice: d.choice, sent: d.sent, queue, made: d.made, tags: d.tags, handle: d.handle, artifacts: d.thread.artifacts, closed: d.thread.closed, ...(d.named ? { title: d.thread.title } : {}), page, at });
let handing = 0;
/** One that isn't to be sent is marked so where it's stored, in its place, which takes less room than it had: there's always
 *  some for that. False: it wasn't possible all the same, and a page that comes after this one would send it. */
function noted(m: { host: string; chat: string; id: string; text: string }, went: boolean): boolean {
  const goes = () => readSent().some((x) => x.id === m.id && !x.done && !x.taken);
  if (goes()) takenAlone(m);
  const l = readNew(), waits = (x: Kept[]) => x.flatMap((k) => (Array.isArray(k.queue) ? k.queue : [])).some((q) => q.id === m.id && !q.taken);
  if (waits(l)) {
    for (const k of l) if (Array.isArray(k.queue)) k.queue = k.queue.map((q) => (q.id === m.id ? ({ id: q.id, text: q.text, ...(went ? { went: 1 } : {}), taken: 1 } as Waits) : q));
    writeJson(HOST_NEW, l);
  }
  const ok = !goes() && !waits(readNew());
  if (ok ? unnoted.delete(m.id) : !unnoted.has(m.id) && unnoted.add(m.id)) schedule();
  return ok;
}
/** those the person took back, which couldn't be marked so: they stay in their chat, which says it, and this page doesn't
 *  send them */
const unnoted = new Set<string>();
/** One of them is in the box again, or their chat is gone. */
const notHanded = (gone: (chat: string, id: string) => boolean) => { for (const h of handed.values()) h.rest = h.rest.filter((x) => !gone(h.chat, x.id)); };
/** …looked at again while there are any. */
function handOn() {
  for (const h of handed.values()) for (const x of h.rest) if (!x.taken && !keptGoing(x)) { const m = { host: h.host, chat: h.chat, id: x.id, text: x.text }; if (x.went) keepGoing(m); else keepHeld({ ...m, held: x.at }); }
  if (!handing && handed.size) handing = window.setTimeout(() => { handing = 0; if (over || !begun) return; handOn(); keepDrafts(); }, 2000);
}
/** the longest message that waits in a new chat */
const WAITS_MAX = 16384;
function keepDrafts(all = false) {
  if (!begun || over) return; // (not put back yet; or a later page has them)
  const at = Date.now(), was = readNew(), whose = new Map(was.map((x) => [x.id, x.page]));
  const l = [...drafts.values()].filter((d) => !(claimed.has(d.thread.id) && (whose.get(d.thread.id) ?? page) !== page) && (all || !!d.queue?.length || !!d.going || !d.thread.entries.length)).map((d) => ({ ...newRow(d, at, waiting(d, all)), back: homeless(d), to: undefined as string | undefined, typed: (d.typed = Math.max(d.typed ?? 0, typedAt(d.thread.id)) || begunAt(d.thread.id)) }));
  for (const [id, h] of handed) { h.rest = h.rest.filter((x) => !keptGoing(x)); if (h.rest.length) l.push({ id, host: h.host, to: h.chat, queue: h.rest, page, at, typed: h.typed ?? begunAt(id) } as unknown as (typeof l)[number]); else handed.delete(id); }
  holdNew(l.length > 0);
  // (none of a host forgotten or paired anew in another tab, which this one may not have heard of yet)
  const paired = new Map(hostRecords().map((r) => [r.id, r.paired])), mine = l.filter((d) => paired.has(d.host) && paired.get(d.host) === live.get(d.host)?.record.paired), ids = new Set(l.map((d) => d.id));
  // (a long one last tried is in the box, or among those that wait; its id is only for asking again)
  //  (and its words are kept once: `of`, which of those that came back it is)
  const once = (d: (typeof mine)[number]): Kept => { const s = d.sent, i = s ? d.back?.indexOf(s.text) ?? -1 : -1; return !s ? d : i >= 0 ? { ...d, sent: { id: s.id, of: i } } : s.text.length > 16384 || d.queue?.some((x) => x.id === s.id) ? { ...d, sent: undefined } : d; };
  const kept = writeNew([...mine.map(once).reverse(), ...was.filter((x) => x.page !== page && !ids.has(x.id))]);
  if (kept) for (const d of mine) claimed.add(d.id);
  setUnlisted(kept ? [] : mine.filter((d) => !handed.has(d.id) && !was.some((x) => x.id === d.id && x.page === page)).map((d) => d.id), keepDrafts);
  // (`alone`: only here, the shared storage being full; else one that isn't there any more was sent or deleted elsewhere)
  const own = [...l.map((d) => (kept ? d : { ...d, alone: true })), ...[...unsure.values()].filter((k) => live.has(k.host) && !drafts.has(k.id))];
  try { if (own.length) sessionStorage.setItem(DRAFT, JSON.stringify(own)); else sessionStorage.removeItem(DRAFT); } catch {}
}
/** The new chats every tab keeps: each the page's that wrote it, `at` a time it was open. In full those typed in last, 50
 *  and 256 KiB at most, as stored; of the others who has them and whose they are (`only`), so their words go with their
 *  host, and are back in a new chat once their page is closed (takeLeft). One without words is let go of then, or after
 *  NEW_DAYS. */
type Kept = { id: string; host: string; page: string; at: number; typed?: number; only?: true; alone?: true; sent?: { id: string; text?: string; of?: number }; queue?: Waits[]; /** words for its box, whose draft had no room */ back?: string[]; /** made since: the chat its messages are for */ to?: string };
const NEW_MAX = 50, NEW_BYTES = 256 * 1024, NEW_DAYS = 7, begunAt = (id: string) => parseInt(id.split("-")[1], 36) || 0;
const readNew = (): Kept[] => { const v = readJson<Kept[]>(HOST_NEW, []); return Array.isArray(v) ? v.filter((x) => [x?.id, x?.host, x?.page].every((s) => typeof s === "string")) : []; };
/** those this page wrote there as its own: with another's name since, they're that one's */
const claimed = new Set<string>();
/** This tab's own from before, whose page didn't say that it closed: it crashed, or it's open and this tab is a copy of
 *  its tab. Kept until that is known, and then only what every tab keeps of it counts: the page may have changed, sent or
 *  deleted it since. */
const unsure = new Map<string, Kept>();
/** False: the storage took nothing. */
function writeNew(l: Kept[]): boolean {
  const worded = wordsKept(), bytes = (s: string) => new TextEncoder().encode(s).length;
  const all = l.map((x) => ({ x, words: !!x.queue?.length || !!x.back?.length || worded(x.id), typed: x.typed ?? (begunAt(x.id) || x.at) })).sort((a, b) => +b.words - +a.words || b.typed - a.typed)
    .map(({ x, typed, words }) => { const s = JSON.stringify({ id: x.id, host: x.host, page: x.page, at: x.at, typed, only: true }); return { x, s, words, n: bytes(s) + 1 }; });
  let room = NEW_BYTES - 2 - all.reduce((n, e) => n + e.n, 0), full = 0;
  for (const e of all) {
    // (messages that wait are kept in full, whatever else there is no room for: nothing else has their words)
    if ((e.x.queue?.length || e.x.back?.length) && !e.x.only) { room += e.n; e.s = JSON.stringify(e.x); continue; }
    if (e.x.only || full >= NEW_MAX) continue;
    const s = JSON.stringify(e.x), more = bytes(s) + 1 - e.n;
    if (more > room) continue;
    room -= more; full++; e.s = s;
  }
  // (thousands of them: the oldest go, but none with words)
  while (room < 0 && all.length && !all[all.length - 1].words) room += all.pop()!.n;
  const s = all.length ? `[${all.map((e) => e.s).join()}]` : null;
  try { if (s !== null) localStorage.setItem(HOST_NEW, s); else localStorage.removeItem(HOST_NEW); return localStorage.getItem(HOST_NEW) === s; } catch { return false; }
}
function restore(k: any): boolean {
  if (typeof k?.to === "string" && typeof k.id === "string" && live.has(k.host)) return handedOver(k);
  if (typeof k?.id !== "string" || !k.id.startsWith("host-") || typeof k.host !== "string" || !live.has(k.host) || typeof k.key !== "string" || !k.choice || !AGENT_NAMES[k.choice.agent as AgentKind] || !Array.isArray(k.artifacts) || drafts.has(k.id)) return false;
  // (taken back, with no room but there: for the box)
  if (Array.isArray(k.queue)) { const t = k.queue.filter((x: any) => x?.taken && typeof x.text === "string").map((x: any) => x.text); if (t.length) k.back = [...(Array.isArray(k.back) ? k.back : []), ...t.filter((x: string) => !k.back?.includes(x))]; }
  // (first, so the list drawn as it's added doesn't take it for one left behind)
  restored.add(k.id);
  const named = typeof k.title === "string";
  if (typeof k.sent?.of === "number" && typeof k.back?.[k.sent.of] === "string") k.sent = { id: k.sent.id, text: k.back[k.sent.of] };
  drafts.set(k.id, { host: k.host, key: k.key, thread: { ...newThread(k.id, named ? k.title : "New chat"), artifacts: k.artifacts, closed: k.closed }, choice: k.choice, making: false, named, ...(typeof k.typed === "number" ? { typed: k.typed } : {}), ...(typeof k.made === "string" ? { made: k.made } : {}), ...(Array.isArray(k.tags) ? { tags: k.tags.filter((t: unknown) => typeof t === "string") } : {}), ...(typeof k.handle === "string" ? { handle: k.handle } : {}), ...(typeof k.sent?.id === "string" && typeof k.sent.text === "string" ? { sent: k.sent } : {}) });
  if (Array.isArray(k.queue)) {
    const d = drafts.get(k.id)!;
    d.queue = k.queue.filter((x: any) => typeof x?.id === "string" && typeof x.text === "string" && typeof x.at === "number" && !x.taken);
    if (d.queue!.length) showWaiting(d);
    // (there was no room for them here, so the box's draft kept them too: they're out of it as they were)
    if (k.alone) for (const x of d.queue!) {
      const have = unsentIn(k.id), n = `\n\n${have}\n\n`.indexOf(`\n\n${x.text}\n\n`);
      if (n >= 0) { staysTill(k.id, x.text, () => keptNew(x) || keptGoing(x)); take(k.id, have, n, x.text); }
    }
  }
  if (Array.isArray(k.back)) for (const t of k.back) if (typeof t === "string" && !unsentIn(k.id).includes(t)) { (drafts.get(k.id)!.words ??= []).push(t); addUnsent(k.id, t); }
  return true;
}
/** One made on its host since, whose messages had no room but here: they're that chat's, as those of the record are, and so
 *  is what's in its box. */
function handedOver(k: Kept): boolean {
  const l = live.get(k.host)!, chat = k.to!, rest = (k.queue ?? []).filter((x) => typeof x?.id === "string" && typeof x.text === "string" && (typeof x.at === "number" || !!x.taken) && !keptGoing(x));
  if (handed.has(k.id)) return false;
  handed.set(k.id, { host: k.host, chat, rest, typed: k.typed });
  became.set(k.id, chat);
  for (const x of rest) {
    if (known.has(x.id)) continue;
    known.add(x.id);
    if (x.taken) { if (x.went) l.chats.keepTaken(chat, x.text, x.id); }
    else if (x.went) l.chats.unanswered(chat, x.text, x.id, x.at, undefined, undefined, undefined, ++sends); else l.chats.wait(chat, x.text, x.id, { held: x.at, mark: ++sends });
  }
  moveDraft(k.id, chat);
  for (const x of rest) if (x.taken) { if (!unsentIn(chat).includes(x.text.trim())) addUnsent(chat, x.text); onceStored(x.id, chat, x.text, () => settled(x.id)); }
  handOn();
  if (l.link.client) void l.chats.open(chat).then(() => l.chats.catchUp(chat));
  return true;
}
function restoreDrafts() {
  let l: unknown = null;
  try { l = JSON.parse(sessionStorage.getItem(DRAFT) ?? "null"); } catch {}
  const all = new Map(readNew().map((x) => [x.id, x])), worded = wordsKept();
  for (const k of Array.isArray(l) ? l : []) {
    if (typeof k?.id !== "string") continue;
    const x = all.get(k.id);
    // (a tab closed and opened again: another took this chat over meanwhile, and has it)
    if (x && k.page && x.page !== k.page && !(k.alone && before.has(x.page))) continue;
    // (…or has sent it, or deleted it)
    if (!x && k.page && !k.alone && !worded(k.id)) continue;
    if (k.page && !before.has(k.page)) unsure.set(k.id, k); else restore(k);
  }
  keepDrafts();
  taking = takeLeft();
}
let taking: Promise<void> = Promise.resolve();
/** …looked for again shortly, for a tab closed just now: over once that is done */
let retry: Promise<void> | null = null;
/** the new chats that are open in another tab, as last looked */
const elsewhere = new Set<string>();
const SETTLE = 2000;
/** The new chats of tabs closed since (or of a browser that died), with words in them, and this tab's own from before a
 *  crash: this page's from here on. One open in another tab stays that one's. One tab at a time looks. */
async function takeLeft(again = 0) {
  retry = null;
  const others = () => { const l = readNew(), ids = new Set(l.map((x) => x.id)); return [...l.filter((x) => x.page !== page), ...[...unsure.values()].filter((k) => !ids.has(k.id))].filter((x) => !drafts.has(x.id) && !handed.has(x.id)); };
  if (!others().length) return;
  const at = linkEpoch();
  let wait = 0;
  const look = async () => {
    const free = await closed();
    if (over || linkEpoch() !== at) return;
    const now = Date.now(), worded = wordsKept(), mine: Kept[] = [], old: string[] = [], n = unsure.size;
    elsewhere.clear();
    for (const x of others()) {
      if (!live.has(x.host)) continue;
      // (one whose page may still be open is looked at again: no locks here, once that's known; else twice, as a tab just
      //  closed is let go of a little later)
      if (!free(x)) { elsewhere.add(x.id); if (!navigator.locks || again < 2) wait ||= navigator.locks ? 1500 * (again + 1) : 60_000; continue; }
      // (gone this moment: it may be loading again, and has its own then)
      if (!before.has(x.page) && now >= x.at && now - x.at < SETTLE) { wait ||= SETTLE; continue; }
      const k = unsure.get(x.id);
      unsure.delete(x.id);
      // (not kept for every tab any more: sent or deleted, unless there was never room for it there)
      if (x === k) { if (k.alone || worded(k.id)) mine.push(k); }
      // (in full there, as it was last; the last one tried, if it's long, is in this tab's alone)
      else if (k?.page === x.page) mine.push(x.only ? k : !x.sent && (k.sent?.text?.length ?? 0) > 16384 ? { ...x, sent: k.sent } : x);
      // (with words in it, it's the person's however old it is; where there was no room for its choices, with those a new
      //  chat has now)
      else if (x.queue?.length || x.back?.length || worded(x.id)) mine.push(x.only ? { ...x, key: x.id, choice: choiceOn(x.host), artifacts: [] } as Kept : x);
      else if (x.only || x.at < now - NEW_DAYS * 86_400_000) old.push(x.id);
    }
    const typed = (x: Kept) => x.typed ?? begunAt(x.id), took = new Set(mine.sort((a, b) => typed(a) - typed(b)).filter(restore).map((x) => x.id));
    if (!took.size && !old.length) { if (unsure.size < n) keepDrafts(); return; }
    for (const id of old) dropDraft(id);
    unpin(...old);
    // (those taken over are written as this page's first, over what they were)
    keepDrafts();
    if (old.length) writeNew(readNew().filter((x) => !old.includes(x.id)));
    earlyDrafts(isHere);
    redraw();
    goWanted();
    for (const l of live.values()) if (l.gen === l.link.gen) goFirst(l);
  };
  try { await (navigator.locks ? navigator.locks.request("sb-new-chats", { signal: AbortSignal.timeout(8000) }, look) : look()); } catch { if (again < 2) wait ||= SETTLE; }
  if (!wait) return;
  const next = new Promise<void>((r) => setTimeout(() => { if (over) r(); else void takeLeft(again + 1).finally(r); }, wait));
  if (wait < 60_000) retry = next;
}
/** Another page has one of these now (two that opened at once, or this one was asleep for long): it's that one's. */
function yielded() {
  const whose = new Map(readNew().map((x) => [x.id, x.page])), lost = [...drafts].filter(([id, d]) => claimed.has(id) && (whose.get(id) ?? page) !== page && !d.making && (!d.thread.entries.length || !!d.queue?.length)).map(([id]) => id);
  if (!lost.length || over) return;
  for (const id of lost) { drafts.delete(id); claimed.delete(id); restored.delete(id); }
  keepDrafts();
  if (lost.includes(state.current)) { leave(); toast(ELSEWHERE, 5000); } else redraw();
}
const ELSEWHERE = "That new chat is open in another tab.";
// (open still, by the time beside them: for the week they're kept, and where there are no locks to say so)
if (typeof window !== "undefined") window.setInterval(() => { if (drafts.size) keepDrafts(); }, typeof navigator !== "undefined" && navigator.locks ? 600_000 : 20_000);
/** chats opened here (their threads kept current), and those whose kept copy was looked for */
const looked = new Set<string>();
/** the artifacts of each open chat already seen, so a new one of a running turn is shown, and one its agent opens again */
const arts = new Map<string, Set<string>>();
const seenAs = (a: Artifact) => `${a.id} ${a.opened ?? 0}`;

const hostOf = (id: string): Live | undefined => { for (const l of live.values()) if (l.chats.chats.some((c) => c.id === id) || l.chats.thread(id)) return l; return undefined; };
const summaryOf = (id: string): ChatSummary | undefined => hostOf(id)?.chats.chats.find((c) => c.id === id);

function sync() {
  // (not known yet whose they are: none is here, and what's kept of them stays as it is)
  const known = ourHosts(), now = new Map((known ?? []).map((r) => [r.id, r]));
  const lists = readJson<Record<string, ChatSummary[]>>(LISTS, {});
  let changed = false;
  for (const [id, l] of live) {
    const r = now.get(id);
    if (r && linkOf(r) === l.link) { l.record = r; continue; }
    const its = new Set([...l.chats.chats.map((c) => c.id), ...l.chats.opened()]);
    for (const k of its) gone(k, r ? undefined : l.chats.thread(k));
    for (const k of unsure.values()) if (k.host === id) { unsure.delete(k.id); its.add(k.id); }
    l.off(); live.delete(id); changed = true;
    l.forgotten.abort();
    if (r) continue;
    // (its host forgotten: its chats' words go, those of a new chat not made there yet too, and what waited to be kept)
    for (const [k, d] of drafts) if (d.host === id) { gone(k, d.thread); drafts.delete(k); its.add(k); }
    for (const k of its) { draftsPending.delete(k); forgetWay(k); handed.delete(k); }
    for (const [k, h] of handed) if (h.host === id) handed.delete(k);
    if (known) forgetKept(id, false, (k) => its.has(k) || (!now.size && isNewHostChat(k)));
  }
  for (const [id, r] of now) {
    if (live.has(id)) continue;
    changed = true;
    const link = linkOf(r), updates = updatesOf(link);
    factsOf(link);
    const proxy = callerOf(link);
    // (of one taken back in another tab: where the person is)
    const said = (was: "begun" | "ran" | "old", theirs?: boolean) => { if (!theirs || !document.hidden) toast(toldWords(r.name, was), 8000); };
    // (a tab the person looks at goes first when several would give a message back)
    const l: Live = { record: r, link, chats: new HostChats(proxy, { list: () => listed(l), change: (c, old) => drawn(l, c, old), behind: (c) => past.behind(c), filled: (c) => keep(l, c), put: (c) => putIn(l, c), landed: (c, text) => landed(c, text), back: (c, text, at) => back(c, text, at ?? ++sends), unsent: () => toast(`Your message never reached ${r.name}: it's back in its chat's box.`, 8000), begun: (_c, _t, theirs, was) => said(was, theirs), old: (_c, _t, theirs) => said("old", theirs), shared: { fates, claim: async (m, asked) => { if (document.hidden && !asked) await new Promise((f) => setTimeout(f, 400)); return claim(m); }, share: (p, how) => fated(l, p, how), note: (p, went) => noted({ host: id, chat: p.conversation, id: p.id, text: p.text }, went) } }), models: modelsFrom(readJson<Record<string, unknown>>(HOST_MODELS, {})[id]), open: null, call: proxy.call as Call, forgotten: new AbortController(), gen: 0, catching: null, asking: null, listed: false, known: new Set(), doubted: new Map(), off: () => {} };
    const has = written();
    if (Array.isArray(lists[id])) l.chats.chats = lists[id].filter((c: Listed) => c && typeof c.id === "string" && (!c.bare || has(c.id))).map((c) => ({ ...c, running: false, approvals: undefined }));
    const onNotify = (m: string, p: unknown) => {
      l.chats.notify(m, p);
      if (m === "chat.event") past.event((p as { event?: unknown } | null)?.event);
      if (m === "chat.models") { modelsOn(l, p); redraw(); }
      // (a program installed or signed in there: it may have more to say. Asked already, the answer may be from before)
      if (m === "accounts.changed") { if (l.asking) l.again = true; else askModels(l); }
    }, onLetGo = () => letKeptGo(l), onState = () => { follow(l); findWanted(l); void catchUp(l); redraw(); }, onAnswers = () => {
      // (also beside a catching up under way: what got no answer in it is read again now, not once it has ended)
      const p = l.chats.recheck();
      if (!l.catching) l.catching = p.finally(() => caughtUp(l));
    };
    link.notify.add(onNotify); link.state.add(onState); link.tried.add(redraw); link.letGo.add(onLetGo); updates.told.add(redraw); link.answers.add(onAnswers);
    const clonesOff = cloneHost(id, link);
    l.off = () => { clonesOff(); link.notify.delete(onNotify); link.state.delete(onState); link.tried.delete(redraw); link.letGo.delete(onLetGo); updates.told.delete(redraw); link.answers.delete(onAnswers); };
    link.busy = () => l.chats.chats.filter((c) => c.running).length;
    live.set(id, l);
    // (the page's own doing, not the person's: nothing the browser would ask about)
    void openLink(r, link, true).then(() => { void catchUp(l); redraw(); });
  }
  if (changed) { searcher.drop(); for (const f of placesChanged) f(); }
  if (!known) { if (changed) redraw(); return; }
  // (a host forgotten: what's kept of it here goes, its chats' drafts and pins too)
  for (const k of new Set([...Object.keys(lists), ...Object.keys(readJson(LAST, {})), ...readNew().map((x) => x.host)])) if (!now.has(k)) forgetKept(k);
  // (at the page's start too: a host forgotten while no page showed its chats)
  if (changed || !swept) { swept = true; void keepOnlyHosts(new Set(now.keys()), cache); }
  if (changed) redraw();
}
let swept = false;
/** the chats that went with this change (`shown`: the file shown beside the one shown): their files are seen to once
 *  every place has heard of it */
let going: { id: string; files: Artifact[]; shown?: string; out: boolean }[] = [];
/** what was written for the questions of the chat shown, as it went */
let answers: { chat: string; words: string[] } | null = null;
/** a sign-out is being seen to */
let out = false;
/** A chat goes from this page (its host forgotten or paired anew, or it was removed there): what's known of it here goes,
 *  so one of that name later is read afresh; and what's typed and not saved in a file beside it is kept, in Home. */
function gone(id: string, t: Thread | undefined) {
  for (const m of [looked, arts, loads, came, arrived, waits, restored]) m.delete(id);
  past.gone(id);
  forgetPlace(id);
  // (the chat shown: what's written for its questions, taken before the record of them goes, is seen to in settle)
  if (id === state.current) answers = { chat: id, words: answersIn(id) }; else forgetAnswers(id);
  const files = (t?.artifacts ?? []).filter((a) => a.path);
  if (!files.length) return;
  if (!going.length) {
    const at = linkEpoch();
    setTimeout(async () => {
      const l = going;
      going = [];
      // (a sign-out: nothing of the hosts' stays)
      for (const x of l) await toHomeUnsaved(x.id, x.files, x.shown, x.out || linkEpoch() !== at);
    }, 0);
  }
  going.push({ id, files, out, ...(id === state.current && !fileMode && shownFile() ? { shown: shownFile()! } : {}) });
}
/** The chat shown is gone (its host forgotten, here or in another tab; removed there): this browser's latest instead (or
 *  Home, if that's what is shown). The box is then that chat's, so the caret leaves it: what's typed next isn't for that
 *  one; and the words that were in it are shown, to copy (`words`: not at a sign-out, which leaves nothing). */
/** The chats being deleted here (no news to their person), each with its host's list as it was: where the person goes on
 *  if that chat is shown when it's gone. */
const deleting = new Map<string, { host: string; list: string[] }>();
const listOf = (host: string) => hostAgents.hosts().find((h) => h.id === host)?.chats.map((c) => c.id) ?? [];
/** On to the chat below it, else the nearest above it, of those that host has now; with none left there, a new one there.
 *  With Home shown, Home stays. */
function goOn(id: string) {
  const { host, list } = deleting.get(id)!, i = list.indexOf(id), now = listOf(host).filter((c) => c !== id && !deleting.has(c));
  const next = [...list.slice(i + 1), ...list.slice(0, Math.max(i, 0)).reverse()].find((c) => now.includes(c)) ?? now[0];
  if (next || fileMode || !live.has(host)) { leave(next); return; }
  // (at once in the place of the one deleted: no other chat is shown between, nor is a step for Back)
  const fresh = blankOn(host);
  restored.add(fresh);
  leave(fresh);
  restored.delete(fresh);
  keepDrafts();
  if (up) editor.focus();
}
function settle(words = true) {
  const was = state.current, typed = answers?.chat === was ? answers.words : [];
  answers = null;
  if (session.chat(was)) return;
  forgetAnswers(was, true);
  if (deleting.has(was)) { goOn(was); return; }
  // (what was on its way to it too: whether it went isn't known)
  const left = [...[...held].filter((x) => nowId(x.id) === was).map((x) => x.text), draftOf === was ? editor.value.trim() : "", ...typed].filter(Boolean).join("\n\n"), typing = !!document.activeElement?.closest("#editor");
  leave();
  if (typing) (document.activeElement as HTMLElement | null)?.blur();
  for (const x of held) if (nowId(x.id) === was) told.add(x.at);
  if (fileMode && !left) return;
  if (left && words) unsentWords(left);
  else toast(live.size && words ? "That chat isn't on its host any more: it was deleted there, or its host was forgotten here." : "That chat is no longer in this browser.", 5000);
}
/** messages on their way as their chat went, whose words were shown already; and those from before a sign-out: said
 *  nothing more of */
const told = new Set<number>();
let signedOut = 0;
/** Words that can't go back to their chat, for it's gone: shown, to copy; with those already shown, if any are. */
function unsentWords(text: string) {
  const open = document.querySelector<HTMLTextAreaElement>("dialog.host-gone-dlg[open] textarea");
  if (open) { open.value += `\n\n${text}`; return; }
  const d = dialog("host-gone-dlg", "That chat is no longer in this browser");
  const box = el("textarea", { readOnly: true, value: text, rows: 8 });
  box.setAttribute("aria-label", "Your unsent message");
  box.style.cssText = "width:100%;box-sizing:border-box;font:inherit;resize:vertical";
  d.append(el("p", { className: "muted", textContent: "It was removed, or its host was forgotten here. What you wrote may not have been sent:" }), box,
    el("div", { className: "row" }, el("button", { type: "button", className: "primary", textContent: "Copy", onclick: () => void copyText(() => box.value, "Copied your message") }), el("button", { type: "button", textContent: "Close", onclick: () => d.close() })));
  d.showModal();
  // (in the words, not on a button: a person still typing closes nothing)
  box.focus();
}
/** A host's open models, as it has them now. (`fresh`: with what's left on that one's key now.) */
async function openOn(l: Live, fresh?: string): Promise<void> {
  const m = await readModels(l.call, fresh);
  if (m === undefined) return;
  const was = JSON.stringify(l.open);
  if (JSON.stringify(m) === was) return;
  l.open = m;
  redraw();
}
/** What its agents may run on, and do by default: as it says it, and kept here, so the names are there as the page opens. */
function modelsOn(l: Live, v: unknown) {
  const m = modelsFrom(v);
  if (!m || live.get(l.record.id) !== l || l.link.removed) return;
  // (a Codex that didn't answer in time: what it said before stands)
  if (!m.codex.models.length && l.models?.codex.models.length) m.codex = l.models.codex;
  l.models = m;
  const all = readJson<Record<string, unknown>>(HOST_MODELS, {});
  all[l.record.id] = m;
  writeJson(HOST_MODELS, all);
}
/** What may be chosen there, asked for till the host has Codex's too: a slow machine answers without them first. */
function askModels(l: Live) {
  const over = () => { l.asking = null; if (l.again) { l.again = false; askModels(l); } };
  l.asking ??= l.chats.models().then((m) => { if (m) { modelsOn(l, m); redraw(); } over(); }, over);
}
/** After the connection (re)opened: the list, each open chat's events since, and what may be chosen. */
function catchUp(l: Live): Promise<void> {
  if (l.catching) return l.catching;
  if (!l.link.client || l.gen === l.link.gen) return Promise.resolve();
  l.gen = l.link.gen;
  // (what may be chosen is asked beside it: a slow answer holds up no message)
  askModels(l);
  void openOn(l);
  l.catching = l.chats.resume().finally(() => caughtUp(l));
  return l.catching;
}
function caughtUp(l: Live) {
  l.catching = null;
  if (l.link.client && l.gen !== l.link.gen) { void catchUp(l); return; }
  redraw();
  // (its chat again too, though nothing new came for it: a message in doubt can be sent again from now on)
  if (up && hostOf(state.current) === l) renderThread();
  goFirst(l);
}
/** The host's connection, opened again if it dropped; false (and said) when it can't be. */
async function ensure(l: Live, quiet = false): Promise<boolean> {
  if (live.get(l.record.id) !== l) return false; // (forgotten, or paired anew: never reached by what was before)
  // (it restarts to update: no error, and it's back by itself)
  if (!l.link.client) await updatesOf(l.link).over();
  if (!l.link.client) await openLink(l.record, l.link);
  if (!l.link.client) { if (!quiet) toast(awayLine(l.record.name, l.link.down), 5000); redraw(); return false; }
  await catchUp(l);
  return true;
}
/** the page has drawn its first chat: before that (it still opens its files) only the list is drawn here */
let up = false;
/** what the turn running in the chat shown says of its host, as it was last drawn */
let lostSaid: string | null = null, bareSaid: string | null = null;
// (nothing at all while the page's modules still load (left.ts ran): what draws isn't there yet, and the start draws it)
const redraw = () => { if (!ran) return; for (const f of panels) f(); renderSidebar(); if (!up) return; const lost = hostAgents.lost(state.current), bare = hostAgents.bare(state.current); if (lost !== lostSaid || bare !== bareSaid) { lostSaid = lost; bareSaid = bare; renderThread(); } const its = hostAgents.label(state.current); if (its) { renderHeader(); renderComposer(); } syncQuestions(); syncApprovals(); syncUse(); if (its) askBar(current()); };

function listed(l: Live) {
  const first = !l.listed;
  l.listed = true;
  const lists = readJson<Record<string, ChatSummary[]>>(LISTS, {}), had = lists[l.record.id];
  // (removed there, from here or elsewhere, since this browser last had the list; or made since this list was: another
  //  tab may have heard of it first. So the host is asked again before anything of one is let go, and it's in the kept
  //  list till then)
  const there = new Set(l.chats.chats.map((c) => c.id)), was = new Map((Array.isArray(had) ? had : []).filter((c) => typeof c?.id === "string").map((c) => [c.id, c]));
  const left = [...new Set([...was.keys(), ...l.known])].filter((c) => !there.has(c));
  l.known = there;
  const ask = left.filter((c) => !l.doubted.has(c));
  for (const c of ask) l.doubted.set(c, was.get(c) ?? null);
  lists[l.record.id] = keptList([...l.chats.chats.map(({ approvals: _, lastReply: _reply, wakes: _wakes, ...c }) => c), ...[...l.doubted].flatMap(([id, c]) => (c && !there.has(id) ? [c] : []))]);
  writeJson(LISTS, lists);
  // (a new chat's, made there and not written in by it, that someone has written in since: a chat of its own)
  for (const d of drafts.values()) if (d.host === l.record.id && !d.making && used(l, d.made)) { d.made = undefined; d.key = newHostChat(); }
  // (its name, as the host has it)
  for (const c of l.chats.chats) { const t = l.chats.thread(c.id); if (t) { t.title = titleOf(c); placed(l, t); } }
  for (const c of left) gone(c, l.chats.thread(c));
  // (the chat shown was removed on its host, here or from another browser)
  settle();
  for (const c of left) l.chats.close(c);
  if (ask.length) void letGo(l, ask);
  earlyDrafts(isHere);
  if (first) { goWanted(); saySought(); }
  redraw();
  if (up) past.look();
  // (whether the shown chat's last turn can still be stopped, and how it ended, is the list's to say: dontGoOn, ended)
  const c = summaryOf(state.current), now = JSON.stringify([state.current, c?.cut ?? null, c?.stopped ?? null, !!c?.running]);
  if (up && c && now !== cutDrawn) { cutDrawn = now; schedule(); }
}
let cutDrawn = "";
/** Chats missing from a host's list: once it has said so again, what's kept of them here goes (their words, pins, copies). */
async function letGo(l: Live, ids: string[]) {
  const failed = await l.chats.refresh();
  const sure = failed === null && live.get(l.record.id) === l ? ids.filter((c) => !l.chats.chats.some((x) => x.id === c)) : [];
  for (const c of ids) l.doubted.delete(c);
  if (!sure.length) return;
  for (const c of sure) { dropDraft(c); forgetAnswers(c, true); cache.drop(l.record.id, c); }
  dropSent(sure); notHanded((c) => sure.includes(c));
  unpin(...sure); forgetReads(...sure); for (const id of sure) movePane(id);
  const lists = readJson<Record<string, ChatSummary[]>>(LISTS, {}), k = lists[l.record.id];
  if (Array.isArray(k)) { lists[l.record.id] = k.filter((c) => !sure.includes(c?.id)); writeJson(LISTS, lists); }
}
/** A chat as the kept list has it. `bare`: its host let this browser go, and it's only known that there is one. */
type Listed = ChatSummary & { bare?: true };
const bareOf = (c: ChatSummary): Listed => ({ id: c.id, title: "", agent: c.agent, created: c.created, updated: c.updated, last: c.last, bare: true });
/** Which chats have something the person wrote here and hasn't sent, or may not have. */
function written(): (id: string) => boolean {
  const words = wordsKept(), sent = new Set(readSent().filter((x) => !x.done).map((x) => x.chat));
  return (id) => words(id) || sent.has(id) || answersIn(id).length > 0;
}
/** The host itself said that this browser isn't one of its own any more (host-live.ts): what's kept here of its chats,
 *  its models and its files' names goes. What the person wrote and hasn't sent stays, and so its chat's place in the list,
 *  without its name; and a chat open in this page is there till the page is left. */
function letKeptGo(l: Live) {
  const host = l.record.id, lists = readJson<Record<string, ChatSummary[]>>(LISTS, {}), kept = lists[host], has = written();
  forgetSeen(host);
  l.models = null;
  cache.dropHost(host);
  searcher.drop();
  // (each by its id still: the words for one are its, and go if the host is forgotten)
  if (Array.isArray(kept)) { lists[host] = kept.filter((c) => typeof c?.id === "string").map(bareOf); writeJson(LISTS, lists); }
  l.chats.chats = l.chats.chats.flatMap((c) => (l.chats.thread(c.id) || loads.has(c.id) || c.id === state.current ? [c] : has(c.id) ? [bareOf(c)] : []));
}
/** Whether a chat there has anything in it. */
const used = (l: Live, id: string | undefined) => !!id && !!l.chats.chats.find((c) => c.id === id)?.last;
/** the chat the address asked for as the page opened, when this browser had never heard of it: shown once its host has
 *  listed it, within a minute, if the person is still where the page opened, with nothing typed or sent since */
let wanted: { id: string; from: string; text: string; said: number; till: number } | null = null;
/** A host reached that may have that chat is asked for its end at once, beside its list. */
function findWanted(l: Live) {
  const id = wanted?.id;
  if (id && l.link.client && !l.listed && isHostChat(id) && !isKnown(id)) void l.chats.find(id).then((has) => { if (has && live.get(l.record.id) === l) { goWanted(); saySought(); } });
}
/** Whether that chat is waited for. */
export const awaited = (id: string) => wanted?.id === id;
function goWanted() {
  // (before the page is up, it goes there itself: page.ts)
  if (!wanted || !up || !isKnown(wanted.id)) return;
  const w = wanted;
  wanted = null;
  if (state.current === w.from && !fileMode && delegateUi.showing() === null && Date.now() < w.till && unsentIn(w.from) === w.text && current().entries.length === w.said) void show(w.id);
}
/** the same chat, until it's shown or the person is told why it isn't: a link to it is never let go of without a word */
let sought = "", soughtLate = false, soughtSaid = "";
function saySought() {
  if (!sought || !up) return;
  if (session.chat(sought)) {
    // (it came after all: nothing more of that it isn't here)
    if (soughtSaid && !$("#toast").hidden && $("#toast").textContent === soughtSaid) { if (soughtSaid.endsWith(NOT_SENT)) toast("Your message wasn't sent. Its words are kept.", 8000); else $("#toast").hidden = true; }
    sought = soughtSaid = "";
    return;
  }
  if (soughtSaid) return;
  // (a host that is connected and hasn't sent its list yet is only slow: waited for)
  const hosts = [...live.values()], away = hosts.filter((l) => !l.link.client).map((l) => l.record.name);
  if (hosts.some((l) => l.link.client && !l.listed) || (away.length && !soughtLate)) return;
  soughtSaid = !live.size ? "The chat this link names is on a host this browser isn't paired with. Pair it with that host to see the chat."
    : away.length ? `The chat this link names isn't here. It may be on a host that is offline: ${away.join(", ")}.`
    : "The chat this link names isn't on any host this browser is paired with: it was deleted, or its host isn't paired here.";
  // (a message sent as the page opened, for that chat: that it wasn't is still said)
  if (unsentShown()) soughtSaid += ` ${NOT_SENT}`;
  toast(soughtSaid, 10_000);
}
const seek = (id: string) => { sought = id; soughtSaid = ""; soughtLate = false; setTimeout(() => { if (sought !== id) return; soughtLate = true; saySought(); }, 10_000); };
/** The page opened at a chat of a host, and it isn't known yet whose the hosts are: that chat, blank, stays the one shown
 *  (never another's place, for what's typed is its), nothing is sent from it, and the words wait in its box. */
let opening: Thread | null = null;
function setOpening(t: Thread | null) { opening = t; document.body.classList.toggle("host-opening", !!t); }
/** Then it's shown as it is, the words typed after those kept for it. */
function opened() {
  const t = opening!, id = t.id;
  // (a new chat kept by a page that is closed since, or may be: it stays as it opened until that is known)
  if (ownerSettled() && isNewHostChat(id) && readNew().some((x) => x.id === id)) {
    begin();
    earlyDrafts(isHere);
    void (async () => {
      if (!isKnown(id)) await taking;
      // (typed in already, and its tab closed this moment: till that is known for certain, the words stay where they are)
      while (opening === t && !isKnown(id) && unsentIn(id).trim() && retry) await retry;
      if (opening === t) openedAs(id);
    })();
    return;
  }
  openedAs(id);
}
function openedAs(id: string) {
  const words = unsentIn(id);
  setOpening(null);
  if (!ownerSettled()) { settle(); return; }
  if (!begun) begin();
  earlyDrafts(isHere);
  if (session.chat(id)) {
    openedDraft(id, words);
    if (id === state.current && !fileMode) { setOpenArtifact(lastOpen(current())); renderAll(); toPlace(id); }
    return;
  }
  // (this browser hasn't heard of it, or it's gone)
  if (id !== state.current) return;
  if (live.size && mayCome(id) && !words.trim()) {
    leave();
    want(id);
    if (elsewhere.has(id)) toast(ELSEWHERE, 5000);
    else if (isHostChat(id)) { seek(id); saySought(); }
  } else { settle(); notOpened(document.querySelector<HTMLDialogElement>("dialog.host-gone-dlg[open]")); }
}
const isKnown = (id: string) => drafts.has(id) || !!hostOf(id);
/** Whether a chat not known here may be shortly: a host's, or a new one kept by a page that has just gone. */
const mayCome = (id: string) => isHostChat(id) || (isNewHostChat(id) && readNew().some((x) => x.id === id));
/** Shown once its host has listed it. */
const want = (id: string) => { wanted = { id, from: state.current, text: unsentIn(state.current), said: current().entries.length, till: Date.now() + 60_000 }; for (const l of live.values()) findWanted(l); };
/** This page's hosts, new chats and unanswered messages as this browser kept them: once it's known whose they are. */
let begun = false;
const isHere = (id: string) => !!session.chat(id);
function begin() {
  begun = true; sync(); restoreDrafts(); restoreSent();
  // (hidden for a while, page/signed-out.ts: the chat they were at is shown again, if they are still where that left them)
  const b = hiddenAt;
  hiddenAt = null;
  if (b && state.current === b.to && !unsentIn(b.to)) { want(b.id); goWanted(); }
}
/** the chat that was shown as the hosts' chats went from this page, and the one shown instead */
let hiddenAt: { id: string; to: string } | null = null;
/** Nobody is signed in here any more (page/signed-out.ts): what's not sent and not made yet is kept as for a reload, and
 *  the hosts' chats go from this page, and only from it. begin() has them back. */
function putAway() {
  keepSent(); keepDrafts(true);
  begun = false; wanted = null; sought = soughtSaid = "";
  setOpening(null);
  sync();
  answers = null;
  const at = state.current;
  if (!session.chat(at)) { leave(); hiddenAt = { id: at, to: state.current }; }
  for (const d of document.querySelectorAll("dialog.host-page-dlg, dialog.host-chat-dlg, dialog.new-where, .tmenu")) d.remove();
}
function unpin(...ids: string[]) { const p = readJson<Pinned>(PINS, {}); if (ids.some((x) => p[x])) { for (const x of ids) delete p[x]; writeJson(PINS, p); } }
const tagsOf = (c: ChatSummary) => (Array.isArray(c.tags) ? c.tags.filter((t) => typeof t === "string") : undefined);
/** Its title: its host names one given none by the first words its person wrote in it. One from before that doesn't: then by
 *  them here, where this page has them. */
const titleOf = (c: ChatSummary) => c.title || byFirst(hostOf(c.id)?.chats.firstOf(c.id)?.text ?? "") || "New chat";
const byFirst = (text: string) => (text.trim() ? titleFrom(text).title : "");
function leave(to?: string) { if (to && session.chat(to)) state.current = to; else { if (!state.threads.length) session.newThread(); state.current = state.threads.at(-1)!.id; } if (!fileMode) setOpenArtifact(lastOpen(current())); save(); if (up) renderAll(); else showDraft(); }

const keeping = new Map<string, { timer: ReturnType<typeof setTimeout>; now: () => void }>();
function keep(l: Live, id: string) {
  if (keeping.has(id) || l.chats.work === undefined) return;
  const now = () => { clearTimeout(keeping.get(id)?.timer); keeping.delete(id); if (live.get(l.record.id) !== l || l.link.removed) return; const k = l.chats.kept(id); if (k?.last) cache.put(l.record.id, id, k, () => l.chats.keptEnd(id)); };
  keeping.set(id, { timer: setTimeout(now, 1000), now });
}
/** The files of a chat put where they are: a path is in the folder the agents work in, which the host names, and one in a
 *  folder chosen for the chat comes by its whole path (`file`); one outside
 *  the host's files is shown as the event gave it. Never left with only its path: that would open this browser's own
 *  file of that name. A file of no turn was opened here by the person, and is where they opened it: this browser's, or
 *  the location it names. */
function placed(l: Live, t: Thread) {
  const place = `machine:${l.record.id}`, work = l.chats.work, home = l.chats.home.replace(/\/+$/, "");
  for (const a of t.artifacts) {
    if (a.file && !a.location && a.turn_id) {
      if (work === undefined) continue;
      if (home && a.file.startsWith(`${home}/`)) { a.location = place; a.path = a.file.slice(home.length); a.body = ""; } else outside(l, a);
      delete a.file;
      continue;
    }
    const p = a.location || !a.turn_id ? undefined : a.path ?? unplaced.get(a);
    if (!p) continue;
    delete a.path;
    // (the host hasn't said that folder yet: once it has)
    if (work === undefined) { unplaced.set(a, p); continue; }
    unplaced.delete(a);
    if (typeof work === "string" && a.id.startsWith("host:")) { a.location = place; a.path = `${work.replace(/\/+$/, "")}/${p.replace(/^\/+/, "")}`; a.body = ""; }
    else outside(l, a);
  }
  // (a board is one, as Files opens it, never its JSON)
  for (const a of t.artifacts) if (a.turn_id && a.location === place && kindOf(a.path!) === "board") a.kind = "board";
  if (l.chats.thread(t.id) === t) oneTabEach(t);
}
/** One tab for a file: the person had it open from Files when the agent wrote it, and that tab, its view as it is, is
 *  the agent's file from now on. */
function oneTabEach(t: Thread) {
  for (const a of [...t.artifacts]) {
    if (!a.turn_id || !a.location) continue;
    const own = t.artifacts.find((x) => x !== a && !x.turn_id && x.location === a.location && x.path === a.path);
    const h = own && hosts.get(hostKey(t.id, own.id));
    // (both shown before now, each with a view: neither is taken from the person)
    if (!own || (h && hosts.has(hostKey(t.id, a.id)))) continue;
    const was = own.id, shut = closedOf(t);
    if (h) moveHost(h, t.id, a.id);
    t.artifacts = t.artifacts.filter((x) => x !== a);
    delete (own as TabArt).preview;
    Object.assign(own, a, { kind: own.kind });
    if (shut.has(was) !== shut.has(a.id)) shut.delete(a.id);
    shut.delete(was);
    if (t.closed) t.closed = [...shut];
    if (openArtifact === was && t.id === state.current && !fileMode) setOpenArtifact(a.id);
  }
}
const outside = (l: Live, a: Artifact) => { if (!a.body) { a.kind = "markdown"; a.body = `This file is on ${l.record.name}, outside the files it shares with this browser. Ask the agent there for a copy in its home folder to open it here.`; } };
const unplaced = new WeakMap<Artifact, string>();
/** A chat changed: its files are the host's, a new one of the running turn is shown, and it's drawn if it's the one shown. */
function drawn(l: Live, id: string, old?: true) {
  const t = l.chats.thread(id);
  if (!t) return;
  placed(l, t);
  // (nothing of it was here, or only its end: its files are no news as they come)
  const had = l.chats.lastOf(id) && !old ? arts.get(id) : undefined, turn = runningTurn(t);
  // (a chat read here for the first time has its panel from the start, whenever the page had drawn itself)
  if (up && !old && loads.has(id) && !arts.get(id)?.size && t.artifacts.length && id === state.current && !fileMode && openArtifact === null) setOpenArtifact(lastOpen(t));
  arts.set(id, new Set(t.artifacts.map(seenAs)));
  if (had && turn && id === state.current && !fileMode && !paneShut(id)) { const a = t.artifacts.findLast((x) => !had.has(seenAs(x)) && x.turn_id === turn.turn_id); if (a) setOpenArtifact(a.id); }
  keep(l, id);
  if (up && id === state.current) schedule();
}

/** A chat's thread: what this browser kept of it at once, then the host's. */
function load(l: Live, id: string): Promise<void> { const p = loadIt(l, id).finally(() => { if (loads.get(id) === p) loads.delete(id); }); loads.set(id, p); return p; }
const loads = new Map<string, Promise<void>>();
/** The chats whose copy here has been looked for. */
const read = new Set<string>();
/** What's read before what's here of a chat put there, its files in their places. */
const putIn = (l: Live, id: string) => (f: () => void) => {
  past.put(id, () => { f(); const t = l.chats.thread(id); if (t) { placed(l, t); arts.set(id, new Set(t.artifacts.map(seenAs))); } });
  keep(l, id);
};
/** More of a chat of which only the end is here, or all of it: as the person asks for that. */
async function partOf(id: string, all?: boolean) {
  const l = hostOf(id);
  if (!l) return;
  const no = !(await openLink(l.record, l.link)) ? `${l.record.name} is offline` : all ? await l.chats.whole(id, putIn(l, id)) : await l.chats.earlier(id, putIn(l, id), 300_000);
  if (no) toast(`Couldn't load earlier messages: ${no}`, 5000);
}
async function loadIt(l: Live, id: string) {
  if (!looked.has(id)) {
    looked.add(id);
    const k = await cache.get(l.record.id, id);
    if (k && live.get(l.record.id) === l) {
      // (into the thread already shown, if it is; the host may have answered first: then only the files open beside it)
      const t = l.chats.thread(id);
      placed(l, k.thread);
      const late = !!l.chats.lastOf(id);
      if (t) { l.chats.adopt(id, k); placed(l, t); } else l.chats.seed(id, k);
      if (late) keep(l, id);
      if (up && id === state.current) {
        if (openArtifact === null && !fileMode) setOpenArtifact(lastOpen(current()));
        renderAll();
        if (!late && !past.thread()) toPlace(id);
      }
    }
  }
  // (drawn by the page: a click on it has asked already (show))
  read.add(id);
  if ((l.link.refused && !l.link.opening) || !(await openLink(l.record, l.link, true))) { redraw(); return; }
  // (its host's list comes beside it: with many chats, on a slow line, it takes a while)
  void catchUp(l);
  await l.chats.said;
  await l.chats.open(id);
  if (up && id === state.current) { renderAll(); if (!past.thread()) placeCame(id); }
}

/** Its host sends what comes in the chat shown as it comes (and in one whose message isn't sure to have arrived); of the
 *  others only what the list says. So one shown again is read on from where it was. */
const follow = (l: Live) => { if (l.link.client) l.chats.follow(hostOf(state.current) === l ? state.current : null); };
let shownLast = "";
function showing(id: string) {
  for (const l of live.values()) follow(l);
  if (id === shownLast) return;
  shownLast = id;
  const l = hostOf(id);
  if (l?.link.client && looked.has(id) && !loads.has(id)) void l.chats.catchUp(id);
}

async function show(id: string) {
  if (delegateUi.showing() !== null) delegateUi.close();
  document.body.classList.remove("nav-open");
  if (id === state.current && !fileMode) { syncPlaceUrl(true); return; } // (as showChat: a step of its own at once)
  if (!(await leaveFiles())) return;
  if (id !== state.current) {
    if (!(await mayLeaveThread())) return;
    // (gone meanwhile: its host forgotten, or removed there)
    if (!session.chat(id)) return;
    state.current = id;
    setOpenArtifact(lastOpen(current()));
    save();
  }
  // (pressed by the person: its host is reached for, if it isn't connected)
  const l = hostOf(id);
  if (l && !l.link.client) void openLink(l.record, l.link);
  renderAll();
  toPlace(id);
}

/** The agent, model and thinking level last chosen for a new chat on a host: the next one's too. What its agent may do,
 *  and where, is that chat's alone, and never kept here (nor taken from what an earlier page kept). */
const lastChoice = (host: string): Choice | undefined => { const c = readJson<Record<string, Choice>>(LAST, {})[host]; return c && ((({ mode: _, folder: __, kept: ___, ...rest }) => rest)(c)); };
function keepChoice(host: string, { mode: _, folder: __, kept: ___, ...c }: Choice) { const all = readJson<Record<string, Choice>>(LAST, {}); all[host] = c; writeJson(LAST, all); }

/** The first agent-1, agent-2, … that none of the person's agents has: what a new one is called until it has a title. */
function suggested(): string {
  const had = new Set([...[...live.values()].flatMap((l) => l.chats.chats.map((c) => c.handle)), ...[...drafts.values()].map((d) => d.handle)]);
  return freeName("", (n) => !had.has(n));
}
async function create(host: string, project?: string, name?: string) {
  if (!live.has(host)) return;
  if (delegateUi.showing() !== null) delegateUi.close();
  const id = blankOn(host, project);
  restored.add(id);
  { const d = drafts.get(id); if (d) d.handle = name || d.handle; }
  await show(id);
  restored.delete(id);
  keepDrafts();
  if (state.current === id) editor.focus();
}
/** What a new chat on that host begins with: as the last one there. */
function choiceOn(host: string): Draft["choice"] {
  const last = lastChoice(host);
  return { agent: "claude", ...(last && AGENT_NAMES[last.agent] && (last.agent !== "open" || live.get(host)?.open?.models.some((m) => m.id === last.model)) ? last : {}) };
}
/** A new chat for that host, not shown yet: its id. */
function blankOn(host: string, project?: string): string {
  // (one not written in yet, nor typed in, nor named or pinned by the person: that one)
  const pins = readJson<Pinned>(PINS, {});
  let d = [...drafts.values()].find((x) => x.host === host && x.tags?.[0] === project && !x.making && !x.named && !pins[x.thread.id] && !x.thread.entries.length && !unsentIn(x.thread.id).trim());
  if (!d) {
    const id = newHostChat();
    d = { host, key: id, thread: newThread(id, "New chat"), choice: choiceOn(host), making: false, ...(project ? { tags: [project] } : {}) };
    drafts.set(id, d);
  }
  return d.thread.id;
}

/** What's open beside a chat of a host's as the person sends its agent a message ("this file"): not a tab they closed. */
function besideOf(l: Live, t: Thread | undefined | null) {
  if (!t) return undefined;
  const shut = closedOf(t), locs = locations(), place = `machine:${l.record.id}`, home = l.chats.home;
  return openBeside(t.artifacts.flatMap((a) => {
    const shown = t.id === state.current && !fileMode && shownFile() === a.id, here = a.location === place;
    if (!a.path?.startsWith("/") || (shut.has(a.id) && !shown)) return [];
    const loc = locs.find((x) => x.id === (a.location ?? "browser")), address = here && home ? home.replace(/\/+$/, "") + a.path : loc ? addressOf(loc, a.path) : null;
    return address ? [{ address, here, shown }] : [];
  }));
}

/** The most a message to a host may be (host/src/chats/chats.ts MAX_MESSAGE). */
const MESSAGE_MAX = 64_000;
/** A message longer than that: a file of it, and its line in the box in its place. */
async function asFile(id: string, text: string) {
  // (sent, it had no blanks at its ends: the file has it as it was typed)
  const now = unsentIn(nowId(id)), whole = now.trim() === text.trim() ? now : text;
  // (the chat stays in the list till the file's line is in its box, though nothing else is)
  hostAgents.attaching(id, true);
  try {
    // (a new chat may have been made on its host since)
    const put = attachTo(nowId(id));
    if (!put) throw new Error("its host isn't in this browser any more.");
    const path = await put("message.md", new TextEncoder().encode(whole)), at = nowId(id), have = unsentIn(at);
    // (written on meanwhile: that stays, the line after it)
    if (have === whole) setUnsent(at, `File: \`${path}\``); else addUnsent(at, `File: \`${path}\``);
    // (the button that was pressed is gone: the keyboard is in the box again, to say more or send)
    if (state.current === at && (!document.activeElement || document.activeElement === document.body)) editor.focus();
  } catch (e) { toast(`Not attached: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 6000); }
  finally { hostAgents.attaching(id, false); }
}
/** The person's message in a chat on a host. */
function submit(id: string, text: string, mode: UserEntry["mode"]): boolean {
  if (mode === "note") { toast("A chat on a host has no notes of its own yet.", 4000); return false; }
  const d = drafts.get(id), l = d ? live.get(d.host) : hostOf(id);
  if (!l) return false;
  if (text.length > MESSAGE_MAX) {
    toast(`This message has ${text.length.toLocaleString("en")} characters; at most ${MESSAGE_MAX.toLocaleString("en")} can be sent.`, 12_000, { label: "Attach it as a file", run: () => void asFile(id, text) });
    return false;
  }
  if (d?.making) { toast(`The chat is still being made on ${l.record.name}: send this once it is.`, 4000); return false; }
  // (nor while it's still read what the host has since the last message without an answer: that one may be in the box; nor
  //  while the host is being told of one taken back, which may have begun; nor while others are still coming back to the
  //  box: they go together, in order)
  // (nor to one that updates, while it's away; nor before that where it takes none till it's done)
  // (nor to one known to be offline: it waits in the chat)
  if ((l.link.unsure !== undefined || (stateOf(l) === "off" && l.link.down)) && !updatesOf(l.link).holds() && waitFor(l, id, text)) return true;
  if (!l.link.client || updatesOf(l.link).holds() || (!d && (l.chats.telling(id) || l.chats.comingBack(id) || (l.chats.waitsForAnswer(id) && (l.catching || l.gen !== l.link.gen || loads.has(id)))))) { void once(l, id, text, mode); return false; }
  // (one written while its host was away, and about to go: this one goes after it)
  if (d && goesItself(d) && waitFor(l, id, text)) { goFirst(l); return true; }
  if (d) { void first(d, text); return true; }
  // (looked at only far back till now: it's begun to be loaded, with this in it)
  const far = past.blank(id);
  if (far) l.chats.seed(id, { thread: far, last: 0, turnSeq: 0 });
  // (the id it goes with, known here: after a reload it's how the message is recognised if the host has it)
  const mid = l.chats.idFor(id, text), at = ++sends;
  const turn = mode === "steer" ? l.chats.turnIn(id) : undefined, free = hold(id, text, mid, mode === "steer", turn), place = l.chats.place(id), context = besideOf(l, l.chats.thread(id));
  let mine = true;
  if (!sending(l, id, text, mid, mode === "steer", turn)) staysTill(id, text, () => keptGoing({ id: mid, text }));
  came.delete(id); // (what was in the box has gone with it)
  void (async () => {
    const not = () => { l.chats.notSent(place); back(id, text, at); onceStored(mid, nowId(id), text, () => notGoing(mid)); };
    const failed = (why: string) => { not(); if (updatesOf(l.link).holds()) void once(l, id, text, mode, turn); else toast(`Not sent: ${why}`, 6000); };
    if (!(await ensure(l))) return not();
    // (Send now, while a turn runs: that turn is stopped first; the host then runs this one. One that only waits for its
    //  program isn't: this one goes behind it)
    const r0 = remote(id);
    if (!r0) return not();
    const th = l.chats.thread(id), runs = th && runningTurn(th, "agent");
    // (what its agent may do was changed just before: first that, or the message comes back)
    const no = await l.chats.unsettled(id, place);
    if (no !== null) return failed(no);
    if (mode === "sent" && r0.running() && !(runs && installOf(runs))) { const e = await l.chats.interrupt(id, undefined, place); if (e) return failed(e); }
    mine = false;
    const r = await l.chats.send(id, text, { steer: mode === "steer", turn, id: mid, mark: at, place, context });
    if ("failed" in r) return failed(r.failed);
    // (a chat called by its greeting, now that more is said in it: as in this browser. Not taken by the host: as it was)
    const t = l.chats.thread(id), c = summaryOf(id), better = t && c?.title ? betterTitle(t, c.title) : null;
    if (better) await l.chats.set(id, { title: better });
  })().finally(() => { free(); if (mine) l.chats.notSent(place); });
  return true;
}
/** The person takes back a message that got no answer: its words are in the box again at once, and its host never runs it
 *  (it's told now, or first of all once it can be). */
async function takeBack(l: Live, id: string, mid: string) { const r = await l.chats.takeBack(id, mid); if (r) toast(toldWords(l.record.name, r.was), 6000); }
/** …or sends it again. (Refused: why; it stays there while the host's log is read.) */
async function sendAgain(l: Live, id: string, mid: string) { const r = await l.chats.sendAgain(id, mid); if (r && "refused" in r) toast(`Not sent again: ${r.unsure}`, 6000); }
/** the chats where a message is being sent again (a second press sends no second one) */
const resending = new Set<string>();
const mayResend = (id: string) => { const l = hostOf(id); return !!l?.link.client && !resending.has(id) && !l.chats.telling(id) && !updatesOf(l.link).holds() && !remote(id)?.running(); };
/** A message sent again, as a new one: its reply was cut off, or failed. What's in the chat's box stays there. */
async function resend(id: string, text: string, cutOff: boolean) {
  const l = hostOf(id);
  if (!l || !mayResend(id)) return;
  resending.add(id);
  const mid = l.chats.newMessageId(), free = hold(id, text, mid), context = besideOf(l, l.chats.thread(id));
  sending(l, id, text, mid);
  // (no answer: it stays in the chat, in doubt, like any other)
  try {
    const r = await l.chats.send(id, text, { id: mid, context });
    if ("failed" in r) { notGoing(mid); toast(`Not sent again: ${r.failed}`, 6000); }
    else if (cutOff && "state" in r && r.state !== "withdrawn") toast("Sent again. The first one may have been read too.", 6000);
  } finally { free(); resending.delete(id); redraw(); }
}
/** chats whose message waits for their host's connection, or for its update: the one last sent there */
const waits = new Map<string, { text: string; mode: UserEntry["mode"]; /** the turn it's guidance for */ turn?: string }>();
/** A message to a host that isn't connected: it stays in the box while the host is reached, and goes then if it's still
 *  there as it was, in the chat still shown. */
async function once(l: Live, id: string, text: string, mode: UserEntry["mode"], turn = mode === "steer" ? l.chats.turnIn(id) : undefined) {
  const updates = updatesOf(l.link), holds = updates.holds();
  if (holds) toast(`${l.record.name} is updating: your message goes once that's done. It's in its box till then.`, 5000);
  const again = waits.has(id);
  waits.set(id, { text, mode, turn });
  if (again) return;
  arrived.delete(id);
  if (!holds && !l.link.client) toast(`Connecting to ${l.record.name}: your message goes once it's reached.`, 4000);
  const ok = await updates.over().then(() => ensure(l, true)).then(async (o) => { if (o) await Promise.all([loads.get(id), l.chats.telling(id), l.chats.comingBack(id)]); return o; }).catch(() => false);
  // (as it was last sent: Enter pressed again meanwhile, on other words)
  const w = waits.get(id);
  waits.delete(id);
  // (it can't be reached: the message waits in the chat, if it's still in the box as it was sent; a new chat is drawn
  //  by nothing else)
  if (!ok && w && live.get(l.record.id) === l) {
    if (!l.link.client && unsentIn(id).trim() === w.text.trim() && waitFor(l, id, w.text)) { came.delete(id); setUnsent(id, ""); if (state.current === id) { renderAll(); scrollToEnd(true); } else redraw(); }
    else if (!l.link.client) toast(awayLine(l.record.name, l.link.down), 5000);
    return;
  }
  if (!ok || !w) return;
  ({ text, mode } = w);
  // (one in the box is there after all, and was added to on its own line: the person decides, for it has run already)
  const had = arrived.get(id);
  if (had !== undefined && !unsentIn(id).trim()) return; // (that was all of it)
  if (had !== undefined && unsentIn(id).includes(had)) { toast("The message before this one had arrived after all, so this wasn't sent yet: it still has those words in it.", 8000); return; }
  // (taken out of the box meanwhile, by the person, or as the host turned out to have it: nothing to say)
  if (holds && !unsentIn(id).trim()) return;
  // (guidance for a turn goes into no other; after an update, which waits for it, it goes on its own)
  const now = l.chats.turnIn(id), over = !!w.turn && now !== w.turn && !(holds && !now);
  // (sent while it wasn't known that a turn runs there: that one isn't stopped for it, it goes in as it does into any)
  if (mode === "sent" && remote(id)?.running()) mode = "steer";
  if (!over && state.current === id && !fileMode && editor.value.trim() === text) sendNow(mode);
  // (promised as it was held: it goes as it was left, though another chat is shown by now)
  else if (!over && holds && unsentIn(id).trim() === text) { if (submit(id, text, mode)) { setUnsent(id, ""); redraw(); } }
  else toast(`${l.record.name} is connected. Your message to it hasn't been sent: it's in its chat's box.`, 6000);
}
/** A message to a host that is offline: in its chat, saying that it waits, and it goes once the host is back. False: it
 *  can't be kept so, and stays in the box. */
function waitFor(l: Live, id: string, text: string): boolean {
  const d = drafts.get(id);
  if (d) {
    // (one as long as that isn't kept with the new chats: writeNew)
    if (d.making || text.length > WAITS_MAX) return false;
    const x = { id: idIn(d, text), text, at: Date.now() };
    (d.queue ??= []).push(x);
    showWaiting(d); keepDrafts();
    if (!keptNew(x)) { staysTill(id, text, () => keptNew(x) || keptGoing(x)); noRoom(l); }
  } else {
    const mid = l.chats.idFor(id, text), held = Date.now(), no = l.chats.wait(id, text, mid, { held, mark: ++sends, context: besideOf(l, l.chats.thread(id)) });
    if (no !== null) { toast(`Not sent: ${no}`, 6000); return false; }
    known.add(mid);
    notStored(mid);
    if (!keepHeld({ host: l.record.id, chat: id, id: mid, text, held })) { staysTill(id, text, () => keptGoing({ id: mid, text })); noRoom(l); }
  }
  came.delete(id);
  void openLink(l.record, l.link);
  return true;
}
const noRoom = (l: Live) => toast(`This browser has no room to keep your message: leave this page open until ${l.record.name} is back.`, 8000);
const newId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
/** The id a message in a new chat goes with: the one it had, if it's the last one tried there (its host may have it). */
const idIn = (d: Draft, text: string) => (d.sent?.text === text && !d.queue?.some((x) => x.id === d.sent!.id) ? d.sent.id : newId());
const asksNow = (x: Waits) => Date.now() - x.at > HELD_ASKS_MS;
/** Whether the first that waits goes by itself. */
const goesItself = (d: Draft) => !!d.queue?.length && !asksNow(d.queue[0]) && !unnoted.has(d.queue[0].id);
/** A new chat as it's shown: the message that goes, then those that wait; named by the first of them. */
function showWaiting(d: Draft) {
  const one = (x: Waits, waits: boolean): UserEntry => ({ kind: "user", id: x.id, text: x.text, mode: "sent", time: x.at, ...(waits ? { waits: true as const } : {}) });
  d.thread.entries = [...(d.going ? [one(d.going, false)] : []), ...(d.queue ?? []).map((x) => one(x, true))];
  const called = (d.going ?? d.queue?.[0])?.text;
  if (!d.named) d.thread.title = called === undefined ? "New chat" : titleFrom(called).title;
}
/** One of them isn't to be sent after all: its words are in the box, and those after it no longer wait for it. */
function dontWait(id: string, d: Draft, mid: string) {
  const i = d.queue?.findIndex((x) => x.id === mid) ?? -1;
  // (its chat made meanwhile: it waits there)
  if (i < 0) { const chat = nowId(id), l = chat !== id && hostOf(chat); if (l) void takeBack(l, chat, mid); return; }
  if (!noted({ host: d.host, chat: id, id: mid, text: d.queue![i].text }, false)) return void setTimeout(() => { if (!over && unnoted.has(mid)) dontWait(id, d, mid); }, 2000);
  const [x] = d.queue!.splice(i, 1);
  if (!d.making) d.sent = { id: x.id, text: x.text };
  showWaiting(d); inBox(d, x.text, ++sends); keepDrafts(); renderAll();
  const l = live.get(d.host);
  if (l) goFirst(l);
}
/** One that asked is sent, at the person's word; the others wait on, each as it did. */
function sendWaiting(d: Draft, mid: string) {
  const i = d.queue?.findIndex((x) => x.id === mid) ?? -1;
  if (d.making || i < 0) return;
  void first(d, d.queue![i].text, d.queue!.splice(i, 1)[0]);
}
/** The host is back: the new chats with messages for it are made there, but where the first has waited so long that it asks. */
function goFirst(l: Live) {
  if (!l.link.client || updatesOf(l.link).holds()) return;
  for (const d of [...drafts.values()]) if (live.get(d.host) === l && !d.making && goesItself(d)) { const x = d.queue!.shift()!; void first(d, x.text, x); }
  // (one that asks can be sent now: its Send is there)
  if (up && drafts.get(state.current)?.queue?.length) renderThread();
}
/** the messages sent, in order; and those that came back to a chat's box, at its start, by that order */
let sends = 0;
const came = new Map<string, { at: number; text: string }[]>();
const joined = (l: { text: string }[]) => l.map((x) => x.text).join("\n\n");
const atStart = (have: string, start: string) => have.trim() === start.trim() || have.startsWith(`${start}\n\n`);
/** Where the i-th of them is in the box that starts with them. */
const placeOf = (have: string, l: { text: string }[], i: number) => { const over = l[0].text; return (have.startsWith(over) ? 0 : Math.max(0, have.indexOf(over.trim()) - over.indexOf(over.trim()))) + l.slice(0, i).reduce((n, x) => n + x.text.length + 2, 0); };
/** One of a box's paragraphs goes, with the blank line after it, or the one before. */
function take(id: string, have: string, at: number, text: string) {
  const end = at + text.length;
  if (have.startsWith("\n\n", end)) changeUnsent(id, at, text.length + 2);
  else if (at >= 2 && have.startsWith("\n\n", at - 2)) changeUnsent(id, at - 2, have.slice(at, end).length + 2);
  else changeUnsent(id, at, text.length);
}
/** …of a new chat: kept with the chat till its box's draft has it. */
function inBox(d: Draft, text: string, at: number) {
  const id = d.thread.id;
  back(id, text, at);
  if (drafts.get(id) !== d || storedIn(id, text)) return;
  (d.words ??= []).push(text);
  onceStored(`new ${id} ${at}`, id, text, () => keepDrafts());
}
/** Text that didn't go: back in its chat's box, before whatever was typed there since, whichever chat is shown; several
 *  in the order they were sent. */
function back(chat: string, text: string, at: number) {
  cameBack(nowId(chat), text);
  const id = nowId(chat), have = unsentIn(id), l = came.get(id) ?? [], start = joined(l);
  if (l.some((x) => x.at === at)) return;
  // (a chat gone meanwhile, its host forgotten say: no word of it is kept in this browser; they're shown)
  if (!hostAgents.thread(id)) { if (at > signedOut && !told.has(at)) { told.add(at); unsentWords(text); } return; }
  // (those before it still at the box's start, as they were; else it's words of the person's own now)
  const as = l.length && atStart(have, start);
  if (!as && have.trim() === text.trim()) { came.set(id, [{ at, text }]); return; }
  const now = [...(as ? l : []), { at, text }].sort((a, b) => a.at - b.at), i = now.findIndex((x) => x.at === at);
  came.set(id, now);
  if (i) changeUnsent(id, placeOf(have, now, i) - 2, 0, `\n\n${text}`); else changeUnsent(id, 0, 0, have ? `${text}\n\n` : text);
  if (id === state.current) renderComposer();
}
/** the last such message of each chat */
const arrived = new Map<string, string>();
/** A message said not to have gone is in the chat after all: no longer in its box to be sent again. */
function landed(id: string, text: string) {
  arrived.set(id, text);
  const have = unsentIn(id), l = came.get(id) ?? [], start = joined(l), i = l.findIndex((x) => x.text === text);
  if (have.trim() === text.trim()) { came.delete(id); changeUnsent(id, 0, have.length); return; }
  if (i >= 0 && atStart(have, start)) {
    if (l.length > 1) came.set(id, l.filter((_, j) => j !== i)); else came.delete(id);
    return take(id, have, placeOf(have, l, i), text);
  }
  // (after a reload: the messages that came back then, each at the start of a line of its own)
  const k = `\n\n${have}\n\n`.indexOf(`\n\n${text}\n\n`);
  if (k >= 0) take(id, have, k, text);
}
/** messages on their way: until the host has said it has one, it's kept if the page goes */
const held = new Set<{ id: string; text: string; mid: string; at: number; steer: boolean; turn?: string }>();
function hold(id: string, text: string, mid: string, steer = false, turn?: string) { const x = { id, text, mid, at: sends, steer, turn }; held.add(x); return () => void held.delete(x); }
/** …and in the storage from this moment, if the browser dies instead. False: there's no room for it. */
function sending(l: Live, chat: string, text: string, id: string, steer = false, turn?: string): boolean { known.add(id); notStored(id); return keepGoing({ host: l.record.id, chat, id, text, steer, turn }); }
/** Nothing has to keep its words any more. */
function settled(id: string) { ended.add(id); if ([...handed.values()].some((h) => h.rest.some((x) => x.id === id))) keepDrafts(); }
/** What became of one, written for the other pages. One that's the person's again is written so at once, and its words go
 *  from the record once they're stored in its chat's box. */
function fated(l: Live, p: { conversation: string; id: string; text: string }, how: Fate) {
  const may = () => hostRecords().some((x) => x.id === l.record.id && x.paired === l.record.paired);
  if (!may()) return void ended.add(p.id);
  const m = { host: l.record.id, chat: p.conversation, id: p.id, text: p.text };
  if (how !== "there") noted(m, how === "taken"); else unnoted.delete(p.id);
  if (how === "there" || storedIn(p.conversation, p.text) || !unsentIn(p.conversation).includes(p.text.trim())) { shareFate(m, how); return settled(p.id); }
  // (no room for it there: where it is still, it's marked in its place, in less than it took)
  if (!takenAlone(m)) for (const h of handed.values()) {
    const i = h.rest.findIndex((x) => x.id === p.id);
    if (i >= 0) { h.rest[i] = { id: p.id, text: p.text, ...(how === "taken" ? { went: 1 } : {}), taken: 1 } as Waits; keepDrafts(); }
  }
  onceStored(p.id, p.conversation, p.text, () => { if (may()) { notAlone(p.id); shareFate(m, how); } settled(p.id); });
}
/** The page goes: what's on its way is in its chat after, in doubt, for whether the host has it isn't known (a new chat's
 *  first message: in its box); with its id, as are the ones that got no answer, so one the host has is recognised then,
 *  and one sent again runs once; and the ones taken back. Each once, in the order they were sent. */
function keepSent() {
  // (signed out, or every host forgotten, in another tab: nothing of them is written again)
  if (!hostRecords().length) { try { localStorage.removeItem(HOST_SENT); } catch {} return; }
  const mine: KeptSent[] = [], at = Date.now(), now = new Map(hostRecords().map((r) => [r.id, r.paired]));
  // (nor of one host gone, or paired anew since: this tab may not have heard of a sign-out yet)
  const still = (l: Live | undefined) => !!l && now.get(l.record.id) === l.record.paired;
  for (const x of [...held].sort((a, b) => a.at - b.at)) if (drafts.has(nowId(x.id)) && still(hostOf(nowId(x.id)) ?? live.get(drafts.get(x.id)?.host ?? ""))) back(x.id, x.text, x.at);
  for (const [host, l] of live) {
    if (!still(l)) continue;
    for (const x of l.chats.unansweredAll()) mine.push({ host, chat: x.conversation, id: x.id, text: x.text, at, ...(x.at === undefined ? {} : { doubt: x.at }), ...(x.held === undefined ? {} : { held: x.held }), ...(x.steer ? { steer: true as const } : {}), ...(x.turn ? { turn: x.turn } : {}), ...(x.passed ? { passed: true as const } : {}) });
    for (const x of l.chats.takenAll()) mine.push({ host, chat: x.conversation, id: x.id, text: x.text, at, taken: true, ...(x.told ? { told: true as const } : {}) });
    // (and those that hadn't come so far as to be sent)
    for (const x of held) { const chat = nowId(x.id); if (!drafts.has(chat) && hostOf(chat) === l && !mine.some((m) => m.id === x.mid)) mine.push({ host, chat, id: x.mid, text: x.text, at, doubt: at, ...(x.steer ? { steer: true as const } : {}), ...(x.turn ? { turn: x.turn } : {}) }); }
  }
  // (settled in another tab, or taken back there: so it is, whatever this one knows of it)
  const kept = readSent(), done = new Set(kept.filter((x) => x.done).map((x) => x.id)), its = mine.filter((x) => !done.has(x.id));
  const others = kept.filter((x) => x.done || (x.taken && x.alone && !ended.has(x.id) && !its.some((m) => m.id === x.id)) || (!known.has(x.id) && !its.some((m) => m.id === x.id)));
  for (const x of its) if (x.doubt !== undefined && kept.some((k) => k.id === x.id && k.taken)) { delete x.doubt; delete x.held; x.taken = true; }
  for (const x of its) if (x.doubt === undefined && unsentIn(x.chat).includes(x.text) && !afterReload(x.chat).includes(x.text)) x.alone = true;
  // (this page may be shown again, and they be settled then)
  for (const x of its) known.add(x.id);
  writeSent([...others, ...its]);
  // (what's kept there now leaves the boxes it was in)
  flushDrafts();
}
/** the kept ones this page knows of, its own too: its hosts' chats have them, each until it's answered */
const known = new Set<string>();
/** (`waiting`: only those another tab has waiting for their host since) */
function restoreSent(waiting = false) {
  for (const x of readSent()) {
    const l = live.get(x.host);
    if (!l || x.done || typeof x.chat !== "string" || typeof x.text !== "string" || known.has(x.id) || (waiting && (x.held === undefined || x.taken))) continue;
    known.add(x.id);
    if (x.taken) l.chats.keepTaken(x.chat, x.text, x.id, x.told);
    else if (typeof x.held === "number") l.chats.wait(x.chat, x.text, x.id, { held: x.held, mark: ++sends });
    else l.chats.unanswered(x.chat, x.text, x.id, typeof x.doubt === "number" ? x.doubt : undefined, x.steer, x.passed, typeof x.turn === "string" ? x.turn : undefined, ++sends);
    if (x.alone) { const have = unsentIn(x.chat); if (!have.includes(x.text)) addUnsent(x.chat, x.text); if (x.taken) onceStored(x.id, x.chat, x.text, () => { notAlone(x.id); settled(x.id); }); }
  }
}
/** What became of any in another tab: so it is here. */
function hearSent() { for (const l of live.values()) l.chats.hear(); }

/** A new chat's first message: the chat made on its host, with its agent, model and thinking level, then the message. Those
 *  that wait there (`queue`) are left as they are, and wait in the chat once it's made. */
async function first(d: Draft, text: string, /** it was one of those */ waited?: Waits) {
  const l = live.get(d.host)!, t = d.thread, was = t.id, mid = waited?.id ?? idIn(d, text);
  d.making = true;
  d.sent = { id: mid, text };
  d.going = { id: mid, text, at: waited?.at ?? Date.now() };
  showWaiting(d);
  const at = ++sends, free = hold(was, text, mid), context = besideOf(l, t);
  came.delete(was);
  keepDrafts();
  if (!waited && !keptNew(d.going)) { const x = d.going; staysTill(was, text, () => keptNew(x) || keptGoing(x)); }
  if (waited && state.current === was) renderAll();
  // (this chat is no more: all its words are shown)
  const lost = () => { back(was, text, at); for (const x of d.queue?.splice(0) ?? []) back(was, x.text, ++sends); };
  const stay = () => { d.making = false; delete d.going; };
  const undo = (why: string | null) => {
    stay(); inBox(d, text, at);
    // (one that waited came back: those that were to go after it by themselves don't go without it)
    if (waited) while (goesItself(d)) inBox(d, d.queue!.shift()!.text, ++sends);
    showWaiting(d);
    if (state.current === was) renderAll();
    keepDrafts();
    if (why && updatesOf(l.link).holds()) void once(l, was, text, "sent"); else if (why) toast(`Not sent: ${why}`, 6000);
    goFirst(l);
  };
  try {
    const no = await l.chats.unsettled(was);
    if (no !== null) return drafts.get(was) === d ? undo(no) : lost();
    if (!(await ensure(l, !!waited))) {
      if (drafts.get(was) !== d) lost(); else if (!waited) undo(null);
      // (it waits on, where it was among them)
      else { stay(); d.queue = [...(d.queue ?? []), waited].sort((a, b) => a.at - b.at); showWaiting(d); keepDrafts(); redraw(); if (state.current === was) renderThread(); }
      return;
    }
    // (one with a mode kept: made on the agent it's kept for, in that mode, and then given its own, so the host does as for
    //  any chat that changes its agent, though what it offers wasn't known here when that was chosen)
    // (a title only if the person gave one: else its host names it by the message, once it has taken it)
    const made = await l.chats.create(d.choice.kept?.agent ?? d.choice.agent, d.named ? t.title : "", d.key);
    // (its host forgotten meanwhile: the chat went with it)
    if (drafts.get(was) !== d) return lost();
    if ("failed" in made) return undo(made.failed);
    // (one made before may have taken an earlier choice, its answer lost: then all of it is said, defaults too)
    const { agent, model, effort, temperature, maxSteps, mode, folder, kept } = d.choice, again = d.made !== undefined;
    d.made = made.id;
    if (kept) {
      const e = await l.chats.set(made.id, { agent: kept.agent, mode: kept.mode, folder: folder ?? "" });
      if (drafts.get(was) !== d) return lost();
      if (e) return undo(e);
    }
    const change = { ...(again || (kept ?? made).agent !== agent ? { agent } : {}), ...(again || model ? { model: model ?? "" } : {}), ...(again || effort ? { effort: effort ?? "" } : {}), ...(temperature !== undefined ? { temperature } : {}), ...(maxSteps !== undefined ? { maxSteps } : {}), ...(mode || (again && !kept && l.chats.modes[agent]) ? { mode: mode ?? "" } : {}), ...(folder || (again && l.chats.folder !== undefined) ? { folder: folder ?? "" } : {}), ...(d.named && made.title !== t.title ? { title: t.title } : {}) };
    if (Object.keys(change).length) {
      const e = await l.chats.set(made.id, change);
      if (drafts.get(was) !== d) return lost();
      // (never run with another model or level than the one chosen: the message is back in its box, and sent again it's
      //  this chat, made already, that is asked for them again)
      if (e) return undo(e);
    }
    // (in its project before its agent reads a word, so it has that project's notes from the start)
    if (d.tags?.length || d.handle) {
      const e = await putAt(l, made.id, { handle: d.handle ?? "", tags: d.tags ?? [] });
      if (drafts.get(was) !== d) return lost();
      if (e) return undo(e);
    }
    looked.add(made.id);
    await l.chats.open(made.id);
    if (drafts.get(was) !== d) return lost();
    const rest: Waits[] = sending(l, made.id, text, mid) ? [] : [{ ...d.going!, went: 1 }];
    const sent = l.chats.send(made.id, text, { id: mid, mark: at, context });
    // (those written after it wait in the chat now, as in any other: each goes after the one before it)
    const later = d.queue?.splice(0) ?? [];
    for (const x of later) { l.chats.wait(made.id, x.text, x.id, { held: x.at, mark: ++sends }); known.add(x.id); if (!keepHeld({ host: l.record.id, chat: made.id, id: x.id, text: x.text, held: x.at })) rest.push(x); }
    if (rest.length) { handed.set(was, { host: d.host, chat: made.id, rest, typed: d.typed }); handOn(); }
    // (what was typed for the next message while it was made is the chat's)
    moveDraft(was, made.id);
    became.set(was, made.id);
    chatMade(was, made.id);
    movePane(was, made.id);
    drafts.delete(was);
    // (called by the message meanwhile, till its host says)
    const name = (title: string) => { const c = summaryOf(made.id); if (c) c.title = title; };
    if (!d.named) name(t.title);
    { const p = readJson<Pinned>(PINS, {}); if (p[was]) { delete p[was]; p[made.id] = "new"; writeJson(PINS, p); } }
    // (the files open beside it stay open beside it)
    const now = l.chats.thread(made.id)!;
    now.artifacts.unshift(...t.artifacts.filter((a) => !now.artifacts.some((x) => x.id === a.id)));
    if (t.closed) now.closed = [...new Set([...(now.closed ?? []), ...t.closed])];
    arts.set(made.id, new Set(now.artifacts.map(seenAs)));
    keepDrafts();
    if (state.current === was) {
      // (the composer is drawn anew for the chat's own id: the caret stays in it)
      const typing = !!document.activeElement?.closest("#editor");
      state.current = made.id; save(); renderAll(); scrollToEnd(true);
      if (typing) editor.focus();
    }
    const r = await sent;
    if (later.length) void l.chats.catchUp(made.id);
    // (not taken: it names nothing. Taken, and still without a title: a host from before they gave one)
    if (!d.named && t.title && !("unsure" in r)) {
      const taken = !!l.chats.firstOf(made.id), had = summaryOf(made.id)?.title;
      if (!taken && had === t.title) { name(""); redraw(); }
      else if (taken && had === "") { name(t.title); void l.chats.set(made.id, { title: t.title }); }
    }
    if ("failed" in r) { back(made.id, text, at); onceStored(mid, made.id, text, () => { notGoing(mid); notHanded((_c, m) => m === mid); if (handed.size) keepDrafts(); }); if (updatesOf(l.link).holds()) void once(l, made.id, text, "sent"); else toast(`Not sent: ${r.failed}`, 6000); }
  } finally { free(); }
}

/** An agent's name and what it's in, said to its host. */
async function putAt(l: Live, conversation: string, a: { handle: string; tags: string[] }): Promise<string | null> {
  const s = l.chats.chats.find((c) => c.id === conversation), r = await l.call("messages.set", { conversation, tags: a.tags, ...(a.handle !== (s?.handle ?? "") ? { handle: a.handle } : {}) });
  if (!r.result) return why(r);
  // (left empty, its host gives it one from its title)
  const its = (r.result as { agent?: { handle?: unknown } }).agent?.handle, name = typeof its === "string" ? its : a.handle;
  if (s) { if (name) s.handle = name; else delete s.handle; s.tags = a.tags; }
  void l.chats.refresh();
  return null;
}
function remote(id: string): RemoteChat | null {
  const d = drafts.get(id);
  if (!d && !hostOf(id)) return null;
  return {
    running() {
      if (d && drafts.has(id)) return false;
      const l = hostOf(id);
      // (not connected: nothing here can stop it or go on in it)
      if (l && away(l)) return false;
      // (the host says whether a turn runs; till it's been asked, the chat's last turn)
      return l?.link.client && l.listed ? !!summaryOf(id)?.running : !!(l?.chats.thread(id) && runningTurn(l.chats.thread(id)!));
    },
    submit: (text, mode) => submit(id, text, mode),
    interrupt() { const l = hostOf(id), turn = l?.chats.turnIn(id); if (l) void ensure(l).then(async (ok) => { const e = ok ? await l.chats.interrupt(id, turn) : null; if (e) toast(e, 4000); else if (ok) for (const f of hooks.stopped) f(id); }); },
  };
}

const claudeModels = (l: Live) => (l.chats.claudeModels.length ? l.chats.claudeModels.map((x) => ({ slug: x.id, name: x.label })) : l.models?.claude.models ?? []);
const modelsOf = (l: Live, a: AgentKind) => (a === "claude" ? claudeModels(l) : a === "codex" ? l.models?.codex.models ?? [] : (l.open?.models ?? []).map((m) => ({ slug: m.id, name: m.label })));
const defaultModel = (l: Live, a: AgentKind) => (a === "claude" ? claudeModels(l)[0]?.slug : a === "codex" ? codexDefault(l.models)?.model : undefined) ?? "";
/** What a chat with these choices runs on there (`id`: its latest turn says it too). */
const runsThere = (l: Live, c: Choice, id?: string) => {
  const t = id ? l.chats.thread(id)?.entries.findLast((e) => e.kind === "turn" && !!e.info?.model) : undefined;
  return runsOn(l.models, modelsOf(l, c.agent), c, t?.kind === "turn" ? t.info : undefined);
};
const effortsOf = (l: Live, a: AgentKind, model: string) => {
  const m = l.models?.codex.models ?? [];
  return a === "claude" ? l.models?.claude.efforts ?? [] : a === "codex" ? m.find((x) => x.slug === (model || defaultModel(l, a)))?.efforts ?? [] : [];
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
function dialog(cls: string, title: string) {
  // (closed, not just taken out: what it listens to is let go of)
  { const was = document.querySelector<HTMLDialogElement>(`dialog.${cls}`); was?.close(); was?.remove(); }
  const d = el("dialog", { className: `arts-dlg ${cls}` }, el("h3", { textContent: title }));
  // (opened from the chat list, which may have been drawn anew since: the keyboard back where it was in it)
  const back = listPlace();
  d.addEventListener("close", () => { d.remove(); back(); });
  // (a click outside it closes it)
  d.addEventListener("click", (e) => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); } });
  document.body.append(d);
  return d;
}

/** the ends after which its agent can simply be asked to go on; the filter isn't one (what would it go on with?), nor is
 *  what waits for a sign-in, which goes on once that's there */
const GOES_ON = new Set<EndKind>(["limit", "credit", "overloaded", "network", "program", "host", "unknown"]), GO_ON = "Go on. Your last turn was cut short.";
const clearing = new Set<string>();
/** A chat's agent there starts afresh, after a question: what's above stays, for the person. */
async function clear(chat: string) {
  const id = nowId(chat), l = hostOf(id), s = summaryOf(id);
  if (!l || drafts.has(id) || !s || !clearable(id)) { toast("Nothing to clear: this chat has no messages yet.", 5000); return; }
  if (clearing.has(id)) return;
  clearing.add(id);
  try {
    if (!(await ensure(l))) return;
    const r = await callerOf(l.link).call("sensor.list", {}), items = ("result" in r ? (r.result as { items?: unknown } | undefined)?.items : undefined) as { id?: unknown; conversation?: unknown; state?: unknown }[] | undefined;
    const its = Array.isArray(items) ? items.filter((x) => x?.conversation === id && x.state !== "ended" && typeof x.id === "string") : null;
    const got = await clearDialog({ about: aboutChat(id), agent: AGENT_NAMES[s.agent] ?? "Its agent", host: l.record.name, sensors: its && its.length, running: !!remote(id)?.running() });
    if (!got || !(await ensure(l))) return;
    const no = await l.chats.clear(id, got.stop);
    if (no !== null) { toast(`Not cleared: ${no}`, 6000); return; }
    let left = 0;
    if (got.sensors) for (const x of its ?? []) { const e = await callerOf(l.link).call("sensor.end", { id: x.id }); if (!("result" in e)) left++; }
    if (left) toast(`Cleared, but ${left} of its sensors and watches couldn't be deleted. They're in Activity.`, 6000);
  } finally { clearing.delete(id); }
}
const clearable = (id: string) => !drafts.has(id) && !!summaryOf(id)?.last;

/** The mode a chat goes in: its own, or, one kept from an agent before (what the host offers wasn't known then, say), the
 *  one that asks, which the host gives it too (first()). */
const modeIn = (l: Live | undefined, c: { agent: AgentKind; mode?: string; kept?: Choice["kept"] } | undefined) => c?.mode ?? (c?.kept && l?.chats.modes[c.agent]?.careful);

/** A chat's agent, model and thinking level: before its first message, or at its next turn; and what its open model may do
 *  there. Nothing is changed before Save. `at`: opened at that row; `no`: what went wrong just before, said in it; `may`: ticked before it. */
function settings(chat: string, at?: "steps", begun?: Choice, no = "", may: May = {}) {
  const id = nowId(chat);
  const dr = drafts.get(id), l = dr ? live.get(dr.host) : hostOf(id);
  if (!l) return;
  const s = summaryOf(id), now: Choice = dr ? dr.choice : { agent: s?.agent ?? "claude", model: s?.model, effort: s?.effort, temperature: s?.temperature, maxSteps: s?.maxSteps, mode: s?.mode, ...(typeof s?.goBack === "boolean" ? { goBack: s.goBack } : {}) };
  const c = { ...(begun ?? now) }, d = dialog("host-chat-dlg", "Agent and model"), body = el("div", { className: "hcs" });
  headFor(d.querySelector("h3")!, "Agent and model", aboutChat(id));
  // (what it may do is its agent's: a chat kept from the default stays so, whatever agent it's given)
  const modeFor = (a: AgentKind) => {
    if (a === now.agent) { c.mode = now.mode; c.kept = now.kept; return; }
    const last = now.mode ? { agent: now.agent, mode: now.mode } : now.kept;
    c.mode = last && (last.agent === a ? last.mode : l.chats.modes[a]?.careful);
    c.kept = c.mode ? undefined : last;
  };
  const pick = (label: string, opts: { v: string; t: string }[], v: string, f: (v: string) => void, same = false) => {
    const sel = el("select", {}, ...opts.map((o) => el("option", { value: o.v, textContent: o.t, selected: o.v === v })));
    sel.dataset.k = label;
    // (another one chosen: what was said of the last choice is past, and what's left on an open model's key is asked again)
    //  (`same`: it's the same model's, so neither)
    sel.onchange = () => { f(sel.value); no = ""; if (!same) may = {}; draw(); if (!same && c.agent === "open") void look(); };
    return el("label", { className: "hcs-row" }, el("span", { textContent: label }), sel);
  };
  const draw = (pressed?: string) => {
    // (what's set stays, and is shown, though what the host offers isn't known yet or no longer has it: only the person's
    //  own choice of another agent or model lets it go)
    const its = modelRows(l, c), eff = levelRows(l, c), open = c.agent === "open", cap = open ? l.open?.maxSteps : undefined, agents: AgentKind[] = ["claude", "codex", ...(l.open || open ? ["open" as const] : [])];
    const on = pressed ?? (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".hcs [data-k]")?.dataset.k;
    body.replaceChildren(
      pick("Agent", agents.map((a) => ({ v: a, t: AGENT_NAMES[a] })), c.agent, (v) => { c.agent = v as AgentKind; modeFor(c.agent); c.model = v === "open" ? l.open?.models[0]?.id : undefined; c.effort = undefined; }),
      ...(its.rows.length && (!open || !l.open || l.open.models.length) ? [pick("Model", [...its.rows, ...(open && l.open && l.link.client ? [{ v: ADD, t: "Add another model…" }] : [])], its.now, (v) => { if (v === ADD) void add(); else Object.assign(c, withModel(l, c, v)); })] : []),
      ...(open && l.open ? modelLine({ call: l.call, host: l.record.name, on: !!l.link.client, open: l.open, id: c.model, done, add: () => void add() }) : []),
      ...(eff.rows.length ? [pick("Thinking", eff.rows, eff.now, (v) => { c.effort = v || undefined; })] : []),
      // (a host from before a chat had these: nothing of them is shown)
      ...(cap !== undefined ? [
        pick("Temperature", temperatureRows(c.temperature ?? 0), String(c.temperature ?? 0), (v) => { c.temperature = Number(v); }, true), el("p", { className: "muted small hcs-note", textContent: TEMPERATURE_NOTE }),
        pick("Max steps", stepRows(c.maxSteps ?? cap), String(c.maxSteps ?? cap), (v) => { c.maxSteps = Number(v); }, true), el("p", { className: "muted small hcs-note", textContent: STEPS_NOTE }),
      ] : []),
      // (a host from before that says nothing of it. An open model's window is as high as many a screen already, and its
      //  provider seldom refuses: it goes back too, and has no row for it here)
      ...(c.goBack !== undefined && !open ? [
        pick("After 2 refusals", [{ v: "1", t: "Go back to before them" }, { v: "", t: "Leave it as it is" }], c.goBack ? "1" : "", (v) => { c.goBack = !!v; }, true), el("p", { className: "muted small hcs-note", textContent: "Once its provider's filter has refused two turns in a row, it mostly refuses what comes after them too." }),
      ] : []),
      ...(open && l.open ? modelPart({ host: l.record.name, on: !!l.link.client, open: l.open, id: c.model, may, tick: (k, on, at) => { may = { ...may, [k]: on }; no = ""; draw(at); } }) : []),
      // (said here, not in the page behind: this covers it, on a phone all of it)
      ...(no ? [el("p", { className: "small hcs-warn hcs-no", textContent: no })] : []),
      el("p", { className: "muted small", textContent: !l.link.client ? `${l.record.name} is offline: what it offers shows when it is.` : dr ? "" : "A change takes effect at its next turn." }),
    );
    const steps = at && body.querySelector<HTMLElement>('[data-k="Max steps"]');
    if (steps && d.open) { at = undefined; steps.focus(); steps.scrollIntoView({ block: "center" }); }
    else if (on) (body.querySelector<HTMLElement>(`[data-k="${on}"]`) ?? body.querySelector("select"))?.focus();
    const says = body.querySelector<HTMLElement>(".hcs-no");
    if (says) { says.setAttribute("role", "alert"); says.scrollIntoView({ block: "nearest" }); }
  };
  const say = (text: string) => { no = text; if (d.isConnected) draw(); };
  /** Its open models as they are there now, then with what's left on the key of the one shown. */
  const look = async () => {
    for (const fresh of [false, true]) {
      const was = l.open, one = l.open?.models.find((m) => m.id === c.model);
      if (fresh && (c.agent !== "open" || one?.provider !== "openrouter")) return;
      await openOn(l, fresh ? c.model : undefined);
      if (d.isConnected && l.open !== was) draw();
    }
  };
  /** A change of one of them came back: as the host said it is, at once, then all of them read again. */
  const done = (r: Done) => {
    no = r.no ?? "";
    if (l.open && r.model) { const m = r.model; l.open = { ...l.open, models: l.open.models.map((x) => (x.id === m.id ? m : x)) }; }
    if (l.open && r.gone) {
      l.open = { ...l.open, models: l.open.models.filter((x) => x.id !== r.gone) };
      // (removed here by the person: the chat's own is shown again, or none, never one they didn't choose)
      if (c.model === r.gone) may = {}, c.model = now.agent === "open" && now.model !== r.gone ? now.model : undefined;
    }
    redraw();
    if (d.isConnected) draw(r.at);
    void look();
  };
  // (the picker is a dialog of its own: these settings come back after it, with the one added chosen)
  const add = async () => {
    d.close();
    const got = await addModel(l.call, l.record.name, l.forgotten.signal);
    if (l.forgotten.signal.aborted) return;
    const added = got && "id" in got ? got.id : undefined;
    if (added) await openOn(l);
    settings(id, undefined, added ? { ...c, model: added } : c, got && "no" in got ? got.no : "", added ? {} : may);
  };
  draw();
  const on = !!l.link.client;
  if (!on || !l.models?.codex.models.length) void ensure(l).then(async (up) => { if (up) { askModels(l); if (!on) void look(); } if (d.isConnected) draw(); await l.asking; if (d.isConnected) draw(); });
  void look();
  const ok = el("button", { type: "button", className: "primary", textContent: "Save" });
  ok.onclick = async () => {
    if (c.agent === "open" && !c.model) { say("Choose an open model first, or add one."); return; }
    // (what its model may do, first: refused, nothing at all is changed)
    if (c.agent === "open" && Object.keys(may).length) {
      ok.disabled = true;
      // (as it was at Save: nothing in it is another choice until the answer is there)
      body.inert = true;
      const r = await saveMay({ call: l.call, host: l.record.name, open: l.open, id: c.model!, may });
      ok.disabled = body.inert = false;
      if (!r.no) may = {};
      if (r.model || r.no) done(r);
      if (!d.isConnected && r.model) toast(`${l.record.name} had saved what ${r.model.name} may do before you closed this.`, 5000);
      if (r.no || !d.isConnected) return;
    }
    if (dr && drafts.has(id)) { dr.choice = c; keepDrafts(); keepChoice(dr.host, c); d.close(); redraw(); return; }
    const change = { ...(c.agent !== now.agent ? { agent: c.agent } : {}), ...(c.agent !== now.agent || (c.model ?? "") !== (now.model ?? "") ? { model: c.model ?? "" } : {}), ...(c.agent !== now.agent || (c.effort ?? "") !== (now.effort ?? "") ? { effort: c.effort ?? "" } : {}), ...(c.temperature !== now.temperature ? { temperature: c.temperature } : {}), ...(c.maxSteps !== now.maxSteps ? { maxSteps: c.maxSteps } : {}), ...(c.goBack !== now.goBack ? { goBack: c.goBack } : {}) };
    if (Object.keys(change).length) { ok.disabled = body.inert = true; const e = await l.chats.choose(nowId(id), async () => ((await ensure(l)) ? l.chats.set(nowId(id), change) : "")); if (e !== null) { ok.disabled = body.inert = false; if (e) say(e); return; } }
    d.close(); redraw();
  };
  d.append(body, el("div", { className: "row" }, el("button", { type: "button", textContent: `About ${l.record.name}`, onclick: () => { d.close(); panel(l.record.id); } }), el("button", { type: "button", textContent: "Cancel", onclick: () => d.close() }), ok));
  d.showModal();
  if (at) draw(); else body.querySelector("select")?.focus();
}

// ---- the line under the composer, as an open model in the page has it: what the chat runs on, and the menu to change it
/** The models a chat with these choices may have, and the row that's chosen. (Claude's default is one of its rows, by its
 *  version: the first. An open model has none: it's the one that's chosen) */
/** the last of the Model list of a host's open models: no model, the picker */
const ADD = "+";
function modelRows(l: Live, c: Choice): { rows: Row[]; now: string } {
  const models = modelsOf(l, c.agent), all = (c.model && !models.some((m) => m.slug === c.model) ? [...models, { slug: c.model, name: c.model }] : models).map((m) => ({ v: m.slug, t: m.name }));
  const open = c.agent === "open", normal = defaultModel(l, c.agent), one = c.agent === "codex" ? codexDefault(l.models) : undefined;
  return { rows: !all.length || (c.agent === "claude" && models.length) || (open && c.model) ? all : rows(all, one && { v: one.model, t: one.name }, open ? "Choose one" : "Default"), now: c.agent !== "codex" ? c.model ?? normal : rowOf(c.model, normal) };
}
function levelRows(l: Live, c: Choice): { rows: Row[]; now: string } {
  const known = effortsOf(l, c.agent, c.model ?? ""), all = c.effort && !known.includes(c.effort) ? [...known, c.effort] : known, level = defaultLevel(l.models, c.agent, c.model);
  return { rows: all.length ? rows(all.map((e) => ({ v: e, t: e })), level ? { v: level, t: level } : undefined, "Default") : [], now: rowOf(c.effort, level) };
}
/** Another model, with the thinking level as it was if the new one has it. */
const withModel = (l: Live, c: Choice, model: string) => ({ model: model || undefined, effort: c.effort && l.models && !effortsOf(l, c.agent, model).includes(c.effort) ? undefined : c.effort });
/** A model or a thinking level chosen in that menu, at once: kept with a chat that isn't made there yet, else its host's. */
async function chooseNow(chat: string, what: (l: Live, c: Choice) => Partial<Choice>) {
  const id = nowId(chat), dr = drafts.get(id), l = dr ? live.get(dr.host) : hostOf(id);
  if (!l) return;
  if (dr) { dr.choice = { ...dr.choice, ...what(l, dr.choice) }; keepDrafts(); keepChoice(dr.host, dr.choice); redraw(); return; }
  const s = summaryOf(id);
  if (!s) return;
  const change = Object.fromEntries(Object.entries(what(l, { agent: s.agent, model: s.model, effort: s.effort })).map(([k, v]) => [k, v ?? ""]));
  const no = await l.chats.choose(id, async () => ((await ensure(l)) ? l.chats.set(nowId(id), change) : ""));
  if (no) toast(`Not changed: ${no}`, 6000);
  redraw();
}
function lineMenuOf(chat: string) {
  const id = nowId(chat), dr = drafts.get(id), l = dr ? live.get(dr.host) : hostOf(id), s = summaryOf(id);
  if (!l) return;
  const c: Choice = dr ? dr.choice : { agent: s?.agent ?? "claude", model: s?.model, effort: s?.effort }, open = c.agent === "open", models = modelRows(l, c), levels = levelRows(l, c);
  const add = async () => {
    if (!(await ensure(l))) return;
    const got = await addModel(l.call, l.record.name, l.forgotten.signal);
    if (!got || l.forgotten.signal.aborted) return;
    if ("no" in got) { toast(got.no, 8000); return; }
    await openOn(l);
    await chooseNow(id, () => ({ model: got.id }));
  };
  lineMenu(() => { const box = $("#agent-opts"); return lineOf(box, state.current); }, [
    { title: "Model", rows: models.rows.filter((r) => !open || r.v).map((r) => ({ t: r.t, on: r.v === models.now, run: () => void chooseNow(id, (l, c) => withModel(l, c, r.v)) })) },
    { rows: open ? [{ t: "Add another model…", run: () => void add() }] : [] },
    { title: "Thinking", rows: levels.rows.map((r) => ({ t: r.t, on: r.v === levels.now, run: () => void chooseNow(id, () => ({ effort: r.v || undefined })) })) },
    { rows: [{ t: open ? "Model settings…" : "Agent and model…", run: () => settings(id) }] },
  ], dr ? "" : "A change takes effect at its next turn.");
}
function drawLineOf(chat: string) {
  const id = nowId(chat), dr = drafts.get(id), l = dr ? live.get(dr.host) : hostOf(id), s = summaryOf(id);
  if (!l || (!dr && !s)) return;
  const c: Choice = dr ? dr.choice : { ...s! }, on = runsThere(l, c, id), open = c.agent === "open", cap = open ? l.open?.maxSteps : undefined;
  const name = open && !l.open?.models.some((m) => m.id === c.model) ? (l.open ? "Choose a model" : "Open model") : on.model || "Default model";
  drawLine($("#agent-opts"), { chat, label: name, bits: cap !== undefined ? [`temp ${c.temperature ?? 0}`, stepWords(c.maxSteps ?? cap)] : [on.effort], warns: [] }, () => lineMenuOf(chat));
}
if (uiNext()) hooks.headerRender.push((t) => drawLineOf(t.id));

/** It was tried and isn't connected; not while an update restarts it, which waits for what runs. */
const away = (l: Live) => !l.link.client && l.link.down !== undefined && !l.link.away;
const stateOf = (l: Live): "on" | "wait" | "off" => (needsUpdate(l.link) ? "off" : l.link.client ? (l.link.quiet ? "wait" : "on") : l.link.away || l.link.opening || l.link.unsure !== undefined ? "wait" : "off");
const words = (l: Live) => (needsUpdate(l.link) ? "needs an update" : l.link.client ? (l.link.quiet ? "not answering…" : "connected") : l.link.away ? `${l.link.away}…` : l.link.opening || l.link.unsure !== undefined ? "connecting…" : "offline");
/** What to say where it lists no chat: that there is none only once it has said so. */
const noneOf = (l: Live) => l.link.no?.short ?? (l.link.client && l.listed ? undefined : l.link.away ? `${l.link.away[0].toUpperCase()}${l.link.away.slice(1)}…` : l.link.client || l.link.down === undefined ? "Connecting…" : "Offline: its chats show when it's back");

/** A host's own window (host-page.ts), at `view`. */
function panel(id: string, view?: HostAt) {
  const l = live.get(id);
  if (!l) return;
  openHostPage(dialog("host-page-dlg", l.record.name), { link: l.link, chats: () => l.chats.chats, words: () => words(l), state: () => stateOf(l), create: () => void create(id), terminal: () => openHostShell(l.record), forget: (d) => void forget(l, d) }, view);
}
async function forget(l: Live, d: HTMLDialogElement) {
  if (!confirm(forgetAsks(l.record))) return;
  d.close();
  await forgetIt(l.record);
  sync();
  settle();
}

/** how long after a turn a file's change is still its (told by the host a moment later) */
const WROTE_MS = 30_000;
/** the agents' changes a file's version was named after already: each names one */
const wroteTold = new Set<string>();
/** a host's key (public), as a change's author names it */
const keyHex = (key: string) => [...atob(key.replace(/-/g, "+").replace(/_/g, "/"))].map((x) => x.charCodeAt(0).toString(16).padStart(2, "0")).join("").slice(0, 32);
const hostAgents: import("./state").HostAgents = {
  follow(path, f) {
    for (const l of live.values()) for (const id of l.chats.opened()) { const t = l.chats.thread(id); if (t && f(t)) keep(l, id); }
    let begun = false;
    for (const d of drafts.values()) if (f(d.thread)) begun = true;
    if (begun) keepDrafts();
    // (an open chat's copy too, at once: the page may be loaded again before it's kept, and it isn't while its host is away)
    return cache.change(path, (t) => f(t, true));
  },
  thread(id) {
    if (opening?.id === id) return opening;
    const d = drafts.get(id);
    if (d) return d.thread;
    const l = hostOf(id), s = l?.chats.chats.find((c) => c.id === id);
    if (!l) return null;
    let t = l.chats.thread(id);
    if (!s && l.listed) return null;
    const far = past.blank(id);
    if (far) { if (s) far.title = titleOf(s); return far; }
    // (first asked for: an empty thread of its own at once, filled from what's kept here and by the host)
    if (!t) t = l.chats.seed(id, { thread: newThread(id, "New chat"), last: 0, turnSeq: 0 });
    // (as the list has it, also once its first message has been read here)
    if (s) t.title = titleOf(s);
    if (!looked.has(id)) void load(l, id);
    return t;
  },
  has: (id) => drafts.has(id) || !!hostOf(id),
  here: (id) => drafts.get(id)?.thread ?? hostOf(id)?.chats.thread(id) ?? null,
  kept: async (id) => { const l = hostOf(id); return l ? (await cache.get(l.record.id, id))?.thread ?? null : null; },
  whole: (id) => drafts.has(id) || wholeHere(id),
  part: (id) => hostOf(id)?.chats.part(id) ?? null,
  earlier: (id, all) => partOf(id, all),
  fill: (id, seq) => past.fill(id, seq),
  async read(id) {
    const l = hostOf(id);
    if (!l) return drafts.has(id) ? null : "its chat isn't here any more.";
    hostAgents.thread(id);
    await loads.get(id);
    if (!(await openLink(l.record, l.link))) return `${l.record.name} is offline.`;
    await l.chats.whole(id, putIn(l, id));
    return l.chats.problem(id) ?? null;
  },
  async all(id, turn) {
    const l = hostOf(id);
    if (!l) return drafts.get(id)?.thread ?? null;
    // (what's here begins in the middle of its first turn, or before that turn altogether)
    const lacks = () => { if (!l.chats.part(id)) return false; const its = l.chats.thread(id)!.entries.filter((e) => e.kind === "turn").map((e) => e.turn_id); return !turn || its.indexOf(turn) < 1; };
    if (lacks() && (await openLink(l.record, l.link))) {
      if (!turn) await l.chats.whole(id, putIn(l, id));
      else for (let n = 300_000; lacks() && !(await l.chats.earlier(id, putIn(l, id), n)); ) n = Math.min(2 * n, 4 << 20);
    }
    return lacks() || hostOf(id) !== l ? null : l.chats.thread(id) ?? null;
  },
  async placeOf(id, entry, part) {
    const l = hostOf(id);
    if (!l || (!l.link.client && !(await openLink(l.record, l.link)))) return null;
    const r = await callerOf(l.link).call("chat.place", { conversation: id, entry, ...(part ? { part } : {}) }), a = "result" in r ? (r.result as { seq?: unknown; gone?: unknown } | undefined) : undefined, n = a?.seq;
    if (a?.gone === true) return "gone";
    return Number.isSafeInteger(n) && (n as number) > 0 ? (n as number) : null;
  },
  opening: (id) => opening?.id === id,
  nowId,
  remote: (t) => remote(t.id),
  doubt(id, mid) {
    const l = hostOf(id);
    if (!l) return undefined;
    return { host: l.record.name, full: unnoted.has(mid), back: () => void takeBack(l, id, mid), ...(l.link.client && !l.catching ? { again: () => void sendAgain(l, id, mid) } : {}) };
  },
  waits(id, mid) {
    const d = drafts.get(id), l = d ? live.get(d.host) : hostOf(id);
    if (!l) return undefined;
    if (d) {
      // (one that asks holds back those after it: they ask too)
      const all = d.queue ?? [], i = all.findIndex((x) => x.id === mid);
      if (i < 0) return undefined;
      const asks = all.slice(0, i + 1).some(asksNow);
      return { host: l.record.name, asks, full: unnoted.has(mid), dont: () => dontWait(id, d, mid), ...(asks && l.link.client && !d.making ? { send: () => sendWaiting(d, mid) } : {}) };
    }
    const how = l.chats.waitsAs(id, mid);
    return how && { host: l.record.name, asks: how === "asks", full: unnoted.has(mid), dont: () => void takeBack(l, id, mid), ...(how === "asks" && l.link.client ? { send: () => void sendAgain(l, id, mid) } : {}) };
  },
  waiting(id, e) {
    const l = e.receipt_reason === "update" ? hostOf(id) : undefined;
    return l && { back: () => void l.chats.takeWaiting(id, e.id).then((r) => { if (r && r.was !== "back") toast(toldWords(l.record.name, r.was), 6000); }), off: !!l.link.client && !updatesOf(l.link).going && !!remote(id)?.running() };
  },
  label(id) {
    const d = drafts.get(id), l = d ? live.get(d.host) : hostOf(id);
    if (!l) return null;
    const s = summaryOf(id), c: Choice = d ? d.choice : { agent: s?.agent ?? "claude", model: s?.model, effort: s?.effort }, at = stateOf(l), on = runsThere(l, c, id);
    return { agent: AGENT_NAMES[c.agent] ?? "The host's agent", model: on.model, effort: on.effort, host: l.record.name, state: at === "off" ? "" : at, words: words(l) };
  },
  keptUnread: (id) => opening?.id === id || (!!hostOf(id) && !read.has(id)),
  lost(id) {
    const l = drafts.has(id) ? undefined : hostOf(id);
    if (!l || !away(l)) return null;
    return l.link.stopped ? `${l.record.name} stopped while this ran.` : `${l.record.name} is offline. The rest shows here when it's back.`;
  },
  about(id) { const l = hostOf(id), c = summaryOf(id); return l && c ? { host: l.record.id, title: titleOf(c), agent: AGENT_NAMES[c.agent] ?? "its agent" } : null; },
  wrote(host, path) {
    const l = live.get(host), home = l?.chats.home.replace(/\/+$/, "");
    if (!l || !home) return null;
    const news: string[] = [];
    const by = l.chats.opened().filter((id) => {
      const t = l.chats.thread(id)?.entries.findLast((e) => e.kind === "turn"), s = l.chats.chats.find((c) => c.id === id);
      if (!t || (t.finished !== undefined && Date.now() - t.finished > WROTE_MS)) return false;
      // (a path as the agent gave it: whole, or from the folder it works in; by the host's own tools, an address)
      const work = s?.folder || (typeof l.chats.work === "string" ? home + l.chats.work.replace(/\/+$/, "") : home);
      return Object.values(t.tools).filter((c) => {
        const k = `${id} ${t.turn_id} ${c.call}`;
        if (!/^(Wrote|Edited)$/.test(c.tool) || c.status === "error" || wroteTold.has(k)) return false;
        const on = (c.summary ?? "").replace(/ → [^]*$/, "");
        const its = on.startsWith("/") ? on === home + path : on.includes(":/") ? on.endsWith(":" + path) : `${work}/${on.replace(/^\.\//, "")}` === home + path;
        if (its) news.push(k);
        return its;
      }).length > 0;
    });
    for (const k of news) wroteTold.add(k);
    const c = by.length === 1 ? l.chats.chats.find((x) => x.id === by[0]) : undefined;
    return c ? authorOf({ kind: "agent", actor: `agent:${c.agent}`, label: AGENT_NAMES[c.agent] ?? "An agent", place: { host: l.record.name.slice(0, 64), fingerprint: keyHex(l.record.key) }, person: personName() || null }) : null;
  },
  ids: () => [...drafts.keys(), ...[...live.values()].flatMap((l) => l.chats.chats).sort((a, b) => b.updated - a.updated).map((c) => c.id)],
  running: () => [...live.values()].flatMap((l) => (l.link.client ? l.chats.chats.filter((c) => c.running).map((c) => ({ id: c.id, title: titleOf(c), agent: AGENT_NAMES[c.agent] ?? "The agent", host: l.record.name, ...(c.turn ? { turn: c.turn } : {}) })) : [])),
  signIn(id, which) { const l = hostOf(id); if (l) hooks.hostSignIn?.(l.record, which, () => {}); },
  async retry(id, turn) {
    const l = hostOf(id);
    if (!l) return;
    const r = (await ensure(l)) ? await l.chats.retry(id, turn) : { failed: `${l.record.name} can't be reached` };
    if (typeof r === "object") toast(`Not tried again: ${r.failed}`, 6000);
    // (already tried again, from another browser say: its turn is on its way here)
    else if (!r && l.chats.thread(id)?.entries.findLast((e) => e.kind === "turn")?.turn_id === turn) toast("Nothing is waiting there. Send your message again.", 5000);
  },
  dontGoOn(id, turn) {
    const l = hostOf(id);
    if (!l?.chats.mayGoOn(id, turn)) return null;
    return async () => {
      const no = (await ensure(l)) ? await l.chats.dontGoOn(id, turn.turn_id) : `${l.record.name} can't be reached`;
      toast(no === null ? "Stopped: its agent won't go on with this unless you ask." : `Not stopped: ${no}.`, 5000);
    };
  },
  ended(id, turn) {
    const l = hostOf(id), s = stoppedOf(summaryOf(id));
    if (!l || !s || s.turn !== turn.turn_id) return null;
    if (s.stuck || s.kind === "filter" || s.kind === "full") return { afresh: { why: s.stuck ? "stuck" : s.kind === "full" ? "full" : "filter", go: async (again) => {
      const no = (await ensure(l)) ? await l.chats.afresh(id, turn.turn_id, again) : `${l.record.name} can't be reached`;
      if (no !== null) toast(`Not done: ${no}`, 6000);
    }, ...(s.back ? { back: { further: s.back.further, go: async () => {
      const no = (await ensure(l)) ? await l.chats.back(id, turn.turn_id) : `${l.record.name} can't be reached`;
      if (no !== null) toast(`It didn't go back: ${no}`, 6000);
    } } } : {}) } };
    return { ...(s.again ? { again: s.again } : {}), ...(GOES_ON.has(s.kind) && mayResend(id) ? { goOn: () => void resend(id, GO_ON, false) } : {}) };
  },
  mayResend, resend, models: (id) => lineMenuOf(id), clear, clearable: (id) => clearable(nowId(id)),
  settings: (id, at) => settings(id, at),
  use(chat) {
    const id = nowId(chat), dr = drafts.get(id), l = dr ? live.get(dr.host) : hostOf(id), agent = dr ? dr.choice.agent : summaryOf(id)?.agent, modes = agent && l?.chats.modes[agent];
    if (!l || !modes) return null;
    const now = () => drafts.get(nowId(chat))?.choice ?? summaryOf(nowId(chat));
    // (made just now with what was chosen till then: not into a chat on its way, but for what its message waits for)
    const making = (d: Draft | undefined) => (d?.making && !l.chats.changes(d.thread.id) ? `the chat is being made on ${l.record.name}: choose it once it is` : null);
    const unreached = `${l.record.name} can't be reached now`;
    return useOf({
      modes, agent: AGENT_NAMES[agent],
      mode: () => modeIn(l, now()),
      async set(mode, from) {
        const id = nowId(chat), d = drafts.get(id), no = making(d);
        if (no) return no;
        if (d) { d.choice = { ...d.choice, mode: mode || undefined, kept: undefined }; keepDrafts(); return null; }
        // (its agent changed meanwhile: these are another's modes)
        if (summaryOf(id)?.agent !== agent) return "its agent changed: open this again";
        return (await ensure(l)) ? l.chats.set(id, { mode, from }) : unreached;
      },
      saving(p) {
        const id = nowId(chat);
        l.chats.changing(id, p);
        void p.then((r) => { if (r.no !== null && !r.said) toast(`Not changed: ${r.no}`, 6000); });
      },
      before: () => l.chats.changes(nowId(chat)),
      ...(l.chats.folder === undefined ? {} : { folder: {
        now: () => now()?.folder, usual: () => l.chats.folder ?? null, home: l.chats.home.replace(/\/+$/, ""),
        async set(folder) {
          if (!(await ensure(l))) return unreached;
          const id = nowId(chat), d = drafts.get(id);
          if (!d) return l.chats.set(id, { folder });
          const got = folder ? await l.chats.checkFolder(folder) : { folder: undefined }, no = making(d);
          if ("failed" in got) return got.failed;
          if (no) return no;
          d.choice = { ...d.choice, folder: got.folder }; keepDrafts();
          return null;
        },
        async list() {
          const loc = locations().find((x) => x.id === `machine:${l.record.id}`);
          return ((await loc?.list("/")) ?? []).filter((e) => e.kind === "folder").map((e) => e.path.split("/").pop()!).filter((n) => !n.startsWith(".")).sort();
        },
      } }),
    });
  },
  places: () => searcher.places(toSearch),
  unheard() {
    const l = ourHosts()?.filter((r) => !live.get(r.id)?.listed), away = (r: HostRecord) => { const k = live.get(r.id)?.link; return !!k && !k.client && !!k.down; }, old = (r: HostRecord) => { const k = live.get(r.id)?.link; return !!k && needsUpdate(k); };
    return l ? { asked: l.filter((r) => !away(r)).map((r) => r.name).sort(), away: l.filter((r) => away(r) && !old(r)).map((r) => r.name).sort(), old: l.filter(old).map((r) => r.name).sort() } : null;
  },
  searched: () => searcher.closed(),
  keptHere: () => searcher.size(),
  async isOn(host, id) {
    const l = live.get(host), has = () => live.get(host) === l && !!l?.chats.chats.some((c) => c.id === id);
    if (!l || has()) return has();
    // (its list still on its way, or from before the chat was made)
    if (!(await openLink(l.record, l.link))) return false;
    await catchUp(l);
    if (!has()) await l.chats.refresh();
    return has();
  },
  reading: (id) => loads.has(id),
  bare(id) {
    const l = drafts.has(id) ? undefined : hostOf(id), last = summaryOf(id)?.last;
    // (its list has come and says nothing was; or all of it is here, and none of it is anything to show. An older host's
    //  list doesn't say)
    if (!l || (l.listed && (last === undefined ? !loads.has(id) : l.chats.lastOf(id) >= last))) return null;
    if (l.chats.problem(id)) return "";
    return away(l) ? `${l.record.name} is offline. This chat shows here when it's back.` : "Loading…";
  },
  placesChanged,
  past,
  attach: attachTo,
  picture(id, path) {
    const host = drafts.get(id)?.host ?? hostOf(id)?.record.id, c = host ? live.get(host)?.chats : undefined;
    const name = /([^/]+)$/.exec(path)?.[1] ?? "";
    // (only what attachTo writes, by the very path it says)
    if (!host || !IMAGE_NAME.test(name) || path !== asRead(host, name, true) && path !== `Attachments/${name}`) return null;
    return { key: `${host}\n${name}`, async read() {
      const loc = locations().find((x) => x.id === `machine:${host}`);
      if (!loc || !c) throw new Error("the host's files aren't open here.");
      return (await loc.read(`/Attachments/${name}`)).bytes;
    } };
  },
  attachedAt,
  attaching(id, on) { const n = (attaching.get(id) ?? 0) + (on ? 1 : -1); if (n > 0) attaching.set(id, n); else attaching.delete(id); },
  hosts(all = false) {
    const pins = readJson<Pinned>(PINS, {});
    // (a new chat never written in, nor named, goes as another is shown; one with words in its box stays. Made there
    //  already, it's an empty chat of the list then: never removed from here unasked, as someone else may be writing in it)
    restored.delete(state.current);
    let left = false;
    for (const [k, d] of drafts) if (k !== state.current && !restored.has(k) && !attaching.has(k) && !d.making && !d.named && !pins[k] && !d.thread.entries.length && !unsentIn(k).trim()) left = drafts.delete(k);
    if (left) keepDrafts();
    return [...live.values()].sort((a, b) => a.record.name.localeCompare(b.record.name)).map((l) => {
      const its = [...drafts.values()].filter((d) => d.host === l.record.id), made = new Set(its.map((d) => d.made));
      // (one being made there now is in the list once, though its host has it already)
      const making = (c: ChatSummary) => its.some((d) => d.making && (d.made ? d.made === c.id : !c.last && (c.title === d.thread.title || (!c.title && !d.named))));
      // (one there that no one has written in or named, with no file open beside it, isn't listed but as the one shown, as
      //  in this browser)
      const empty = (c: ChatSummary) => !l.chats.thread(c.id)?.artifacts.length && !c.last && !c.title && !c.running && !c.queued && !pins[c.id] && c.id !== state.current && !attaching.has(c.id) && !hasDraft(c.id);
      const mine = l.chats.chats.filter((c) => !making(c) && (c.last || !made.has(c.id)) && (all || !empty(c))).sort((a, b) => b.updated - a.updated).map((c) => ({ id: c.id, title: titleOf(c), tags: tagsOf(c), ...(typeof c.handle === "string" && c.handle ? { handle: c.handle } : {}), created: c.created, updated: c.updated, activeSince: c.activeSince, lastReply: c.lastReply, wakes: c.wakes, pinned: !!pins[c.id], running: !!c.running && !!l.link.client, stopped: stoppedOf(c), ...asksOf(c) }));
      const fresh = its.map((d) => ({ id: d.thread.id, title: d.thread.title, tags: d.tags, ...(d.handle ? { handle: d.handle } : {}), created: Infinity, updated: Infinity, pinned: !!pins[d.thread.id], running: d.making, waiting: false, questions: [] }));
      return { id: l.record.id, name: l.record.name, state: stateOf(l), words: words(l), none: noneOf(l), old: needsUpdate(l.link), update: updatesOf(l.link).ready ?? undefined, chats: [...[...fresh, ...mine].filter((c) => c.pinned), ...[...fresh, ...mine].filter((c) => !c.pinned)] };
    });
  },
  open: (id) => show(id),
  answer: (id, question) => void show(id).then(() => showQuestions(id, question)),
  panel,
  create: (host, project) => void create(host, project),
  ours: () => [...live.values()].map((l) => ({ id: l.record.id, name: l.record.name })).sort((a, b) => a.name.localeCompare(b.name)),
  agentIn(chat) {
    const id = nowId(chat), d = drafts.get(id), l = d ? live.get(d.host) : hostOf(id), s = d ? undefined : summaryOf(id);
    if (!l || (!d && !s)) return null;
    const handle = d ? d.handle : s!.handle;
    return { title: d ? d.thread.title : titleOf(s!), host: l.record.name, ...(typeof handle === "string" && handle ? { handle } : {}), tags: (d ? d.tags : tagsOf(s!)) ?? [] };
  },
  suggested,
  async putIn(chat, a) {
    const id = nowId(chat), d = drafts.get(id), l = d ? live.get(d.host) : hostOf(id);
    if (!l) return "That chat is no longer here.";
    // (one not made there yet: said with its first message)
    if (d) { if (d.making) return "This chat is being made on its host: try again once it is."; d.tags = a.tags; d.handle = a.handle || undefined; keepDrafts(); redraw(); return null; }
    if (!(await ensure(l))) return `${l.record.name} can't be reached now.`;
    const e = await putAt(l, id, a);
    redraw();
    return e;
  },
  rename(chat, title) {
    const id = nowId(chat), d = drafts.get(id), l = hostOf(id);
    if (d) { d.thread.title = title; d.named = true; keepDrafts(); redraw(); return; }
    if (!l) return;
    // (shown at once; as it was again, and said, when the host hasn't taken it)
    const name = (from: string, to: string) => { const c = summaryOf(id), t = l.chats.thread(id); if (c && c.title === from) c.title = to; if (t) t.title = to || "New chat"; };
    const was = summaryOf(id)?.title ?? "";
    name(was, title);
    void ensure(l).then(async (ok) => {
      const e = ok ? await l.chats.set(id, { title }) : "";
      if (e !== null) { name(title, was); if (e) toast(`Not renamed: ${e}`, 5000); }
      redraw();
      if (id === state.current) renderHeader();
    });
  },
  pin(chat) { const id = nowId(chat), p = readJson<Pinned>(PINS, {}); if (p[id]) delete p[id]; else p[id] = "new"; writeJson(PINS, p); window.dispatchEvent(new Event(HOSTS_ARRANGED)); redraw(); },
  remove(chat) {
    const id = nowId(chat);
    if (drafts.get(id)?.making) { toast("This chat is being made on its host: delete it once it is.", 4000); return; }
    const d = drafts.get(id);
    if (d) {
      deleting.set(id, { host: d.host, list: listOf(d.host) });
      drafts.delete(id); unpin(id); dropDraft(id); keepDrafts();
      if (state.current === id) goOn(id); else redraw();
      deleting.delete(id);
      return;
    }
    const l = hostOf(id), s = summaryOf(id);
    if (!l) return;
    const works = () => { const on = !!remote(id)?.running(); if (on) toast("Stop this chat's agent before deleting the chat.", 5000); return on; };
    if (works()) return;
    const unsent = answersIn(id).length;
    if (!confirm(`Delete the chat ${whoWords(aboutChat(id))}? Files it made stay; the chat's own folder is kept aside there.${unsent ? ` ${unsent === 1 ? "An answer" : `${unsent} answers`} you wrote there and didn't send ${unsent === 1 ? "goes" : "go"} too.` : ""}`)) return;
    void (async () => {
      // (asked before anything of it is put away: Cancel leaves it as it was)
      // (only once it's connected is it known what runs there)
      if (!(await ensure(l)) || works() || !(await mayEndThread(id))) return;
      if (state.current === id && !fileMode && !(await mayLeaveThread())) return;
      const was = state.current === id;
      deleting.set(id, { host: l.record.id, list: listOf(l.record.id) });
      try {
        const e = await l.chats.remove(id);
        if (e) { toast(e, 4000); if (was) renderAll(); return; } // (still there: its files opened again)
        cache.drop(l.record.id, id); looked.delete(id); notHanded((c) => c === id); dropDraft(id); forgetAnswers(id, true); unpin(id); forgetReads(id); movePane(id);
        if (state.current === id) goOn(id); else redraw();
        void coordinatorAfter(id, null).then((x) => { if (x.said) toast(x.said, 6000); });
      } finally { deleting.delete(id); }
    })();
  },
};

/** An attached file's path as the host's agent reads it: its whole path, unless the agents work in the home folder
 *  itself, where a short one does. */
/** `held`: its chat has a mode of its own, and so a folder other than the home one. */
function asRead(host: string, n: string, held: boolean) { const c = live.get(host)?.chats; return c?.home && (c.work !== "/" || held) ? `${c.home.replace(/\/+$/, "")}/Attachments/${n}` : `Attachments/${n}`; }
/** A file attached to a chat on a host: saved in the Attachments folder of its files, under a free name. */
function attachTo(id: string) {
  const host = drafts.get(id)?.host ?? hostOf(id)?.record.id;
  if (!host) return null;
  return async (name: string, bytes: Uint8Array) => {
    const loc = locations().find((x) => x.id === `machine:${host}`);
    if (!loc) throw new Error("the host's files aren't open here.");
    const taken = new Set<string>();
    try { for (const e of await loc.list("/Attachments")) taken.add(e.path.split("/").pop()!); } catch { await loc.mkdir("/Attachments"); }
    const dot = name.lastIndexOf("."), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : "";
    for (let i = 1; i < 1000; i++) {
      const n = i === 1 ? name : `${stem} (${i})${ext}`;
      if (taken.has(n)) continue;
      await loc.create(`/Attachments/${n}`, bytes);
      return asRead(host, n, !!modeIn(live.get(host), drafts.get(id)?.choice ?? summaryOf(nowId(id))));
    }
    throw new Error("no free name there.");
  };
}

/** The address of a file attached to a chat on a host, by its path as the message has it; null for any other path. */
function attachedAt(id: string, path: string): string | null {
  const l = hostOf(id), loc = l && locations().find((x) => x.id === `machine:${l.record.id}`), home = l?.chats.home.replace(/\/+$/, "");
  const name = /^Attachments\/([^/]+)$/.exec(home && path.startsWith(`${home}/`) ? path.slice(home.length + 1) : path)?.[1];
  return loc && name && name !== ".." && name !== "." ? addressOf(loc, `/Attachments/${name}`) : null;
}

/** What a chat's agent waits to hear from the person, for the list: its open questions, or, on a host whose questions
 *  have no ids, the last one's words; what it waits to be allowed (host-may.ts); and the clones it asks for
 *  (host-clone.ts). */
function asksOf(c: ChatSummary) {
  const its = questionsOf(c), qs = openOf(c.id, its), old = its.length ? undefined : c.asking, clones = clonesWaiting(c.id), may = approvalsOf(c).map((a) => ({ text: inShort({ text: bare(a.text) }), at: a.at }));
  return { waiting: !!(qs.length || old || clones.length || may.length), questions: [...may, ...(qs.length ? qs.map((q) => ({ id: q.id, text: inShort(q), at: q.at })) : old ? [{ text: inShort({ text: old }), at: c.updated }] : []), ...clones] };
}
/** The chat's questions beside it (page/questions.ts), and the bar over the message box. */
function asks(t: Thread) { syncQuestions(); syncApprovals(); askBar(t); }
/** Over the composer: that the host's agent asks something (a button opens the questions; on a host whose questions have
 *  no ids, the next message answers it), or why the chat couldn't all be read. */
function askBar(t: Thread) {
  const asking = hostOf(t.id)?.chats.asking(t.id), problem = hostOf(t.id)?.chats.problem(t.id);
  const who = hostAgents.label(t.id)?.agent ?? "", qs = openOf(t.id);
  sayAsks(t.id, [...(qs.length ? qs.map((q) => ({ id: q.id, text: `${who} asks: ${inShort(q)}` })) : asking ? [{ id: `: ${asking}`, text: `${who} asks: ${asking}` }] : []), ...(problem ? [{ id: `! ${problem}`, text: problem }] : [])]);
  const of = bar(t.id), text = of?.text ?? (asking ? `${hostAgents.label(t.id)!.agent} asks: ${asking}` : problem ?? "");
  let b = document.getElementById("host-ask");
  if (!text) { b?.remove(); return; }
  if (!b) { b = el("div", { id: "host-ask" }); document.querySelector(".composer-wrap")?.prepend(b); }
  const key = `${of?.button ?? ""}\n${text}`;
  if (b.dataset.text === key) return;
  b.dataset.text = key;
  b.classList.toggle("asks", !!of);
  if (of) { b.replaceChildren(el("span", { textContent: text }), el("button", { type: "button", className: "primary", textContent: of.button, onclick: () => showQuestions(state.current) })); return; }
  b.replaceChildren(el("b", { textContent: text }), ...(asking ? [el("small", { className: "muted", textContent: "Your next message answers it." })] : []));
}

/** ＋ New chat, once there are hosts: where it runs, this browser or one of them. False when it isn't asked. Asked too
 *  while it isn't known yet whose this browser's hosts are: each has its row, named once that is known. */
const inTab = () => (LINUX_PROTO ? "Runs while this tab is open" : "An open model, while this tab is open");
/** The menu's words, if it's open, as who can be had in this browser changes (page/linux-may.ts). */
export function newChatWords() { const s = document.querySelector(".new-menu .new-in-tab"); if (s) s.textContent = inTab(); }
export function newChatMenu(anchor: HTMLElement, here: () => void, project?: string): boolean {
  const was = document.querySelector(".new-menu");
  if (was) { const w = was.closest("dialog"); if (w) w.close(); else was.remove(); return true; }
  const unknown = !live.size && uiNext() && ourHosts() === null ? hostRecords().length : 0;
  if (!live.size && !unknown) return false;
  // (the button isn't on the screen (its section folded, a phone's list closed; Home's New agent asks too): in a window)
  const r = anchor.getBoundingClientRect(), seen = !project && anchor.getClientRects().length > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
  const d = seen ? null : dialog("new-where", project ? `New chat in ${calledTag(project)}` : "Where does the new chat run?");
  const menu = el("div", { className: "new-menu" });
  menu.setAttribute("role", "menu");
  const item = (label: string, sub: string, f: () => void) => { const b = el("button", { type: "button", onclick: () => { menu.remove(); if (d) d.close(); else anchor.focus(); f(); } }, el("b", { textContent: label }), ...(sub ? [el("span", { textContent: sub })] : [])); b.setAttribute("role", "menuitem"); menu.append(b); return b; };
  // (what other agents will write to: there from the start, and the person's to change here. Left as it is, it's taken from
  //  the chat's first message, by its host)
  const stands = suggested(), name = el("input", { type: "text", maxLength: 41, value: stands, spellcheck: false, autocapitalize: "off" }), named = () => { const n = name.value.trim().replace(/^@/, "").toLowerCase(); return n && n !== stands ? n : undefined; };
  if (live.size) menu.append(el("label", { className: "new-name" }, el("span", { textContent: "Name for messages" }), name, el("small", { textContent: "If you leave it, its first message names it." })));
  // (those that can be used first; how each is changes in its place while the list is open, and none moves)
  const host = (l: Live) => {
    const b = item(`On ${l.record.name}`, "…", () => void create(l.record.id, project, named())), sub = b.lastElementChild!;
    b.classList.add("on-host");
    sub.before(stateMark(l.link, (s) => { sub.textContent = s.dot === "off" ? "Write now, send once it's back" : "Runs without this page"; }));
  };
  const order = { on: 0, wait: 1, off: 2 }, hosts = (which = (_l: Live) => true) => { for (const l of [...live.values()].filter(which).sort((a, b) => order[hostState(a.link).dot] - order[hostState(b.link).dot] || a.record.name.localeCompare(b.record.name))) host(l); }, off = (l: Live) => hostState(l.link).dot === "off";
  hosts((l) => !off(l));
  for (let i = 0; i < unknown; i++) { item("…", "Looking up your hosts", () => {}); (menu.lastElementChild as HTMLButtonElement).disabled = true; }
  const none = [...menu.children];
  item("In this browser", inTab(), () => { if (named()) toast("A chat in this browser has no name for messages: your agents can't write to it.", 6000); here(); });
  menu.lastElementChild!.lastElementChild!.classList.add("new-in-tab");
  hosts(off);
  if (!project) { item("New project…", "", newProject); if (live.size) item("Import an agent…", "", importAgent); }
  item("Add a host…", "", openHostsDialog);
  if (d) { d.append(menu, el("div", { className: "row" }, el("button", { type: "button", textContent: "Cancel", onclick: () => d.close() }))); d.showModal(); }
  else {
    // (over the list, which stays where it is)
    document.body.append(menu);
    const w = Math.min(Math.max(r.width, 240), innerWidth - 8);
    Object.assign(menu.style, { position: "fixed", zIndex: "60", margin: "0", width: `${w}px`, left: `${Math.max(4, Math.min(r.left, innerWidth - w - 4))}px`, top: `${Math.max(4, Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 6))}px` });
  }
  if (unknown) {
    const told = () => {
      if (menu.isConnected && ourHosts() === null) return;
      onOurs.delete(told); window.removeEventListener(HOSTS_FORGOTTEN, told);
      if (!menu.isConnected) return;
      const n = menu.children.length;
      hosts();
      none[0].before(...[...menu.children].slice(n));
      for (const x of none) x.remove();
    };
    onOurs.add(told); window.addEventListener(HOSTS_FORGOTTEN, told);
  }
  menu.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  const away = (e: Event) => { if (!menu.contains(e.target as Node) && e.target !== anchor) { menu.remove(); removeEventListener("pointerdown", away, true); } };
  if (!d) addEventListener("pointerdown", away, true);
  menu.addEventListener("keydown", (e) => {
    const bs = [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")], i = bs.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") { e.stopPropagation(); if (d) d.close(); else { menu.remove(); anchor.focus(); } }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length].focus(); }
  });
  return true;
}

let cloned = 0, shownClone = 0; // (the clones the person made here, counted: the last, and the last one shown)
// (with no host paired there is nothing here: no section, no menu)
if (typeof window !== "undefined" && uiNext()) {
  setHostAgents(hostAgents);
  sayWhileReading((id) => loads.has(id));
  const of = (id: string) => { const l = drafts.has(id) ? undefined : hostOf(id), s = summaryOf(id); return l && s ? { record: l.record, link: l.link, title: titleOf(s), agent: s.agent } : null; };
  // (the person went elsewhere since they asked for it: they stay there. Of two clones, the later one is shown)
  const making = (host: string) => {
    const at = placeMoves(), n = ++cloned;
    return (id: string) => { const l = live.get(host); if (l) void l.chats.refresh().then(() => { if (placeMoves() !== at || n < shownClone || !session.chat(id)) return; shownClone = n; return bringChat(id, show); }); };
  };
  const runs: Cloner["runs"] = (host, agent, model, effort) => { const l = live.get(host); return l ? runsThere(l, { agent, model, effort }) : { model: "", effort: "" }; };
  mountClones({
    of,
    runs,
    mode: (host, agent, id) => { const m = live.get(host)?.chats.modes[agent]; const w = m ? modeWords(m, id) : "?"; return w.includes("?") ? "" : w; },
    making,
    dialog, redraw,
  });
  mountAgentFiles({ of, runs, making, dialog, hosts: () => [...live.values()].map((l) => ({ record: l.record, link: l.link })).sort((a, b) => a.record.name.localeCompare(b.record.name)) });
  mountApprovals({
    of(id) { const l = drafts.has(id) ? undefined : hostOf(id), x = l && hostAgents.label(id); return l && x ? { host: l.record.name, agent: x.agent, chats: l.chats } : null; },
    waiting(id) { const c = summaryOf(id); return c ? approvalsOf(c) : []; },
    async ensure(id) { const l = hostOf(id); return !!l && ensure(l); },
  });
  mountQuestions({
    waiting: (id) => hostOf(id)?.chats.waiting(id) ?? [],
    async whole(id) { const l = hostOf(id); if (!l) return { failed: "that chat is no longer here" }; return l.link.client ? l.chats.questions(id) : { failed: "not connected" }; },
    async answer(id, q, text, mid) { const l = hostOf(id), context = l && besideOf(l, l.chats.thread(id)); if (!l || !(await ensure(l))) return { failed: `${l?.record.name ?? "its host"} can't be reached now` }; return l.chats.answer(id, q, text, mid, context); },
    async dismiss(id, q) { const l = hostOf(id); return l && (await ensure(l)) ? l.chats.dismiss(id, q) : { failed: `${l?.record.name ?? "its host"} can't be reached now` }; },
    attach: attachTo,
    attaching: (id, on) => hostAgents.attaching(id, on),
    who(id) { const x = drafts.has(id) ? null : hostAgents.label(id); return x && { agent: x.agent, host: x.host }; },
    turn: (id, q) => hostOf(id)?.chats.thread(id)?.asked?.[q]?.turn,
    idle(id) { const l = hostOf(id), c = summaryOf(id); return !!l?.link.client && !!c && !c.running && !c.queued; },
    has(id, mid) { const l = hostOf(id); return l?.chats.thread(id)?.entries.some((e) => e.kind === "user" && e.id === mid) || (l?.link.client && !l.catching && l.gen === l.link.gen && looked.has(id) && !loads.has(id) ? false : undefined); },
    redraw,
  });
  // (a chat there has no notes: none offered)
  hooks.threadRender.push((t) => { const n = document.querySelector<HTMLElement>("#note"); if (n) n.hidden = drafts.has(t.id) || !!hostOf(t.id); });
  hooks.threadRender.push((t) => showing(t.id));
  hooks.threadRender.push((t) => { if (!up) { up = true; queueMicrotask(() => { goWanted(); saySought(); }); } asks(t); });
  // (a file opened beside a host's chat is a tab of it, kept with it here)
  hooks.paneShown.push(() => { if (!fileMode && drafts.has(state.current)) keepDrafts(); const l = !fileMode && openArtifact !== undefined ? hostOf(state.current) : undefined; if (l) keep(l, state.current); });
  hooks.start.push(() => {
    const ready = ourHosts() !== null, asked = new URLSearchParams(location.search).get("chat");
    if (ready) { begin(); earlyDrafts(isHere); }
    else {
      const id = asked ?? state.current;
      if (isHostChat(id) || isNewHostChat(id)) setOpening(newThread(id, "New chat"));
    }
    if (!session.chat(state.current)) leave();
    if (asked && !session.chat(asked)) {
      if (live.size && mayCome(asked)) { want(asked); void taking.then(() => { if (wanted?.id === asked && elsewhere.has(asked)) toast(ELSEWHERE, 5000); }); }
      if (begun && isHostChat(asked)) seek(asked);
    }
    // (whatever the person does in the page meanwhile is where they are)
    for (const e of ["pointerdown", "keydown", "popstate"]) window.addEventListener(e, (x) => { if (!(x instanceof KeyboardEvent && ["Shift", "Control", "Alt", "Meta"].includes(x.key))) wanted = null; }, { capture: true, once: false });
  });
  onOurs.add(() => {
    // (while the page's modules still load: the start does it, by whose the hosts are then)
    if (!ran) return;
    // (signed out: hidden, all that's kept left as it is)
    if (hostsHidden()) { if (begun) putAway(); return; }
    if (begun) changed();
    else if (opening) opened();
    else if (ownerSettled()) { begin(); earlyDrafts(isHere); }
  });
  // (while the page's modules still load no chat is here yet, and none of the hosts: the start reads them)
  const changed = () => { if (!ran) return; sync(); settle(); };
  window.addEventListener(HOSTS_CHANGED, changed);
  // (a sign-out, here or in another tab: the hosts' section, their chats shown and the copies of them go)
  window.addEventListener(HOSTS_FORGOTTEN, (e) => {
    signedOut = sends; hiddenAt = null;
    // (while the page's modules still load it has kept nothing yet, and drafts.ts may not be there)
    if (ran && (e as CustomEvent).detail === "other") dropOwnEarly();
    wanted = null; sought = soughtSaid = ""; setOpening(null);
    if (ran) {
      out = true;
      try { sync(); } finally { out = false; }
      settle(false);
    }
    // (words shown a moment before, as the records went: not left on the screen either)
    for (const d of document.querySelectorAll("dialog.host-gone-dlg, dialog.host-page-dlg, dialog.host-chat-dlg, dialog.new-where, .tmenu, .new-menu .on-host")) d.remove();
  });
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === "sb-hosts-v1") changed(); if (e.key === HOST_NEW && begun) yielded(); });
  // (the page goes while a message is on its way: whether the host has it isn't known, so it's in its chat's box after)
  window.addEventListener("pagehide", () => { if (!hostsHidden()) keepSent(); keepDrafts(true); for (const k of [...keeping.values()]) k.now(); });
  // (also as it's shown again after a while in the browser's memory, where it heard nothing)
  window.addEventListener("storage", (e) => { if (e.key === HOST_SENT) { hearSent(); if (begun && !over) restoreSent(true); } });
  window.addEventListener("pageshow", (e) => { if (e.persisted) hearSent(); });
}
