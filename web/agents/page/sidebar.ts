// The Agents page (web/agents/page.ts): the chat list.
import { againShort, END_SHORT } from "../../workspace/agent-chat/turn-end";
import { stoppedHere, stopWords } from "./stopped";
import { movePane } from "./pane-tab";
import { putMarker, type Thread, type UserEntry } from "../../workspace/agent-chat/events";
import { $, toast } from "./dom";
import { dropDraft } from "./drafts";
import { blankAsks, blankHosts, blankRows } from "./first-paint";
import { hooks } from "./hooks";
import { lastOpen, mayEndThread, mayLeaveThread, renderArtifacts } from "./pane";
import { fileMode, overPlace, showChat } from "./home";
import { renderAll, scrollToEnd } from "./render";
import { current, isRunning, save, session, state } from "./session";
import { forgetPlacesOf } from "./may-use";
import { LINUX_PROTO, artifactsPending, delegateUi, hostAgents, linuxClaude, linuxOf, setArtifactsPending, setOpenArtifact } from "./state";
import { clearContext, clearable, cloneChat } from "./chat-polish";
import { hasDraft } from "./drafts";
import { filesOnWay } from "./md-composer";
import { UNTITLED } from "../../workspace/agent-chat/title";
import { uiNext } from "./ui-flag";
import { agoNode } from "./questions";
import { hostRecords } from "../../workspace/hostlink/hosts";
import { HOST_ANSWERED, SIDE_FOLDED_KEY } from "../../workspace/hostlink/sign-out";
import { bySideOrder, moveSection, onSideOrder, sideOrder } from "./side-order";
import { answered } from "./answered";
import { arranged, byActivity, byHand, byName, namedOrder, onAgentOrder, orderOf, type Place, place } from "./agent-order";
import { listedIn as inKnown, projectNames } from "../project-names";
import { newChatMenu } from "./host-agents";
import { onAccountHosts } from "./host-follow";
import { hideUntold, howToUpdate, UNTOLD, untold } from "./untold";
import { openProjectPage } from "./project-page";
import { activity, coordinatorOf, localActivity } from "./project-who";
import { emptyProject, moveTo, newProject, projectMenu, projectWindow, retitled, sectionMenu } from "./projects";
import { nameNews } from "../../workspace/agent-name";
import { filterAgents } from "../../workspace/agent-filter";
import { whoWords } from "../dialog-head";
import { aboutChat } from "./chat-about";
import { untilLetGo } from "../../workspace/agent-chat/held-key";
import { focusBack } from "../../workspace/focus-back";
import { icon } from "../../workspace/icons";
import { pointerDrag } from "../../notebook/pointer-drag.js";

/** A chat's ⋯ menu: Rename (in place), Pin or Unpin, Delete (asked first; not while it runs). */
/** A line across the chat (C7, C8): a note entry, never sent, never in what's sent to an agent. */
export function addMarker(t: Thread, marker: NonNullable<UserEntry["marker"]>, text: string, waiting: readonly UserEntry[] = []) {
  putMarker(t.entries, marker, text, waiting);
  save();
  if (t.id === current().id) renderAll();
}
/** `host`: a chat on one of the person's hosts (its id, name and pin; page/host-agents.ts), which has fewer. */
function threadMenu(t: Thread, at: HTMLElement, rowBtn: HTMLButtonElement, pos?: { x: number; y: number }, host = false) {
  document.querySelector(".tmenu")?.remove();
  const menu = Object.assign(document.createElement("div"), { className: "tmenu" });
  menu.setAttribute("role", "menu");
  const item = (label: string, fn: () => void, danger = false) => { const b = Object.assign(document.createElement("button"), { type: "button", textContent: label, className: danger ? "danger" : "" }); b.setAttribute("role", "menuitem"); b.onclick = (e) => { menu.remove(); /* (by key: on from the chat's row, not from the page's start) */ if (e.detail === 0) byKey(t.id); if (uiNext()) rowBtn.focus({ preventScroll: true }); fn(); }; menu.append(b); };
  item("Rename", () => renameThread(t, rowBtn));
  item(t.pinned ? "Unpin" : "Pin", () => { if (host) { hostAgents?.pin(t.id); return; } t.pinned = !t.pinned; save(); renderSidebar(); });
  if (host) { item("Agent and model…", () => hostAgents?.settings(t.id)); if (hostAgents?.clearable(t.id)) item("Clear context…", () => void hostAgents?.clear(t.id)); }
  else {
  // (C8: the agent starts over at the next message; what was said stays visible, above a "Context cleared" line)
  // (the next UI: Clone…, a new chat with this chat's agent and configuration, and Clear context…, its agent fresh after
  //  a confirm (page/chat-polish.ts))
  if (uiNext()) item("Clone…", () => void cloneChat(t));
  if (uiNext()) { if (clearable(t)) item("Clear context…", () => void clearContext(t)); }
  else if (LINUX_PROTO && linuxOf(t.id) && t.entries.some((e) => e.kind === "turn")) item("Clear", () => {
    if (isRunning(t)) { toast("Stop this chat's agent before clearing its context.", 5000); return; }
    linuxClaude?.clear?.(t.id);
    addMarker(t, "context-cleared", "Context cleared");
  });
  }
  for (const m of hooks.sideMenuItems) if (!!m.host === host && (m.shows?.(t) ?? true)) item(m.label, () => m.run(t));
  if (uiNext()) item(host ? "Name and project…" : "Project…", () => projectWindow(t.id));
  if (uiNext()) for (const [label, up] of [["Move up", true], ["Move down", false]] as const) if (beside(t.id, up)) item(label, () => { const to = beside(t.id, up); if (to) { place(to.part, to.ids, t.id, to.place); focusRow(t.id); } });
  // With no section headings, the browser's chats have no section menu to undo a manual order.
  if (uiNext() && !host && orderOf("browser") && !$("#threads").querySelector(".thost")) sortItem("browser", item);
  if (host && hostAgents?.can(t.id, "archive")) item("Archive…", () => void hostAgents?.archive(t.id));
  item("Delete", () => { if (host) hostAgents?.remove(t.id); else void deleteThread(t); }, true);
  const r = at.getBoundingClientRect();
  if (!uiNext()) Object.assign(menu.style, { left: `${Math.round(r.left)}px`, top: `${Math.round(r.bottom + 4)}px` });
  document.body.append(menu);
  // (the next UI: under its ⋯, or where it was right-clicked or long-pressed, kept on the screen; its first item
  //  focused, ↑ and ↓ move, Escape closes it back on the chat)
  if (uiNext()) {
    const x = pos?.x ?? r.left, y = pos?.y ?? r.bottom + 4;
    Object.assign(menu.style, { left: `${Math.round(Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 6)))}px`, top: `${Math.round(Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 6)))}px` });
    menuKeys(menu, () => focusRow(t.id));
  }
}
/** A chat or project menu: arrows move inside it. Tab continues from the sidebar, in either direction. */
export function menuKeys(menu: HTMLElement, back: () => void) {
  menu.querySelector("button")?.focus({ preventScroll: true });
  menu.addEventListener("keydown", (e) => {
    if (e.key === "Tab" || e.key === "Escape") {
      if (e.key === "Escape") e.preventDefault();
      menu.remove();
      back();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const bs = [...menu.querySelectorAll("button")], i = bs.indexOf(document.activeElement as HTMLButtonElement);
      bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length]?.focus();
    }
  });
}
/** The keyboard on a chat's row, as the list is drawn now. */
const focusRow = (id: string) => document.querySelector<HTMLElement>(`#threads .thread[data-thread="${CSS.escape(id)}"]`)?.focus();
/** …after a key that did something: held down still, it doesn't press the row too. */
const byKey = (id: string) => { focusRow(id); untilLetGo(); };
function renameThread(t: Thread, rowBtn: HTMLButtonElement) {
  // (the chat's row as it is now: a streaming reply redraws the list on every chunk, so the row the menu was opened from
  //  may be gone by the click, and an input put in its place would never be seen, #18026)
  const row = rowBtn.isConnected ? rowBtn : [...document.querySelectorAll<HTMLButtonElement>("#threads .thread")].find((b) => b.dataset.thread === t.id);
  if (!row) return;
  const input = Object.assign(document.createElement("input"), { className: "trename", value: t.title });
  input.setAttribute("aria-label", "Chat name");
  row.replaceWith(input);
  input.focus(); input.select();
  let done = false;
  // (`said`: Enter, which gives the chat the name even if it's the one it has)
  const finish = (keep: boolean, said = false) => {
    if (done) return;
    done = true;
    const v = input.value.trim().slice(0, 120), on = !!hostAgents?.thread(t.id);
    if (keep && v && (v !== t.title || (said && !on && !t.named))) { const was = t.title; t.title = v; if (on) { hostAgents!.rename(t.id, v); retitled(t.id, was); } else { t.named = true; delete t.made; save(); } }
    input.remove(); sidebarKey = ""; renderSidebar();
  };
  input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); finish(true, true); byKey(t.id); } else if (e.key === "Escape") { e.preventDefault(); finish(false); byKey(t.id); } else if (e.key === "Tab") { /* (on from the row, either way) */ finish(true); focusRow(t.id); } };
  input.onblur = () => finish(true);
}
async function deleteThread(t: Thread) {
  if (isRunning(t)) { toast("Stop this chat's agent before deleting the chat.", 5000); return; }
  if (!confirm(`Delete the chat ${whoWords(aboutChat(t.id))}? Its messages are removed from this browser; files it made stay.`)) return;
  // (the next UI: from Home the chat isn't shown, so there is nothing of it to leave, and Home stays as it is)
  // (asked before anything of it is put away: Cancel leaves it as it was)
  if (!(await mayEndThread(t.id))) return;
  if (t.id === state.current && !fileMode && !(await mayLeaveThread())) return;
  session.remove(t);
  movePane(t.id);
  dropDraft(t.id);
  try { localStorage.removeItem(`lp-chat-${t.id}`); } catch {}
  forgetPlacesOf(t.id);
  // (the only chat deleted: a fresh empty chat in its place, saved, so the deleted one doesn't come back on a reload)
  // (a host's chat shown while it was deleted stays shown)
  if (!state.threads.length) {
    const was = state.current;
    session.newThread();
    if (session.chat(was)) state.current = was; else if (!fileMode) setOpenArtifact(null);
    save(); renderAll();
    return;
  }
  if (state.current === t.id) { state.current = state.threads.at(-1)!.id; if (!fileMode) setOpenArtifact(lastOpen(current())); }
  save();
  renderAll();
}

