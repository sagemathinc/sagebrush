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
import { boardPlace, fileMode, showChat } from "./home";
import { renderAll, scrollToEnd } from "./render";
import { current, isRunning, save, session, state } from "./session";
import { forgetPlacesOf } from "./may-use";
import { LINUX_PROTO, artifactsPending, delegateUi, hostAgents, linuxClaude, linuxOf, setArtifactsPending, setOpenArtifact } from "./state";
import { clearContext, clearable, cloneChat } from "./chat-polish";
import { hasDraft } from "./drafts";
import { filesOnWay } from "./md-composer";
import { UNTITLED } from "../../workspace/agent-chat/title";
import { uiNext } from "./ui-flag";
import { whoWords } from "../dialog-head";
import { aboutChat } from "./chat-about";
import { agoNode } from "./questions";
import { SIDE_FOLDED_KEY } from "../../workspace/hostlink/sign-out";
import { bySideOrder, moveSection, onSideOrder, sideOrder } from "./side-order";
import { untilLetGo } from "../../workspace/agent-chat/held-key";
import { focusBack } from "../../workspace/focus-back";
import { icon } from "../../workspace/icons";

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
  item("Delete", () => { if (host) hostAgents?.remove(t.id); else void deleteThread(t); }, true);
  const r = at.getBoundingClientRect();
  if (!uiNext()) Object.assign(menu.style, { left: `${Math.round(r.left)}px`, top: `${Math.round(r.bottom + 4)}px` });
  document.body.append(menu);
  // (the next UI: under its ⋯, or where it was right-clicked or long-pressed, kept on the screen; its first item
  //  focused, ↑ and ↓ move, Escape closes it back on the chat)
  if (uiNext()) {
    const x = pos?.x ?? r.left, y = pos?.y ?? r.bottom + 4;
    Object.assign(menu.style, { left: `${Math.round(Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 6)))}px`, top: `${Math.round(Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 6)))}px` });
    menu.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    menu.addEventListener("keydown", (e) => {
      const bs = [...menu.querySelectorAll<HTMLButtonElement>("button")], i = bs.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length]?.focus(); }
    });
    // (wherever the keyboard is by then: Tab may have left the menu)
    const esc = (e: KeyboardEvent) => {
      if (menu.isConnected && e.key !== "Escape") return;
      removeEventListener("keydown", esc, true);
      if (menu.isConnected) { e.preventDefault(); e.stopPropagation(); menu.remove(); focusRow(t.id); }
    };
    addEventListener("keydown", esc, true);
  }
  const off = (e: Event) => { if (!menu.contains(e.target as Node)) { menu.remove(); removeEventListener("pointerdown", off, true); } };
  addEventListener("pointerdown", off, true);
}
/** A long press (a touch held still for half a second) on `el`: `f` at the touch's place, its click then swallowed. */
function longPress(el: HTMLElement, f: (x: number, y: number) => void) {
  let timer = 0, x0 = 0, y0 = 0, fired = false;
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch") return;
    fired = false; x0 = e.clientX; y0 = e.clientY; clearTimeout(timer);
    timer = window.setTimeout(() => { fired = true; f(x0, y0); }, 550);
  });
  const stop = () => clearTimeout(timer);
  el.addEventListener("pointermove", (e) => { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 10) stop(); });
  el.addEventListener("pointerup", stop); el.addEventListener("pointercancel", stop);
  el.addEventListener("click", (e) => { if (fired) { fired = false; e.preventDefault(); e.stopPropagation(); } }, true);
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
    if (keep && v && (v !== t.title || (said && !on && !t.named))) { t.title = v; if (on) hostAgents!.rename(t.id, v); else { t.named = true; delete t.made; save(); } }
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
const SIDE_FOLDED = SIDE_FOLDED_KEY;
const kept = <T>(k: string, def: T): T => { try { const v = JSON.parse(localStorage.getItem(k) ?? "null"); return v && typeof v === "object" ? (v as T) : def; } catch { return def; } };
const folded = () => kept<Record<string, boolean>>(SIDE_FOLDED, {});
function fold(key: string) { const f = folded(); if (f[key]) delete f[key]; else f[key] = true; try { localStorage.setItem(SIDE_FOLDED, JSON.stringify(f)); } catch {} renderSidebar(); }
/** A new chat in this browser, from its section's + (page.ts sets it: what ＋ New chat did before there were hosts). */
let newHere = () => {};
export function setNewHere(f: () => void) { newHere = f; }
/** Which button of the list this is: its chat's or its section's, and which of theirs. */
const buttonOf = (e: HTMLElement) => JSON.stringify([e.closest(".trow")?.querySelector<HTMLElement>(".thread")?.dataset.thread ?? e.dataset.asks ?? "", e.closest<HTMLElement>(".thost")?.dataset.key ?? "", e.classList[0] ?? ""]);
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
/** The browser tab's name: the chat shown, so several tabs of the page can be told apart. */
export function sayTitle() {
  const was = document.documentElement.dataset.title ??= document.title;
  const name = boardPlace.on ? "Board" : fileMode ? "" : current().title;
  const title = name ? `${name} · Sagebrush` : was;
  if (document.title !== title) document.title = title;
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
  document.body.classList.toggle("asks-wait", l.length > 0);
  return Date.now() < overUntil && document.querySelector("#threads .thread") ? l.filter((x) => had.includes(x.c.id)) : l;
}
/** The agents that wait, as the list last had them; and until when the pointer, over the list, keeps more of them out. */
let asksDrawn = "", overUntil = 0, overTimer = 0;
/** The chats as the list last had them, each with whether it's pinned: while the mouse is over it they keep that order. */
let order = new Map<string, number>();
const placeOf = (t: { id: string; pinned?: boolean }) => t.id + (t.pinned ? " pinned" : "");
function calm<T extends { id: string; pinned?: boolean }>(l: T[]): T[] {
  if (Date.now() >= overUntil || !l.every((t) => order.has(placeOf(t)))) return l;
  return [...l].sort((a, b) => order.get(placeOf(a))! - order.get(placeOf(b))!);
}
/** The mouse goes over the list: what would move its rows under it waits until it's gone, or still for a moment. */
function overList(e: PointerEvent) {
  if (e.pointerType !== "mouse") return;
  overUntil = e.type === "pointerleave" ? 0 : Date.now() + 1500;
  clearTimeout(overTimer);
  overTimer = window.setTimeout(renderSidebar, overUntil ? 1510 : 0);
}
export function renderSidebar() {
  for (const f of hooks.sideRender) f();
  sayTitle();
  const list = $("#threads");
  // (a chat being renamed: the list isn't redrawn under the person's typing; the rename's own end redraws it)
  if (list.querySelector("input.trename")) return;
  if (sidebarPressed) { sidebarPending = true; return; }
  const chats = uiNext() ? state.threads.filter((t) => t.id === state.current || !nothingIn(t)) : state.threads;
  const own = [...chats].reverse(), shown = [own.filter((t) => t.pinned), own.filter((t) => !t.pinned), ...(hostAgents?.hosts() ?? []).map((h) => h.chats)].map((l) => calm<{ id: string; pinned?: boolean }>(l).map((t) => t.id));
  const asks = asksNow(), key = JSON.stringify([asks.map((x) => x.c.id), shown, state.current, fileMode, chats.map((t) => [t.id, t.title, !!t.pinned, howHere(t)]), hostAgents?.hosts() ?? null, hostAgents?.hosts().map((h) => hooks.hostPanel.map((b) => b.waits?.(h.id))), folded(), sideOrder(), blankHosts()]);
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
  const all = [...chats].reverse(), pinned = all.filter((t) => t.pinned), rest = all.filter((t) => !t.pinned);
  const group = (name: string) => list.append(Object.assign(document.createElement("div"), { className: "tgroup", textContent: name }));
  const mine = () => { if (pinned.length) { group("Pinned"); calm(pinned).forEach((t) => row(t)); group("Recent"); } calm(rest).forEach((t) => row(t)); };
  // (the next UI, with paired hosts: a section for each, then this browser's own chats; each folds to its heading, and a
  //  heading is dragged where the person wants it)
  const hosts = hostAgents?.hosts() ?? [];
  // (whose they are isn't known yet, as the page starts: bars in their place, as many as they had; page/first-paint.ts)
  const blank = hosts.length ? [] : blankHosts();
  inbox();
  if (blank.length) list.append(...blankAsks());
  if (!hosts.length && !blank.length) mine();
  else {
    const none = () => list.append(Object.assign(document.createElement("div"), { className: "tnone", textContent: "No chats yet" }));
    const shut = folded(), sections = [
      ...blank.map((h) => ({ key: h.key, blank: h.n, name: "", title: "", dot: "", update: undefined as string | undefined, count: h.n, name2: "", open() {}, add: (): unknown => null, body() {} })),
      ...hosts.map((h) => ({ key: `host:${h.id}`, blank: -1, name: `On ${h.name}`, title: `${h.name}: ${h.words}. Click for this host's page; drag to move it.`, dot: h.state as string, update: h.update, count: h.chats.length, name2: h.name, open: () => hostAgents!.panel(h.id), add: () => hostAgents!.create(h.id),
        body: () => { calm(h.chats).forEach((c) => row({ id: c.id, title: c.title, pinned: c.pinned, entries: [], artifacts: [], applied_seq: 0 } as Thread, c, h.state !== "on")); if (!h.chats.length) none(); } })),
      { key: "browser", blank: -1, name: "In this browser", title: "Chats with an agent in this browser. Drag to move.", dot: "", update: undefined, count: all.length, name2: "this browser", open: () => fold("browser"), add: () => newHere(), body: () => { mine(); if (!all.length) none(); } },
    ];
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
      const add = Object.assign(document.createElement("button"), { type: "button", className: "tnew-host", textContent: "+", title: `New chat ${s.key === "browser" ? "in" : "on"} ${s.name2}` });
      add.setAttribute("aria-label", add.title);
      add.onclick = s.add;
      // (an update of the host's own is there: a small word, till it's installed)
      const upd = s.update ? Object.assign(document.createElement("button"), { type: "button", className: "thost-upd", textContent: "update", title: `${s.name2}: ${s.update} is ready. Click to see it.`, onclick: () => hostAgents!.panel(s.key.slice("host:".length), "updates") }) : null;
      upd?.setAttribute("aria-label", upd.title);
      // (what else waits for the person on that computer, and the way to it: its memory's notes)
      const id = s.key.startsWith("host:") ? s.key.slice(5) : "", waits = hooks.hostPanel.flatMap((x) => {
        const n = id && x.waits?.(id);
        if (!n) return [];
        const b = Object.assign(document.createElement("button"), { type: "button", className: "twaits", textContent: String(n), title: `${x.label} ${n} ${n === 1 ? "waits" : "wait"} for you on ${s.name2}`, onclick: () => x.run(id) });
        b.setAttribute("aria-label", b.title);
        return [b];
      });
      const halted = closed ? (id ? hosts.find((h) => h.id === id)?.chats ?? [] : all.map(howHere)).filter((c) => c.stopped && !c.stopped.again && !c.waiting).length : 0;
      const mark = halted ? [stopMark(`${halted} ${halted === 1 ? "chat" : "chats"} stopped`, halted === 1 ? "!" : `!${halted}`, !!id && s.dot !== "on")] : [];
      head.append(caret, name, ...mark, ...waits, ...(upd ? [upd] : []), ...(closed && s.count ? [Object.assign(document.createElement("span"), { className: "tcount", textContent: String(s.count) })] : []), add);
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
        e.preventDefault(); head.classList.remove("dropto");
        moveSection(e.dataTransfer?.getData("text/sb-section") ?? "", s.key, sections.map((x) => x.key));
      };
      list.append(head);
      if (!closed) s.body();
    }
  }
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
  /** The agents waiting for the person, on every host, the one waiting longest first: a click shows its chat with its
   *  questions beside it. */
  function inbox() {
    const l = asks;
    if (!l.length) return;
    const shut = !!folded().asks, n = l.reduce((s, x) => s + (x.c.questions.length || 1), 0);
    const head = Object.assign(document.createElement("button"), { type: "button", className: "asks-h", title: "Agents that asked you something, or can't go on without you" });
    head.setAttribute("aria-expanded", String(!shut));
    head.append(Object.assign(document.createElement("span"), { className: "tcaret", textContent: shut ? "▸" : "▾" }), "Waiting for you", Object.assign(document.createElement("span"), { className: "asks-n", textContent: String(n) }));
    head.onclick = () => fold("asks");
    list.append(head);
    if (!shut) for (const { h, c, q } of l) {
      const b = Object.assign(document.createElement("button"), { type: "button", className: "asks-row" + (c.id === state.current && !fileMode ? " on" : "") });
      b.dataset.asks = c.id;
      const more = Math.max(0, c.questions.length - 1), sub = Object.assign(document.createElement("small"), {});
      sub.append(agoNode(q.at), `${more ? ` · ${more} more` : ""} · ${h.name}${h.state === "on" ? "" : ` (${h.words})`} · ${c.title}`);
      b.append(Object.assign(document.createElement("span"), { textContent: q.text }), sub);
      b.title = `${q.text}\n${c.title}, on ${h.name}`;
      b.onclick = () => (q.id ? hostAgents!.answer(c.id, q.id) : hostAgents!.open(c.id));
      list.append(b);
    }
  }
  /** One chat; `on`: it's on one of the person's hosts (page/host-agents.ts), as its host has it. */
  function row(t: Thread, on?: { running: boolean; waiting: boolean; stopped?: ReturnType<typeof stoppedHere> }, off = false) {
    const wrap = Object.assign(document.createElement("div"), { className: "trow" });
    const a = document.createElement("button");
    a.className = "thread" + (t.id === state.current && !fileMode ? " on" : "");
    a.dataset.thread = t.id;
    a.append(Object.assign(document.createElement("span"), { className: "tname", textContent: t.title }));
    a.title = t.title;
    // (before its name: a long one would push it out of sight)
    if (on ? on.waiting : asksHere(t)) a.prepend(Object.assign(document.createElement("span"), { className: "twait", textContent: "?", title: "Waiting for you: the agent asked you something" }));
    const stop = on ? on.stopped : isRunning(t) ? null : stoppedHere(t);
    if (stop?.again) a.append(Object.assign(document.createElement("small"), { className: "tplace tagain", textContent: `goes on ${againShort(stop.again)}`, title: stopWords(stop) }));
    else if (stop) {
      a.prepend(stopMark(stopWords(stop), "!", off));
      a.append(Object.assign(document.createElement("small"), { className: "tplace tstopped" + (off ? " off" : ""), textContent: END_SHORT[stop.kind] }));
    }
    if (on ? on.running : isRunning(t)) a.append(Object.assign(document.createElement("span"), { className: "dot", title: "working" }));
    a.onclick = () => {
      if (on) { hostAgents!.open(t.id); return; }
      void showChat(t.id);
    };
    const more = Object.assign(document.createElement("button"), { className: "thread-more", type: "button", textContent: "⋯", title: uiNext() ? "Rename, pin, clone or delete this chat" : "Rename, pin or delete this chat" });
    more.setAttribute("aria-label", `More for ${t.title}`);
    more.onclick = (e) => { e.stopPropagation(); threadMenu(t, more, a, undefined, !!on); };
    // (the next UI: the same menu by right-click, a long press, or the ContextMenu key (Shift+F10) on the chat)
    if (uiNext()) {
      wrap.addEventListener("contextmenu", (e) => { e.preventDefault(); threadMenu(t, more, a, { x: e.clientX, y: e.clientY }, !!on); });
      a.addEventListener("keydown", (e) => { if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); threadMenu(t, more, a, undefined, !!on); } });
      longPress(wrap, (x, y) => threadMenu(t, more, a, { x, y }, !!on));
    }
    if (t.pinned) { const pin = Object.assign(document.createElement("span"), { className: "tpin", title: "Pinned" }); pin.setAttribute("role", "img"); pin.setAttribute("aria-label", "Pinned"); pin.append(icon("pin")); wrap.append(pin); }
    wrap.prepend(a);
    wrap.append(more);
    list.append(wrap);
  }
}
export function watchSidebarPress() {
  onSideOrder(renderSidebar);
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
    up();
    if (e.button === 0 && e.target instanceof Node && $("#threads").contains(e.target)) sidebarPressed = true;
  }, true);
  addEventListener("pointerup", up, true);
  addEventListener("pointercancel", up, true);
  addEventListener("blur", up);
  document.addEventListener("visibilitychange", () => { if (document.hidden) up(); });
  for (const t of ["pointermove", "pointerleave"]) $("#threads").addEventListener(t, overList as EventListener);
}
