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
import { GO_ON, type EndKind } from "../../workspace/agent-chat/turn-end";
import { movePane, paneShut } from "./pane-tab";
import { nowCalled } from "./agent-order";
import type { Thread, Turn } from "../../workspace/agent-chat/events";
import { type Artifact, installOf, newThread, runningTurn, type UserEntry } from "../../workspace/agent-chat/events";
import type { RemoteChat } from "../../workspace/agent-chat/session";
import { chatTexts, DEFINES } from "../chat-macros";
import { AGENT_NAMES, approvalsOf, foldEvents, HostChats, isEvent, inShort, keptList, questionsOf, refusedOf, shortOf, stoppedOf, toldWords, why, type AgentKind, type ChatSummary, type Models } from "../../workspace/hostlink/host-chats";
import { chatCache, keepOnlyHosts } from "../../workspace/hostlink/chat-cache";
import { filesBy, marksMoved, marksOf, merge, openBy, type FileMark, type Open } from "../../workspace/hostlink/open-files";
import { hostRecords, HOSTS_CHANGED, type HostRecord } from "../../workspace/hostlink/hosts";
import { IMAGE_NAME } from "../../workspace/image-store";
import { writtenOut } from "../../workspace/hostlink/hidden";
import { atStart, cameBack, joined, placeOf, wordsIn, type Came } from "../../workspace/hostlink/came-back";
import { asKept, behind, claim, fates, hasSent, keepAsked, keepFailed, keepGoing, keepLeft, keepSigned, keepStay, notAlone, readSent, sentHere, shareFate, staying, writer, writeSent, type Fate, type KeptSent } from "../../workspace/hostlink/sent-record";
import { type Pressed, sign, signedBefore } from "../../workspace/hostlink/press";
import { mergeReader, type ReaderState } from "../../workspace/agent-chat/reader-model";
import { dropMarks, leaveMarks, leftFiles, moveLeft, takeMarks, type LeftMarks } from "./host-reader";
import { byHand, forgetKept, forgetSeen, forgetSent, HOST_CHAT_CHOICE, HOST_CHAT_LISTS, HOST_CHAT_PINS, HOST_DRAFT, HOST_MODELS, HOST_NEW, HOST_SENT, HOSTS_ARRANGED, HOSTS_FORGOTTEN, hostsHidden, ownerSettled, signingOut, isHostChat, isNewHostChat, linkEpoch, newHostChat, waitApart, onceSeen } from "../../workspace/hostlink/sign-out";
import { $, esc, toast } from "./dom";
import { wordsKey } from "./global";
import { finish } from "../moves";
import { following } from "./files";
import { addressOf } from "../../workspace/address";
import { locations } from "../../workspace/locations";
import { noneTaken, NOT_SENT, takenAsNew, unsentShown } from "./first-paint";
import { kindOf } from "../../workspace/paths";
import { hooks, saysWaits } from "./hooks";
import { bringChat, comesYet, fileMode, leaveFiles, moveFront, overPlace, placeMoves, showChat, shownFile, syncPlaceUrl, toHomeUnsaved } from "./home";
import { lacksVerb, olderWords } from "./keeps";
import { over, ran } from "./left";
import { CLAUDE_MODELS } from "./linux-frame";
import { callerOf, linkOf, onOurs, openLink, ourHosts, mayBeOff, type HostLink, whyAway } from "./host-live";
import { factsOf } from "./host-facts";
import { addModel, type Call, type Done, type May, type HostModel, modelPart, readModels, saveMay, type OpenModels } from "./host-models";
import { type Asked, askedNow } from "../../workspace/agent-chat/credit-help";
import { openHostPage, panels, type HostAt } from "./host-page";
import { updatesOf } from "./host-update";
import { lackWords, megabytes, offerOf, standingOf, type Standing, type There } from "./host-ready";
import { forget as forgetIt, forgetAsks, openHostsDialog } from "./hosts";
import { chatMade, closedOf, hostKey, lastOpen, mayEndThread, mayLeaveThread, moveHost, uncoverChat } from "./pane";
import { submit as sendNow } from "./send";
import { forgetPlace, placeCame, toPlace } from "./read-place";
import { copyText, renderAll, renderComposer, inEnd, renderThread, sayUnread, schedule, scrollToEnd, typeset, typesetBoxAgain } from "./render";
import { current, save, session, state } from "./session";
import { afterReload, allStored, before, draftsPending, dropDraft, flushDrafts, forgetWay, inBoxAgain, moveDraft, wayOver, notStored, onceStored, timesIn, staysTill, waitsToStore, dropOwnEarly, earlyDrafts, hasDraft, holdNew, left as closed, notOpened, openedDraft, page, putDraft, readDrafts, setUnlisted, setUnsent, addUnsent, changeUnsent, showDraft, takeNew, typedAt, unsentIn, wordsKept } from "./drafts";
import { listPlace, renderSidebar } from "./sidebar";
import { betterTitle, titleFrom } from "../../workspace/agent-chat/title";
import { answersIn, bar, forgetAnswers, mountQuestions, openOf, show as showQuestions, sync as syncQuestions, writeAnswers } from "./questions";
import { LINUX_PROTO, delegateUi, draftOf, editor, hosts, openArtifact, paneChanges, setHostAgents, setOpenArtifact } from "./state";
import type { TabArt } from "./tabs";
import { renderHeader } from "./header";
import { openHostShell } from "./host-term";
import { sayAsks, sayWhileReading } from "./say";
import { uiNext } from "./ui-flag";
import { bare, modeWords, mountApprovals, neverAsks, showNoAsk, syncApprovals, syncUse, useOf } from "./host-may";
import { codexDefault, defaultLevel, modelsFrom, type Row, rowOf, rows, runsOn } from "./runs-on";
import { drawLine, lineMenu, lineMenuStays, lineOf, stepRows, STEPS_NOTE, temperatureRows, TEMPERATURE_NOTE } from "../om/settings";
import { importAgent, mountAgentFiles } from "./agent-file-menu";
import { awayBrowser } from "./away-browser";
import { awayHost, awayWaiting, mountAways } from "./away-cards";
import { goneWith, heardEvent, mountNotices, noticed, seenIn, type Waits } from "./notices";
import { type Cloner, cloneHost, clonesWaiting, mountClones } from "./host-clone";
import { archiveDialog, newNameDialog } from "../chat-archive";
import { clearDialog } from "../chat-clear";
import { openBeside } from "./open-beside";
import { freeName, nameFrom, nameNews } from "../../workspace/agent-name";
import { headFor, whoWords } from "../dialog-head";
import { aboutChat } from "./chat-about";
import { coordinatorAfter, newProject } from "./projects";
import { calledTag } from "../project-names";
import { hostState, needsUpdate, stateMark, whenGone } from "./host-state";
import { hostSearch, type HostToSearch } from "./host-search";
import { hostsAs } from "../at-menu";
import { hostPast } from "./host-past";
import { KEEP_TYPED } from "./keep-typed";

/** The pinned chats. "new": pinned here since the account's list was looked at (hostlink/account-local.ts). */
type Pinned = Record<string, true | "new">;
const LISTS = HOST_CHAT_LISTS, PINS = HOST_CHAT_PINS, LAST = HOST_CHAT_CHOICE, DRAFT = HOST_DRAFT;
const readJson = <T>(k: string, def: T): T => { try { const v = JSON.parse(localStorage.getItem(k) ?? "null"); return v && typeof v === "object" ? (v as T) : def; } catch { return def; } };
const writeJson = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

type Choice = { agent: AgentKind; model?: string; effort?: string; /** an open model's (none: as its host has them) */ temperature?: number; maxSteps?: number; /** what it may do (none: its agent's default), and the folder it works in then (none: the host's) */ mode?: string; folder?: string; /** the mode chosen for its last agent, this one having none: that agent's again, and for another, one that asks */ kept?: { agent: AgentKind; mode: string }; /** chosen though its program isn't on the host, with what installing it downloads said */ install?: true };
type Live = { record: HostRecord; link: HostLink; chats: HostChats; models: Models | null; /** its open models (null: not known, or it has none to offer) */ open: OpenModels | null; /** it has said so */ opens?: true; call: Call; forgotten: AbortController; gen: number; catching: Promise<void> | null; asking: Promise<void> | null; again?: boolean; /** it said its models by itself since it was asked */ said?: boolean; /** the header keeps the room of a model and level it hasn't said yet, till then (`none`: it didn't in time) */ room?: ReturnType<typeof setTimeout>; none?: boolean; listed: boolean; /** …on the connection there is now */ heard?: boolean; known: Set<string>; doubted: Map<string, ChatSummary | null>; off: () => void };
/** a new chat, until its first message has made it on its host. `key`: its own name for it, so asked twice (an answer
 *  lost on the way) the host makes it once; `sent`: its first message as last tried, with its id; `named`: by the person;
 *  `made`: its chat there, once the host has made it (it refused what was chosen, or its answer was lost): still this one
 *  until it's written in; `offered`: the person hasn't chosen for it: "yet" until its host has said what is ready there */
type Draft = { offered?: "yet" | "said"; host: string; thread: Thread; choice: Choice; chosen?: number; making: boolean; key: string; named?: boolean; sent?: { id: string; text: string }; made?: string; /** when it was last typed in, or begun */ typed?: number; /** what waits for its host, in the order it was written, and what came back from there to the box (another version of this page keeps them so) */ queue?: Waiting[]; back?: string[]; /** what else its record says */ others?: Record<string, unknown>; /** its project and its name for messages, till its host has them */ tags?: string[]; handle?: string };

/** A message that waits in a new chat for its host. `taken`: the person has its words back; `went`: it was on its way then. */
type Waiting = { id: string; text: string; at: number; went?: 1; taken?: 1 };

const live = new Map<string, Live>();
const drafts = new Map<string, Draft>();
const cache = chatCache();
// (the files moved that a page before didn't get to in every kept chat)
if (typeof window !== "undefined") cache.first((change) => finish("chats", (from, to) => (moveLeft((t) => following(from, to)(t, true)), change(from.path, (t) => following(from, to)(t, true)))));
const searcher = hostSearch(cache);
const placesChanged = new Set<() => void>();
/** A host's chats, and the new ones for it that the person has named: those have no message, and aren't there yet or, just
 *  being made, only by that name. */