// The chat list is drawn again only when what it shows changes (the chats, their names, order, pins, which is shown and
// which is working): a streaming reply asks for a redraw on every chunk, and a redraw replaces every row's buttons, so a
// press on a chat or its ⋯ would lose its button before the release and the browser would dispatch no click (#18052).
// And while the pointer is pressed in the list, a redraw waits for the release.
type Folds = Record<string, boolean>;
let foldedHere: Folds | undefined;
function folded(): Folds {
  if (foldedHere) return foldedHere;
  try {
    const v = JSON.parse(localStorage.getItem(SIDE_FOLDED_KEY) ?? "null");
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {}
  return {};
}
/** (closed unless this is set, unlike the others) */
const ARCHIVED = "archived-open";
function fold(key: string) {
  const f = folded();
  if (f[key]) delete f[key]; else f[key] = true;
  try { localStorage.setItem(SIDE_FOLDED_KEY, JSON.stringify(f)); foldedHere = undefined; }
  catch { foldedHere = f; }
  renderSidebar();
}
/** What the box above the list finds them by (../../workspace/agent-filter.ts), and what it says of each. */
export function agentsFound(typed: string): { id: string; name: string; note: string }[] {
  const called = new Map(projectNames().map((p) => [p.id, p.name])), where = (project: string | undefined, at: string) => [project && called.get(project), at].filter(Boolean).join(" · ");
  const all = [
    ...(hostAgents?.hosts() ?? []).flatMap((h) => h.chats.map((c) => ({ id: c.id, name: c.handle ?? "", title: c.title || "New chat", tags: c.tags?.filter((t) => listedIn([t]) === undefined), where: where(listedIn(c.tags), h.name), last: c.updated, news: !!c.handle && nameNews(c.title, c.handle, !!c.tags?.length) }))),
    ...state.threads.filter((t) => t.id === state.current || !nothingIn(t)).map((t) => ({ id: t.id, name: "", title: t.title, tags: [], where: where(listedHere(t), "this browser"), last: lastIn(t), news: false })),
  ];
  return filterAgents(all, typed).map((a) => ({ id: a.id, name: a.news ? `@${a.name}` : a.title, note: [a.news ? a.title : "", a.where].filter(Boolean).join(" · ") }));
}
/** A file is dragged over the list (page/drop-file.ts): it stays as it is under the pointer meanwhile. */
let still = false;
export function stayStill(on: boolean) { still = on; if (!on && sidebarPending) { sidebarPending = false; renderSidebar(); } }
/** A closed part of it opened during that. */
export function unfold(key: string) { if (!folded()[key]) return; const was = still; still = false; fold(key); still = was; }
/** The agents the list has, or would have with every part of it open, each with where it is: the pinned first, then the
 *  latest. */
export function listedAgents(): { id: string; title: string; where: string }[] {
  const called = new Map(projectNames().map((p) => [p.id, p.name])), hosts = hostAgents?.hosts() ?? [];
  const its = [
    ...hosts.flatMap((h) => h.chats.map((c) => ({ id: c.id, title: c.title, pinned: c.pinned, last: c.updated, project: listedIn(c.tags), at: h.name }))),
    ...state.threads.filter((t) => t.id === state.current || !nothingIn(t)).map((t) => ({ id: t.id, title: t.title, pinned: !!t.pinned, last: lastIn(t), project: listedHere(t), at: "this browser" })),
  ];
  return its.sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.last === b.last ? 0 : b.last - a.last)).map(({ id, title, project, at }) => ({ id, title, where: [project && called.get(project), at].filter(Boolean).join(" · ") }));
}
/** A new chat in this browser, from its section's + or a project's (page.ts sets it: what ＋ New chat did before there were
 *  hosts). */
let newHere = async (_project?: string) => false;
export function setNewHere(f: typeof newHere) { newHere = f; }
/** …and whether there is one now (the person may have stayed where they were). */
export const newChatHere = () => newHere();
/** Which button of the list this is: its chat's or its section's, and which of theirs. */
// (a heading that says no part: this browser's, as the page's first paint has it)
const buttonOf = (e: HTMLElement) => JSON.stringify([e.closest(".trow")?.querySelector<HTMLElement>(".thread")?.dataset.thread ?? e.dataset.asks ?? "", (e.closest(".thost") && (e.closest<HTMLElement>(".thost")!.dataset.key ?? "browser")) ?? "", e.classList[0] ?? ""]);
const buttonLike = (was: string) => [...document.querySelectorAll<HTMLElement>("#threads button")].find((b) => buttonOf(b) === was);
/** Where in the list the keyboard is now: puts it there again, if by then it's nowhere (a window over the page closed). */
export function listPlace(): () => void {
  const on = document.activeElement as HTMLElement | null, was = on?.closest("#threads") ? buttonOf(on) : "";
  return () => { if (was) focusBack(() => buttonLike(was), { preventScroll: true }); };
}
const inSight = (e: HTMLElement, list: HTMLElement) => { const r = e.getBoundingClientRect(), l = list.getBoundingClientRect(); return r.bottom > l.top && r.top < l.bottom; };
/** A chat of this browser's own whose agent asked for the person's Allow and still waits for it, in this tab or another
 *  (as its card in the chat has it: workspace/agent-chat/view.ts). */
