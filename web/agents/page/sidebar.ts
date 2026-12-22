// The Agents page (web/agents/page.ts): the chat list.
import type { Thread, UserEntry } from "../../workspace/agent-chat/events";
import { $, toast } from "./dom";
import { hooks } from "./hooks";
import { lastOpen, mayLeaveThread, renderArtifacts } from "./pane";
import { fileMode, leaveFiles } from "./home";
import { renderAll, scrollToEnd } from "./render";
import { current, isRunning, save, session, state } from "./session";
import { LINUX_PROTO, artifactsPending, delegateUi, linuxClaude, linuxOf, setArtifactsPending, setOpenArtifact } from "./state";
import { clearContext, clearable, cloneChat } from "./chat-polish";
import { uiNext } from "./ui-flag";

/** A chat's ⋯ menu: Rename (in place), Pin or Unpin, Delete (asked first; not while it runs). */
/** A line across the chat (C7, C8): a note entry, never sent, never in what's sent to an agent. */
export function addMarker(t: Thread, marker: NonNullable<UserEntry["marker"]>, text: string, waiting: readonly UserEntry[] = []) {
  // (above the messages still `waiting` in the queue, which are answered after it; never above a turn)
  const ids = new Set(waiting.map((e) => e.id));
  let at = t.entries.length;
  for (let i = at - 1; i >= 0; i--) { const e = t.entries[i]; if (e.kind === "turn" || !(ids.has(e.id) || e.mode === "note")) break; if (ids.has(e.id)) at = i; }
  t.entries.splice(at, 0, { kind: "user", id: crypto.randomUUID(), text, mode: "note", time: Date.now(), marker });
  save();
  if (t.id === current().id) renderAll();
}
function threadMenu(t: Thread, at: HTMLElement, rowBtn: HTMLButtonElement, pos?: { x: number; y: number }) {
  document.querySelector(".tmenu")?.remove();
  const menu = Object.assign(document.createElement("div"), { className: "tmenu" });
  menu.setAttribute("role", "menu");
  const item = (label: string, fn: () => void, danger = false) => { const b = Object.assign(document.createElement("button"), { type: "button", textContent: label, className: danger ? "danger" : "" }); b.setAttribute("role", "menuitem"); b.onclick = () => { menu.remove(); fn(); }; menu.append(b); };
  item("Rename", () => renameThread(t, rowBtn));
  item(t.pinned ? "Unpin" : "Pin", () => { t.pinned = !t.pinned; save(); renderSidebar(); });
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
  for (const m of hooks.sideMenuItems) if (m.shows?.(t) ?? true) item(m.label, () => m.run(t));
  item("Delete", () => void deleteThread(t), true);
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
      else if (e.key === "Escape") { e.preventDefault(); menu.remove(); (rowBtn.isConnected ? rowBtn : document.querySelector<HTMLElement>(`#threads .thread[data-thread="${CSS.escape(t.id)}"]`))?.focus(); }
    });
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
  const finish = (keep: boolean) => { if (done) return; done = true; const v = input.value.trim().slice(0, 120); if (keep && v) { t.title = v; save(); } input.remove(); sidebarKey = ""; renderSidebar(); };
  input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") { e.preventDefault(); finish(false); } };
  input.onblur = () => finish(true);
}
async function deleteThread(t: Thread) {
  if (isRunning(t)) { toast("Stop this chat's agent before deleting the chat.", 5000); return; }
  if (!confirm(`Delete the chat "${t.title}"? Its messages are removed from this browser; files it made stay.`)) return;
  // (the next UI: from Home the chat isn't shown, so there is nothing of it to leave, and Home stays as it is)
  if (t.id === state.current && !fileMode && !(await mayLeaveThread())) return;
  state.threads = state.threads.filter((x) => x.id !== t.id);
  try { localStorage.removeItem(`lp-chat-${t.id}`); } catch {}
  // (the only chat deleted: a fresh empty chat in its place, saved, so the deleted one doesn't come back on a reload)
  if (!state.threads.length) { session.newThread(); if (!fileMode) setOpenArtifact(null); save(); renderAll(); return; }
  if (state.current === t.id) { state.current = state.threads.at(-1)!.id; if (!fileMode) setOpenArtifact(lastOpen(current())); }
  save();
  renderAll();
}