const withNew = (l: Live) => {
  const its = [...drafts.values()].filter((d) => d.host === l.record.id && d.named && d.thread.title);
  return its.length ? [...its.map((d) => ({ id: d.thread.id, title: d.thread.title, updated: Date.now() })), ...l.chats.chats.filter((c) => !its.some((d) => d.made === c.id || (d.making && !d.made && !c.last && c.title === d.thread.title)))] : l.chats.chats;
};
const toSearch = (): HostToSearch[] => [...live.values()].sort((a, b) => a.record.name.localeCompare(b.record.name)).map((l) => ({
  id: l.record.id, name: l.record.name, chats: withNew(l),
  open: (id) => (l.chats.kept(id)?.last || l.chats.thread(id)?.entries.length ? l.chats.thread(id) : undefined),
  away: () => !l.link.client && !!l.link.down,
  connect: () => openLink(l.record, l.link), call: callerOf(l.link).call,
}));
/** whether all its host has of a chat is here; or that to its end, from somewhere on */
const wholeHere = (id: string) => endHere(id) && !hostOf(id)!.chats.isPart(id);
const endHere = (id: string) => { const l = hostOf(id), n = l?.chats.lastOf(id); return !!l?.link.client && !!n && !loads.has(id) && !l.chats.problem(id) && n >= (summaryOf(id)?.last ?? 0); };
/** a chat there looked at far back, without the rest of it loaded */
const past = hostPast({
  async call(id, m, p) {
    const l = hostOf(id);
    if (!l) return { closed: { code: 1000, reason: "that chat is no longer here" } };
    // (asked again and again as the person scrolls)
    if (!l.link.client) await openLink(l.record, l.link, true);
    if (m === "chat.events") l.chats.follow(id);
    return callerOf(l.link).call(m, p);
  },
  about(id) { const l = hostOf(id), c = summaryOf(id); return l && c ? { title: titleOf(c), agent: c.agent, last: c.last ?? 0 } : null; },
  place(id, t) { const l = hostOf(id); if (l) placed(l, t); },
  async have(id) {
    const l = hostOf(id), last = l?.chats.lastOf(id), k = l && !last ? await cache.get(l.record.id, id) : null;
    return last ? { from: l!.chats.part(id)?.from ?? 0, last } : { from: k?.from ?? 0, last: k?.last ?? 0 };
  },
  whole: (id) => endHere(id),
  part: (id) => hostOf(id)?.chats.part(id) ?? null,
  older: (id) => hostOf(id)?.chats.older === true,
  there: (id) => !!hostOf(id)?.link.client,
  lacks(id) { const l = hostOf(id), p = l?.chats.problem(id); return !l ? undefined : !l.link.client ? `${l.record.name} can't be reached now` : p && shortOf(p); },
  thread: (id) => hostOf(id)?.chats.thread(id) ?? null,
  async earlier(id, bytes) {
    const l = hostOf(id), no = l ? await reached(l) : "that chat is no longer here";
    return no ?? l!.chats.earlier(id, putIn(l!, id), bytes);
  },
  fill: (id, seq) => fill(id, seq),
  async full(id) {
    const l = hostOf(id), no = l ? await reached(l) : "that chat is no longer here";
    return no ?? l!.chats.complete(id, putIn(l!, id));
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
 *  storage all tabs share, with this page's name, so one with words in it outlives its tab (takeLeft). Those being
 *  made too: the browser may die before they are. */
function keepDrafts(expired = new Set<string>()) {
  if (!begun || over) return; // (not put back yet; or a later page has them)
  const at = Date.now(), was = readNew(), previous = new Map(was.map((x) => [x.id, x]));
  const l = [...drafts.values()].filter((d) => !takenByAnother(d.thread.id, previous.get(d.thread.id)?.page)).map((d): Kept => ({ ...d.others, ...waitingOf(d), id: d.thread.id, host: d.host, key: d.key, choice: d.choice, chosen: d.chosen, offered: d.offered, sent: d.sent, made: d.made, tags: d.tags, handle: d.handle, artifacts: d.thread.artifacts, closed: d.thread.closed, ...(d.named ? { title: d.thread.title } : {}), page, at, typed: (d.typed = Math.max(d.typed ?? 0, typedAt(d.thread.id)) || begunAt(d.thread.id)) }));
  for (const [id, h] of handed) { h.rest = h.rest.filter((x) => !inSent(x.id)); if (h.rest.length) l.push({ ...h.row, id, host: h.host, to: h.chat, queue: h.rest, page, at }); else handed.delete(id); }
  // (none of a host forgotten or paired anew in another tab, which this one may not have heard of yet)
  const paired = new Map(hostRecords().map((r) => [r.id, r.paired])), mine = l.filter((d): d is Kept => paired.has(d.host) && paired.get(d.host) === live.get(d.host)?.record.paired), ids = new Set(l.map((d) => d.id));
  // Replace what we recovered and remove expired links in one write. A failed setItem
  // leaves the previous list intact, even if the tab closes before its next chance to save.
  const others = was.filter((x) => x.page !== page && !ids.has(x.id) && !expired.has(x.id) && !(claimed.get(x.id) === x.page && !drafts.has(x.id)));
  // (a long message not taken yet is in the box's own record; its id is only for asking again)
  const kept = !mine.length && others.length === was.length ? new Set<string>() :
    writeNew([...mine.map((d) => ((d.sent?.text.length ?? 0) > 16384 ? { ...d, sent: undefined } : d)).reverse(), ...others]);
  if (kept) {
    for (const id of kept) claimed.set(id, page);
    for (const id of expired) dropDraft(id);
    if (expired.size) unpin(...expired);
  }
  const missing: string[] = [], older = new Set<string>(), owners = new Set<string>();
  for (const d of mine) {
    if (kept) { if (!kept.has(d.id)) missing.push(d.id); continue; }
    const x = previous.get(d.id);
    if (!x) missing.push(d.id);
    else {
      if (x.page !== page) { claimed.set(d.id, x.page); owners.add(x.page); }
      if (x.page !== page || x.chosen !== d.chosen) older.add(d.id);
    }
  }
  holdNew(l.length > 0, owners);
  setUnlisted(missing, keepDrafts, older);
  // (`alone`: only here, the shared storage being full; else one that isn't there any more was sent or deleted elsewhere)
  const own = [...l.map((d) => (kept ? d : { ...d, alone: true, from: previous.get(d.id)?.page })), ...[...unsure.values()].filter((k) => live.has(k.host) && !drafts.has(k.id))];
  try { if (own.length) sessionStorage.setItem(DRAFT, JSON.stringify(own)); else sessionStorage.removeItem(DRAFT); } catch {}
}
/** Each new chat belongs to the page that wrote it. Keep the full setup for up to 50 chats within 256 KiB,
 *  newest typing first. Even a compact record (only) keeps the choices and creation key. A chat with words
 *  can reopen in another tab without changing the agent, its permissions or its working folder. */
type Kept = { id: string; host: string; choice?: Choice; chosen?: number; offered?: Draft["offered"]; from?: string; title?: string; key?: string; made?: string; tags?: string[]; handle?: string; page: string; at: number; typed?: number; only?: true; alone?: true; sent?: { id: string; text: string }; artifacts?: unknown; closed?: unknown; queue?: Waiting[]; back?: string[]; /** its chat is made: the one its messages are for */ to?: string };
/** the fields of such a record that this page knows. One with another, from a later version say, is kept as it is. */
const KNOWN = new Set(["id", "host", "choice", "chosen", "offered", "from", "title", "key", "made", "tags", "handle", "page", "at", "typed", "only", "alone", "sent", "artifacts", "closed", "queue", "back", "to"]);
const unknownIn = (x: object) => Object.entries(x).filter(([k, v]) => !KNOWN.has(k) && v !== undefined);
const hasWords = (x: Kept) => (Array.isArray(x.queue) && !!x.queue.length) || (Array.isArray(x.back) && !!x.back.length);
const NEW_MAX = 50, NEW_BYTES = 256 * 1024, NEW_DAYS = 7, begunAt = (id: string) => parseInt(id.split("-")[1], 36) || 0;
const readNew = (): Kept[] => { const v = readJson<Kept[]>(HOST_NEW, []); return Array.isArray(v) ? v.filter((x) => [x?.id, x?.host, x?.page].every((s) => typeof s === "string")) : []; };
/** Which page the index named when we last saved these chats. Until a transfer
 *  can be written, it still names the former owner. */
const claimed = new Map<string, string>();
const takenByAnother = (id: string, owner?: string) => !!owner && claimed.has(id) && claimed.get(id) !== owner;
/** This tab's own from before, whose page didn't say that it closed: it crashed, or it's open and this tab is a copy of
 *  its tab. Kept until that is known, and then only what every tab keeps of it counts: the page may have changed, sent or
 *  deleted it since. */
const unsure = new Map<string, Kept>();
/** The ids actually saved for this page, or null if the write failed. */
function writeNew(l: Kept[]): Set<string> | null {
  const worded = wordsKept(), bytes = (s: string) => new TextEncoder().encode(s).length;
  const all = l.map((x) => ({ x, words: hasWords(x) || worded(x.id), typed: x.typed ?? (begunAt(x.id) || x.at) })).sort((a, b) => +b.words - +a.words || b.typed - a.typed)
    .map(({ x, typed, words }) => {
      const s = JSON.stringify({ id: x.id, host: x.host, page: x.page, at: x.at, typed, only: true,
        choice: x.choice, chosen: x.chosen, offered: x.offered, title: words ? x.title : undefined, key: x.key === x.id ? undefined : x.key, made: x.made, tags: x.tags, handle: x.handle });
      return { x, s, words, n: bytes(s) + 1 };
    });
  let room = NEW_BYTES - 2 - all.reduce((n, e) => n + e.n, 0), full = 0;
  for (const e of all) {
    // (nothing else has the words of messages that wait, nor what this page doesn't know)
    if (hasWords(e.x) || unknownIn(e.x).length) { room += e.n; e.s = JSON.stringify(e.x); room -= bytes(e.s) + 1; continue; }
    if (e.x.only || full >= NEW_MAX) continue;
    const s = JSON.stringify(e.x), more = bytes(s) + 1 - e.n;
    if (more > room) continue;
    room -= more; full++; e.s = s;
  }
  // Even the minimal records can fill the budget. Only empty chats may go.
  while (room < 0 && all.length && !all[all.length - 1].words) room += all.pop()!.n;
  try { if (all.length) localStorage.setItem(HOST_NEW, `[${all.map((e) => e.s).join()}]`); else localStorage.removeItem(HOST_NEW); } catch { return null; }
  return new Set(all.filter(({ x }) => x.page === page).map(({ x }) => x.id));
}
function restore(k: any): boolean {
  if (typeof k?.id === "string" && typeof k.to === "string" && live.has(k.host)) return handedOver(k);
  if (typeof k?.id !== "string" || !k.id.startsWith("host-") || typeof k.host !== "string" || !live.has(k.host) || typeof k.key !== "string" || !k.choice || !AGENT_NAMES[k.choice.agent as AgentKind] || !Array.isArray(k.artifacts) || drafts.has(k.id)) return false;
  // (first, so the list drawn as it's added doesn't take it for one left behind)
  restored.add(k.id);
  const named = typeof k.title === "string", waits = waitsIn(k), others = unknownIn(k);
  const words = [...(Array.isArray(k.back) ? k.back : []), ...waits.filter((x) => x.taken).map((x) => x.text)].filter((t, i, l) => typeof t === "string" && l.indexOf(t) === i);
  if (typeof k.sent?.of === "number" && typeof k.back?.[k.sent.of] === "string") k.sent = { id: k.sent.id, text: k.back[k.sent.of] };
  drafts.set(k.id, { host: k.host, key: k.key, thread: { ...newThread(k.id, named ? k.title : "New chat"), artifacts: k.artifacts, closed: k.closed }, choice: k.choice, chosen: Number.isFinite(k.chosen) ? k.chosen : undefined, ...(k.offered === "yet" || k.offered === "said" ? { offered: k.offered } : {}), making: false, named, ...(typeof k.typed === "number" ? { typed: k.typed } : {}), ...(typeof k.made === "string" ? { made: k.made } : {}), ...(Array.isArray(k.tags) ? { tags: k.tags.filter((t: unknown) => typeof t === "string") } : {}), ...(typeof k.handle === "string" ? { handle: k.handle } : {}), ...(typeof k.sent?.id === "string" && typeof k.sent.text === "string" ? { sent: k.sent } : {}), ...(others.length ? { others: Object.fromEntries(others) } : {}) });
  const d = drafts.get(k.id)!, queue = waits.filter((x) => !x.taken);
  if (queue.length) { d.queue = queue; showWaits(d); }
  if (words.length) { d.back = words; for (const t of words) if (!timesIn(unsentIn(k.id), t)) addUnsent(k.id, t); }
  return true;
}
const waitsIn = (k: any): Waiting[] => (Array.isArray(k?.queue) ? k.queue.filter((x: any) => typeof x?.id === "string" && typeof x.text === "string" && (typeof x.at === "number" || !!x.taken)) : []);
/** What waits in a new chat, for its record; and what's back in its box, till it isn't there any more. */
function waitingOf(d: Draft): { queue?: Waiting[]; back?: string[] } {
  const id = d.thread.id, back = d.back?.filter((t) => unsentIn(id).includes(t) && (!!timesIn(unsentIn(id), t) || !allStored(id)));
  d.back = back?.length ? back : undefined;
  return { ...(d.queue?.length ? { queue: d.queue } : {}), ...(d.back ? { back: d.back } : {}) };
}
/** The press of each that waits since this page was loaded, by its id. */
const presses = new Map<string, Pressed>();
/** A new chat with messages that wait: they're in it, in their order, and name it. */
function showWaits(d: Draft) {
  const l = d.queue ?? [];
  d.thread.entries = l.map((x) => ({ kind: "user" as const, id: x.id, text: x.text, mode: "sent" as const, time: x.at, ...(d.making && x.id === d.sent?.id ? {} : { doubt: true as const }) }));
  if (!d.named) d.thread.title = l.length ? titleFrom(l[0].text).title : "New chat";
}
/** The messages of new chats made on their hosts since that the record of those on their way (HOST_SENT) had no room for:
 *  kept with the new chats, for the chat they're for, till it has. */
const handed = new Map<string, { host: string; chat: string; rest: Waiting[]; row: Record<string, unknown> }>();
// (a row without the words of one still on its way doesn't have it)
const inSent = (id: string) => readSent().some((x) => x.id === id && (!!x.text || !!x.done || !!x.taken));
/** They're that chat's from here on, wherever this page goes: its host is asked for each by its id, or is sent it. */
function handOn(id: string, host: string, chat: string, l: Waiting[], row: Record<string, unknown> = {}) {
  const at = Date.now(), its = l.filter((x) => !inSent(x.id));
  if (its.length) writeSent([...readSent().filter((x) => !its.some((y) => y.id === x.id)), ...its.map((x, i): KeptSent => ({ of: writer(), host, chat, id: x.id, text: x.text, at, ...(x.taken ? { taken: true, alone: true } : { doubt: at + i }) }))]);
  const rest = its.filter((x) => !inSent(x.id));
  if (rest.length) handed.set(id, { host, chat, rest, row });
}
function handedOver(k: any): boolean {
  if (handed.has(k.id) || became.has(k.id)) return false;
  became.set(k.id, k.to);
  handOn(k.id, k.host, k.to, waitsIn(k), { ...Object.fromEntries(unknownIn(k)), ...(typeof k.typed === "number" ? { typed: k.typed } : {}) });
  const l = live.get(k.host)!, words = unsentIn(k.id);
  restoreSent();
  for (const x of handed.get(k.id)?.rest ?? []) {
    if (known.has(x.id)) continue;
    known.add(x.id);
    if (x.taken) { l.chats.keepTaken(k.to, x.text, x.id); if (!timesIn(unsentIn(k.to), x.text)) addUnsent(k.to, x.text); }
    else l.chats.unanswered(k.to, x.text, x.id, x.at, undefined, true, undefined, ++sends);
  }
  // (what was typed for it while it was made)
  if (words.trim()) { if (!timesIn(unsentIn(k.to), words)) addUnsent(k.to, words); putDraft(k.id, "", true); }
  return true;
}
/** One that has waited for so long isn't sent before the person says so. */
const WAITS_ASK_MS = 86_400_000, asksFirst = (x: Waiting) => Date.now() - x.at > WAITS_ASK_MS;
/** The host is there: the new chats with messages for it are made, each with those that wait in it. */
function goWaiting(l: Live) {
  if (!begun || over || !l.link.client || l.gen !== l.link.gen || updatesOf(l.link).holds()) return;
  for (const d of [...drafts.values()]) if (live.get(d.host) === l && !d.making && d.queue?.length && !asksFirst(d.queue[0])) void first(d, d.queue[0].text, presses.get(d.queue[0].id), d.queue[0]);
}
/** One of them isn't to be sent: its words are in the box. While the chat is made for the first of them, that one can't be
 *  had back; the others can, till they're the chat's (first()). */
function dontSend(d: Draft, mid: string) {
  const x = d.queue?.find((x) => x.id === mid), l = live.get(d.host);
  if (!x || drafts.get(d.thread.id) !== d || (d.making && mid === d.sent?.id)) return;
  d.queue = d.queue!.filter((y) => y !== x);
  toBox(d, [x]); showWaits(d); keepDrafts(); renderAll();
  if (l) goWaiting(l);
}
/** Whether what's stored of the new chats has it. */
const isKept = (mid: string) => readNew().some((x) => waitsIn(x).some((w) => w.id === mid));
function toBox(d: Draft, l: Waiting[]) { for (const x of l) { (d.back ??= []).push(x.text); back(d.thread.id, x.text, ++sends); } }
/** Only a choice changes this clock. A save on closing, or typing in another chat, must
 *  never make an old choice newer than the one in the other copy. An agent or a model chosen is what it keeps, whatever
 *  its host says is ready later (`offered`: only what its agent may do was chosen, or its folder). */
function chooseDraft(d: Draft, choice: Choice, offered?: Draft["offered"]) {
  d.choice = choice;
  d.offered = offered;
  d.chosen = Math.max(Date.now(), (d.chosen ?? 0) + 1);
  keepDrafts();
}
/** A copied tab can have the full setup while the newer choice is in a compact record.
 *  Conversely, a failed write can leave the newest choice in this tab alone. */
function together(x: Kept, k: Kept): Kept {
  const full = k.alone && k.page === x.page ? k : x.only ? { ...k, ...x, key: x.key ?? k.key, made: x.made ?? k.made } :
    !x.sent && (k.sent?.text.length ?? 0) > 16384 ? { ...x, sent: k.sent } : x;
  if (!x.choice || !k.choice) return { ...full, choice: x.choice ?? k.choice, offered: (x.choice ? x : k).offered };
  const newer = (k.chosen ?? 0) - (x.chosen ?? 0);
  // Older pages didn't date choices. On a tie the shared record has the last
  // agent, model and folder. Only a stricter mode for that same agent carries over.
  const rank = (c: Choice) => {
    const mode = c.mode ?? c.kept?.mode;
    if (typeof mode !== "string" || !mode || mode === "bypassPermissions" || mode === "danger-full-access/never") return 0;
    if (mode.includes("/")) {
      const [box, approval] = mode.split("/");
      return (box === "read-only" ? 8 : box === "workspace-write" ? 4 : 0) +
        (approval === "never" ? 3 : approval === "untrusted" ? 2 : 1);
    }
    return mode === "dontAsk" ? 7 : mode === "default" ? 6 : mode === "plan" ? 5 : 1;
  };
  if (newer === 0 && k.choice.agent === x.choice.agent && rank(k.choice) > rank(x.choice)) {
    return { ...full, choice: { ...x.choice, mode: k.choice.mode, kept: k.choice.kept }, chosen: x.chosen, offered: x.offered };
  }
  const latest = newer > 0 ? k : x;
  return { ...full, choice: latest.choice, chosen: latest.chosen, offered: latest.offered };
}
function restoreDrafts() {
  let l: unknown = null;
  try { l = JSON.parse(sessionStorage.getItem(DRAFT) ?? "null"); } catch {}
  const all = new Map(readNew().map((x) => [x.id, x])), worded = wordsKept();
  for (const k of Array.isArray(l) ? l : []) {
    if (typeof k?.id !== "string") continue;
    const x = all.get(k.id);
    // (a tab closed and opened again: another took this chat over meanwhile, and has it)
    if (x && k.page && x.page !== k.page && !(k.alone && (k.from === x.page || before.has(x.page)))) continue;
    // (…or has sent it, or deleted it)
    if (!x && k.page && !k.alone && !worded(k.id)) continue;
    if (k.page && !before.has(k.page)) unsure.set(k.id, k); else restore(x ? together(x, k) : k);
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
  const others = () => { const l = readNew(), ids = new Set(l.map((x) => x.id)); return [...l.filter((x) => x.page !== page), ...[...unsure.values()].filter((k) => !ids.has(k.id))].filter((x) => !drafts.has(x.id)); };
  if (!others().length) return;
  const at = linkEpoch();
  let wait = 0;
  const look = async () => {
    const free = await closed();
    if (over || linkEpoch() !== at) return;
    const now = Date.now(), worded = wordsKept(), mine: Kept[] = [], old = new Set<string>(), n = unsure.size;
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
      // (in full there, as it was last; a long message on its way is in this tab's alone)
      else if (k && (k.page === x.page || k.from === x.page)) mine.push(together(x, k));
      else if (x.to !== undefined) mine.push(x);
      else if (hasWords(x) || worded(x.id)) {
        // Older compact records had no choice. Ask before edits in that case. A saved choice goes through
        // first() unchanged, so a host that refuses its mode or folder returns the words to the box.
        const draft = x.only ? { ...x, key: x.key ?? x.id, choice: x.choice ?? { agent: "claude" as const, mode: "default" }, artifacts: [] } : x;
        mine.push(draft);
      } else if (x.only || x.at < now - NEW_DAYS * 86_400_000) old.add(x.id);
    }
    const typed = (x: Kept) => x.typed ?? begunAt(x.id);
    const took = mine.sort((a, b) => typed(a) - typed(b)).filter(restore);
    for (const l of live.values()) goWaiting(l);
    if (!took.length && !old.size) { if (unsure.size < n) keepDrafts(); return; }
    keepDrafts(old);
    earlyDrafts(isHere);
    redraw();
    goWanted();
  };
  try { await (navigator.locks ? navigator.locks.request("sb-new-chats", { signal: AbortSignal.timeout(8000) }, look) : look()); } catch { if (again < 2) wait ||= SETTLE; }
  if (!wait) return;
  const next = new Promise<void>((r) => setTimeout(() => { if (over) r(); else void takeLeft(again + 1).finally(r); }, wait));
  if (wait < 60_000) retry = next;
}
/** Another page has one of these now (two that opened at once, or this one was asleep for long): it's that one's. */
function yielded() {
  const whose = new Map(readNew().map((x) => [x.id, x.page])), lost = [...drafts].filter(([id, d]) => takenByAnother(id, whose.get(id)) && !d.making && (!d.thread.entries.length || !!d.queue?.length)).map(([id]) => id);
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
    if (!byHand.has(id)) takeTheirs(id, l);
    const its = new Set([...l.chats.chats.map((c) => c.id), ...l.chats.opened()]);
    unknow(l);
    for (const k of its) gone(k, r ? undefined : l.chats.thread(k));
    for (const k of unsure.values()) if (k.host === id) { unsure.delete(k.id); its.add(k.id); }
    l.off(); live.delete(id); changed = true;
    l.forgotten.abort();
    if (r) continue;
    for (const c of l.chats.archived) its.add(c.id);
    // (its host forgotten: its chats' words go, those of a new chat not made there yet too, and what waited to be kept)
    for (const [k, d] of drafts) if (d.host === id) { gone(k, d.thread); drafts.delete(k); its.add(k); }
    for (const k of its) { draftsPending.delete(k); forgetWay(k); }
    if (known) forgetKept(id, false, (k) => its.has(k) || (!now.size && isNewHostChat(k)), byHand.has(id));
  }
  for (const [id, r] of now) {
    if (live.has(id)) continue;
    changed = true;
    const link = linkOf(r), updates = updatesOf(link);
    // (drawn again only for another answer: it tells of the connection too, and before this page has begun to catch up on it)
    const facts = factsOf(link), saysNow = () => JSON.stringify([facts.programs, facts.old]);
    let says = saysNow();
    const onFacts = () => { const now = saysNow(); if (now !== says) { says = now; redraw(); } };
    const proxy = callerOf(link);
    // (of one taken back in another tab: where the person is)
    const said = (was: "begun" | "ran" | "old", theirs?: boolean) => { if (!theirs || !document.hidden) toast(toldWords(r.name, was), 8000); };
    // (a tab the person looks at goes first when several would give a message back)
    const l: Live = { record: r, link, chats: new HostChats(proxy, { less: true, list: () => listed(l), change: (c) => drawn(l, c), put: (c) => putIn(l, c), stays: (c) => c === state.current && !past.thread() && !inEnd($("#log")), landed: (c, text) => landed(c, text), back: (c, text, at, sent, mid) => back(c, text, at ?? ++sends, sent, mid), unsent: () => toast(`Your message never reached ${r.name}: it's back in its chat's box.`, 8000), begun: (_c, _t, theirs, was) => said(was, theirs), old: (_c, _t, theirs) => said("old", theirs), sign: (p, at, text) => sign(p, { host: r.id, hostKey: l.record.key, ...at }, text, (of) => wordsKey(of, r.id)), shared: { fates, stay: keepStay, stays: staying, behind, failed: (p) => { if (!over && hostRecords().some((x) => x.id === id && x.paired === l.record.paired)) keepFailed({ of: p.of, host: id, chat: p.conversation, id: p.id, text: p.text, sent: p.sent, signed: p.press?.stamp, alone: true }); }, asks: (p) => { if (hostRecords().some((x) => x.id === id && x.paired === l.record.paired)) keepAsked({ of: p.of, host: id, chat: p.conversation, id: p.id, text: p.text, at: p.at, steer: p.steer, turn: p.turn, passed: p.passed, signed: p.press?.stamp }); }, claim: async (m, asked) => { if (document.hidden && !asked) await new Promise((f) => setTimeout(f, 400)); return over ? { how: "busy" } : claim(m); }, share: (p, how) => fated(l, p, how) } }), models: modelsFrom(readJson<Record<string, unknown>>(HOST_MODELS, {})[id]), open: null, call: proxy.call as Call, forgotten: new AbortController(), gen: 0, catching: null, asking: null, listed: false, known: new Set(), doubted: new Map(), off: () => {} };
    const has = written();
    if (Array.isArray(lists[id])) l.chats.asKept(lists[id].filter((c: Listed) => c && typeof c.id === "string" && (!c.bare || has(c.id)) && !(c.missing && c.archived === undefined)).map((c) => ({ ...c, running: undefined as unknown as boolean, approvals: undefined }))); // (whether a turn runs isn't known till its host says so: a quiet one isn't taken for cut off)
    const onNotify = (m: string, p: unknown) => {
      l.chats.notify(m, p);
      if (m === "chat.event") { const e = (p as { event?: unknown } | null)?.event; past.event(e); heardEvent(e, nameOf); }
      if (m === "chat.models") { l.said = true; modelsOn(l, p); redraw(); }
      // (a program installed or signed in there: it may have more to say. Asked already, the answer may be from before)
      if (m === "accounts.changed") { if (l.asking) l.again = true; else askModels(l); }
    }, onLetGo = () => letKeptGo(l), onState = () => {
      if (!link.client) l.heard = false;
      void catchUp(l);
      redraw();
      for (const f of placesChanged) f();
    }, onAnswers = () => {
      // (also beside a catching up under way: what got no answer in it is read again now, not once it has ended)
      const p = l.chats.recheck();
      if (!l.catching) l.catching = p.finally(() => caughtUp(l));
      if (up && hostOf(state.current) === l) sayUnread();
    };
    link.notify.add(onNotify); link.state.add(onState); link.tried.add(redraw); link.letGo.add(onLetGo); updates.told.add(redraw); facts.heard.add(onFacts); link.answers.add(onAnswers);
    const clonesOff = cloneHost(id, link), awaysOff = awayHost(r, link), needsOff = awayBrowser(r, link);
    l.off = () => { clearTimeout(l.room); clonesOff(); awaysOff(); needsOff(); link.notify.delete(onNotify); link.state.delete(onState); link.tried.delete(redraw); link.letGo.delete(onLetGo); updates.told.delete(redraw); facts.heard.delete(onFacts); link.answers.delete(onAnswers); };
    link.busy = () => l.chats.chats.filter((c) => c.running).length;
    live.set(id, l);
    keepRoom(l);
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
  for (const m of [looked, arts, loads, came, arrived, waits, restored, marksKept]) m.delete(id);
  past.gone(id);
  seenIn(id);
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
  const kept = archivedAt(was);
  if (kept) {
    forgetAnswers(was);
    leave(listOf(kept.record.id)[0]);
    if (!archiving.has(was)) toast(`That chat was archived from another browser. It's under "Archived", at the end of the chat list.`, 6000);
    return;
  }
  forgetAnswers(was, !missing(was));
  if (deleting.has(was)) { goOn(was); return; }
  // (what was on its way to it too: whether it went isn't known)
  const left = [...[...held].filter((x) => nowId(x.id) === was).map((x) => x.text), draftOf === was ? editor.value.trim() : "", ...typed].filter(Boolean).join("\n\n"), typing = !!document.activeElement?.closest("#editor");
  leave();
  if (typing) (document.activeElement as HTMLElement | null)?.blur();
  for (const x of held) if (nowId(x.id) === was) told.add(x.at);
  if (fileMode && !left) return;
  if (left && words) unsentWords(left);
  else toast(live.size && words ? "That chat isn't on its computer any more: it was deleted there, or that computer was forgotten here." : "That chat is no longer in this browser.", 5000);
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
  d.append(el("p", { className: "muted", textContent: "It was removed, or its computer was forgotten here. What you wrote may not have been sent:" }), box,
    el("div", { className: "row" }, el("button", { type: "button", className: "primary", textContent: "Copy", onclick: () => void copyText(() => box.value, "Copied your message") }), el("button", { type: "button", textContent: "Close", onclick: () => d.close() })));
  d.showModal();
  // (in the words, not on a button: a person still typing closes nothing)
  box.focus();
}
/** A host's open models, as it has them now. (`fresh`: with what's left on that one's key now.) */
async function openOn(l: Live, fresh?: string): Promise<void> {
  const m = await readModels(l.call, fresh);
  if (m === undefined) return;
  const was = JSON.stringify(l.open), first = !l.opens;
  l.opens = true;
  if (first && JSON.stringify(m) === was) redraw();
  if (JSON.stringify(m) === was) return;
  const id = state.current, gone = hostOf(id) === l && hostAgents.modelGone(id);
  l.open = m;
  redraw();
  // (its last turn offers another model then, or a retry again)
  if (hostOf(id) === l && state.current === id && hostAgents.modelGone(id) !== gone) renderThread();
}
/** the turns that said that their model isn't on their host any more, and the models this page didn't know: asked for since */
const goneSaid = new Set<string>();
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
  if (l.asking) return;
  l.said = false;
  // (while the connection moves to a better way, an answer may come on the old one after newer word on the new one, and
  //  would take the thinking levels away again: told something since it was asked, it's asked once more instead)
  l.asking = l.chats.models().then((m) => { if (l.said) l.again = true; else if (m) { modelsOn(l, m); redraw(); } if (!m && !l.models) roomOver(l); over(); }, over);
}
/** How long the header keeps that room: Claude Code is started there to say its level. */
const SAYS_MS = 4000;
function keepRoom(l: Live) {
  if (l.none || defaultLevel(l.models, "claude", undefined)) return;
  // (its models are known from before, not their level: the words are there without a gap, the room behind them)
  if (l.models) { if (l.room === undefined) l.none = true; return; }
  clearTimeout(l.room);
  l.room = setTimeout(() => roomOver(l), SAYS_MS);
}
function roomOver(l: Live) {
  if (l.room === undefined) return;
  clearTimeout(l.room);
  l.room = undefined;
  // (not in time: its room is behind the words then, till the page is left)
  l.none = !!l.link.client;
  redraw();
}
/** The words the header will have after "Claude Code" (and its model, once that's known), as far as can be told: what
 *  another host said, else Claude Code's own default. Never shown: only their room is kept. */
function restOf(l: Live, c: Choice, on: { model: string; effort: string }): string {
  if ((l.room === undefined && !l.none) || c.agent !== "claude" || (on.model && on.effort) || stateOf(l) === "off" || (l.models && !l.models.claude.efforts.length)) return "";
  const other = Object.values(readJson<Record<string, unknown>>(HOST_MODELS, {})).map(modelsFrom).find((m) => m?.claude.models[0]?.defaultEffort) ?? null;
  return `${on.model ? "" : ` · ${other?.claude.models[0].name ?? CLAUDE_MODELS[0][1]}`} · ${on.effort || defaultLevel(other, "claude", c.model) || "medium"}`;
}
/** After the connection (re)opened: the list, each open chat's events since, and what may be chosen. */
function catchUp(l: Live): Promise<void> {
  if (l.catching) return l.catching;
  if (!l.link.client || l.gen === l.link.gen) return Promise.resolve();
  l.gen = l.link.gen;
  keepRoom(l);
  // (what may be chosen is asked beside it: a slow answer holds up no message. Asked already, on a connection it moved
  //  from: what it told meanwhile may have gone by)
  if (l.asking) l.again = true; else askModels(l);
  void openOn(l);
  l.catching = l.chats.resume().finally(() => caughtUp(l));
  return l.catching;
}
function caughtUp(l: Live) {
  l.catching = null;
  if (l.link.client && l.gen !== l.link.gen) return void catchUp(l);
  goWaiting(l);
  redraw();
  // (its rows too: a message in doubt can be sent again from now on, and they may have been drawn before this)
  if (up && hostOf(state.current) === l) schedule();
}
/** The host's connection, opened again if it dropped; false (and said) when it can't be. */
async function ensure(l: Live): Promise<boolean> {
  if (live.get(l.record.id) !== l) return false; // (forgotten, or paired anew: never reached by what was before)
  // (it restarts to update: no error, and it's back by itself)
  if (!l.link.client) await updatesOf(l.link).over();
  if (!l.link.client) await openLink(l.record, l.link);
  if (!l.link.client) { toast(`Not connected: ${whyAway(l.record.name, l.link.down)}`, 5000); redraw(); return false; }
  await catchUp(l);
  return true;
}
/** the page has drawn its first chat: before that (it still opens its files) only the list is drawn here */
let up = false;
// (nothing at all while the page's modules still load (left.ts ran): what draws isn't there yet, and the start draws it)
/** what the turn running in the chat shown says of its host, as it was last drawn */
let lostSaid: string | null = null;
const redraw = () => { if (!ran) return; noticed(); offerAgain(); for (const f of panels) f(); renderSidebar(); if (!up) return; const lost = JSON.stringify([hostAgents.lost(state.current), insteadNow(), hostAgents.goesTo(state.current)]); if (lost !== lostSaid) { lostSaid = lost; renderThread(); } const its = hostAgents.label(state.current); if (its) { renderHeader(); renderComposer(); sayUnread(); } syncQuestions(); syncApprovals(); syncUse(); if (its) askBar(current()); };

function listed(l: Live) {
  const first = !l.listed;
  l.listed = l.heard = true;
  const lists = readJson<Record<string, Listed[]>>(LISTS, {}), had = lists[l.record.id];
  // (removed there, from here or elsewhere, since this browser last had the list; or made since this list was: another
  //  tab may have heard of it first. So the host is asked again before anything of one is let go, and it's in the kept
  //  list till then)
  const there = new Set(l.chats.chats.map((c) => c.id)), was = new Map((Array.isArray(had) ? had : []).filter((c) => typeof c?.id === "string").map((c) => [c.id, c]));
  // (one that was archived isn't gone: nothing kept of it here goes, and it's in the kept list, marked. Another tab may have
  //  marked it there before this one heard: from this one it goes now)
  const off = new Set(l.chats.archived.map((c) => c.id));
  const left = [...new Set([...was.keys(), ...l.known])].filter((c) => !there.has(c) && !(off.has(c) && !l.known.has(c) && was.get(c)?.archived !== undefined));
  l.known = there;
  for (const c of [...left, ...off]) writeAnswers(c);
  for (const c of off) l.doubted.delete(c);
  // (a host from before archiving, put back: it can't say of one that it's archived, so what isn't in its list may be. What
  //  the person wrote for it stays, and so its place in the kept list)
  const has = written(), stay = l.chats.can.has("archive") ? [] : left.flatMap((c): Listed[] => { const w = was.get(c); return w && !l.doubted.has(c) && (w.archived !== undefined || has(c)) ? [{ ...w, missing: true }] : []; }), stays = new Set(stay.map((c) => c.id));
  const ask = left.filter((c) => !l.doubted.has(c) && !off.has(c) && !stays.has(c));
  for (const c of ask) l.doubted.set(c, was.get(c) ?? null);
  lists[l.record.id] = keptList([...l.chats.chats.map(({ approvals: _, ...c }): Listed => (neverAsks(l.chats.modes[c.agent], c.mode) ? { ...c, noAsk: true } : c)), ...[...l.doubted].flatMap(([id, c]) => (c && !there.has(id) ? [c] : []))]).concat(keptAway(l), stay);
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
  for (const f of placesChanged) f();
  if (up) past.look();
  // (whether the shown chat's last turn can still be stopped, and how it ended, is the list's to say: dontGoOn, ended)
  const c = summaryOf(state.current), now = JSON.stringify([state.current, c?.cut ?? null, c?.stopped ?? null, c?.refused ?? null, !!c?.running, c?.agent, c?.model]);
  if (up && c && now !== cutDrawn) { cutDrawn = now; schedule(); }
}
let cutDrawn = "";
/** Chats missing from a host's list: once it has said so again, what's kept of them here goes (their words, pins, copies). */
async function letGo(l: Live, ids: string[]) {
  const failed = await l.chats.refresh();
  // (…but for the words of one that may be archived there, on a host that can't say so: listed)
  const has = written(), all = l.chats.can.has("archive"), old = new Set(all ? [] : [...l.doubted].flatMap(([c, x]) => ((x as Listed | null)?.archived !== undefined || has(c) ? [c] : [])));
  const sure = failed === null && live.get(l.record.id) === l ? ids.filter((c) => !old.has(c) && ![...l.chats.chats, ...l.chats.archived].some((x) => x.id === c)) : [];
  for (const c of ids) l.doubted.delete(c);
  if (!sure.length) return;
  for (const c of sure) { movePane(c); dropDraft(c); forgetAnswers(c, true); cache.drop(l.record.id, c); }
  unpin(...sure);
  const lists = readJson<Record<string, ChatSummary[]>>(LISTS, {}), k = lists[l.record.id];
  if (Array.isArray(k)) { lists[l.record.id] = k.filter((c) => !sure.includes(c?.id)); writeJson(LISTS, lists); }
}
/** A chat as the kept list has it. `bare`: its host let this browser go, and it's only known that there is one. `noAsk`: its
 *  agent never asked before it did something. `missing`: its host, from before archiving, doesn't list it: it may be
 *  archived there, or deleted. */
type Listed = ChatSummary & { bare?: true; noAsk?: true; archived?: number; missing?: true };
const missing = (id: string) => Object.values(readJson<Record<string, Listed[]>>(LISTS, {})).some((k) => Array.isArray(k) && k.some((c) => c?.id === id && c.missing));
const bareOf = <T extends ChatSummary & { archived?: number; missing?: true }>(c: T): T & Listed => ({ id: c.id, title: "", agent: c.agent, created: c.created, updated: c.updated, last: c.last, ...(c.archived === undefined ? {} : { archived: c.archived }), ...(c.missing ? { missing: true as const } : {}), bare: true }) as T & Listed;
/** The archived ones as the kept list has them: the latest, and each with words of the person's, however many there are. */
function keptAway(l: Live): Listed[] {
  const all = l.chats.archived, its: Listed[] = keptList(all);
  if (its.length === all.length) return its;
  const has = written(), there = new Set(its.map((c) => c.id));
  return its.concat(all.filter((c) => !there.has(c.id) && has(c.id)));
}
/** Which chats have something the person wrote here and hasn't sent, or may not have. */
function written(): (id: string) => boolean {
  const words = wordsKept(), sent = new Set(sentHere().filter((x) => !x.done).map((x) => x.chat));
  return (id) => words(id) || sent.has(id) || answersIn(id).length > 0;
}
/** The host itself said that this browser isn't one of its own any more (host-live.ts): what's kept here of its chats,
 *  its models and its files' names goes. What the person wrote and hasn't sent stays, and so its chat's place in the list,
 *  without its name; and a chat open in this page is there till the page is left. */
function letKeptGo(l: Live) {
  const host = l.record.id, lists = readJson<Record<string, ChatSummary[]>>(LISTS, {}), kept = lists[host], has = written();
  forgetSeen(host);
  // (what the desktop says of its agents too: once the host is forgotten, a chat that has left the list below is known here no more)
  goneWith(l.chats.chats.map((c) => c.id));
  l.models = null;
  cache.dropHost(host);
  searcher.drop();
  // (each by its id still: the words for one are its, and go if the host is forgotten)
  if (Array.isArray(kept)) { lists[host] = kept.filter((c) => typeof c?.id === "string").map(bareOf); writeJson(LISTS, lists); }
  l.chats.chats = l.chats.chats.flatMap((c) => (l.chats.thread(c.id) || loads.has(c.id) || c.id === state.current ? [c] : has(c.id) ? [bareOf(c)] : []));
  l.chats.archived = l.chats.archived.flatMap((c) => (has(c.id) ? [bareOf(c)] : []));
}
/** Whether a chat there has anything in it. */
const used = (l: Live, id: string | undefined) => !!id && !!l.chats.chats.find((c) => c.id === id)?.last;
/** the chat the address asked for as the page opened, when this browser had never heard of it: shown once its host has
 *  listed it, within a minute, if the person is still where the page opened, with nothing typed or sent since */
let wanted: { id: string; from: string; text: string; said: number; till: number } | null = null;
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
  soughtSaid = !live.size ? "The chat this link names is on a computer this browser isn't paired with. Pair it with that computer to see the chat."
    : away.length ? `The chat this link names isn't here. It may be on a computer that isn't connected now: ${away.join(", ")}.`
    : "The chat this link names isn't on any computer this browser is paired with: it was deleted, or its computer isn't paired here.";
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
    comesYet(id);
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
const want = (id: string) => { wanted = { id, from: state.current, text: unsentIn(state.current), said: current().entries.length, till: Date.now() + 60_000 }; };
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
  keepDrafts(); keepSent();
  begun = false; wanted = null; sought = soughtSaid = "";
  setOpening(null);
  sync();
  answers = null;
  const at = state.current;
  if (!session.chat(at)) { leave(); hiddenAt = { id: at, to: state.current }; }
  for (const d of document.querySelectorAll("dialog.host-page-dlg, dialog.host-chat-dlg, dialog.new-where, .tmenu")) d.remove();
}
function unpin(...ids: string[]) { const p = readJson<Pinned>(PINS, {}); if (ids.some((x) => p[x])) { for (const x of ids) delete p[x]; writeJson(PINS, p); } }
/** Its title: its host names one given none by the first words its person wrote in it. One from before that doesn't: then by
 *  them here, where this page has them. */
const titleOf = (c: ChatSummary) => c.title || byFirst(hostOf(c.id)?.chats.firstOf(c.id)?.text ?? "") || "New chat";
/** What its host says it's in, and its name for messages (none said by a host from before the list had them). */
const tagsOf = (c: ChatSummary) => (Array.isArray(c.tags) ? c.tags.filter((t) => typeof t === "string") : undefined);
const calledOf = (c: ChatSummary) => (typeof c.handle === "string" && c.handle ? c.handle : undefined);
/** An agent's name and what it's in, said to its host. */
async function putAt(l: Live, conversation: string, a: { handle?: string; tags?: string[] }, first = ""): Promise<string | null> {
  let r = await l.call("messages.set", { conversation, ...a });
  // (a host that names no agent by itself puts none without a name in a project: then it's named here, by its title or its
  //  first message, as a later host does; one of a chat that was removed is never free again, which only that host knows)
  if (r.error && a.tags?.length && !a.handle && !l.chats.chats.find((c) => c.id === conversation)?.handle) {
    const had = new Set(l.chats.chats.map((c) => c.handle)), c = summaryOf(conversation), base = nameFrom(c ? titleOf(c) : "") || nameFrom(byFirst(first));
    for (let n = 0; n < 5 && r.error; n++) { const handle = freeName(base, (x) => !had.has(x)); had.add(handle); r = await l.call("messages.set", { conversation, ...a, handle }); }
  }
  if (!r.result) return why(r);
  // (as its host has it now: left without a name, it gives it one from its title)
  const s = l.chats.chats.find((c) => c.id === conversation), its = (r.result as { agent?: { handle?: unknown; tags?: unknown } }).agent;
  if (s && its) l.chats.nowIn(conversation, its);
  void l.chats.refresh();
  return null;
}
const byFirst = (text: string) => (text.trim() ? titleFrom(text).title : "");
function leave(to?: string) { if (to && session.chat(to)) state.current = to; else { if (!state.threads.length) session.newThread(); state.current = state.threads.at(-1)!.id; } if (!fileMode) setOpenArtifact(lastOpen(current())); save(); if (up) renderAll(); else showDraft(); }

const keeping = new Map<string, ReturnType<typeof setTimeout>>();
function keep(l: Live, id: string) {
  if (keeping.has(id) || (l.chats.work === undefined && !toKeep(l, id))) return;
  // (one after the other: each goes by what the one before it kept)
  keeping.set(id, setTimeout(() => { keeping.delete(id); inTurn(id, () => store(l, id)); }, 1000));
}
const storing = new Map<string, Promise<void>>();
const inTurn = (id: string, f: () => Promise<void>) => { const p = (storing.get(id) ?? Promise.resolve()).then(f).catch(() => {}).finally(() => { if (storing.get(id) === p) storing.delete(id); }); storing.set(id, p); };
/** Each chat's marks (its Turns view, stars, unread marks) as this tab last read or kept them. */
const marksKept = new Map<string, ReaderState>();
/** …and the files open beside each as this tab last looked (open-files.ts): of the chat as it's here, so one made anew,
 *  with no files yet, lets go of none. */
const opens = new WeakMap<Thread, Open>();
const openIn = (t: Thread) => { let o = opens.get(t); if (!o) opens.set(t, (o = { seen: new Map() })); return o; };
/** The files to keep: this tab's now, and those a page that went had left for the chat. */
function filesIn(t: Thread): { files: FileMark[]; mine: string; left?: FileMark[] } {
  const o = openIn(t), mine = marksOf(t, o, Date.now());
  return { files: o.left ? merge(mine, o.left) : mine, mine: JSON.stringify(mine), left: o.left };
}
/** A file moved or deleted, in a chat open here (`f`): what's known of its files goes with them. */
function filesMoved(t: Thread, f: () => boolean): boolean {
  const o = openIn(t), now = marksMoved(t, marksOf(t, o, Date.now()), f, Date.now());
  if (now) o.seen = openBy(now, false).seen;
  return !!now;
}
/** What a page that went had left for a chat, for its next keeping. */
function filesLeft(host: string, id: string, t: Thread) { const l = leftFiles(host, id); if (l) { const o = openIn(t); o.left = merge(l, o.left ?? []); } return !!l; }
const setMarks = (t: Thread, r: ReaderState | undefined) => { if (r && Object.keys(r).length) t.reader = r; else delete t.reader; };
const sameMarks = (a: ReaderState | undefined, b: ReaderState | undefined) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
/** The chat as it's kept, while its host still has this browser. */
const toKeep = (l: Live, id: string) => {
  const k = live.get(l.record.id) === l && !l.link.removed ? l.chats.kept(id) : null;
  // A chat known to be empty can already have files open. Don't save a placeholder awaiting its messages.
  if (!k) return null;
  // Before chat.list, paths from the host still need its working folder.
  // Already placed files and the person's own opens needn't wait.
  if (k.last) return l.chats.work === undefined && k.thread.artifacts.some((a) =>
    a.turn_id && !a.location && (a.file || a.path || unplaced.has(a))) ? null : k;
  return k.thread.artifacts.length && summaryOf(id)?.last === 0 && !k.thread.artifacts.some(a => a.turn_id) ? k : null;
};
/** The page goes: what came a moment ago, not kept yet, or being kept. */
function keepNow() {
  // (asked for its host first, as keepMarks does)
  const now = new Map(hostRecords().map((r) => [r.id, r.paired]));
  for (const id of new Set([...keeping.keys(), ...storing.keys()])) {
    clearTimeout(keeping.get(id)); keeping.delete(id);
    const l = hostOf(id), k = l && toKeep(l, id);
    if (l && k && now.has(l.record.id) && now.get(l.record.id) === l.record.paired) cache.leave(l.record.id, id, k, filesIn(l.chats.thread(id) ?? k.thread).files);
  }
}
async function store(l: Live, id: string) {
  const k = toKeep(l, id);
  if (!k) return;
  const t = l.chats.thread(id) ?? k.thread;
  filesLeft(l.record.id, id, t);
  setMarks(k.thread, takeMarks(l.record.id, id, k.thread.reader));
  const mine = k.thread.reader ?? {}, f = filesIn(t), now = await cache.put(l.record.id, id, k, marksKept.get(id) ?? {}, f.files), o = openIn(t);
  if (now) { o.kept = f.mine; if (o.left === f.left) o.left = undefined; }
  marked(l, id, mine, now);
}
/** Marked by the person: in this browser's copy at once, or with the chat if there's none yet. */
function mark(l: Live, id: string) {
  inTurn(id, async () => {
    const mine = l.chats.thread(id)?.reader ?? {}, now = await cache.mark(l.record.id, id, mine, marksKept.get(id) ?? {});
    if (now) marked(l, id, mine, now); else keep(l, id);
  });
}
function marked(l: Live, id: string, mine: ReaderState, now: ReaderState | null) {
  const t = l.chats.thread(id);
  if (!now || !t || live.get(l.record.id) !== l) return;
  marksKept.set(id, now);
  // (what another tab marked: here too)
  const r = mergeReader(mine, t.reader ?? {}, now);
  if (sameMarks(r, t.reader)) return;
  setMarks(t, r);
  if (up && id === state.current) schedule();
}
/** The page goes: what was marked a moment ago, or opened or closed beside a chat, not kept yet. */
function keepMarks() {
  const now = new Map(hostRecords().map((r) => [r.id, r.paired])), left: LeftMarks[] = [];
  for (const [host, l] of live) if (now.has(host) && now.get(host) === l.record.paired) for (const id of l.chats.opened()) {
    const mine = l.chats.thread(id)?.reader ?? {}, base = marksKept.get(id) ?? {};
    const t = l.chats.thread(id), f = t && toKeep(l, id) ? filesIn(t) : null, files = f && (f.left || f.mine !== (openIn(t!).kept ?? "[]")) ? f.files : undefined;
    if (files || !sameMarks(mine, base)) left.push({ host, chat: id, page, base, mine, ...(files ? { files } : {}) });
  }
  leaveMarks(left);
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
      if (a.location) delete a.left;
      continue;
    }
    const p = a.location || !a.turn_id ? undefined : a.path ?? unplaced.get(a);
    if (!p) continue;
    delete a.path;
    // (the host hasn't said that folder yet: once it has)
    if (work === undefined) { unplaced.set(a, p); continue; }
    unplaced.delete(a);
    if (typeof work === "string" && a.id.startsWith("host:")) { a.location = place; a.path = `${work.replace(/\/+$/, "")}/${p.replace(/^\/+/, "")}`; a.body = ""; delete a.left; }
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
const outside = (l: Live, a: Artifact) => { if (!a.body && !a.left) { a.kind = "markdown"; a.body = `This file is on ${l.record.name}, outside the files it shares with this browser. Ask the agent there for a copy in its home folder to open it here.`; } };
const unplaced = new WeakMap<Artifact, string>();
// A chat shown before its files arrive. Keep the choice through a broken connection, but only
// until another view or a file is chosen, even if the person closes it again before the reply.
let firstPane: { chat: string; place: number; pane: number } | null = null;
let paneChat = "";
function waitForPane(t: Thread) {
  if (paneChat === t.id) return;
  paneChat = t.id;
  firstPane = !fileMode && !overPlace() && delegateUi?.showing() == null && isHostChat(t.id) && !t.artifacts.length && openArtifact === null && !hostOf(t.id)?.chats.lastOf(t.id)
    ? { chat: t.id, place: placeMoves(), pane: paneChanges } : null;
}
function firstFiles(t: Thread, off = false) {
  const wanted = firstPane;
  // (its files of before what's here of it are on their way, unless its host can't be reached (`off`))
  if (wanted?.chat !== t.id || (!off && hostOf(t.id)?.chats.listing(t.id))) return;
  firstPane = null;
  if (t.id === state.current && !fileMode && !overPlace() && wanted.place === placeMoves() && wanted.pane === paneChanges) setOpenArtifact(lastOpen(t));
}
/** A chat changed: its files are the host's, a new one of the running turn is shown, and it's drawn if it's the one shown. */
function drawn(l: Live, id: string) {
  const t = l.chats.thread(id);
  if (!t) return;
  placed(l, t);
  const had = firstPane?.chat === id ? undefined : arts.get(id), turn = runningTurn(t);
  if (!l.chats.problem(id)) firstFiles(t);
  arts.set(id, new Set(t.artifacts.map(seenAs)));
  if (had && turn && id === state.current && !fileMode && !paneShut(id)) { const a = t.artifacts.findLast((x) => !had.has(seenAs(x)) && x.turn_id === turn.turn_id); if (a) setOpenArtifact(a.id); }
  keep(l, id);
  if (up && id === state.current) schedule();
}

/** What's read before what's here of a chat put there (`f`), its files in their places. */
const putIn = (l: Live, id: string) => (f: () => void) => {
  past.put(id, () => { f(); const t = l.chats.thread(id); if (t) { placed(l, t); arts.set(id, new Set(t.artifacts.map(seenAs))); } });
  keep(l, id);
};
/** Its host's connection, opened if it isn't: null, or why it can't be. */
const reached = async (l: Live) => (l.link.client || (await openLink(l.record, l.link, true)) ? null : `${l.record.name} can't be reached now`);
/** What its host left out of an event, put there: null, or why not. */
async function fill(id: string, seq: number): Promise<string | null> {
  const l = hostOf(id), no = l ? await reached(l) : "that chat is no longer here";
  return no ?? l!.chats.fill(id, seq).then((no) => { if (no === null) keep(l!, id); return no; });
}
/** More of a chat of which only the end is here: all of it, some, or back to a turn's beginning. Null, or why not. */
async function more(id: string, how?: { turn: string } | "some"): Promise<string | null> {
  const l = hostOf(id), far = past.blank(id);
  // (only looked at far back so far: the chat itself is begun)
  if (l && far) await past.begin(id);
  if (!l?.chats.isPart(id)) return l && far ? l.chats.problem(id) ?? (l.chats.lastOf(id) ? null : "its computer can't be reached now") : null;
  const no = await reached(l);
  if (no !== null) return no;
  if (!how) return l.chats.whole(id, putIn(l, id));
  if (how === "some") return l.chats.earlier(id, putIn(l, id), 300_000);
  // (what's here begins in the middle of its first turn, or before that turn altogether)
  const lacks = () => l.chats.isPart(id) && l.chats.thread(id)!.entries.filter((e) => e.kind === "turn").findIndex((e) => e.kind === "turn" && e.turn_id === how.turn) < 1;
  for (let n = 300_000; lacks(); n = Math.min(2 * n, 4 << 20)) { const no = await l.chats.earlier(id, putIn(l, id), n); if (no !== null) return no; }
  return null;
}
/** The messages with definitions of macros up to an event of a chat (`from`: what's here begins after it), by chat. */
const defs = new Map<string, { from: number; texts: string[] }>();
function defines(id: string): string[] {
  const l = hostOf(id), from = l?.chats.part(id)?.from ?? 0, had = defs.get(id);
  // (one far behind may begin further on than it did)
  if (!l?.link.client || !from || !l.chats.can.has("end") || (had && had.from >= from)) return had?.texts ?? [];
  const mine = { from, texts: had?.texts ?? [] };
  defs.set(id, mine);
  const again = (ms: number) => void setTimeout(() => { if (defs.get(id) !== mine) return; mine.from = 0; if (id === state.current) defines(id); }, ms);
  void (async () => {
    // (which part of its message each is in, as a steer splits it)
    const at = new Map<number, number>();
    let all = true;
    for (const query of DEFINES) {
      const r = await callerOf(l.link).call("chat.search", { conversation: id, query, matchCase: true, wholeWord: false }), a = r.result as { hits?: unknown; reading?: unknown } | undefined;
      // (asked again a while later: a search the person began took its place, or the host can't now)
      if (!Array.isArray(a?.hits)) { again(10_000); return; }
      if (a.reading) all = false;
      for (const h of a.hits) if (h?.field === "text" && Number.isSafeInteger(h.seq) && h.seq <= from) at.set(h.seq, Number.isSafeInteger(h.piece) ? h.piece : 0);
    }
    if (at.size > DEFS_MAX) { void more(id); return; }
    // (whole, however long: a definition may be anywhere in one. In the order they were said: the last one counts)
    const texts = await Promise.all([...at].sort((a, b) => a[0] - b[0]).map(async ([seq, piece]) => { const l = await past.message(id, seq); return l[piece] ?? l.join("\n\n"); }));
    if (defs.get(id) !== mine) return;
    mine.texts = texts;
    if (id === state.current && at.size) { typeset($("#log"), current()); typesetBoxAgain(); }
    // (its host hasn't read all of its chats yet, since it started: there may be more)
    if (!all) again(3000);
  })().catch(() => again(10_000));
  return mine.texts;
}
/** so many messages with definitions are read by themselves; with more, the whole chat is */
const DEFS_MAX = 100;
/** A chat's thread: what this browser kept of it at once, then the host's. */
function load(l: Live, id: string): Promise<void> { const p = loadIt(l, id).finally(() => { if (loads.get(id) === p) loads.delete(id); if (up && id === state.current) sayUnread(); }); loads.set(id, p); return p; }
const loads = new Map<string, Promise<void>>();
/** The chats whose copy here has been looked for. */
const read = new Set<string>();
async function loadIt(l: Live, id: string) {
  if (!looked.has(id)) {
    looked.add(id);
    const waiting = l.chats.thread(id), epoch = linkEpoch();
    const k = await cache.get(l.record.id, id, (kept) => {
      // The host went ahead. Only restore the files of this same chat, never its old messages.
      if (!waiting || linkEpoch() !== epoch || live.get(l.record.id) !== l || l.link.removed || l.chats.thread(id) !== waiting) return;
      if (!kept.thread.artifacts.some(a => !a.turn_id)) return;
      const chose = waiting.artifacts.some(a => !a.turn_id) || !!waiting.closed?.length;
      opens.set(waiting, openBy(kept.files, true));
      l.chats.adoptFiles(id, kept);
      placed(l, waiting);
      keep(l, id);
      if (up && id === state.current && !fileMode) {
        if (!chose && openArtifact === null) setOpenArtifact(lastOpen(waiting));
        renderAll();
      }
    });
    if (k && live.get(l.record.id) === l) {
      // (into the thread already shown, if it is; the host may have answered first: then only the files open beside it)
      const t = l.chats.thread(id);
      placed(l, k.thread);
      const late = !!l.chats.lastOf(id);
      marksKept.set(id, k.thread.reader ?? {});
      // (what a page that went had opened or closed meanwhile, too)
      const left = leftFiles(l.record.id, id), files = left ? merge(left, k.files) : k.files;
      if (left) Object.assign(k.thread, filesBy(k.thread, files));
      setMarks(k.thread, takeMarks(l.record.id, id, k.thread.reader));
      if (t) { l.chats.adopt(id, k); placed(l, t); } else l.chats.seed(id, k);
      opens.set(l.chats.thread(id) ?? k.thread, openBy(files, !left));
      if (left) keep(l, id);
      if (!sameMarks(l.chats.thread(id)?.reader, marksKept.get(id))) mark(l, id);
      if (late) keep(l, id);
      if (up && id === state.current) {
        if (k.thread.artifacts.length) firstFiles(current());
        renderAll();
        if (!late && !past.thread()) toPlace(id);
      }
    }
  }
  // (drawn by the page: a click on it has asked already (show))
  read.add(id);
  if ((l.link.refused && !l.link.opening) || !(await openLink(l.record, l.link, true))) { if (id === state.current && current().artifacts.length) { firstFiles(current(), true); if (up) renderAll(); } redraw(); return; }
  await catchUp(l);
  const t = await l.chats.open(id);
  // (this browser had no copy of it)
  if (filesLeft(l.record.id, id, t)) keep(l, id);
  setMarks(t, takeMarks(l.record.id, id, t.reader));
  if (up && id === state.current) { renderAll(); if (!past.thread()) placeCame(id); }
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
const lastChoice = (host: string): Choice | undefined => { const c = readJson<Record<string, Choice>>(LAST, {})[host]; return c && AGENT_NAMES[c.agent] ? (({ mode: _, folder: __, kept: ___, install: ____, ...rest }) => rest)(c) : undefined; };
function keepChoice(host: string, { mode: _, folder: __, kept: ___, install: ____, ...c }: Choice) { const all = readJson<Record<string, Choice>>(LAST, {}); all[host] = c; writeJson(LAST, all); }

const thereOf = (l: Live): There => { const f = factsOf(l.link); return { program: (a) => f.program(a), models: l.open?.models ?? null }; };
/** How what's chosen stands on its host: ready, or what it lacks. */
const standing = (l: Live | undefined, c: { agent: AgentKind; model?: string }): Standing => (l ? standingOf(thereOf(l), c) : { lacks: null });
/** Whose sign-in Claude Code or Codex has there: the account (by the name it was added under, when the program doesn't say
 *  whose), or how many there are to run on; "" when none, or not known. */
const signedAs = (l: Live | undefined, agent: AgentKind): string => { const its = l && agent !== "open" ? factsOf(l.link).program(agent)?.accounts.filter((a) => a.signedIn) ?? [] : []; return its.length > 1 ? `${its.length} accounts` : its[0]?.who || (its[0] && its[0].id !== "default" ? its[0].id : ""); };
/** …and which one to sign in, when it's there and none is (one that the host itself can't sign in: undefined). */
const toSignIn = (l: Live | undefined, agent: AgentKind) => { const p = l && agent !== "open" && standing(l, { agent }).lacks === "sign-in" ? factsOf(l.link).program(agent) : null; return p?.managed && hooks.hostSignIn ? { agent: p.agent, id: p.accounts[0].id } : undefined; };
const offer = (l: Live | undefined): Choice => (l ? offerOf(thereOf(l), lastChoice(l.record.id), l.chats.chats) : { agent: "claude" });
/** The new chats the person hasn't chosen for: what they're offered, as their hosts say what is ready there. Said once, it
 *  stays as they write, and with nothing written for as long as it can answer; a chat's first message goes to what is shown then. */
function offerAgain() {
  let changed = false;
  for (const d of drafts.values()) {
    const l = live.get(d.host);
    if (!d.offered || !l || d.making || d.made !== undefined || d.thread.entries.length) continue;
    const lacks = standing(l, d.choice).lacks;
    if (d.offered === "said" && (!lacks || unsentIn(d.thread.id).trim())) continue;
    // (all is said once both programs are found and their sign-ins known: else the one that answers first would stay)
    const facts = factsOf(l.link), whole = !!l.opens && (facts.old || (["claude", "codex"] as const).every((a) => { const p = facts.program(a); return p?.asking === false && p.accounts.every((s) => !s.asking); })), c = offer(l);
    if (whole && d.offered === "yet") d.offered = "said", changed = true;
    // (what it may do there, and its folder, are the person's, and stay with the agent they were for)
    if (c.agent === d.choice.agent) { if (c.model !== d.choice.model || c.effort !== d.choice.effort) d.choice = { ...d.choice, model: c.model, effort: c.effort }, changed = true; }
    else if (!d.choice.mode && !d.choice.kept) d.choice = { ...c, ...(d.choice.folder ? { folder: d.choice.folder } : {}) }, changed = true;
  }
  if (changed) keepDrafts();
}

/** The name for messages that a new chat will have if nobody gives it one: free on every host. */
function suggested(): string {
  const had = new Set([...[...live.values()].flatMap((l) => l.chats.chats.map((c) => c.handle)), ...[...drafts.values()].map((d) => d.handle)]);
  return freeName("", (n) => !had.has(n));
}
/** A new chat there, shown: its id. Null if it isn't: the person stayed where they were, or that computer is gone. */
async function create(host: string, project?: string, name?: string): Promise<string | null> {
  if (!live.has(host)) { noneTaken(); return null; }
  if (delegateUi.showing() !== null) delegateUi.close();
  const id = blankOn(host, project);
  takenAsNew(id);
  restored.add(id);
  { const d = drafts.get(id); if (d) d.handle = name || d.handle; }
  await show(id);
  // (one that was there already may have a file over it on a phone)
  if (state.current === id && uncoverChat()) renderAll();
  restored.delete(id);
  keepDrafts();
  // (one that was shown already may be offered another by now)
  if (state.current === id) redraw();
  if (state.current !== id || fileMode) { noneTaken(); return null; }
  editor.focus();
  // (words for a chat that wasn't made are in the next new one)
  void takeNew(id);
  return id;
}
/** A new chat for that host, not shown yet: its id. */
function blankOn(host: string, project?: string): string {
  // (one not written in yet, nor typed in, nor named or pinned by the person: that one)
  const pins = readJson<Pinned>(PINS, {});
  let d = [...drafts.values()].find((x) => x.host === host && x.tags?.[0] === project && !x.making && !x.named && !x.handle && !pins[x.thread.id] && !x.thread.entries.length && !unsentIn(x.thread.id).trim());
  if (!d) {
    const id = newHostChat();
    d = { host, key: id, thread: newThread(id, "New chat"), choice: offer(live.get(host)), offered: "yet", making: false, ...(project ? { tags: [project] } : {}) };
    drafts.set(id, d);
  }
  // (one from before: offered what is ready by now)
  else if (d.offered) d.offered = "yet";
  offerAgain();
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
    if (!put) throw new Error("its computer isn't in this browser any more.");
    const path = await put("message.md", new TextEncoder().encode(whole)), at = nowId(id), have = unsentIn(at);
    // (written on meanwhile: that stays, the line after it)
    if (have === whole) changeUnsent(at, 0, have.length);
    addUnsent(at, `File: \`${path}\``);
    // (the button that was pressed is gone: the keyboard is in the box again, to say more or send)
    if (state.current === at && (!document.activeElement || document.activeElement === document.body)) editor.focus();
  } catch (e) { toast(`Not attached: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 6000); }
  finally { hostAgents.attaching(id, false); }
}
/** The person's message in a chat on a host. */
function submit(id: string, text: string, mode: UserEntry["mode"]): boolean {
  if (mode === "note") { toast("A chat on a computer has no notes of its own yet.", 4000); return false; }
  const d = drafts.get(id), l = d ? live.get(d.host) : hostOf(id);
  if (!l) return false;
  if (text.length > MESSAGE_MAX) {
    toast(`This message has ${text.length.toLocaleString("en")} characters; at most ${MESSAGE_MAX.toLocaleString("en")} can be sent.`, 12_000, { label: "Attach it as a file", run: () => void asFile(id, text) });
    return false;
  }
  if (d?.making) { toast(`The chat is still being made on ${l.record.name}: send this once it is.`, 4000); return false; }
  // (sent: it's for whom the header names now, also where it has to wait for its host: no later offer takes its place)
  if (d?.offered) chooseDraft(d, d.choice);
  // (the press, kept where it can't go yet; a new chat has nothing in it)
  const pressed = (): Pressed => waited ?? { ...l.chats.press(id), ...(d ? { answered: { is: "none", at: 0, writing: false } } : {}) };
  // (nor while it's still read what the host has since the last message without an answer: that one may be in the box; nor
  //  while the host is being told of one taken back, which may have begun; nor while others are still coming back to the
  //  box: they go together, in order)
  // (nor to one that updates, while it's away; nor before that where it takes none till it's done)
  if (!l.link.client || updatesOf(l.link).holds() || (!d && (l.chats.telling(id) || l.chats.comingBack(id) || (l.chats.waitsForAnswer(id) && (l.catching || l.gen !== l.link.gen || loads.has(id)))))) { void once(l, id, text, mode, pressed()); return false; }
  // (behind those that wait there; where they ask first, it goes now, and they're in the box)
  if (d?.queue?.length) { const x = { id: l.chats.idFor(id, text), text, at: Date.now() }, asks = asksFirst(d.queue[0]); presses.set(x.id, pressed()); d.queue.push(x); keepDrafts(); if (!isKept(x.id)) staysTill(id, text, () => ended.has(x.id) || inSent(x.id) || isKept(x.id)); if (asks) void first(d, text, presses.get(x.id), x); else { showWaits(d); goWaiting(l); } return true; }
  if (d) { void first(d, text, pressed()); return true; }
  // (the id it goes with, known here: after a reload it's how the message is recognised if the host has it)
  const mid = l.chats.idFor(id, text), at = ++sends, sent = Date.now();
  // (one that waited for its host goes by the press of then)
  const press = waited ?? l.chats.press(id, text, mid);
  // (looked at only far back till now: it's begun to be loaded, with this in it: after the press, which had none of it)
  const far = past.blank(id);
  if (far) l.chats.seed(id, { thread: far, last: 0, turnSeq: 0 });
  const turn = mode === "steer" ? l.chats.turnIn(id) : undefined, free = hold(id, text, mid, mode === "steer", turn, press), place = l.chats.place(id), context = besideOf(l, l.chats.thread(id));
  let mine = true;
  // (in the storage from this moment, if the browser dies instead; with no room for it, its box's draft has it still)
  // (what its agent may do is being changed: it's the box's till that is known, for it may not go under what was so before)
  const asks = !!l.chats.changes(id), goes = (first: boolean) => keepGoing({ host: l.record.id, chat: nowId(id), id: mid, text, steer: mode === "steer", turn, signed: press.stamp }, first);
  press.signed = (s) => keepSigned(mid, s);
  known.add(mid); notStored(mid);
  if (asks) free.asks(true);
  if (mayKeep(l) && !goes(asks)) staysTill(id, text, () => ended.has(mid) || hasSent(mid, text));
  came.delete(id); // (what was in the box has gone with it)
  void (async () => {
    const not = () => { l.chats.notSent(place); if (!over && mayKeep(l)) keepFailed({ host: l.record.id, chat: nowId(id), id: mid, text, sent, signed: press.stamp, alone: true }); back(id, text, at, sent, mid); };
    const failed = (why: string) => { not(); if (updatesOf(l.link).holds()) void once(l, id, text, mode, press, turn); else toast(`Not sent: ${why}`, 6000); };
    if (!(await ensure(l))) return not();
    // (Send now, while a turn runs: that turn is stopped first; the host then runs this one. One that only waits for its
    //  program isn't: this one goes behind it)
    const r0 = remote(id);
    if (!r0) return not();
    const th = l.chats.thread(id), runs = th && runningTurn(th, "agent");
    // (what its agent may do was changed just before: first that, or the message comes back)
    const no = await l.chats.unsettled(id, place);
    if (no !== null) return failed(no);
    if (asks) { free.asks(false); if (!over && mayKeep(l)) goes(false); }
    if (mode === "sent" && r0.running() && !(runs && installOf(runs))) { const e = await l.chats.interrupt(id, undefined, place); if (e) return failed(e); }
    mine = false;
    const r = await l.chats.send(id, text, { steer: mode === "steer", turn, id: mid, mark: at, place, context, press });
    if ("failed" in r) return failed(r.failed);
    // (a chat called by its greeting, now that more is said in it: as in this browser. Not taken by the host: as it was)
    const t = l.chats.thread(id), c = summaryOf(id), better = t && c?.title && !l.chats.isPart(id) ? betterTitle(t, c.title) : null;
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
async function resend(id: string, text: string) {
  // ("go on" is the page's own words, and those of a chat from someone else's file are theirs: neither is signed as the person's)
  const l = hostOf(id), others = text === GO_ON || !!l?.chats.thread(id)?.entries.some((e) => e.kind === "user" && !!e.theirs && e.text === text);
  if (!l || !mayResend(id)) return;
  resending.add(id);
  const mid = l.chats.idFor(id, text), press = others ? undefined : l.chats.press(id, text, mid), free = hold(id, text, mid, false, undefined, press), context = besideOf(l, l.chats.thread(id));
  // (no answer: it stays in the chat, in doubt, like any other)
  try { const r = await l.chats.send(id, text, { id: mid, context, press }); if ("failed" in r) { notAlone(mid); toast(`Not sent again: ${r.failed}`, 6000); } } finally { free(); resending.delete(id); redraw(); }
}
/** chats whose message waits for their host's connection, or for its update: the one last sent there */
const waits = new Map<string, { text: string; mode: UserEntry["mode"]; press: Pressed; /** the turn it's guidance for */ turn?: string }>();
/** …and the press of the one that goes now, by itself: what the person had in front of them was what was there then */
let waited: Pressed | undefined;
/** A message to a host that isn't connected: it stays in the box while the host is reached, and goes then if it's still
 *  there as it was, in the chat still shown. */
async function once(l: Live, id: string, text: string, mode: UserEntry["mode"], press: Pressed, turn = mode === "steer" ? l.chats.turnIn(id) : undefined) {
  const updates = updatesOf(l.link), holds = updates.holds();
  if (holds) toast(`${l.record.name} is updating: your message goes once that's done. It's in its box till then.`, 5000);
  const again = waits.has(id);
  waits.set(id, { text, mode, turn, press });
  if (again) return;
  arrived.delete(id);
  if (!holds && !l.link.client) toast(`Connecting to ${l.record.name}: your message goes once it's reached.`, 4000);
  const ok = await updates.over().then(() => ensure(l)).then(async (o) => { if (o) await Promise.all([loads.get(id), l.chats.telling(id), l.chats.comingBack(id)]); return o; }).catch(() => false);
  // (as it was last sent: Enter pressed again meanwhile, on other words)
  const w = waits.get(id);
  waits.delete(id);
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
  if (!over && state.current === id && !fileMode && editor.value.trim() === text) { waited = w.press; try { sendNow(mode); } finally { waited = undefined; } }
  // (promised as it was held: it goes as it was left, though another chat is shown by now)
  else if (!over && holds && unsentIn(id).trim() === text) { waited = w.press; try { if (submit(id, text, mode)) { setUnsent(id, ""); redraw(); } } finally { waited = undefined; } }
  else toast(`${l.record.name} is connected. Your message to it hasn't been sent: it's in its chat's box.`, 6000);
}
/** the messages sent, in order; and those that came back to a chat's box, at its start, by that order */
let sends = 0;
const came = new Map<string, Came[]>();
/** One of a box's paragraphs goes, with the blank line after it, or the one before. */
function take(id: string, have: string, at: number, text: string) {
  const end = at + text.length;
  if (have.startsWith("\n\n", end)) changeUnsent(id, at, text.length + 2);
  else if (at >= 2 && have.startsWith("\n\n", at - 2)) changeUnsent(id, at - 2, have.slice(at, end).length + 2);
  else changeUnsent(id, at, text.length);
}
/** Text that didn't go: back in its chat's box, before whatever was typed there since, whichever chat is shown; several
 *  in the order they were sent. */
function back(chat: string, text: string, at: number, sent?: number, mid?: string) {
  const id = nowId(chat), l = came.get(id) ?? [];
  if (l.some((x) => x.at === at)) return;
  // (a chat gone meanwhile, its host forgotten say: no word of it is kept in this browser; they're shown)
  if (!hostAgents.thread(id)) { if (at > signedOut && !told.has(at)) { told.add(at); unsentWords(text); } return; }
  inBoxAgain(id, text);
  const now = cameBack(id, unsentIn(id), l, { at, text, ...(sent === undefined ? {} : { sent }), ...(mid === undefined ? {} : { id: mid }) });
  if (!now) return;
  came.set(id, now.l);
  if (now.words) changeUnsent(id, now.at, 0, now.words);
  if (mid !== undefined) boxed(id, mid, text);
  if (now.words && id === state.current) renderComposer();
}
/** the messages whose words were put in a box on this page */
const inBoxes = new Set<string>();
/** The words of one are in its chat's box: from the record they come to it no more once the box's draft has them, as stored. */
function boxed(chat: string, mid: string, text: string, then = () => notAlone(mid)) { inBoxes.add(mid); onceStored(mid, chat, text, then); }
/** the messages their host has, as this page knows: nothing keeps their words any more */
const ended = new Set<string>();
/** Whether anything of this host may be written still: another tab may have forgotten it, or paired it anew. */
const mayKeep = (l: Live) => hostRecords().some((x) => x.id === l.record.id && x.paired === l.record.paired);
/** What became of one, for the other pages. One that's the person's again keeps its words there till they're stored in its
 *  chat's box. */
function fated(l: Live, p: { of?: string; conversation: string; id: string; text: string; sent?: number; gave?: true }, how: Fate) {
  const m = { of: p.of, host: l.record.id, chat: p.conversation, id: p.id, text: p.text, sent: p.sent, gave: p.gave }, waits = waitsToStore(p.id);
  if (how === "there") { ended.add(p.id); notStored(p.id); wayOver(nowId(p.conversation)); }
  // (this document over: its box is kept no more, and the record stays as it is, for the next page)
  if (!mayKeep(l) || (over && how !== "there")) return;
  if (how === "back" && waits) return boxed(p.conversation, p.id, p.text, () => { if (mayKeep(l)) shareFate(m, how); });
  shareFate(how === "taken" && (waits || !inBoxes.has(p.id)) ? { ...m, alone: true } : m, how);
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
const held = new Set<{ of: string; id: string; text: string; mid: string; at: number; steer: boolean; turn?: string; press?: Pressed; /** what its agent may do isn't settled: it isn't to go by itself */ asks?: boolean }>();
function hold(id: string, text: string, mid: string, steer = false, turn?: string, press?: Pressed) { const x = { of: writer(), id, text, mid, at: sends, steer, turn, press }; held.add(x); return Object.assign(() => void held.delete(x), { asks: (on: boolean) => void ((x as { asks?: boolean }).asks = on) }); }
/** The page goes: what's on its way is in its chat after, in doubt, for whether the host has it isn't known (a new chat's
 *  first message: in its box); with its id, as are the ones that got no answer, so one the host has is recognised then,
 *  and one sent again runs once; and the ones taken back. Each once, in the order they were sent. */
function keepSent() {
  // (signed out, or every host forgotten, in another tab: nothing of them is written again)
  if (!hostRecords().length) return forgetSent();
  hearSent();
  const mine: (KeptSent & { boxed?: true })[] = [], at = Date.now(), now = new Map(hostRecords().map((r) => [r.id, r.paired]));
  // (nor of one host gone, or paired anew since: this tab may not have heard of a sign-out yet)
  const still = (l: Live | undefined) => !!l && now.get(l.record.id) === l.record.paired;
  for (const x of [...held].sort((a, b) => a.at - b.at)) if (drafts.has(nowId(x.id)) && still(hostOf(nowId(x.id)) ?? live.get(drafts.get(x.id)?.host ?? ""))) back(x.id, x.text, x.at);
  for (const [host, l] of live) {
    if (!still(l)) continue;
    mine.push(...waiting(host, l, at));
  }
  const { its, others } = asKept(mine, known);
  for (const x of its) if (x.doubt === undefined && (waitsToStore(x.id) || timesIn(unsentIn(x.chat), x.text) > timesIn(afterReload(x.chat), x.text))) x.alone = true;
  // (nor does one go that this page knows as words of a box alone, which that hasn't stored)
  for (const x of readSent()) if (!x.done && waitsToStore(x.id) && ![...its, ...others].some((y) => y.id === x.id)) its.push(x);
  // (this page may be shown again, and they be settled then)
  for (const x of mine) known.add(x.id);
  writeSent([...others, ...its]);
}
/** What a host's chats here wait for, and what was taken back in them. */
function waiting(host: string, l: Live, at: number) {
  const mine: (KeptSent & { boxed?: true })[] = [];
  for (const x of l.chats.unansweredAll()) mine.push({ of: x.of, host, chat: x.conversation, id: x.id, text: x.text, at, ...(x.signed ? { signed: x.signed } : {}), ...(x.boxed ? { boxed: true as const } : {}), ...(x.sent === undefined ? {} : { sent: x.sent }), ...(x.at === undefined ? {} : { doubt: x.at }), ...(x.steer ? { steer: true as const } : {}), ...(x.turn ? { turn: x.turn } : {}), ...(x.passed ? { passed: true as const } : {}) });
  for (const x of l.chats.takenAll()) mine.push({ of: x.of, host, chat: x.conversation, id: x.id, text: x.text, at, taken: true, ...(x.told ? { told: true as const } : {}) });
  // (and those that hadn't come so far as to be sent)
  for (const x of held) { const chat = nowId(x.id); if (!drafts.has(chat) && hostOf(chat) === l && !mine.some((m) => m.id === x.mid)) mine.push({ of: x.of, host, chat, id: x.mid, text: x.text, at, ...(x.asks ? { alone: true as const } : { doubt: at }), ...(x.press?.stamp ? { signed: x.press.stamp } : {}), ...(x.steer ? { steer: true as const } : {}), ...(x.turn ? { turn: x.turn } : {}) }); }
  return mine;
}
/** The same of the hosts that went from this page a moment ago, till it hears why (HOSTS_FORGOTTEN may come before the storage
 *  shows them gone, or after); and a new chat's first message, on its way. */
type Left = { at: number; id: string; of: string; text: string; sent?: KeptSent };
let left: Left[] = [];
const LEFT_MS = 10_000;
function takeTheirs(host: string, l: Live) {
  const at = Date.now(), its: Left[] = waiting(host, l, at).map(({ boxed: _, ...x }) => ({ at, id: x.id, of: x.of ?? "", text: x.text, sent: x }));
  for (const x of [...held].sort((a, b) => a.at - b.at)) if (drafts.get(nowId(x.id))?.host === host) its.push({ at, id: x.mid, of: x.of, text: x.text });
  left = [...left.filter((x) => at - x.at < LEFT_MS && !its.some((y) => y.id === x.id)), ...its];
}
/** Another account is signed in: they're kept, each for the account that wrote it. */
function keepTheirs(l: Left[]) {
  const why = [keepLeft(l.flatMap((x) => x.sent ?? [])), ...l.filter((x) => !x.sent).map((x) => (!x.of ? "whose" : waitApart(x.of, x.text) ? "" : "room"))];
  // (without its words: somebody else may be here)
  const not = why.includes("room") ? "this browser's storage is full" : why.includes("whose") ? "this page can't tell whose it is" : "";
  if (not) toast(`A message that had no answer isn't kept: ${not}.`, 8000);
}
/** the kept ones this page knows of, its own too: its hosts' chats have them, each until it's answered */
const known = new Set<string>();
/** …no more, as a host's chats go from this page: what's kept of them stays kept, and is taken in again with them. */
const unknow = (l: Live) => { for (const x of [...l.chats.unansweredAll(), ...l.chats.takenAll()]) known.delete(x.id); };
/** how many messages of the same words this page has put back in a chat's box */
const putBack = new Map<string, number>();
function restoreSent() {
  for (const x of sentHere()) {
    const l = live.get(x.host);
    if (!l || x.done || typeof x.chat !== "string" || typeof x.text !== "string" || known.has(x.id)) continue;
    known.add(x.id);
    // (one there was no room for: its words are the box's, if they're there still)
    if (!x.text) { const its = x.len ? wordsIn(x.chat, unsentIn(x.chat), x.id) : null; if (its === null && !x.taken) continue; x.text = its ?? ""; }
    if (x.taken) { inBoxes.add(x.id); l.chats.keepTaken(x.chat, x.text, x.id, x.told, x.of); }
    else l.chats.unanswered(x.chat, x.text, x.id, [x.doubt, x.held].find((t) => typeof t === "number"), x.steer, x.passed, typeof x.turn === "string" ? x.turn : undefined, ++sends, x.of, x.signed);
    // (each its own words there, also of two that are the same)
    if (x.alone) {
      const its = `${x.chat}\0${x.text}`, n = putBack.get(its) ?? 0;
      putBack.set(its, n + 1);
      if (timesIn(unsentIn(x.chat), x.text) <= n) addUnsent(x.chat, x.text, x.at);
      boxed(x.chat, x.id, x.text);
    }
  }
}
/** What became of any in another tab: so it is here. */
function hearSent() { for (const l of live.values()) l.chats.hear(); }

/** A new chat's first message: the chat made on its host, with its agent, model and thinking level, then the message.
 *  `press`: none for one from before the page was loaded again, which goes unsigned.  `waits`: it's one of those that waited there, and the others go after it. They stay in its record till they're in the
 *  one of messages on their way, each with its id, so its host runs it once whatever becomes of this page. */
async function first(d: Draft, text: string, press: Pressed | undefined, waits?: Waiting) {
  const l = live.get(d.host)!, t = d.thread, was = t.id;
  d.making = true;
  lineMenuStays();
  if (waits) d.sent = { id: waits.id, text };
  else if (d.sent?.text !== text) d.sent = { id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`, text };
  if (waits) { showWaits(d); if (state.current === was) renderThread(); }
  else t.entries.push({ kind: "user", id: d.sent.id, text, mode: "sent", time: Date.now() });
  if (!d.named) t.title = titleFrom(text).title;
  const at = ++sends, free = waits ? () => {} : hold(was, text, d.sent.id), context = besideOf(l, t);
  came.delete(was);
  // (its words are its box's still, as stored, till the record of the chat made for it has them; one that waited is in its record)
  const mid = d.sent.id;
  notStored(mid);
  if (!waits) staysTill(was, text, () => ended.has(mid) || hasSent(mid, text));
  const undo = (why: string | null) => {
    if (!waits) return unsent(why);
    d.making = false;
    // (refused: they're all in the box)
    if (why !== null && !updatesOf(l.link).holds()) { toBox(d, d.queue!.splice(0)); toast(`Not sent: ${why}`, 6000); }
    showWaits(d); keepDrafts();
    if (state.current === was) renderAll(); else redraw();
  };
  const unsent = (why: string | null) => { d.making = false; t.entries = []; if (!d.named) t.title = "New chat"; if (state.current === was) renderAll(); back(was, text, at); keepDrafts(); if (why && press && updatesOf(l.link).holds()) void once(l, was, text, "sent", press); else if (why) toast(`Not sent: ${why}`, 6000); };
  try {
    const lost = () => { if (waits) toBox(d, d.queue!.splice(0)); else back(was, text, at); };
    const no = await l.chats.unsettled(was);
    if (no !== null) return drafts.get(was) === d ? undo(no) : lost();
    if (!(await ensure(l))) { if (drafts.get(was) === d) undo(null); else lost(); return; }
    if (d.choice.folder && l.chats.folder === undefined) return undo("Sagebrush there is too old for choosing a folder. Update it first.");
    // (one with a mode kept: made on the agent it's kept for, in that mode, and then given its own, so the host does as for
    //  any chat that changes its agent, though what it offers wasn't known here when that was chosen)
    // (a title only if the person gave one: else its host names it by the message, once it has taken it)
    const made = await l.chats.create(d.choice.kept?.agent ?? d.choice.agent, d.named ? t.title : "", d.key, !!d.choice.install && (d.choice.kept?.agent ?? d.choice.agent) === d.choice.agent);
    // (its host forgotten meanwhile: the chat went with it)
    if (drafts.get(was) !== d) return lost();
    if ("failed" in made) return undo(made.failed);
    // (one made before may have taken an earlier choice, its answer lost: then all of it is said, defaults too)
    const { agent, model, effort, temperature, maxSteps, mode, folder, kept, install } = d.choice, again = d.made !== undefined;
    d.made = made.id;
    if (kept) {
      const e = await l.chats.set(made.id, { agent: kept.agent, mode: kept.mode, folder: folder ?? "" });
      if (drafts.get(was) !== d) return lost();
      if (e) return undo(e);
    }
    const change: Parameters<HostChats["set"]>[1] = { ...(again || (kept ?? made).agent !== agent ? { agent, ...(install ? { install } : {}) } : {}), ...(again || model ? { model: model ?? "" } : {}), ...(again || effort ? { effort: effort ?? "" } : {}), ...(again || temperature !== undefined ? { temperature: temperature ?? "" } : {}), ...(again || maxSteps !== undefined ? { maxSteps: maxSteps ?? "" } : {}), ...(mode || (again && !kept && l.chats.modes[agent]) ? { mode: mode ?? "" } : {}), ...(folder || (again && l.chats.folder !== undefined) ? { folder: folder ?? "" } : {}), ...(d.named && made.title !== t.title ? { title: t.title } : {}) };
    if (Object.keys(change).length) {
      const e = await l.chats.set(made.id, change);
      if (drafts.get(was) !== d) return lost();
      // (never run with another model or level than the one chosen: the message is back in its box, and sent again it's
      //  this chat, made already, that is asked for them again)
      if (e) return undo(e);
    }
    // (in its project before its agent reads a word, so it has that project's notes from the start)
    if (d.tags?.length || d.handle) {
      const e = await putAt(l, made.id, { ...(d.handle ? { handle: d.handle } : {}), tags: d.tags ?? [] }, d.sent?.text);
      if (drafts.get(was) !== d) return lost();
      if (e) return undo(e);
    }
    looked.add(made.id);
    await l.chats.open(made.id);
    if (drafts.get(was) !== d) return lost();
    // (removed there meanwhile, from another page: the message is back in its box, and sent again it makes a new chat)
    if (!l.chats.thread(made.id) || (l.chats.problem(made.id) !== undefined && !l.chats.chats.some((c) => c.id === made.id))) return undo(`the new chat couldn't be opened on ${l.record.name}`);
    known.add(mid);
    const later = waits ? d.queue!.filter((x) => x !== waits) : [], go = later.filter((x) => !asksFirst(x));
    if (waits) handOn(was, d.host, made.id, [waits, ...go]);
    else if (mayKeep(l)) keepGoing({ host: l.record.id, chat: made.id, id: mid, text, signed: press?.stamp });
    if (press) press.signed = (s) => keepSigned(mid, s);
    const sent = l.chats.send(made.id, text, { id: mid, mark: at, context, press });
    became.set(was, made.id);
    chatMade(was, made.id);
    movePane(was, made.id); moveFront(was, made.id); nowCalled(was, made.id);
    drafts.delete(was);
    // (called by the message meanwhile, till its host says)
    const name = (title: string) => { const c = summaryOf(made.id); if (c) c.title = title; };
    if (!d.named) name(t.title);
    { const p = readJson<Pinned>(PINS, {}); if (p[was]) { delete p[was]; p[made.id] = "new"; writeJson(PINS, p); } }
    // (what was typed for the next message while it was made is the chat's: there first, then no longer under its old id)
    moveDraft(was, made.id);
    for (const x of later) if (asksFirst(x)) back(made.id, x.text, ++sends);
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
    // (not taken: it names nothing. Taken, and still without a title: a host from before they gave one)
    if (!d.named && t.title && !("unsure" in r)) {
      const taken = !!l.chats.firstOf(made.id), had = summaryOf(made.id)?.title;
      if (!taken && had === t.title) { name(""); redraw(); }
      else if (taken && had === "") { name(t.title); void l.chats.set(made.id, { title: t.title }); }
    }
    if ("failed" in r) { back(made.id, text, at, undefined, r.id); if (press && updatesOf(l.link).holds()) void once(l, made.id, text, "sent", press); else toast(`Not sent: ${r.failed}`, 6000); }
    // (each once the host has the one before it; one that got no answer keeps those after it in the record, for the page after this)
    const has = (x: Waiting) => { const h = handed.get(was); if (h) { h.rest = h.rest.filter((y) => y.id !== x.id); keepDrafts(); } };
    if (waits && !("unsure" in r)) has(waits);
    for (const x of go) {
      known.add(x.id);
      // (signed as it goes, for the chat it's in now, by the press of then)
      const its = presses.get(x.id);
      if (its) its.signed = (s) => keepSigned(x.id, s);
      l.chats.unanswered(made.id, x.text, x.id, Date.now(), undefined, undefined, undefined, ++sends, writer(), undefined, its);
      const a = await l.chats.sendAgain(made.id, x.id);
      if (a && "failed" in a) { back(made.id, x.text, ++sends); toast(`Not sent: ${a.failed}`, 6000); }
      if (!a || !("unsure" in a)) has(x);
    }
  } finally { free(); }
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
  return a === "claude" ? l.models?.claude.efforts ?? [] : a === "codex" ? m.find((x) => x.slug === (model || defaultModel(l, a)))?.efforts ?? [] : l.open?.models.find((x) => x.id === model)?.levels ?? [];
};
/** The thinking level that runs when none is chosen. */
const levelOf = (l: Live, a: AgentKind, model: string | undefined) => (a === "open" ? l.open?.models.find((x) => x.id === model)?.level : defaultLevel(l.models, a, model));
/** Why nothing can be chosen for it now: what its first message goes with is on its way to its host. */
const beingMade = (l: Live, d: Draft | undefined) => (d?.making ? `The chat is being made on ${l.record.name}: choose it once it is.` : "");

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
const GOES_ON = new Set<EndKind>(["limit", "credit", "overloaded", "network", "program", "host", "unknown"]);
const clearing = new Set<string>();
/** A chat's agent there starts afresh, after a question: what's above stays, for the person. */
async function clear(chat: string) {
  const id = nowId(chat), l = hostOf(id), s = summaryOf(id);
  if (!l || drafts.has(id) || !s || !clearable(id)) { toast("Nothing to clear: this chat has no messages yet.", 5000); return; }
  if (clearing.has(id)) return;
  clearing.add(id);
  try {
    if (!(await ensure(l))) return;
    if (await lacksVerb(l.link, "chat.clear")) { toast(`${olderWords([l.record.name], "clear a chat's context")} Nothing was cleared.`, 8000); return; }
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
/** Whether a chat was archived on its host: it's in no list, and all of it is kept, here too: what's typed in its box and
 *  wasn't sent, its pin, its marks. */
const archivedAt = (id: string) => [...live.values()].find((l) => l.chats.archived.some((c) => c.id === id));
/** those being archived from this page: the person knows, and goes on with the next one */
const archiving = new Set<string>();
async function archive(chat: string) {
  const id = nowId(chat), l = hostOf(id);
  if (!l || drafts.has(id) || archiving.has(id)) return;
  archiving.add(id);
  try {
    if (!(await ensure(l))) return;
    let no: Awaited<ReturnType<typeof l.chats.archive>>;
    for (let again = false; ; again = true) {
      const stops = await l.chats.archiving(id);
      if (typeof stops === "string") { toast(`Not archived: ${stops}`, 6000); return; }
      if (!(await archiveDialog(aboutChat(id), stops, again)) || !(await ensure(l)) || (!again && !(await mayEndThread(id)))) return;
      if (state.current === id && !fileMode && !(await mayLeaveThread())) return;
      no = await l.chats.archive(id, stops.seen);
      if (no === null || typeof no === "string") break;
      if (!(await ensure(l))) return;
    }
    if (no !== null) { toast(`Not archived: ${no}`, 6000); if (state.current === id) renderAll(); return; }
    toast(`Archived. It's under "Archived", at the end of the chat list.`, 5000);
  } finally { archiving.delete(id); }
}
const takingOut = new Set<string>();
async function unarchive(id: string) {
  const l = archivedAt(id), c = l?.chats.archived.find((x) => x.id === id);
  if (!l || !c || takingOut.has(id)) return;
  takingOut.add(id);
  try {
    if (!(await ensure(l))) return;
    for (let name: string | undefined, r = await l.chats.unarchive(id); ; r = await l.chats.unarchive(id, name)) {
      if ("ok" in r) { await show(id); return; }
      if ("failed" in r) { toast(`Not taken out: ${r.failed}`, 6000); return; }
      const got = await newNameDialog({ title: c.title || "New chat", place: `on ${l.record.name}` }, r.name, name ?? c.handle ?? "");
      if (got === null || !(await ensure(l))) return;
      name = got;
    }
  } finally { takingOut.delete(id); }
}
const clearable = (id: string) => !drafts.has(id) && !!summaryOf(id)?.last;

/** …as it's said under the last turn of the chat shown (an open model's name comes with its host's list). */
function insteadNow() { const turn = hostOf(state.current)?.chats.thread(state.current)?.entries.findLast((e) => e.kind === "turn"); return turn?.kind === "turn" ? insteadOf(state.current, turn)?.name : undefined; }
/** Whose a waiting message will be, the chat's agent chosen anew since the turn that has it (state.ts). */
function insteadOf(id: string, turn: Turn): { name: string; size?: number } | null {
  const l = hostOf(id), s = summaryOf(id), prep = turn.parts.find((p) => p.kind === "prep"), was = turn.error?.signIn ? AGENT_NAMES[turn.error.signIn.agent] : prep?.kind === "prep" ? prep.program : undefined;
  if (!l || !s || !was || was === AGENT_NAMES[s.agent]) return null;
  const { size } = standing(l, s);
  return { name: (s.agent === "open" && l.open?.models.find((m) => m.id === s.model)?.name) || AGENT_NAMES[s.agent], ...(size ? { size } : {}) };
}

/** The mode a chat goes in: its own, or, one kept from an agent before (what the host offers wasn't known then, say), the
 *  one that asks, which the host gives it too (first()). */
const modeIn = (l: Live | undefined, c: { agent: AgentKind; mode?: string; kept?: Choice["kept"] } | undefined) => c?.mode ?? (c?.kept && l?.chats.modes[c.agent]?.careful);

/** An open model's temperature in a chat: the one chosen, else its own while it thinks (undefined), else 0. */
const temperatureIn = (l: Live, c: Choice) => c.temperature ?? ((c.effort || levelOf(l, "open", c.model) || "none") !== "none" ? undefined : 0);
/** A chat's agent, model and thinking level: before its first message, or at its next turn; and what its open model may do
 *  there. Nothing is changed before Save. `no`: what went wrong just before, said in it; `may`: ticked before it. */
function settings(chat: string, begun?: Choice, no = "", may: May = {}) {
  const id = nowId(chat);
  const dr = drafts.get(id), l = dr ? live.get(dr.host) : hostOf(id);
  if (!l) return;
  const s = summaryOf(id), now: Choice = dr ? dr.choice : { agent: s?.agent ?? "claude", model: s?.model, effort: s?.effort, temperature: s?.temperature, maxSteps: s?.maxSteps, mode: s?.mode };
  const c = { ...(begun ?? now) }, d = dialog("host-chat-dlg", "Agent and model"), body = el("div", { className: "hcs" });
  headFor(d.querySelector("h3")!, "Agent and model", aboutChat(id));
  // (what it may do is its agent's: a chat kept from the default stays so, whatever agent it's given)
  const modeFor = (a: AgentKind) => {
    if (a === now.agent) { c.mode = now.mode; c.kept = now.kept; return; }
    const last = now.mode ? { agent: now.agent, mode: now.mode } : now.kept;
    c.mode = last && (last.agent === a ? last.mode : l.chats.modes[a]?.careful);
    c.kept = c.mode ? undefined : last;
  };
  const pick = (label: string, opts: { v: string; t: string }[], v: string, f: (v: string) => void) => {
    const sel = el("select", {}, ...opts.map((o) => el("option", { value: o.v, textContent: o.t, selected: o.v === v })));
    // (another one chosen: what was said of the last choice is past, and what's left on an open model's key is asked again)
    sel.dataset.k = label;
    sel.onchange = () => { f(sel.value); no = ""; may = {}; draw(); if (c.agent === "open") void look(); };
    return el("label", { className: "hcs-row" }, el("span", { textContent: label }), sel);
  };
  const on = !!l.link.client;
  /** what it offers is still asked for; and what of it these rows were drawn with */
  let asked = !on || !l.models?.codex.models.length, drawn = "";
  /** Claude Code and Codex as they stand there (an open model says what it lacks itself, below) */
  const thereNow = () => (["claude", "codex"] as const).map((agent) => [standing(l, { agent }), signedAs(l, agent)]);
  /** what's left on the key of the open model shown: asked for, and how that went */
  let credit: { id: string; asked: Asked } | undefined;
  const draw = (pressed?: string) => {
    drawn = JSON.stringify([l.models, thereNow()]);
    // (what's set stays, and is shown, though what the host offers isn't known yet or no longer has it: only the person's
    //  own choice of another agent or model lets it go)
    const known = effortsOf(l, c.agent, c.model ?? ""), eff = c.effort && !known.includes(c.effort) ? [...known, c.effort] : known;
    const models = modelsOf(l, c.agent), offered = c.model && !models.some((m) => m.slug === c.model) ? [...models, { slug: c.model, name: c.model }] : models;
    const size = standing(l, c).size, open = c.agent === "open", agents: AgentKind[] = ["claude", "codex", ...(l.open || open ? ["open" as const] : [])];
    const normal = defaultModel(l, c.agent), level = levelOf(l, c.agent, c.model), choices = offered.map((m) => ({ v: m.slug, t: m.name })), one = codexDefault(l.models);
    // (Claude's default is one of its rows, by its version: the first. An open model has none: it's the one that's chosen)
    const its = (c.agent === "claude" && models.length) || (open && c.model) ? choices : rows(choices, one && c.agent === "codex" ? { v: one.model, t: one.name } : undefined, open ? "Choose one" : "Default");
    // (Claude's and Codex's rows are there from the start, whatever isn't known of them yet: nothing below moves as it comes)
    const unsaid = c.agent === "claude" ? !l.models : !models.length;
    const still = (label: string, opts: { v: string; t: string }[]) => { const r = pick(label, asked && unsaid ? [{ v: "", t: "…" }] : opts, "", () => {}); r.querySelector("select")!.disabled = true; return r; };
    const at = pressed ?? (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".hcs [data-k]")?.dataset.k;
    const parts = [
      pick("Agent", agents.map((a) => ({ v: a, t: [AGENT_NAMES[a], a === "open" ? "" : lackWords(standing(l, { agent: a }), true)].filter(Boolean).join(" · ") })), c.agent, (v) => { c.agent = v as AgentKind; modeFor(c.agent); c.model = v === "open" ? l.open?.models[0]?.id : undefined; c.effort = undefined; }),
      ...(offered.length ? [pick("Model", its, c.agent !== "codex" ? c.model ?? normal : rowOf(c.model, normal), (v) => { c.model = v || undefined; if (c.effort && l.models && !effortsOf(l, c.agent, v).includes(c.effort)) c.effort = undefined; })] : open ? [] : [still("Model", its)]),
      ...(eff.length ? [pick("Thinking", rows(eff.map((e) => ({ v: e, t: e })), level ? { v: level, t: level } : undefined, "Default"), rowOf(c.effort, level), (v) => { c.effort = v || undefined; })] : open ? [] : [still("Thinking", [{ v: "", t: unsaid ? "Default" : "None to choose" }])]),
      ...(open && l.open?.maxSteps !== undefined ? [
        pick("Temperature", [...(eff.some((e) => e !== "none") ? [{ v: "", t: "The model's own" }] : []), ...temperatureRows(c.temperature)], String(temperatureIn(l, c) ?? ""), (v) => { c.temperature = v ? Number(v) : undefined; }), el("p", { className: "muted small hcs-note", textContent: TEMPERATURE_NOTE }),
        pick("Max steps", stepRows(c.maxSteps ?? l.open.maxSteps), String(c.maxSteps ?? l.open.maxSteps), (v) => { c.maxSteps = Number(v); }), el("p", { className: "muted small hcs-note", textContent: STEPS_NOTE }),
      ] : []),
      ...(open && l.open ? modelPart({ call: l.call, host: l.record.name, on: !!l.link.client, open: l.open, id: c.model, may, tick: (k, on, at) => { may = { ...may, [k]: on }; no = ""; draw(at); }, done, add: (other) => void add(other), asked: credit?.id === c.model ? credit?.asked : undefined }) : []),
      ...(signedAs(l, c.agent) ? [el("p", { className: "muted small hcs-who", textContent: `Runs as ${signedAs(l, c.agent)}.` })] : toSignIn(l, c.agent) ? [el("p", { className: "small hcs-who" }, `${AGENT_NAMES[c.agent]} isn't signed in on ${l.record.name}. `, el("button", { type: "button", textContent: "Sign in", onclick: () => { d.close(); hooks.hostSignIn?.(l.record, toSignIn(l, c.agent)!, () => {}); } }))] : []),
      ...(size ? [el("p", { className: "muted small hcs-size", textContent: `${AGENT_NAMES[c.agent]} isn't on ${l.record.name} yet. Your first message to it installs it: a download of ${megabytes(size)}.` })] : []),
      // (said here, not in the page behind: this covers it, on a phone all of it)
      ...(no ? [el("p", { className: "small hcs-warn hcs-no", textContent: no })] : []),
      el("p", { className: "muted small", textContent: !l.link.client ? `${l.record.name} isn't connected: what it offers shows when it is.` : dr ? (on ? "" : "\u00a0") : "A change takes effect at its next turn." }),
    ] as HTMLElement[];
    // (a row that says the same stays as it is, open or with the keyboard in it)
    const old = [...body.children], value = (x: Element) => x.querySelector("select")?.value, same = (x: Element, y: Element) => x.matches("label.hcs-row") && x.isEqualNode(y) && value(x) === value(y);
    parts.forEach((x, i) => { const was = old[i]; if (!was) body.append(x); else if (!same(was, x)) was.replaceWith(x); });
    for (const x of old.slice(parts.length)) x.remove();
    if (at && (pressed || !body.contains(document.activeElement))) (body.querySelector<HTMLElement>(`[data-k="${at}"]`) ?? body.querySelector("select"))?.focus();
    const says = body.querySelector<HTMLElement>(".hcs-no");
    if (says) { says.setAttribute("role", "alert"); says.scrollIntoView({ block: "nearest" }); }
  };
  const say = (text: string) => { no = text; if (d.isConnected) draw(); };
  /** Its open models as they are there now, then with what's left on the key of the one shown. */
  const look = async () => {
    for (const fresh of [false, true]) {
      const was = l.open, one = l.open?.models.find((m) => m.id === c.model);
      if (fresh && (c.agent !== "open" || one?.provider !== "openrouter")) return;
      const mine: typeof credit = fresh && one?.key ? (credit = { id: one.id, asked: { is: "asking" } }) : undefined;
      if (mine && d.isConnected) draw();
      await openOn(l, fresh ? one!.id : undefined);
      if (mine) mine.asked = askedNow(one!.keyInfo, l.open?.models.find((m) => m.id === one!.id)?.keyInfo);
      if (d.isConnected && (mine ? credit === mine : l.open !== was)) draw();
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
  const add = async (other?: HostModel) => {
    d.close();
    const got = await addModel(l.call, l.record.name, l.forgotten.signal, l.open, other);
    if (l.forgotten.signal.aborted) return;
    const added = got && "id" in got ? got.id : undefined;
    // (with a thinking level chosen: once its host knows which the new one has)
    if (added) await openOn(l, c.effort ? added : undefined);
    // (another key: what was ticked or cleared of that model and isn't saved is as it was)
    settings(id, added ? { ...c, ...withModel(l, c, added) } : c, got && "no" in got ? got.no : "", added && added !== other?.id ? {} : may);
  };
  draw();
  // (what the host says of it by itself, too)
  const told = () => { if (JSON.stringify([l.models, thereNow()]) !== drawn) draw(); };
  panels.add(told);
  d.addEventListener("close", () => panels.delete(told));
  if (asked) void ensure(l).then(async (up) => { if (up) { askModels(l); if (!on) void look(); } if (d.isConnected) draw(); while (l.asking) await l.asking; asked = false; if (d.isConnected) draw(); });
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
    if (dr && drafts.has(id) && dr.making) { say(beingMade(l, dr)); return; }
    // (its size is on the screen, beside its name and under it: this is the person's yes to it. Not known: the host asks)
    const install = standing(l, c).size !== undefined && body.querySelector(".hcs-size") !== null;
    if (dr && drafts.has(id)) {
      // (a model still being added was chosen before this: what's saved here counts)
      if (l.chats.changes(id)) void chooseNow(id, c.agent, () => ({ model: c.model, effort: c.effort }));
      chooseDraft(dr, { ...c, install: install || undefined }); keepChoice(dr.host, c); d.close(); redraw(); return;
    }
    const change: Parameters<HostChats["set"]>[1] = { ...(c.agent !== now.agent || install ? { agent: c.agent, ...(install ? { install } : {}) } : {}), ...(c.agent !== now.agent || (c.model ?? "") !== (now.model ?? "") ? { model: c.model ?? "" } : {}), ...(c.agent !== now.agent || (c.effort ?? "") !== (now.effort ?? "") ? { effort: c.effort ?? "" } : {}), ...(c.temperature !== now.temperature ? { temperature: c.temperature ?? "" } : {}), ...(c.maxSteps !== now.maxSteps ? { maxSteps: c.maxSteps ?? "" } : {}) };
    // (a model still being added was chosen before this: then all that is shown here is said)
    if (Object.keys(change).length) { ok.disabled = body.inert = true; const all = l.chats.changes(nowId(id)) ? { ...change, model: c.model ?? "", effort: c.effort ?? "" } : change, e = await l.chats.choose(nowId(id), async () => ((await ensure(l)) ? l.chats.set(nowId(id), all) : "")); if (e !== null) { ok.disabled = body.inert = false; if (e) say(e); return; } keepChoice(l.record.id, c); }
    d.close(); redraw();
  };
  d.append(body, el("div", { className: "row" }, el("button", { type: "button", textContent: `About ${l.record.name}`, onclick: () => { d.close(); panel(l.record.id); } }), el("button", { type: "button", textContent: "Cancel", onclick: () => d.close() }), ok));
  d.showModal();
  body.querySelector("select")?.focus();
}

// ---- the line under the composer, as an open model in the page has it: what the chat runs on, and the menu to change it
/** The models a chat with these choices may have, and the row that's chosen. (Claude's default is one of its rows, by its
 *  version: the first. An open model has none: it's the one that's chosen) */
function modelRows(l: Live, c: Choice): { rows: Row[]; now: string } {
  const models = modelsOf(l, c.agent), all = (c.model && !models.some((m) => m.slug === c.model) ? [...models, { slug: c.model, name: c.model }] : models).map((m) => ({ v: m.slug, t: m.name }));
  const open = c.agent === "open", normal = defaultModel(l, c.agent), one = c.agent === "codex" ? codexDefault(l.models) : undefined;
  return { rows: !all.length || (c.agent === "claude" && models.length) || (open && c.model) ? all : rows(all, one && { v: one.model, t: one.name }, open ? "Choose one" : "Default"), now: c.agent !== "codex" ? c.model ?? normal : rowOf(c.model, normal) };
}
function levelRows(l: Live, c: Choice): { rows: Row[]; now: string } {
  const known = effortsOf(l, c.agent, c.model ?? ""), all = c.effort && !known.includes(c.effort) ? [...known, c.effort] : known, level = levelOf(l, c.agent, c.model);
  return { rows: all.length ? rows(all.map((e) => ({ v: e, t: e })), level ? { v: level, t: level } : undefined, "Default") : [], now: rowOf(c.effort, level) };
}
/** Whether that model has this thinking level, as far as its host has said what it has. */
const takes = (l: Live, a: AgentKind, model: string | undefined, effort: string) => !(a === "open" ? l.open?.models.some((m) => m.id === model) : l.models) || effortsOf(l, a, model ?? "").includes(effort);
/** An open model's thinking levels, asked of its host if it hasn't said any: a host learns them of a new one a little later. */
const levelsOn = async (l: Live, c: Choice, model: string | undefined) => {
  const m = c.agent === "open" ? l.open?.models.find((x) => x.id === model) : undefined;
  if (m?.provider === "openrouter" && !m.levels && l.link.client) await openOn(l, m.id);
};
/** Another model, with the thinking level as it was if the new one has it. */
const withModel = (l: Live, c: Choice, model: string) => ({ model: model || undefined, effort: c.effort && !takes(l, c.agent, model, c.effort) ? undefined : c.effort });
/** Another thinking level; words, if the model that it's on by now hasn't got it. */
const withLevel = (l: Live, c: Choice, effort: string) => (effort && effort !== c.effort && !takes(l, c.agent, c.model, effort) ? `${runsThere(l, c).model || "its model"} has no thinking level "${effort}": choose again` : { effort: effort || undefined });
/** A model or a thinking level chosen in that menu for its `agent`, at once: kept with a chat that isn't made there yet, else
 *  its host's, worked out from what it has there once the choices before it are done. A message sent after it waits for it.
 *  `first`: what is to be done before, in its place among them (words: nothing is changed). */
async function chooseNow(chat: string, agent: AgentKind, what: (l: Live, c: Choice) => Partial<Choice> | string | Promise<Partial<Choice> | string>, first?: (l: Live) => Promise<string | null>) {
  const id = nowId(chat), dr = drafts.get(id), l = dr ? live.get(dr.host) : hostOf(id);
  if (!l) return;
  if (dr?.making) { toast(beingMade(l, dr), 6000); return; }
  // (pressed: it's the person's from now on, also while its host is asked)
  if (dr) dr.offered = undefined;
  const no = await l.chats.choose(id, async () => {
    if (!dr && !(await ensure(l))) return "";
    const not = first ? await first(l) : null;
    if (not !== null) return not;
    if (dr) {
      // (its first message, sent meanwhile, waits for this)
      const w = dr.choice.agent === agent ? await what(l, dr.choice) : "its agent changed: choose again";
      if (drafts.get(id) !== dr) return "";
      if (typeof w === "string" || dr.choice.agent !== agent) return typeof w === "string" ? w : "its agent changed: choose again";
      chooseDraft(dr, { ...dr.choice, ...w });
      keepChoice(dr.host, dr.choice);
      return null;
    }
    const s = summaryOf(id);
    if (!s) return "the chat isn't there any more";
    if (s.agent !== agent) return "its agent changed: choose again";
    const has: Choice = { agent, model: s.model, effort: s.effort, temperature: s.temperature, maxSteps: s.maxSteps }, w = await what(l, has);
    if (typeof w === "string") return w;
    const change = Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v ?? ""]).filter(([k, v]) => v !== (has[k as "model" | "effort"] ?? "")));
    const no = Object.keys(change).length ? await l.chats.set(id, change) : null;
    // (the next new chat there is offered it)
    if (no === null) keepChoice(l.record.id, { ...has, ...w });
    return no;
  });
  if (no) toast(`Not changed: ${no}`, 6000);
  redraw();
}
function lineMenuOf(chat: string) {
  const id = nowId(chat), dr = drafts.get(id), l = dr ? live.get(dr.host) : hostOf(id), s = summaryOf(id);
  if (!l) return;
  if (dr?.making) { toast(beingMade(l, dr), 6000); return; }
  const c: Choice = dr ? dr.choice : { agent: s?.agent ?? "claude", model: s?.model, effort: s?.effort }, open = c.agent === "open", models = modelRows(l, c), levels = levelRows(l, c);
  // (a level chosen before stays if the new model has it, and one chosen now counts: once its host has said which it has)
  const model = async (l: Live, c: Choice, v: string) => { if (c.effort) await levelsOn(l, c, v); return withModel(l, c, v); };
  const level = async (l: Live, c: Choice, v: string) => { if (v) await levelsOn(l, c, c.model); return withLevel(l, c, v); };
  const add = async () => {
    if (!(await ensure(l))) return;
    let chosen: Promise<void> | undefined;
    // (its place among the choices is when it's pressed: what's sent after that goes to it, and what's chosen after it counts)
    const got = await addModel(l.call, l.record.name, l.forgotten.signal, l.open, undefined, (adding) => {
      let added = "";
      chosen = chooseNow(id, "open", (l, c) => model(l, c, added), async (l) => {
        const got = await adding;
        if (l.forgotten.signal.aborted) return "";
        if ("no" in got) { toast(got.no, 8000); return ""; }
        added = got.id;
        await openOn(l);
        return null;
      });
    });
    await chosen;
    // (its thinking levels, for the menu, also when none was chosen)
    if (got && "id" in got && !l.forgotten.signal.aborted) await levelsOn(l, { agent: "open" }, got.id);
  };
  // (of this chat, on this agent, and not while it's being made: else it closes, and nothing in it counts)
  const still = () => { const d = drafts.get(chat); return state.current === chat && !d?.making && (d ? d.choice.agent : summaryOf(nowId(chat))?.agent) === c.agent; };
  // (the sign-in it's on, as its host says; with none said, the only one there is)
  const its = open ? [] : factsOf(l.link).program(c.agent as "claude" | "codex")?.accounts.filter((a) => a.signedIn) ?? [], om = open ? l.open?.models.find((m) => m.id === c.model) : undefined;
  const use = hooks.usageLine?.({ record: l.record, agent: c.agent, signIn: (its.find((a) => a.chats?.includes(id)) ?? (its.length === 1 ? its[0] : undefined))?.id, ...(om?.provider === "openrouter" ? { model: { name: om.name || om.model, id: om.model } } : {}) });
  lineMenu(() => (still() ? lineOf($("#agent-opts"), chat) : null), [
    { title: "Model", rows: models.rows.filter((r) => !open || r.v).map((r) => ({ t: r.t, on: r.v === models.now, run: () => void chooseNow(id, c.agent, (l, c) => model(l, c, r.v)) })) },
    { rows: open ? [{ t: "Add another model…", run: () => void add() }] : [] },
    { title: "Thinking", rows: levels.rows.map((r) => ({ t: r.t, on: r.v === levels.now, run: () => void chooseNow(id, c.agent, (l, c) => level(l, c, r.v)) })) },
    { rows: [{ t: open ? "Model settings…" : "Agent and model…", run: () => settings(id) }] },
    { rows: use ? [use] : [] },
  ], dr ? "" : "A change takes effect at its next turn.");
}
function drawLineOf(chat: string) {
  const id = nowId(chat), dr = drafts.get(id), l = dr ? live.get(dr.host) : hostOf(id), s = summaryOf(id);
  // (its choices aren't known yet: no other chat's line stays there meanwhile)
  if (!l || (!dr && !s)) { const box = $("#agent-opts"); if (box.querySelector(":scope > .om-line") && !lineOf(box, chat)) { box.replaceChildren(); box.hidden = true; } return; }
  const c: Choice = dr ? dr.choice : { ...s! }, on = runsThere(l, c, id), open = c.agent === "open";
  const name = open && !l.open?.models.some((m) => m.id === c.model) ? (l.open ? "Choose a model" : "Open model") : on.model || "Default model";
  // (a temperature and a step limit are said where the person chose them)
  const its = open ? [c.temperature !== undefined ? `temp ${c.temperature}` : "", c.maxSteps === undefined ? "" : c.maxSteps ? `${c.maxSteps} steps` : "∞ steps"] : [];
  const line = drawLine($("#agent-opts"), { chat, label: name, bits: [open ? c.effort || levelOf(l, "open", c.model) || "" : on.effort, ...its], warns: [], menu: true }, () => lineMenuOf(chat));
  // (till the host is heard, as it was: the line doesn't move when it is)
  const modes = l.chats.modes[c.agent];
  showNoAsk(line, chat, modes ? neverAsks(modes, modeIn(l, c)) : !dr && !!(s as Listed).noAsk, () => hostAgents.use(chat));
}
if (typeof window !== "undefined" && uiNext()) {
  hooks.headerRender.push((t) => { drawLineOf(t.id); lineMenuStays(); });
  hooks.paneShown.push(() => lineMenuStays());
}

/** It was tried and isn't connected; not while an update restarts it, which waits for what runs. */
const away = (l: Live) => !l.link.client && l.link.down !== undefined && !l.link.away;
const stateOf = (l: Live): "on" | "wait" | "off" => (needsUpdate(l.link) ? "off" : l.link.client ? (l.link.quiet ? "wait" : "on") : l.link.away || l.link.opening || l.link.unsure !== undefined ? "wait" : "off");
const words = (l: Live) => (needsUpdate(l.link) ? "needs an update" : l.link.client ? (l.link.quiet ? "not answering…" : "connected") : l.link.away ? `${l.link.away}…` : l.link.opening || l.link.unsure !== undefined ? "connecting…" : "not connected");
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

const hostAgents: import("./state").HostAgents = {
  follow(path, f, liveOnly) {
    for (const l of live.values()) for (const id of l.chats.opened()) { const t = l.chats.thread(id); if (t && filesMoved(t, () => f(t)) && !liveOnly) keep(l, id); }
    let begun = false;
    for (const d of drafts.values()) if (f(d.thread)) begun = true;
    if (begun && !liveOnly) keepDrafts();
    // (an open chat's copy too, at once: the page may be loaded again before it's kept, and it isn't while its host is away)
    return liveOnly ? Promise.resolve() : (moveLeft((t) => f(t, true)), cache.change(path, (t) => f(t, true)));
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
  heard: () => hostRecords().every((r) => !!live.get(r.id)?.listed),
  kept: async (id) => { const l = hostOf(id); return l ? (await cache.get(l.record.id, id))?.thread ?? null : null; },
  whole: (id) => drafts.has(id) || wholeHere(id),
  isPart: (id) => !!hostOf(id)?.chats.isPart(id),
  more, fill, defines,
  async read(id) {
    const l = hostOf(id);
    if (!l) return drafts.has(id) ? null : "its chat isn't here any more.";
    hostAgents.thread(id);
    await loads.get(id);
    if (!(await openLink(l.record, l.link))) return l.link.no?.text ?? `${l.record.name} is offline.`;
    const no = await l.chats.whole(id, putIn(l, id));
    return no ?? l.chats.problem(id) ?? null;
  },
  async placeOf(id, entry, part) {
    const l = hostOf(id);
    if (!l || (!l.link.client && !(await openLink(l.record, l.link)))) return null;
    const r = await callerOf(l.link).call("chat.place", { conversation: id, entry, ...(part ? { part } : {}) }), n = "result" in r ? (r.result as { seq?: unknown } | undefined)?.seq : undefined;
    return Number.isSafeInteger(n) && (n as number) > 0 ? (n as number) : null;
  },
  opening: (id) => opening?.id === id,
  nowId,
  remote: (t) => remote(t.id),
  doubt(id, mid) {
    const d = drafts.get(id);
    if (d) {
      const i = d.queue?.findIndex((x) => x.id === mid) ?? -1, x = d.queue?.[i], h = live.get(d.host);
      // (one that asks holds back those after it: they ask too)
      return x && h && { host: h.record.name, waits: true, back: () => dontSend(d, mid), ...(h.link.client && !d.making && d.queue!.slice(0, i + 1).some(asksFirst) ? { again: () => void first(d, x.text, { ...h.chats.press(id), answered: { is: "none", at: 0, writing: false } }, x) } : {}) };
    }
    const l = hostOf(id);
    if (!l) return undefined;
    const going = l.chats.goesAgain(mid);
    return { host: l.record.name, back: () => void takeBack(l, id, mid), going, ...(l.link.client && !l.catching && !going ? { again: () => void sendAgain(l, id, mid) } : {}) };
  },
  waiting(id, e) {
    const l = e.receipt_reason === "update" ? hostOf(id) : undefined;
    return l && { back: () => void l.chats.takeWaiting(id, e.id).then((r) => { if (r && r.was !== "back") toast(toldWords(l.record.name, r.was), 6000); }), off: !!l.link.client && !updatesOf(l.link).going && !!remote(id)?.running() };
  },
  goesTo(id) { const l = drafts.has(id) ? undefined : hostOf(id), s = l && summaryOf(id); return s?.agent === "open" ? l!.open?.models.find((m) => m.id === s.model)?.name : undefined; },
  label(id) {
    const d = drafts.get(id), l = d ? live.get(d.host) : hostOf(id);
    if (!l) return null;
    const s = summaryOf(id), c: Choice = d ? d.choice : { agent: s?.agent ?? "claude", model: s?.model, effort: s?.effort }, at = stateOf(l), on = runsThere(l, c, id), rest = restOf(l, c, on);
    return { agent: AGENT_NAMES[c.agent] ?? "The agent", lacks: lackWords(standing(l, c)), signIn: toSignIn(l, c.agent), model: on.model, effort: rest && !on.model && l.room !== undefined ? "" : on.effort, rest, late: l.room === undefined, host: l.record.name, state: at === "off" ? "" : at, words: words(l) };
  },
  awaited,
  unread(id) {
    const l = drafts.has(id) ? undefined : hostOf(id);
    if (!l || l.chats.thread(id)?.entries.length) return null;
    // (nothing is in it as its host last said, or all of it is here: its only message was taken back, say. While the host
    //  is there that's what it says now, not what this browser kept: something may have come since)
    const s = summaryOf(id), none = s?.last === 0 || s?.empty === true || (!!s?.last && l.chats.lastOf(id) >= s.last);
    if (none && (l.heard || away(l))) return null;
    // (true also while it's being tried again; and what the person can do about it, if that's known)
    if (away(l)) { const n = l.record.name, why = whyAway(n, l.link.down); return { words: why === mayBeOff(n) ? `${n} isn't connected. This chat shows here when it is.` : `${why[0].toUpperCase()}${why.slice(1)}. This chat isn't in this browser yet.` }; }
    if (!l.link.client || l.catching || l.gen !== l.link.gen || loads.has(id) || l.chats.reading(id) || !read.has(id)) return { words: "Loading…", soon: true };
    // (why it couldn't be read stands over the message box)
    return l.chats.problem(id) ? { words: "" } : null;
  },
  keptUnread: (id) => opening?.id === id || (!!hostOf(id) && !read.has(id)),
  lost(id) {
    const l = drafts.has(id) ? undefined : hostOf(id);
    if (!l || !away(l)) return null;
    return l.link.stopped ? `${l.record.name} stopped while this ran.` : `${l.record.name} isn't connected. The rest shows here when it's back.`;
  },
  about(id) { const l = hostOf(id), c = summaryOf(id); return l && c ? { host: l.record.id, title: titleOf(c), agent: AGENT_NAMES[c.agent] ?? "its agent" } : null; },
  here: (id) => drafts.get(id)?.thread ?? hostOf(id)?.chats.thread(id) ?? null,
  ids: () => [...drafts.keys(), ...[...live.values()].flatMap((l) => l.chats.chats).sort((a, b) => b.updated - a.updated).map((c) => c.id)],
  running: () => [...live.values()].flatMap((l) => (l.link.client ? l.chats.chats.filter((c) => c.running).map((c) => ({ id: c.id, title: titleOf(c), agent: AGENT_NAMES[c.agent] ?? "The agent", host: l.record.name, ...(c.turn ? { turn: c.turn } : {}) })) : [])),
  signIn(chat, which) { const id = nowId(chat), d = drafts.get(id), l = d ? live.get(d.host) : hostOf(id); if (l) hooks.hostSignIn?.(l.record, which, () => {}); },
  whose(id) { const s = summaryOf(id); return s ? { agent: s.agent, ...(s.agent === "open" ? { model: s.model ?? "" } : {}) } : undefined; },
  async retry(id, turn, install, to) {
    const l = hostOf(id);
    if (!l) return;
    const r = (await ensure(l)) ? await l.chats.retry(id, turn.turn_id, install, to) : { failed: `${l.record.name} can't be reached` };
    if (typeof r === "object") toast(`Not tried again: ${r.failed}`, 6000);
    // (already tried again, from another browser say: its turn is on its way here)
    else if (!r && l.chats.thread(id)?.entries.findLast((e) => e.kind === "turn")?.turn_id === turn.turn_id) toast("Nothing is waiting there. Send your message again.", 5000);
  },
  insteadOf,
  modelGone(id, turn) {
    const l = hostOf(id), s = summaryOf(id);
    // (removed elsewhere, and this page hears of it from the turn)
    if (l && turn && /open model isn't (?:here|on this host) any more/.test(turn.error?.message ?? "") && !goneSaid.has(turn.turn_id)) { goneSaid.add(turn.turn_id); void openOn(l); }
    const gone = !!l && s?.agent === "open" && !!standing(l, { agent: "open", model: s.model }).gone;
    // (or it was added elsewhere since this page asked)
    if (l && gone && !goneSaid.has(`${l.record.id} ${s!.model}`)) { goneSaid.add(`${l.record.id} ${s!.model}`); void openOn(l); }
    return gone;
  },
  newKey(id, turn) {
    // (of the model that was refused, as long as it's the chat's)
    // (its id there is one provider's, at one address, with one model. A host from before its turns said it: only where no
    //  other model there has that name)
    const l = hostOf(id), its = () => { const all = l?.open?.models ?? [], m = all.find((x) => x.id === summaryOf(id)?.model), of = turn.info?.of; return m && (of ? of === m.id : m.model.slice(0, 128) === turn.info?.model && all.filter((x) => x.model === m.model).length === 1) ? m : undefined; };
    if (summaryOf(id)?.agent !== "open" || (l?.open && !its())) return null;
    return () => void (async () => {
      if (!l || !(await ensure(l))) return;
      await openOn(l);
      const m = its();
      if (!m) return renderThread();
      // (a host that doesn't say where that is: in the chat's settings)
      if (m.provider === "endpoint" && !m.base) return settings(id);
      const got = await addModel(l.call, l.record.name, l.forgotten.signal, l.open, m);
      if (!got || l.forgotten.signal.aborted) return;
      if ("no" in got) return settings(id, undefined, got.no);
      await openOn(l); redraw();
      toast(`${l.record.name} asks with the new key from now on.`, 5000);
    })();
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
    const l = hostOf(id), c = summaryOf(id), s = stoppedOf(c), r = refusedOf(c);
    if (!l) return null;
    const goBack = async () => {
      const no = (await ensure(l)) ? await l.chats.back(id, turn.turn_id) : `${l.record.name} can't be reached`;
      if (no !== null) toast(`It didn't go back: ${no}.`, 6000);
    };
    // (the next turn runs already, with a message that waited)
    if (r?.turn === turn.turn_id) return { kind: "filter", back: { further: r.further, soon: r.soon, go: goBack } };
    if (!s || s.turn !== turn.turn_id) return null;
    const afresh = !s.afresh ? undefined : { why: s.stuck ? "stuck" as const : s.kind === "full" ? "full" as const : "filter" as const, go: async (again: boolean) => {
      const no = (await ensure(l)) ? await l.chats.afresh(id, turn.turn_id, again) : `${l.record.name} can't be reached`;
      if (no !== null) toast(`Not cleared: ${no}.`, 6000);
    } };
    const back = s.back && { further: s.back.further, go: goBack };
    return { kind: s.kind, stuck: s.stuck, paused: s.paused, ...(afresh ? { afresh } : {}), ...(back ? { back } : {}), ...(s.again ? { again: s.again } : {}), ...(GOES_ON.has(s.kind) && mayResend(id) ? { goOn: () => void resend(id, GO_ON) } : {}) };
  },
  mayResend, resend, clear, clearable: (id) => clearable(nowId(id)),
  settings,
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
        if (d) { chooseDraft(d, { ...d.choice, mode: mode || undefined, kept: undefined }, d.offered); return null; }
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
          chooseDraft(d, { ...d.choice, folder: got.folder }, d.offered);
          return null;
        },
        async list() {
          const loc = locations().find((x) => x.id === `machine:${l.record.id}`);
          return ((await loc?.list("/")) ?? []).filter((e) => e.kind === "folder").map((e) => e.path.split("/").pop()!).filter((n) => !n.startsWith(".")).sort();
        },
      } }),
    });
  },
  agentsFor(id) {
    const own = drafts.get(id)?.host ?? hostOf(id)?.record.id, mine = drafts.get(id)?.made ?? id;
    const all = [...live.values()], as = hostsAs(own, all.map((l) => l.record));
    return all.filter((l) => l.link.client).flatMap((l) => {
      const place = as.get(l.record.id), { name: host } = l.record, alike = all.some((x) => x !== l && x.record.name === host);
      return l.chats.chats.flatMap((c) => {
        const name = calledOf(c);
        // (two hosts of one name: each as it's written)
        return !name || c.id === mine ? [] : [{ name, title: titleOf(c), host: (alike && place) || host, text: place ? `@${name}@${place}` : `@${name}`, at: c.updated }];
      });
    });
  },
  places: () => searcher.places(toSearch),
  away: () => hostAgents.unheard()?.away ?? [],
  unheard() {
    const l = ourHosts()?.filter((r) => !live.get(r.id)?.listed), down = (r: HostRecord) => { const k = live.get(r.id); return !!k?.link.down && !k.link.client; }, old = (r: HostRecord) => { const k = live.get(r.id); return !!k && needsUpdate(k.link); };
    return l ? { asked: l.filter((r) => !down(r)).map((r) => r.name).sort(), away: l.filter((r) => down(r) && !old(r)).map((r) => r.name).sort(), old: l.filter(old).map((r) => r.name).sort() } : null;
  },
  searched: () => searcher.closed(),
  keptHere: () => searcher.size(),
  async isOn(host, id) {
    if (drafts.has(id)) return drafts.get(id)!.host === host;
    const l = live.get(host), has = () => live.get(host) === l && !!l?.chats.chats.some((c) => c.id === id);
    if (!l || has()) return has();
    // (its list still on its way, or from before the chat was made)
    if (!(await openLink(l.record, l.link))) return false;
    await catchUp(l);
    if (!has()) await l.chats.refresh();
    return has();
  },
  keep(id) { const l = hostOf(id); if (l) mark(l, id); },
  // (an older host's chat is shown from its end, and the rest comes by itself)
  reading: (id) => { const c = hostOf(id)?.chats; return loads.has(id) || !!c && c.isPart(id) && !c.can.has("end") && !c.problem(id); },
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
      if (!loc || !c) throw new Error("that computer's files aren't open here.");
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
    for (const [k, d] of drafts) if (k !== state.current && !restored.has(k) && !attaching.has(k) && !d.making && !d.named && !d.handle && !pins[k] && !d.thread.entries.length && !unsentIn(k).trim()) left = drafts.delete(k);
    if (left) keepDrafts();
    return [...live.values()].sort((a, b) => a.record.name.localeCompare(b.record.name)).map((l) => {
      const its = [...drafts.values()].filter((d) => d.host === l.record.id), made = new Set(its.map((d) => d.made));
      // (one being made there now is in the list once, though its host has it already)
      const making = (c: ChatSummary) => its.some((d) => d.making && (d.made ? d.made === c.id : !c.last && (c.title === d.thread.title || (!c.title && !d.named))));
      // (one there that no one has written in or named, with no file open beside it, isn't listed but as the one shown, as
      //  in this browser)
      const empty = (c: ChatSummary) => !l.chats.thread(c.id)?.artifacts.length && !c.last && !c.title && !c.running && !c.queued && !pins[c.id] && c.id !== state.current && !attaching.has(c.id) && !hasDraft(c.id);
      const mine = l.chats.chats.filter((c) => !making(c) && (c.last || !made.has(c.id)) && (all || !empty(c))).sort((a, b) => b.updated - a.updated).map((c) => ({ id: c.id, title: titleOf(c), tags: tagsOf(c), ...(calledOf(c) ? { handle: calledOf(c) } : {}), created: c.created, updated: c.updated, typed: Math.max(c.updated, typedAt(c.id)), pinned: !!pins[c.id], running: !!c.running && !!l.link.client, stopped: stoppedOf(c), ...(c.cut || stoppedOf(c) ? { noAnswer: true } : {}), ...asksOf(c) }));
      const fresh = its.map((d) => ({ id: d.thread.id, title: d.thread.title, tags: d.tags, ...(d.handle ? { handle: d.handle } : {}), created: Infinity, updated: Infinity, typed: Math.max(d.typed ?? 0, typedAt(d.thread.id), begunAt(d.thread.id)), pinned: !!pins[d.thread.id], running: d.making, waiting: false, questions: [] }));
      return { id: l.record.id, name: l.record.name, state: stateOf(l), listed: !!l.listed, words: words(l), none: noneOf(l), old: needsUpdate(l.link), linked: !!l.link.client, update: updatesOf(l.link).ready ?? undefined, chats: [...[...fresh, ...mine].filter((c) => c.pinned), ...[...fresh, ...mine].filter((c) => !c.pinned)] };
    });
  },
  open: (id) => show(id),
  answer: (id, question) => void show(id).then(() => showQuestions(id, question)),
  panel,
  agentIn(chat) {
    const id = nowId(chat), d = drafts.get(id), l = d ? live.get(d.host) : hostOf(id), s = d ? undefined : summaryOf(id);
    if (!l || (!d && !s)) return null;
    const handle = d ? d.handle : calledOf(s!);
    return { title: d ? d.thread.title : titleOf(s!), host: l.record.name, ...(handle ? { handle } : {}), tags: (d ? d.tags : tagsOf(s!)) ?? [] };
  },
  can: (chat, what) => { const id = nowId(chat), d = drafts.get(id); return !!d && what === "rename" || !(d && what === "archive") && !!(d ? live.get(d.host) : hostOf(id))?.chats.can.has(what); },
  async fresh(chat) {
    const id = nowId(chat), l = hostOf(id);
    if (drafts.has(id) || !l) return null;
    return (await ensure(l)) ? l.chats.refresh() : `${l.record.name} can't be reached now.`;
  },
  async freshAll() {
    const no = await Promise.all([...live.values()].filter((l) => hostState(l.link).dot === "on").map(async (l) => { const e = await l.chats.refresh(); return e && `${l.record.name} didn't say which agents are in it: ${e}`; }));
    return no.find(Boolean) ?? null;
  },
  async putIn(chat, a) {
    const id = nowId(chat), d = drafts.get(id), l = d ? live.get(d.host) : hostOf(id);
    if (!l) return "That chat is no longer here.";
    // (one not made there yet: said with its first message)
    if (d) { if (d.making) return "This chat is being made on its computer: try again once it is."; if (a.tags) d.tags = a.tags; if (a.handle !== undefined) d.handle = a.handle || undefined; keepDrafts(); redraw(); return null; }
    if (!(await ensure(l))) return `${l.record.name} can't be reached now.`;
    const e = await putAt(l, id, a);
    redraw();
    return e;
  },
  create: (host, project) => create(host, project),
  ours: () => [...live.values()].map((l) => ({ id: l.record.id, name: l.record.name })).sort((a, b) => a.name.localeCompare(b.name)),
  archived: () => [...live.values()].flatMap((l) => l.chats.archived.map((c) => ({ id: c.id, title: c.title, host: l.record.name, at: c.archived }))).sort((a, b) => b.at - a.at),
  archive, unarchive,
  rename(chat, title) {
    const id = nowId(chat), d = drafts.get(id), l = hostOf(id);
    if (d) { d.thread.title = title; d.named = true; keepDrafts(); redraw(); for (const f of placesChanged) f(); return; }
    if (!l) return;
    // (shown at once; as it was again, and said, when the host hasn't taken it)
    const name = (from: string, to: string) => { const c = summaryOf(id), t = l.chats.thread(id); if (c && c.title === from) c.title = to; if (t) t.title = to || "New chat"; };
    const was = summaryOf(id)?.title ?? "";
    name(was, title);
    for (const f of placesChanged) f();
    void ensure(l).then(async (ok) => {
      const e = ok ? await l.chats.set(id, { title }) : "";
      if (e !== null) { name(title, was); for (const f of placesChanged) f(); if (e) toast(`Not renamed: ${e}`, 5000); }
      redraw();
      if (id === state.current) renderHeader();
    });
  },
  pin(chat) { const id = nowId(chat); if (!hostAgents.has(id)) return; const p = readJson<Pinned>(PINS, {}); if (p[id]) delete p[id]; else p[id] = "new"; writeJson(PINS, p); window.dispatchEvent(new Event(HOSTS_ARRANGED)); redraw(); },
  remove(chat) {
    const id = nowId(chat);
    if (drafts.get(id)?.making) { toast("This chat is being made on its computer: delete it once it is.", 4000); return; }
    const d = drafts.get(id);
    if (d) {
      deleting.set(id, { host: d.host, list: listOf(d.host) });
      drafts.delete(id); movePane(id); unpin(id); dropDraft(id); keepDrafts();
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
        cache.drop(l.record.id, id); movePane(id); takeMarks(l.record.id, id, undefined); looked.delete(id); dropDraft(id); forgetAnswers(id, true); unpin(id);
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
    if (!loc) throw new Error("that computer's files aren't open here.");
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

/** Who asks, as a person knows them apart: the chat's title and its agent's name, "Tide tables (@tides)", where that
 *  is news (nameNews). */
const ASKER_MAX = 60;
function askerOf(id: string): string {
  const x = hostAgents.agentIn(id), title = writtenOut(x?.title.trim() ?? ""), at = x?.handle && nameNews(title, x.handle, x.tags.length > 0) ? `@${x.handle}` : "", short = title.length > ASKER_MAX ? `${title.slice(0, ASKER_MAX - 1).trimEnd()}…` : title;
  if (!title || title === "New chat") return at || (hostAgents.label(id)?.agent ?? "The agent");
  return at && title !== at ? `${short} (${at})` : short;
}
/** What a chat's agent waits to hear from the person, for the list: its open questions, or, on a host whose questions
 *  have no ids, the last one's words; what it waits to be allowed (host-may.ts); and the clones it asks for
 *  (host-clone.ts). */
function asksOf(c: ChatSummary) {
  const its = questionsOf(c), qs = openOf(c.id, its), old = its.length ? undefined : c.asking, clones = [...clonesWaiting(c.id), ...awayWaiting(c.id)], may = approvalsOf(c).map((a) => ({ text: inShort({ text: bare(a.text) }), at: a.at }));
  return { waiting: !!(qs.length || old || clones.length || may.length), questions: [...may, ...(qs.length ? qs.map((q) => ({ id: q.id, text: inShort(q), at: q.at })) : old ? [{ text: inShort({ text: old }), at: c.updated }] : []), ...clones] };
}
/** …and for the desktop (page/notices.ts), each by itself, under a key it has in every tab. */
const waitsOf = (c: ChatSummary): Waits[] => { const x = { chat: c.id, who: calledOf(c) ?? titleOf(c) }; return [
  ...openOf(c.id, questionsOf(c)).map((q): Waits => ({ ...x, key: `${c.id}/${q.id}`, kind: "ask", at: q.at, q: q.id, text: q.title ? `${q.title}: ${q.text}` : q.text })),
  ...approvalsOf(c).map((a): Waits => ({ ...x, key: `${c.id}/a${a.id}`, kind: "may", at: a.at, text: bare(a.text) })),
  ...clonesWaiting(c.id).map((w): Waits => ({ ...x, key: `${c.id}/c${w.at}`, kind: "may", at: w.at, text: w.text }))]; };
const nameOf = (chat: string) => { const c = summaryOf(chat); return c ? calledOf(c) ?? titleOf(c) : null; };
/** The chat's questions beside it (page/questions.ts), and the bar over the message box. */
function asks(t: Thread) { syncQuestions(); syncApprovals(); askBar(t); }
/** Over the composer: that the host's agent asks something (a button opens the questions; on a host whose questions have
 *  no ids, the next message answers it), or why the chat couldn't all be read. */
function askBar(t: Thread) {
  const asking = hostOf(t.id)?.chats.asking(t.id), problem = hostOf(t.id)?.chats.problem(t.id);
  const who = askerOf(t.id), qs = openOf(t.id);
  sayAsks(t.id, [...(qs.length ? qs.map((q) => ({ id: q.id, text: `${who} asks: ${inShort(q)}` })) : asking ? [{ id: `: ${asking}`, text: `${who} asks: ${asking}` }] : []), ...(problem ? [{ id: `! ${problem}`, text: problem }] : [])]);
  const of = bar(t.id), text = of?.text ?? (asking ? `${who} asks: ${asking}` : problem ?? "");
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
  const item = (label: string, sub: string, f: () => void, chat = false) => { const b = el("button", { type: "button", onclick: () => { if (chat) menu.dataset.chosen = "1"; menu.remove(); if (d) d.close(); else anchor.focus(); f(); } }, el("b", { textContent: label }), ...(sub ? [el("span", { textContent: sub })] : [])); b.setAttribute("role", "menuitem"); menu.append(b); return b; };
  // (what other agents will write to: there from the start, and the person's to change here. Left as it is, it's taken from
  //  the chat's first message, by its host)
  const stands = suggested(), name = el("input", { type: "text", maxLength: 41, value: stands, title: "What your other agents write to. If you leave it, its first message names it.", spellcheck: false, autocapitalize: "off" }), named = () => { const n = name.value.trim().replace(/^@/, "").toLowerCase(); return n && n !== stands ? n : undefined; };
  // (those that can be used first; how each is changes in its place while the list is open, and none moves)
  const host = (l: Live) => {
    const b = item(`On ${l.record.name}`, "…", () => void create(l.record.id, project, named()), true), sub = b.lastElementChild!;
    b.classList.add("on-host");
    b.title = l.record.name;
    sub.before(stateMark(l.link, (s) => { sub.textContent = s.dot === "off" ? "Write now, send once it's back" : "Claude Code or Codex"; }));
  };
  const order = { on: 0, wait: 1, off: 2 }, hosts = (which = (_l: Live) => true) => { for (const l of [...live.values()].filter(which).sort((a, b) => order[hostState(a.link).dot] - order[hostState(b.link).dot] || a.record.name.localeCompare(b.record.name))) host(l); }, off = (l: Live) => hostState(l.link).dot === "off";
  hosts((l) => !off(l));
  for (let i = 0; i < unknown; i++) { item("…", "Looking up your computers", () => {}); (menu.lastElementChild as HTMLButtonElement).disabled = true; }
  const none = [...menu.children];
  item("In this browser", inTab(), () => { if (named()) toast("A chat in this browser has no name for messages: your agents can't write to it.", 6000); here(); }, true);
  menu.lastElementChild!.lastElementChild!.classList.add("new-in-tab");
  hosts(off);
  if (!project) item("New project…", "", newProject);
  const addHost = item("Add a computer…", "", openHostsDialog);
  const offerImport = () => {
    if (!live.size) return;
    const button = item("Import an agent…", "", importAgent);
    button.classList.add("on-host");
    addHost.before(button);
  };
  offerImport();
  if (live.size) menu.append(el("label", { className: "new-name" }, el("span", { textContent: "Name for messages" }), name));
  if (d) { d.append(menu, el("div", { className: "row" }, el("button", { type: "button", textContent: "Cancel", onclick: () => d.close() }))); d.showModal(); }
  else {
    // (over the list, which stays where it is)
    document.body.append(menu);
    // (wide enough for how a computer is and what choosing it means, on one line)
    const w = Math.min(Math.max(r.width, 280), innerWidth - 8);
    Object.assign(menu.style, { position: "fixed", zIndex: "60", margin: "0", width: `${w}px`, maxHeight: `${innerHeight - 10}px` });
    Object.assign(menu.style, { left: `${Math.max(4, Math.min(r.left, innerWidth - w - 4))}px`, top: `${Math.max(4, Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 6))}px` });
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
      offerImport();
    };
    onOurs.add(told); window.addEventListener(HOSTS_FORGOTTEN, told);
  }
  menu.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  const away = (e: Event) => { if (!menu.contains(e.target as Node) && e.target !== anchor) menu.remove(); };
  if (!d) { addEventListener("pointerdown", away, true); whenGone(menu, () => removeEventListener("pointerdown", away, true)); }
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
  const runs: Cloner["runs"] = (host, agent, model, effort) => { const l = live.get(host); return l ? runsThere(l, { agent, model, effort }) : { model: "", effort: "" }; };
  // (the person went elsewhere since they asked for it: they stay there. Of two clones, the later one is shown)
  const making = (host: string) => {
    const at = placeMoves(), n = ++cloned;
    return (id: string) => { const l = live.get(host); if (l) void l.chats.refresh().then(() => { if (placeMoves() !== at || n < shownClone || !session.chat(id)) return; shownClone = n; return bringChat(id, show); }); };
  };
  mountAways((host, chat) => hostOf(chat)?.record.id === host, redraw);
  mountClones({
    of, runs, making,
    mode: (host, agent, id) => { const m = live.get(host)?.chats.modes[agent]; const w = m ? modeWords(m, id) : "?"; return w.includes("?") ? "" : w; },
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
    press(id, q, text, mid, signed) { const l = hostOf(id); return l && (signed ? signedBefore(writer(), signed).press : l.chats.press(id, text, mid, q)); },
    async answer(id, q, text, mid, press) { const l = hostOf(id), context = l && besideOf(l, l.chats.thread(id)); if (!l || !(await ensure(l))) return { failed: `${l?.record.name ?? "its computer"} can't be reached now` }; return l.chats.answer(id, q, text, mid, context, press); },
    async dismiss(id, q) { const l = hostOf(id); return l && (await ensure(l)) ? l.chats.dismiss(id, q) : { failed: `${l?.record.name ?? "its computer"} can't be reached now` }; },
    attach: attachTo,
    attaching: (id, on) => hostAgents.attaching(id, on),
    who(id) { const x = drafts.has(id) ? null : hostAgents.label(id); return x && { agent: askerOf(id), host: x.host }; },
    turn: (id, q) => hostOf(id)?.chats.thread(id)?.asked?.[q]?.turn,
    idle(id) { const l = hostOf(id), c = summaryOf(id); return !!l?.link.client && !!c && !c.running && (c.queued ?? 0) <= (c.idles ?? 0); },
    has(id, mid) { const l = hostOf(id); return l?.chats.thread(id)?.entries.some((e) => e.kind === "user" && e.id === mid) || (l?.link.client && !l.chats.isPart(id) && !l.catching && l.gen === l.link.gen && looked.has(id) && !loads.has(id) ? false : undefined); },
    redraw,
  });
  hooks.start.push(() => mountNotices({
    hosts: () => (hostsHidden() ? [] : [...live.values()].map((l) => ({ id: l.record.id, sure: !!l.link.client && !!l.heard, its: l.chats.chats.flatMap(waitsOf) }))),
    own: () => state.threads.flatMap((t) => t.entries.flatMap((e) => (e.kind === "turn" && !e.outcome && !e.away ? Object.values(e.attention ?? {}).filter((a) => a.state === "open").map((a): Waits => ({ key: `${t.id}/x${a.id}`, chat: t.id, who: t.title, kind: "may", at: 0, text: a.title })) : []))),
    shown: () => (fileMode || overPlace() ? "" : state.current),
    open: (id, q) => { if (isHostChat(id)) { if (q) hostAgents.answer(id, q); else hostAgents.open(id); } else void showChat(id); },
  }));
  // (a chat there has no notes: none offered)
  hooks.threadRender.push((t) => { const n = document.querySelector<HTMLElement>("#note"); if (n) n.hidden = drafts.has(t.id) || !!hostOf(t.id); });
  hooks.threadRender.push(waitForPane);
  hooks.threadRender.push((t) => { if (!up) { up = true; queueMicrotask(() => { goWanted(); saySought(); }); } asks(t); });
  // A reload can interrupt a write begun on pagehide. Start
  // keeping the newly opened file now, after renderArtifacts reopens a closed tab.
  hooks.fileOpened.push((t, _id, added) => {
    if (!added) return;
    const l = hostOf(t.id);
    if (l && l.chats.thread(t.id) === t) inTurn(t.id, () => store(l, t.id));
  });
  // (a file opened beside a host's chat is a tab of it, kept with it here)
  hooks.paneShown.push((_, liveOnly) => {
    // The tab that moved the file updated the shared copy. This tab may
    // have fewer files open and must not replace it just for redrawing.
    if (liveOnly || fileMode) return;
    if (drafts.has(state.current)) keepDrafts();
    const l = openArtifact !== undefined ? hostOf(state.current) : undefined;
    if (l) keep(l, state.current);
  });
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
  const changed = () => { if (!ran) return; sync(); if (begun) restoreSent(); settle(); };
  window.addEventListener(HOSTS_CHANGED, changed);
  // (a sign-out, here or in another tab: the hosts' section, their chats shown and the copies of them go)
  window.addEventListener(HOSTS_FORGOTTEN, (e) => {
    signedOut = sends; hiddenAt = null;
    // (while the page's modules still load it has kept nothing yet, and drafts.ts may not be there)
    if (ran && (e as CustomEvent).detail === "other") dropOwnEarly();
    wanted = null; sought = soughtSaid = ""; setOpening(null);
    if (ran) {
      out = true;
      for (const [host, l] of live) takeTheirs(host, l);
      const its = left.filter((x) => Date.now() - x.at < LEFT_MS);
      try { sync(); } finally { out = false; left = []; }
      if (its.length && (e as CustomEvent).detail !== "signed out" && !signingOut()) onceSeen(() => { if (!signingOut()) keepTheirs(its); });
      settle(false);
    }
    // (words shown a moment before, as the records went: not left on the screen either)
    for (const d of document.querySelectorAll("dialog.host-gone-dlg, dialog.host-page-dlg, dialog.host-chat-dlg, dialog.new-where, .tmenu, .new-menu .on-host")) d.remove();
  });
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === "sb-hosts-v1") changed(); if (e.key === HOST_NEW && begun) yielded(); });
  // (the page goes while a message is on its way: whether the host has it isn't known, so it's in its chat's box after)
  // (what the record of those on their way has room for only now, a new chat's own record gone, isn't its box's any more)
  window.addEventListener("pagehide", () => { keepDrafts(); if (hostsHidden()) { if (begun) keepSent(); return; } keepSent(); flushDrafts(); keepNow(); keepMarks(); });
  // (a script is about to run, which can hold this page too: the boxes' words are flushed after this, by page.ts. What's on its
  //  way isn't put back in a box: this page goes on)
  window.addEventListener(KEEP_TYPED, () => { keepDrafts(); if (!hostsHidden()) keepNow(); });
  // (also as it's shown again after a while in the browser's memory, where it heard nothing)
  window.addEventListener("storage", (e) => { if (e.key === HOST_SENT) hearSent(); });
  window.addEventListener("pageshow", (e) => { if (e.persisted) { hearSent(); dropMarks(page); } });
}