const asksHere = (t: Thread) => t.entries.some((e) => e.kind === "turn" && !e.outcome && !e.away && Object.values(e.attention ?? {}).some((a) => a.state === "open"));
const howHere = (t: Thread) => ({ waiting: asksHere(t), running: isRunning(t), stopped: isRunning(t) ? null : stoppedHere(t) });
const stopMark = (title: string, textContent = "!", off = false) => { const s = Object.assign(document.createElement("span"), { className: `twait tstop${textContent.length > 1 ? " tasks" : ""}${off ? " off" : ""}`, textContent, title }); s.setAttribute("role", "img"); s.setAttribute("aria-label", title); return s; };
const titleLater = () => { setTimeout(sayTitle); };
/** The browser tab's name: the chat shown, so several tabs of the page can be told apart. While a notebook prints it's
 *  the notebook's, which names the PDF (notebook/print-alone.ts): the chat's is said once that is over. */
export function sayTitle() {
  if (document.documentElement.classList.contains("sb-printing")) { addEventListener("afterprint", titleLater, { once: true }); return; }
  const was = document.documentElement.dataset.title ??= document.title;
  const name = overPlace()?.title ?? (fileMode ? "" : current().title);
  const title = name ? `${name} · Sagebrush` : was;
  if (document.title !== title) document.title = title;
  // (and in a narrow window's header, before what it runs on: index.html draws it, #who[data-chat])
  const who = $("#who"), chat = uiNext() ? current().title : "";
  if ((who.dataset.chat ?? "") !== chat) { if (chat) who.dataset.chat = chat; else delete who.dataset.chat; }
}
/** The chat whose row the list was last scrolled to: once for each chat shown, then the list is the person's to scroll. */
let scrolledTo = "";
/** The shown chat's row in sight, once: opened by its address, from elsewhere, or found again after a reload. While the
 *  list isn't on the page (folded, the side panel shut, a search over it), when it is there again. The list alone is
 *  scrolled: scrollIntoView would move the page too, for a list that is off a narrow screen. */
function bringUp() {
  if (fileMode) { scrolledTo = ""; return; }
  if (scrolledTo === state.current) return;
  const row = $("#threads").querySelector<HTMLElement>(".thread.on");
  if (!row?.getClientRects().length) return;
  scrolledTo = state.current;
  for (let p = row.parentElement; p && p.tagName !== "NAV"; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight || !/auto|scroll/.test(getComputedStyle(p).overflowY)) continue;
    const r = row.getBoundingClientRect(), box = p.getBoundingClientRect();
    if (r.top < box.top || r.bottom > box.bottom) p.scrollTop += (r.top + r.bottom - box.top - box.bottom) / 2;
    return;
  }
}
type OnHost = NonNullable<ReturnType<NonNullable<typeof hostAgents>["hosts"]>[number]["chats"][number]>;
const asThread = (c: OnHost) => ({ id: c.id, title: c.title, pinned: c.pinned, entries: [], artifacts: [], applied_seq: 0 }) as unknown as Thread;
/** Whether the list has the projects' parts: not in the classic page, nor while whose this browser is isn't known yet (no
 *  name of one is said then). Every chat is in its own computer's part otherwise. */
const grouped = () => uiNext() && projectNames().length > 0 && !document.body.classList.contains("hosts-ask");
const listedIn = (tags: readonly string[] | undefined) => (grouped() ? inKnown(tags) : undefined);
/** The project one of this browser's own chats is listed in. */
const listedHere = (t: Thread) => (t.project ? listedIn([t.project]) : undefined);
/** When something was last said in it (nothing yet: later than any). */
export const lastIn = (t: Thread) => t.entries.reduce((n, e) => Math.max(n, (e as { time?: number }).time ?? 0), 0) || Infinity;
/** The person's projects with their chats, from every host and this browser: the pinned first, then the latest. (Taken out
 *  of the lists: only while a chat is still in it.) */
function projectsNow(hosts: { name: string; chats: OnHost[] }[]) {
  if (!grouped()) return [];
  const its = new Map<string, { t: Thread; on?: OnHost; at: string; last: number }[]>(), add = (id: string | undefined, x: { t: Thread; on?: OnHost; at: string; last: number }) => { if (id) its.set(id, [...(its.get(id) ?? []), x]); };
  for (const h of hosts) for (const c of h.chats) add(listedIn(c.tags), { t: asThread(c), on: c, at: h.name, last: c.updated });
  for (const t of state.threads) add(listedHere(t), { t, at: "this browser", last: lastIn(t) });
  return projectNames().filter((p) => !p.gone || its.has(p.id)).map((p) => ({ id: p.id, name: p.name, its: arranged(`project:${p.id}`, (its.get(p.id) ?? []).sort((a, b) => Number(!!b.t.pinned) - Number(!!a.t.pinned) || (b.last === a.last ? 0 : b.last - a.last)), (x) => (x.on ? { id: x.on.id, pinned: x.on.pinned, created: x.on.created, name: x.on.handle || x.on.title } : madeHere(x.t))) }));
}
/** One of this browser's own chats, among others: it's as old as its first message. */
const madeHere = (t: Thread) => ({ id: t.id, name: t.title, pinned: t.pinned, created: t.entries.map((e) => (e as { time?: number }).time).find((x) => x) ?? Infinity });
/** A computer's chats that are in no project. */
const onlyOn = <C extends OnHost>(h: { id: string; chats: C[] }) => arranged(`host:${h.id}`, h.chats.filter((c) => !listedIn(c.tags)), (c) => ({ id: c.id, pinned: c.pinned, created: c.created, name: c.handle || c.title }));
/** This browser's own, in no project: the latest made first. */
const ownNow = (chats: Thread[]) => (uiNext() ? arranged : <T>(_: string, l: T[]) => l)("browser", [...chats].reverse().filter((t) => !listedHere(t)), (t) => ({ id: t.id, name: t.title, pinned: t.pinned, created: state.threads.indexOf(t) }));
/** A chat with nothing in it: no message, nothing typed for it or attached, no file open beside it, and neither named nor
 *  pinned. It isn't listed (the next UI) but as the one shown; it's kept as it is. */