// The chat list is drawn again only when what it shows changes (the chats, their names, order, pins, which is shown and
// which is working): a streaming reply asks for a redraw on every chunk, and a redraw replaces every row's buttons, so a
// press on a chat or its ⋯ would lose its button before the release and the browser would dispatch no click (#18052).
// And while the pointer is pressed in the list, a redraw waits for the release.
export let sidebarKey = "", sidebarPressed = false, sidebarPending = false;
export function renderSidebar() {
  const list = $("#threads");
  // (a chat being renamed: the list isn't redrawn under the person's typing; the rename's own end redraws it)
  if (list.querySelector("input.trename")) return;
  if (sidebarPressed) { sidebarPending = true; return; }
  const key = JSON.stringify([state.current, fileMode, state.threads.map((t) => [t.id, t.title, !!t.pinned, isRunning(t)])]);
  if (key === sidebarKey) return;
  sidebarKey = key;
  list.innerHTML = "";
  // (Pinned, then Recent, as chat apps list them; each chat its ⋯ menu: Rename, Pin, Delete)
  const all = [...state.threads].reverse(), pinned = all.filter((t) => t.pinned), rest = all.filter((t) => !t.pinned);
  const group = (name: string) => list.append(Object.assign(document.createElement("div"), { className: "tgroup", textContent: name }));
  if (pinned.length) { group("Pinned"); pinned.forEach(row); group("Recent"); }
  rest.forEach(row);
  function row(t: Thread) {
    const wrap = Object.assign(document.createElement("div"), { className: "trow" });
    const a = document.createElement("button");
    a.className = "thread" + (t.id === state.current && !fileMode ? " on" : "");
    a.dataset.thread = t.id;
    a.textContent = t.title;
    if (isRunning(t)) a.append(Object.assign(document.createElement("span"), { className: "dot", title: "working" }));
    a.onclick = async () => {
      // (a task's view shown: back to the chats, this one)
      if (delegateUi.showing() !== null) delegateUi.close();
      if (t.id === state.current && !fileMode) return;
      // (the next UI: from Home, its files saved first; the chat shown before Home, shown again as it was)
      if (!(await leaveFiles())) return;
      if (t.id === state.current) { renderAll(); scrollToEnd(true); document.body.classList.remove("nav-open"); return; }
      if (!(await mayLeaveThread())) return;
      state.current = t.id;
      // (the chat's latest artifact the person hasn't closed: a closed tab stays closed when the chat is shown again)
      setOpenArtifact(lastOpen(t));
      save();
      renderAll();
      scrollToEnd(true);
      document.body.classList.remove("nav-open");
    };
    const more = Object.assign(document.createElement("button"), { className: "thread-more", type: "button", textContent: "⋯", title: uiNext() ? "Rename, pin, clone or delete this chat" : "Rename, pin or delete this chat" });
    more.setAttribute("aria-label", `More for ${t.title}`);
    more.onclick = (e) => { e.stopPropagation(); threadMenu(t, more, a); };
    // (the next UI: the same menu by right-click, a long press, or the ContextMenu key (Shift+F10) on the chat)
    if (uiNext()) {
      wrap.addEventListener("contextmenu", (e) => { e.preventDefault(); threadMenu(t, more, a, { x: e.clientX, y: e.clientY }); });
      a.addEventListener("keydown", (e) => { if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); threadMenu(t, more, a); } });
      longPress(wrap, (x, y) => threadMenu(t, more, a, { x, y }));
    }
    if (t.pinned) wrap.append(Object.assign(document.createElement("span"), { className: "tpin", textContent: "📌", title: "Pinned" }));
    wrap.prepend(a);
    wrap.append(more);
    list.append(wrap);
  }
}
export function watchSidebarPress() {
  // (a primary-button press in the list holds its redraws and the pane; the release lets what was asked for meanwhile
  //  happen, after the click the release makes has been dispatched to the button it was pressed on. A press that never
  //  gets its release (a right-click's menu dismissed, the button let go in another tab or window) holds nothing: only
  //  the primary button holds, and the window losing focus, the page hidden, or the next press end the hold)
  const up = () => {
    if (!sidebarPressed) return;
    sidebarPressed = false;
    if (sidebarPending) { sidebarPending = false; setTimeout(renderSidebar, 0); }
    if (artifactsPending) { setArtifactsPending(false); setTimeout(renderArtifacts, 0); }
  };
  addEventListener("pointerdown", (e) => {
    up();
    if (e.button === 0 && e.target instanceof Node && $("#threads").contains(e.target)) sidebarPressed = true;
  }, true);
  addEventListener("pointerup", up, true);
  addEventListener("pointercancel", up, true);
  addEventListener("blur", up);
  document.addEventListener("visibilitychange", () => { if (document.hidden) up(); });
}