const nothingIn = (t: Thread) => !t.entries.length && t.title === UNTITLED && !t.named && !t.pinned && !t.artifacts.length && !isRunning(t) && !hasDraft(t.id) && !filesOnWay(t.id, (c) => c);
export let sidebarKey = "", sidebarPressed = false, sidebarPending = false;
/** an agent the provider's filter stopped twice in a row: no try of its own gets it on, so the person is asked to look */
const TWICE = "The provider's filter stopped it twice in a row. Look at its chat.";
const waiting = () => (hostAgents?.hosts() ?? []).flatMap((h) => h.chats.filter((c) => c.questions.length || c.stopped?.twice).map((c) => ({ h, c, q: c.questions[0] ?? { text: TWICE, at: c.stopped!.at } }))).sort((a, b) => a.q.at - b.q.at);
/** …those the list shows: with the mouse over it only the ones it had already (their chats have their "?" at once). */
function asksNow() {
  const l = waiting(), had = asksDrawn.split(",");
  document.body.classList.toggle("asks-wait", l.some((x) => x.h.linked)); // (nothing can be answered on a host that is offline)
  if (Date.now() < overUntil && document.querySelector("#threads .thread")) return l.filter((x) => had.includes(x.c.id));
  // (over the page: one whose row is there has its ? on that; one whose row comes only now is let in)
  return openOver() ? l.filter((x) => had.includes(x.c.id) || !(order.has(x.c.id) || order.has(`${x.c.id} pinned`))) : l;
}
/** The list lies over the page, in a narrow window or on a phone: its rows stay where they are until it's shut. */
const openOver = () => { const is = document.body.classList; return is.contains("nav-open") && (matchMedia("(max-width: 900px)").matches || is.contains("side-collapsed")); };
{
  let was = false, timer = 0;
  // (drawn anew once it has slid away)
  new MutationObserver(() => { const on = document.body.classList.contains("nav-open"); if (was && !on) { clearTimeout(timer); timer = window.setTimeout(renderSidebar, 300); } was = on; }).observe(document.body, { attributeFilter: ["class"] });
}
/** The agents that wait, as the list last had them; and until when the pointer, over the list, keeps more of them out. */
let asksDrawn = "", overUntil = 0, overTimer = 0;
/** The chats as the list last had them, each with whether it's pinned: while the mouse is over it, or it's open over the page, they keep that order. */
let order = new Map<string, number>();
const placeOf = (t: { id: string; pinned?: boolean }) => t.id + (t.pinned ? " pinned" : "");
/** (Not of a part the person sorted: nothing but their own hand moves anything there.) */
function calm<T extends { id: string; pinned?: boolean }>(part: string, l: T[]): T[] {
  const over = openOver(), fresh = l.filter((t) => !order.has(placeOf(t))).length;
  if (orderOf(part) || (Date.now() >= overUntil && !over)) return l;
  // (over the page a new chat or two come above the others, which stay; a host's whole list isn't that)
  if (fresh && !(over && fresh * 2 <= l.length)) return l;
  return [...l].sort((a, b) => (order.get(placeOf(a)) ?? -1) - (order.get(placeOf(b)) ?? -1));
}
/** The mouse goes over the list: what would move its rows under it waits until it's gone, or still for a moment. */
function overList(e: PointerEvent) {
  if (e.pointerType !== "mouse") return;
  overUntil = e.type === "pointerleave" ? 0 : Date.now() + 1500;
  clearTimeout(overTimer);
  overTimer = window.setTimeout(renderSidebar, overUntil ? 1510 : 0);
}
let wasUntold = false;
onAccountHosts(() => { if (wasUntold !== (wasUntold = untold())) renderSidebar(); });
export function renderSidebar() {
  for (const f of hooks.sideRender) f();
  sayTitle();
  const list = $("#threads"), hosts = hostAgents?.hosts() ?? [], told = (h: { state: string; listed: boolean }) => h.state === "on" && h.listed;
  // (those with an answer the person hasn't seen, also of one that comes while the list isn't redrawn; a chat not made yet has none;
  //  one whose messages aren't here, with its host away, shows nothing that could be seen)
  const news = answered([...hosts.flatMap((h) => h.chats.filter((c) => c.updated !== Infinity).map((c) => ({ id: c.id, host: h.id, said: told(h), running: c.running, noAnswer: !!c.noAnswer }))), ...state.threads.map((t) => ({ id: t.id, host: "", said: true, running: isRunning(t), noAnswer: (t.entries.findLast((e) => e.kind === "turn")?.outcome ?? "completed") !== "completed" }))],
    new Set(hosts.filter(told).map((h) => h.id)), fileMode || document.hidden ? "" : state.current, () => current().entries.length > 0 && $("#log").checkVisibility());
  // (a chat being renamed: the list isn't redrawn under the person's typing; the rename's own end redraws it)
  if (list.querySelector("input.trename")) return;
  if (sidebarPressed || dragged || still) { sidebarPending = true; return; }
  const chats = uiNext() ? state.threads.filter((t) => t.id === state.current || !nothingIn(t)) : state.threads;
  const groups = projectsNow(hosts), leads = new Map(groups.map((g) => { const c = coordinatorOf(g.id, hosts); return [g.id, c?.here && c.chat]; }));
  // Without a computer New chat runs here in one press. Offer New project beside it instead of in its menu.
  $("#new-project").hidden = !uiNext() || hosts.length > 0 || hostRecords().length > 0;
  const all = ownNow(chats), pinned = all.filter((t) => t.pinned), rest = all.filter((t) => !t.pinned), parts: [string, { id: string; pinned?: boolean }[]][] = [["browser", pinned], ["browser", rest], ...hosts.map((h): [string, OnHost[]] => [`host:${h.id}`, onlyOn(h)]), ...groups.map((g): [string, Thread[]] => [`project:${g.id}`, g.its.map((x) => x.t)])], shown = parts.map(([part, l]) => [calm(part, l).map((t) => t.id), !!orderOf(part)]);
  const off = hostAgents?.archived() ?? [];
  const sayUntold = !hosts.length && untold(), asks = asksNow(), key = JSON.stringify([off, sayUntold, asks.map((x) => x.c.id), [...news], shown, state.current, fileMode, chats.map((t) => [t.id, t.title, !!t.pinned, howHere(t)]), hosts, groups.map((g) => [g.id, g.name, leads.get(g.id), g.its.map((x) => x.t.id)]), hosts.map((h) => hooks.hostPanel.map((b) => b.waits?.(h.id))), folded(), sideOrder(), blankHosts()], (k, v) => (k === "updated" || k === "typed" ? undefined : v));
  if (key === sidebarKey) return;
  sidebarKey = key;
  // (the row or heading button the keyboard was on: found again by what it's of, once the list is drawn anew)
  const on = list.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
  const back = on ? buttonOf(on) : "", rows = () => [...list.querySelectorAll<HTMLElement>(".thread")], nth = on ? rows().findIndex((r) => r.parentElement!.contains(on)) : -1;
  const seen = !!on && inSight(on, list);
  // (scrolled, and more or fewer wait at its top: the rows in sight stay where they are)
  const y = list.scrollTop, first = y > 0 ? [...list.querySelectorAll<HTMLElement>(".thread[data-thread]")].find((r) => inSight(r, list)) : null, was = first?.getBoundingClientRect().top ?? 0;
  list.innerHTML = "";
  // (Pinned, then Recent, as chat apps list them; each chat its ⋯ menu: Rename, Pin, Delete)
  const group = (name: string) => list.append(Object.assign(document.createElement("div"), { className: "tgroup", textContent: name }));
  const mine = () => { if (pinned.length) { group("Pinned"); calm("browser", pinned).forEach((t) => row(t)); group("Recent"); } calm("browser", rest).forEach((t) => row(t)); };
  // (the next UI, with projects or paired hosts: a section for each project, for each host with its chats that are in none,
  //  then this browser's own; each folds to its heading, and a heading is dragged where the person wants it)
  // (whose they are isn't known yet, as the page starts: bars in their place, as many as they had; page/first-paint.ts)
  const blank = hosts.length ? [] : blankHosts();
  inbox();
  if (blank.length) list.append(...blankAsks());
  // (no host here, and there may be some: how they come)
  if (sayUntold) {
    const hide = Object.assign(document.createElement("button"), { type: "button", className: "tnone-x", textContent: "×", title: "Don't say this again", onclick: hideUntold });
    hide.setAttribute("aria-label", hide.title);
    list.append(Object.assign(document.createElement("div"), { className: "tnone tuntold", textContent: UNTOLD }));
    list.lastElementChild!.append(" ", hide);
  }
  if (!hosts.length && !blank.length && !groups.length) mine();
  else {
    const none = (text = "No chats yet", how?: () => void) => { const e = Object.assign(document.createElement("div"), { className: "tnone", textContent: text }); if (how) e.append(". ", Object.assign(document.createElement("button"), { type: "button", className: "tnone-how", textContent: "How to update", onclick: how })); list.append(e); };
    const shut = folded(), sections = [
      ...blank.map((h) => ({ key: h.key, blank: h.n, name: "", title: "", dot: "", update: undefined as string | undefined, count: h.n, name2: "", open() {}, add: (): unknown => null, body() {} })),
      ...groups.map((g) => ({ key: `project:${g.id}`, blank: -1, name: g.name, title: `${g.name}: a project. Click for its agents and what it gives them; drag to move it.`, dot: "", update: undefined, count: g.its.length, name2: g.name, open: () => openProjectPage(g.id), add: () => { const at = [...list.querySelectorAll<HTMLElement>(".thost")].find((x) => x.dataset.key === `project:${g.id}`)!; if (!newChatMenu(at, () => newHere(g.id), g.id)) newHere(g.id); },
        body: () => { calm(`project:${g.id}`, g.its.map((x) => ({ ...x, id: x.t.id, pinned: x.t.pinned }))).forEach((x) => row(x.t, x.on, x.t.id === leads.get(g.id) ? g.name : "", x.on ? (hosts.length > 1 || g.its.some((y) => !y.on) ? x.at : "") : hosts.length ? "this browser" : "")); if (!g.its.length) none(); } })),
      ...hosts.map((h) => ({ ...h, all: h.chats.length, chats: onlyOn(h) })).map((h) => ({ key: `host:${h.id}`, blank: -1, name: `On ${h.name}`, title: `${h.name}: ${h.words}. Click for its page; drag to move it.`, dot: h.state as string, update: h.update, count: h.chats.length, name2: h.name, open: () => hostAgents!.panel(h.id), add: () => hostAgents!.create(h.id),
        body: () => { calm(`host:${h.id}`, h.chats).forEach((c) => row(asThread(c), c)); if (!h.all) none(h.none, h.old ? howToUpdate(h.id) : undefined); } })),
      { key: "browser", blank: -1, name: "In this browser", title: "Chats with an agent in this browser. Drag to move.", dot: "", update: undefined, count: all.length, name2: "this browser", open: () => fold("browser"), add: () => newHere(), body: () => { mine(); if (!state.threads.length) none(); } },
    ];
    // (one not dragged yet: a project above the others, anything else below)
    sections.sort((a, b) => bySideOrder(a.key, b.key));
    for (const s of sections) {
      if (s.blank >= 0) { list.append(...blankRows(s.blank, !!shut[s.key])); continue; }
      const closed = !!shut[s.key], head = Object.assign(document.createElement("div"), { className: "tgroup thost", draggable: true });
      head.dataset.key = s.key;
      const caret = Object.assign(document.createElement("button"), { type: "button", className: "tcaret", textContent: closed ? "▸" : "▾", title: closed ? "Show its chats" : "Hide its chats" });
      caret.setAttribute("aria-expanded", String(!closed)); caret.setAttribute("aria-label", `${s.name}: chats`);
      caret.onclick = () => fold(s.key);
      const name = Object.assign(document.createElement("button"), { type: "button", className: "thost-name", title: s.title });
      if (s.dot) name.append(Object.assign(document.createElement("span"), { className: `conn ${s.dot}` }));
      name.append(s.name);
      name.onclick = s.open;
      const add = Object.assign(document.createElement("button"), { type: "button", className: "tnew-host", textContent: "+", title: `New chat ${s.key.startsWith("host:") ? "on" : "in"} ${s.name2}` });
      add.setAttribute("aria-label", add.title);
      add.onclick = s.add;
      // (an update of the host's own is there: a small word, till it's installed)
      const upd = s.update ? Object.assign(document.createElement("button"), { type: "button", className: "thost-upd", textContent: "update", title: `${s.name2}: ${s.update} is ready. Click to see it.`, onclick: () => hostAgents!.panel(s.key.slice("host:".length), "updates") }) : null;
      upd?.setAttribute("aria-label", upd.title);
      // (what else waits for the person on that computer, and the way to it: its memory's notes)
      const id = s.key.startsWith("host:") ? s.key.slice(5) : "", pid = s.key.startsWith("project:") ? s.key.slice(8) : "", waits = hooks.hostPanel.flatMap((x) => {
        const n = id && x.waits?.(id);
        if (!n) return [];
        const b = Object.assign(document.createElement("button"), { type: "button", className: "twaits", textContent: String(n), title: `${x.label} ${n} ${n === 1 ? "waits" : "wait"} for you on ${s.name2}`, onclick: () => x.run(id) });
        b.setAttribute("aria-label", b.title);
        return [b];
      });
      // (how many of its chats work now, and how many there are: also open, where most may be out of sight; closed: whether one
      //  waits for the person, and how many stopped)
      const inside = s.key === "browser" ? all.map(howHere) : pid ? groups.find((g) => g.id === pid)!.its.map((x) => x.on ?? howHere(x.t)) : hosts.find((h) => h.id === id)!.chats.filter((c) => !listedIn(c.tags));
      // (one whose host is offline can't be seen to now: grey, not a colour that asks for something)
      const away = (c: unknown) => hosts.some((h) => !h.linked && (h.chats as unknown[]).includes(c)), halted = closed ? inside.filter((c) => c.stopped && !c.stopped.again && !c.waiting) : [], cut = halted.length;
      const cuts = cut ? stopMark(`${cut} ${cut === 1 ? "chat" : "chats"} stopped`, cut > 1 ? `!${cut}` : "!", halted.every(away)) : null;
      const asks = closed ? inside.filter((c) => c.waiting).length : 0, runs = inside.filter((c) => c.running).length, asked = asks ? Object.assign(document.createElement("span"), { className: "twait tasks" + (inside.some((c) => c.waiting && !away(c)) ? "" : " off"), textContent: asks > 1 ? `?${asks}` : "?", title: `${asks} ${asks === 1 ? "chat waits" : "chats wait"} for you` }) : null, busy = s.count ? Object.assign(document.createElement("span"), { className: "truns" }) : null;
      // (its room is there also when none works, for as many as all of them: the name beside it never moves)
      if (busy) { busy.dataset.most = String(s.count); if (runs) { const on = document.createElement("span"), of = Object.assign(document.createElement("i"), { textContent: " of" }); on.append(String(runs), of); busy.append(on); busy.title = `${runs} of ${s.count} ${s.count === 1 ? "agent is" : "agents are"} working`; } }
      // (over the end of the name's own room, for the same reason)
      const marks = asked || cuts ? Object.assign(document.createElement("span"), { className: "tmarks" }) : null;
      if (marks) {
        const on = document.createElement("span"), both = [asked, cuts].filter((x) => x !== null);
        // (a narrow panel has room for one, without its number, beside the name: that one's title tells of both)
        for (const m of both) if (m.textContent!.length > 1) m.replaceChildren(m.textContent![0]!, Object.assign(document.createElement("i"), { textContent: m.textContent!.slice(1) }));
        if (asked && cuts) asked.title += `, ${cuts.title}`;
        on.append(...both); marks.append(on);
      }
      const more = pid || uiNext() || orderOf(s.key) ? Object.assign(document.createElement("button"), { type: "button", className: "thread-more", textContent: "⋯", title: pid ? (emptyProject(pid, hosts) ? "About, rename, sort or remove this project" : "About, rename or sort this project") : `How the agents ${id ? "on" : "in"} ${s.name2} are sorted` }) : null;
      // (a heading without one keeps its room, so that the counts are under one another)
      if (more) { more.setAttribute("aria-label", `More for ${s.name}`); more.onclick = () => (pid ? projectMenu(pid, more) : sectionMenu(s.key, more, (item) => sortItem(s.key, item))); }
      head.append(caret, name, ...(marks ? [marks] : []), ...waits, ...(upd ? [upd] : []), ...(busy ? [busy] : []), ...(s.count ? [Object.assign(document.createElement("span"), { className: "tcount", textContent: String(s.count), title: `${s.count} ${s.count === 1 ? "agent" : "agents"}` })] : []), ...(more ? [more] : groups.length || sections.some((x) => orderOf(x.key)) ? [Object.assign(document.createElement("span"), { className: "tmore-room" })] : []), add);
      head.ondragstart = (e) => { e.dataTransfer?.setData("text/sb-section", s.key); head.classList.add("dragging"); };
      head.ondragend = () => head.classList.remove("dragging");
      const takes = (e: DragEvent) => !!e.dataTransfer?.types.includes("text/sb-section");
      head.ondragover = (e) => { if (!takes(e)) return;
        e.preventDefault(); head.classList.add("dropto");
        // (the line on the side it would come to)
        const from = list.querySelector(".thost.dragging"); head.classList.toggle("up", !!from && !!(head.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING));
      };
      head.ondragleave = () => head.classList.remove("dropto");
      head.ondrop = (e) => {
        if (!takes(e)) return;
        e.preventDefault(); head.classList.remove("dropto");
        moveSection(e.dataTransfer?.getData("text/sb-section") ?? "", s.key, sections.map((x) => x.key));
      };
      list.append(head);
      if (!closed) s.body();
    }
  }
  away();
  if (first && asksDrawn !== asks.map((x) => x.c.id).join()) {
    list.scrollTop = y;
    const now = list.querySelector<HTMLElement>(`.thread[data-thread="${CSS.escape(first.dataset.thread!)}"]`);
    if (now) list.scrollTop += now.getBoundingClientRect().top - was;
  }
  asksDrawn = asks.map((x) => x.c.id).join();
  const pins = new Set([...state.threads, ...hosts.flatMap((h) => h.chats)].filter((t) => t.pinned).map((t) => t.id));
  order = new Map(rows().map((r, i) => [placeOf({ id: r.dataset.thread!, pinned: pins.has(r.dataset.thread!) }), i]));
  // (its chat deleted: the next one's row, or the last; with none, New chat)
  if (back) {
    const to = buttonLike(back) ?? (nth < 0 ? null : rows()[nth] ?? rows().at(-1) ?? $("#new"));
    to?.focus({ preventScroll: true });
    // (in sight before, and moved in the list, as when it's pinned: still in sight)
    if (to && seen && list.contains(to) && rows().findIndex((r) => r.parentElement!.contains(to)) !== nth) to.scrollIntoView({ block: "nearest" });
  }
  bringUp();
  /** The archived ones, at the end, closed till they're opened: since when, and the way back out. */
  function away() {
    if (!off.length) return;
    const isOpen = !!folded()[ARCHIVED], head = Object.assign(document.createElement("button"), { type: "button", className: "tarch-h", title: "Agents you archived: they're off till you take them back out" });
    head.setAttribute("aria-expanded", String(isOpen));
    head.append(Object.assign(document.createElement("span"), { className: "tcaret", textContent: isOpen ? "▾" : "▸" }), "Archived", Object.assign(document.createElement("span"), { className: "tcount", textContent: String(off.length) }));
    head.onclick = () => { fold(ARCHIVED); const h = list.querySelector<HTMLElement>(".tarch-h"); h?.focus({ preventScroll: true }); h?.scrollIntoView({ block: "nearest" }); };
    list.append(head);
    if (isOpen) for (const c of off) {
      const title = c.title || "New chat", since = new Date(c.at), row = Object.assign(document.createElement("div"), { className: "tarch", title: `${title}, on ${c.host}\nArchived ${since.toLocaleString()}` });
      const out = Object.assign(document.createElement("button"), { type: "button", className: "tarch-out", textContent: "Take out", onclick: () => void hostAgents?.unarchive(c.id) });
      out.dataset.archived = c.id;
      out.setAttribute("aria-label", `Take ${title} back out`);
      row.append(Object.assign(document.createElement("span"), { className: "tname", textContent: title }), Object.assign(document.createElement("small"), { textContent: `since ${since.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(since.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) })}` }), out);
      list.append(row);
    }
  }
  /** The agents waiting for the person, on every host, the one waiting longest first: a click shows its chat with its
   *  questions beside it. */
  function inbox() {
    const l = asks;
    if (!l.length) return;
    const shut = !!folded().asks, n = l.reduce((s, x) => s + (x.c.questions.length || 1), 0);
    const head = Object.assign(document.createElement("button"), { type: "button", className: "asks-h" + (l.some((x) => x.h.linked) ? "" : " off"), title: "Agents that asked you something, or can't go on without you" });
    head.setAttribute("aria-expanded", String(!shut));
    head.append(Object.assign(document.createElement("span"), { className: "tcaret", textContent: shut ? "▸" : "▾" }), "Waiting for you", Object.assign(document.createElement("span"), { className: "asks-n", textContent: String(n) }));
    head.onclick = () => fold("asks");
    list.append(head);
    if (!shut) for (const { h, c, q } of l) {
      const b = Object.assign(document.createElement("button"), { type: "button", className: "asks-row" + (c.id === state.current && !fileMode ? " on" : "") + (h.linked ? "" : " off") });
      b.dataset.asks = c.id;
      const more = Math.max(0, c.questions.length - 1), sub = Object.assign(document.createElement("small"), {});
      // (who asks, before what may be cut: the chat's title and its agent's name)
      const at = c.handle && nameNews(c.title, c.handle, !!c.tags?.length) ? ` (@${c.handle})` : "", who = c.title + at;
      sub.append(Object.assign(document.createElement("span"), { className: "asks-who", textContent: at && c.title.length > 24 ? `${c.title.slice(0, 23).trimEnd()}…${at}` : who }), ` · ${h.name}${h.state === "on" ? "" : ` (${h.words})`} · `, agoNode(q.at), more ? ` · ${more} more` : "");
      b.append(Object.assign(document.createElement("span"), { textContent: q.text }), sub);
      b.title = `${q.text}\n${who}, on ${h.name}${h.linked ? "" : `. You can ${c.questions.length ? "answer" : "go on with it"} when ${h.name} is back.`}`;
      b.onclick = () => (q.id ? hostAgents!.answer(c.id, q.id) : hostAgents!.open(c.id));
      list.append(b);
    }
  }
  /** One chat; `on`: it's on one of the person's hosts (page/host-agents.ts), as its host has it; `leads`: the project it's
   *  listed in, if it coordinates that; `place`: where, said on it in a project that has chats of several places. */
  function row(t: Thread, on?: OnHost, leads = "", place = "") {
    const wrap = Object.assign(document.createElement("div"), { className: "trow" });
    if (t.pinned) wrap.dataset.pinned = "";
    const lift = () => {
      const its = on ? hosts.find((h) => h.chats.some((c) => c.id === t.id)) : undefined;
      dragged = { chat: t.id, pinned: !!t.pinned, home: its ? `host:${its.id}` : "browser", at: (on ? listedIn(its?.chats.find((c) => c.id === t.id)?.tags) : listedHere(session.chat(t.id) as Thread)) ?? "" };
    };
    wrap.onpointerdown = (e) => {
      if (!uiNext() || !e.isPrimary || e.button !== 0 || (e.target as Element).closest("input")) return;
      dragRow(e, wrap, t, lift, (x, y) => threadMenu(t, more, a, { x, y }, !!on));
    };
    const a = document.createElement("button");
    a.className = "thread" + (t.id === state.current && !fileMode ? " on" : "");
    a.dataset.thread = t.id;
    a.append(Object.assign(document.createElement("span"), { className: "tname", textContent: t.title }));
    // (its name for messages, where it isn't the title: beside it, in the row's one line)
    //  (one that nobody writes to yet: only where it isn't just what its host made of the title, or for want of one)
    const called = on?.handle ?? "";
    if (nameNews(t.title, called, !!on?.tags?.length)) a.append(Object.assign(document.createElement("small"), { className: "tas", textContent: `@${called}` }));
    if (leads) a.append(leadSign(leads));
    a.title = place ? `${t.title}, ${place === "this browser" ? "in" : "on"} ${place}` : t.title;
    if (on ? listedIn(on.tags) : listedHere(t)) {
      const off = !!on && hosts.some((h) => h.state !== "on" && h.chats.includes(on));
      const title = a.title;
      const tip = () => { a.title = title + "\n" + activity(on ?? localActivity(t, isRunning(t)), off).tip; };
      tip();
      a.onpointerenter = a.onfocus = tip;
    }
    // (beside the name: at the row's end it would push what's there)
    if (t.pinned) { const pin = Object.assign(document.createElement("span"), { className: "tpin", title: "Pinned" }); pin.setAttribute("role", "img"); pin.setAttribute("aria-label", "Pinned"); pin.append(icon("pin")); a.append(pin); }
    // (before its name: a long one would push it out of sight)
    //  (its host is offline: nothing can be done about it now, so it's grey)
    const back = on ? hosts.find((h) => !h.linked && h.chats.includes(on))?.name ?? "" : "";
    if (on ? on.waiting : asksHere(t)) a.prepend(Object.assign(document.createElement("span"), { className: "twait" + (back ? " off" : ""), textContent: "?", title: back ? `The agent asked you something. You can answer when ${back} is back.` : "Waiting for you: the agent asked you something" }));
    // (how its last turn ended, if not well: a mark before its name, and the words after it, in place of where it is. One that
    //  goes on by itself is nothing to do: when, and no mark)
    const stop = on ? on.stopped : isRunning(t) ? null : stoppedHere(t), off = !!back;
    if (stop?.again) a.append(Object.assign(document.createElement("small"), { className: "tplace tagain", textContent: `goes on ${againShort(stop.again)}`, title: stopWords(stop) }));
    else if (stop) { a.prepend(stopMark(stopWords(stop), "!", off)); a.append(Object.assign(document.createElement("small"), { className: "tplace tstopped" + (off ? " off" : ""), textContent: END_SHORT[stop.kind] })); }
    else if (place) a.append(Object.assign(document.createElement("small"), { className: "tplace", textContent: place }));
    // (the dot has its room also when it isn't there: what's before it stays where it is, one row under the other)
    const end = Object.assign(document.createElement("span"), { className: "tend" });
    if (on ? on.running : isRunning(t)) end.append(Object.assign(document.createElement("span"), { className: "dot", title: "working" }));
    // (it asks, or its last turn didn't end well: that is said already)
    else if (news.has(t.id) && !stop && !(on ? on.waiting : asksHere(t))) { const m = Object.assign(document.createElement("span"), { className: "tnew", title: "It has answered since you were last here" }); m.setAttribute("role", "img"); m.setAttribute("aria-label", "New answer"); end.append(m); }
    a.append(end);
    a.onclick = () => {
      if (on) { hostAgents!.open(t.id); return; }
      void showChat(t.id);
    };
    const more = Object.assign(document.createElement("button"), { className: "thread-more", type: "button", textContent: "⋯", title: uiNext() ? "Rename, pin, clone or delete this chat" : "Rename, pin or delete this chat" });
    more.setAttribute("aria-label", `More for ${t.title}`);
    more.onclick = (e) => { e.stopPropagation(); threadMenu(t, more, a, undefined, !!on); };
    // (the next UI: the same menu by right-click, a long press (dragRow), or the ContextMenu key (Shift+F10) on the chat)
    if (uiNext()) {
      wrap.addEventListener("contextmenu", (e) => { e.preventDefault(); if (!dragged) threadMenu(t, more, a, { x: e.clientX, y: e.clientY }, !!on); });
      a.addEventListener("keydown", (e) => { if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); threadMenu(t, more, a, undefined, !!on); } });
    }
    wrap.prepend(a);
    wrap.append(more);
    list.append(wrap);
  }
}
// ---- a chat dragged: to another place in its own part of the list, to a project, or out of it (host/docs/global.md,
// Projects). A line shows where it would land: among the rows that are pinned as it is, or aren't. Of another part, a
// project's or its own computer's (this browser's for a chat of its own; in no project there), the whole is marked too; on
// its heading, or where it has no such rows, no place in it is meant. The list isn't drawn anew meanwhile. Near its top and
// bottom, and over what is above and below it, it scrolls; so does the wheel (../../notebook/pointer-drag.js). A finger
// that stays has the chat's menu, and moving on from there drags. Escape, or letting go anywhere else, changes nothing.
/** The one dragged now: the section it has when in no project, and the project it's listed in ("": none). */
let dragged: { chat: string; pinned: boolean; home: string; at: string } | null = null;
let mark: HTMLElement | null = null, line: HTMLElement | null = null;
/** Ends the drag, or the press that may become one. */
let letGo: (() => void) | null = null;
type Landing = { /** the project it would be in; "": none */ to: string; /** …which it isn't in now: that part of the list */ other?: { head: HTMLElement; last: HTMLElement }; part: string; ids: string[]; place?: Place; /** the line's */ y?: number };
const idIn = (row: HTMLElement | undefined) => row?.querySelector<HTMLElement>(".thread")?.dataset.thread;
/** The list's own children, as drawn; and the part of it that the one at `i` is in: its key, heading, and what's in it. */
const drawn = () => [...$("#threads").children].filter((x): x is HTMLElement => x !== mark && x !== line);
function partAt(all: HTMLElement[], i: number): { key: string; head?: HTMLElement; in: HTMLElement[] } {
  while (i >= 0 && !all[i].matches(".thost")) i--;
  const from = i + 1;
  let j = from;
  while (all[j] && !all[j].matches(".thost, .asks-h")) j++;
  // (no headings: this browser's chats are all there is)
  return { key: all[i]?.dataset.key ?? (all.some((x) => x.matches(".thost")) ? "" : "browser"), head: all[i], in: all.slice(from, j) };
}
/** Where it would land, let go over `at` with the pointer at `y`; null: nothing would change. */
function landing(at: Element | null, y: number): Landing | null {
  const list = $("#threads"), all = drawn();
  if (!at || !list.contains(at) || !dragged) return null;
  let on = at as HTMLElement | null;
  while (on && on.parentElement !== list) on = on.parentElement;
  // (between two rows)
  const i = on && on !== mark && on !== line ? all.indexOf(on) : all.findLastIndex((x) => x.getBoundingClientRect().top <= y);
  if (i < 0 || (!on && y > all.at(-1)!.getBoundingClientRect().bottom + 24)) return null;
  const s = partAt(all, i), to = s.key.startsWith("project:") ? s.key.slice(8) : s.key === dragged.home ? "" : null;
  if (to === null) return null;
  const own = to === dragged.at, rows = s.in.filter((x) => x.matches(".trow")), ids = rows.flatMap((r) => idIn(r) ?? []), land: Landing = { to, part: s.key, ids, ...(own ? {} : { other: { head: s.head!, last: s.in.at(-1) ?? s.head! } }) };
  const like = rows.filter((r) => (r.dataset.pinned !== undefined) === dragged!.pinned), rest = like.filter((r) => idIn(r) !== dragged!.chat);
  if (!rest.length || (!own && all[i] === s.head)) return own ? null : land;
  const k = rest.findIndex((r) => { const q = r.getBoundingClientRect(); return y < (q.top + q.bottom) / 2; }), before = k < 0 ? undefined : rest[k], after = rest[(k < 0 ? rest.length : k) - 1];
  // (where it is)
  if (own && like.findIndex((r) => idIn(r) === dragged!.chat) === (k < 0 ? rest.length : k)) return null;
  return { ...land, place: { before: idIn(before), after: idIn(after) }, y: before ? before.offsetTop : after!.offsetTop + after!.offsetHeight };
}
function show(l: Landing | null) {
  const list = $("#threads");
  if (!l?.other) mark?.remove();
  else {
    mark ??= Object.assign(document.createElement("div"), { className: "drop-here" });
    const top = l.other.head.offsetTop, text = l.to ? "Move here" : "Out of its project";
    Object.assign(mark.style, { top: `${top}px`, height: `${l.other.last.offsetTop + l.other.last.offsetHeight - top}px` });
    if (mark.dataset.says !== text) mark.dataset.says = text;
    if (!mark.isConnected) list.append(mark);
  }
  if (l?.y === undefined) { line?.remove(); return; }
  line ??= Object.assign(document.createElement("div"), { className: "drop-line" });
  line.style.top = `${l.y}px`;
  if (!line.isConnected) list.append(line);
}
/** The drag is over: the list is as it was, and what came meanwhile is drawn. */
function dragOver() {
  const stop = letGo;
  letGo = null;
  stop?.();
  if (!dragged) return;
  dragged = null;
  mark?.remove(); line?.remove();
  document.querySelector("#threads .trow.dragging")?.classList.remove("dragging");
  sidebarPending = false;
  renderSidebar();
}
/** The place one up or down from where a chat is: past its neighbour, pinned or not as it is; null: there's none. */
function beside(id: string, up: boolean): { part: string; ids: string[]; place: Place } | null {
  const all = drawn(), i = all.findIndex((x) => x.matches(".trow") && idIn(x) === id);
  if (i < 0) return null;
  const s = partAt(all, i), rows = s.in.filter((x) => x.matches(".trow")), like = rows.filter((r) => r.dataset.pinned === all[i].dataset.pinned), past = idIn(like[like.indexOf(all[i]) + (up ? -1 : 1)]);
  return past === undefined || !s.key ? null : { part: s.key, ids: rows.flatMap((r) => idIn(r) ?? []), place: up ? { before: past } : { after: past } };
}
/** A row pressed: moved, it is dragged. A finger is held still first: then it has the chat's menu (`menu`), and drags from there. */
function dragRow(e: PointerEvent, wrap: HTMLElement, t: Thread, lift: () => void, menu: (x: number, y: number) => void) {
  const list = $("#threads"), at = (x: number, y: number) => landing(document.elementFromPoint(x, y), y);
  letGo = pointerDrag(e, {
    grip: wrap, cls: "row-drags", wheel: true, end: () => { fingerHeld = false; dragOver(); },
    held: (x: number, y: number) => { fingerHeld = true; menu(x, y); },
    begin: () => { if (fingerHeld) document.querySelector(".tmenu")?.remove(); lift(); wrap.classList.add("dragging"); },
    ghost: () => Object.assign(document.createElement("div"), { className: "row-dragged", textContent: t.title }),
    view: () => { const r = list.getBoundingClientRect(), side = $("#chats").getBoundingClientRect(); return { scroller: list, top: r.top, bottom: r.bottom, left: side.left, right: side.right }; },
    move: (x, y) => show(at(x, y)),
    drop: (x, y) => {
      const l = at(x, y);
      if (!l) return;
      return () => { const back = l.place && place(l.part, l.ids, t.id, l.place); if (l.other) void moveTo(t.id, l.to, back); };
    },
  });
}
/** A finger is held on a row: from then on it doesn't scroll the list. */
let fingerHeld = false;
/** A part's ⋯: by the latest activity (ticked: it is now), or in the person's own order: the one it had, else as it is now. */
export function sortItem(part: string, item: (label: string, f: () => void, danger: boolean, on: boolean) => void) {
  const on = !orderOf(part);
  item(part === "browser" ? "Sort by newest" : "Sort by latest activity", () => {
    // (changed in another browser while the menu was open: it is as this press wants it)
    if (on !== !orderOf(part)) return;
    // (as the list shows them: it keeps still under the pointer, whatever they do)
    const all = drawn(), i = all.findIndex((x) => x.matches(".thost") && x.dataset.key === part), rows = i < 0 ? [] : partAt(all, i).in.flatMap((x) => (x.matches(".trow") ? idIn(x) ?? [] : []));
    order = new Map();
    if (!on) byActivity(part);
    else if (byHand(part, rows)) toast("The agents stay in this order now. Drag one to move it.", 5000);
  }, false, on);
  const named = namedOrder(part);
  item("Sort by name", () => { if (named !== namedOrder(part)) return; order = new Map(); byName(part, !named); }, false, named);
}
/** The sign of a project's coordinator, in words too. */
export function leadSign(project: string): HTMLElement {
  const e = Object.assign(document.createElement("span"), { className: "tlead", title: `Coordinator of ${project}` });
  e.setAttribute("role", "img"); e.setAttribute("aria-label", `coordinator of ${project}`);
  e.append(icon("flag"));
  return e;
}
export function watchSidebarPress() {
  $("#new-project").onclick = newProject;
  // (there before the finger is: only then may the browser be kept from scrolling with it)
  $("#threads").addEventListener("touchmove", (e) => { if (fingerHeld && e.cancelable) e.preventDefault(); }, { passive: false });
  onSideOrder(renderSidebar);
  onAgentOrder(renderSidebar);
  addEventListener("storage", (e) => {
    if (e.key === SIDE_FOLDED_KEY || e.key === null) foldedHere = undefined;
    if (e.key === HOST_ANSWERED) renderSidebar();
  });
  new ResizeObserver(() => bringUp()).observe($("#threads"));
  // (a primary-button press in the list holds its redraws and the pane; the release lets what was asked for meanwhile
  //  happen, after the click the release makes has been dispatched to the button it was pressed on. A press that never
  //  gets its release (a right-click's menu dismissed, the button let go in another tab or window) holds nothing: only
  //  the primary button holds, and the window losing focus, the page hidden, or the next press end the hold)
  const up = () => {
    if (!sidebarPressed) return;
    sidebarPressed = false;
    if (sidebarPending) { sidebarPending = false; setTimeout(renderSidebar, 0); }
    if (artifactsPending) {
      const received = artifactsPending === "received";
      setArtifactsPending(false);
      setTimeout(() => renderArtifacts(received), 0);
    }
  };
  addEventListener("pointerdown", (e) => {
    up(); dragOver();
    // One outside-press handler for all menus, including those dismissed by key.
    const menu = document.querySelector(".tmenu");
    // (a phone's "…" shuts its own by a second press, which would open it again: page/phone.ts)
    const own = menu?.id === "chat-more-menu" && e.target instanceof Element && !!e.target.closest("#chat-more, .msg-more");
    if (menu && !own && !menu.contains(e.target as Node)) menu.remove();
    if (e.button === 0 && e.target instanceof Node && $("#threads").contains(e.target)) sidebarPressed = true;
  }, true);
  addEventListener("pointerup", up, true);
  addEventListener("pointercancel", up, true);
  addEventListener("blur", up);
  document.addEventListener("visibilitychange", () => { if (document.hidden) up(); else renderSidebar(); });
  for (const t of ["pointermove", "pointerleave"]) $("#threads").addEventListener(t, overList as EventListener);
}
