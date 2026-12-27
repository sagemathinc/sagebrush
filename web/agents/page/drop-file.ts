// The Agents page (the next UI only): a file opened beside an agent that isn't the one shown. Its tab (Home's, or one
// beside another agent) or its row in Files is dragged onto the agent's row in the chat list: that chat opens with the
// file beside it, just as if the person had opened the chat and then double-clicked the file. The row lights up; the list scrolls near
// its top and bottom; a closed part of it (a project) opens after a moment over its name. What letting go would do is
// said beside the pointer, for this and for the Files tree's own folders. Let go anywhere else, nothing happens. The
// browser's own drag, so one drag may end in either. Without a mouse: "Open beside an agent…" in the file's menu.
import type { TreeAddr } from "../../workspace/files-tree";
import { edgeSpeed } from "../../notebook/pointer-drag.js";
import { leaveBoard } from "./board";
import { $, toast } from "./dom";
import { filesTree } from "./files";
import { fileMode, showChat } from "./home";
import { hooks } from "./hooks";
import { dialog } from "./projects";
import { session, state } from "./session";
import { listedAgents, stayStill, unfold } from "./sidebar";
import { hostAgents } from "./state";
import { uiNext } from "./ui-flag";

/** The most files opened at once. */
const MOST = 10;
/** How long over a closed part's name opens it, and near an edge before the list scrolls: a drag from Files comes in there. */
const OPENS_MS = 700, SCROLLS_MS = 250;

/** The chat `id` opened, with these files beside it, the last one shown. */
export async function openBesideAgent(id: string, files: TreeAddr[]) {
  leaveBoard(id === state.current && !fileMode);
  await (hostAgents?.has(id) ? hostAgents.open(id) : showChat(id));
  // (the person stayed where they were: something there couldn't be saved, or a cell runs)
  if (state.current !== id || fileMode) return;
  const tree = filesTree();
  if (!tree) { toast("Your files aren't open yet in this browser.", 4000); return; }
  for (const f of files) tree.openFile(f);
}

// ---- the drag
let carried: TreeAddr[] | null = null;
/** Files of this page are dragged from now on; null: the drag is over, or it's of something else. */
function carry(files: TreeAddr[] | null) { over(); carried = files; }

/** What's said beside the pointer, and the event it was said for: the next one that says nothing takes it away. */
let says: HTMLElement | null = null, saidFor: Event | null = null;
function saysThere(e: DragEvent, text: string) {
  saidFor = e;
  says ??= Object.assign(document.createElement("div"), { className: "drag-says" });
  if (says.textContent !== text) says.textContent = text;
  if (!says.isConnected) document.body.append(says);
  // (under what the browser draws at the pointer, and within the window)
  const x = Math.max(4, Math.min(e.clientX + 14, innerWidth - says.offsetWidth - 6)), y = e.clientY + 26 + says.offsetHeight > innerHeight ? e.clientY - 26 - says.offsetHeight : e.clientY + 26;
  says.style.transform = `translate(${x}px, ${y}px)`;
}
const silent = () => { saidFor = null; says?.remove(); };

let lit: HTMLElement | null = null;
function light(row: HTMLElement | null) {
  if (lit === row) return;
  lit?.classList.remove("file-over");
  (lit = row)?.classList.add("file-over");
}
/** An agent's row, or its line under "Waiting for you"; and whose it is. */
const rowAt = (t: EventTarget | null) => (t as Element | null)?.closest?.<HTMLElement>("#threads :is(.trow, .asks-row)") ?? null;
const chatOf = (row: HTMLElement) => row.dataset.asks ?? row.querySelector<HTMLElement>(".thread")?.dataset.thread ?? "";

let closed = "", opensIn = 0;
/** The pointer is over this closed part's name ("": none). */
function overClosed(key: string) {
  if (key === closed) return;
  closed = key;
  clearTimeout(opensIn);
  if (key) opensIn = window.setTimeout(() => { closed = ""; light(null); unfold(key); }, OPENS_MS);
}
let pointerY: number | null = null, frame = 0;
function scrolls() {
  let nearSince = 0, was = 0, part = 0;
  const step = (now: number) => {
    if (pointerY === null) { frame = 0; return; }
    const list = $("#threads"), v = edgeSpeed(pointerY, list.getBoundingClientRect());
    if (!v) nearSince = part = 0; else nearSince ||= now;
    if (v && now - nearSince >= SCROLLS_MS) {
      part += v * Math.min(50, now - was) / 1000;
      const by = Math.trunc(part);
      part -= by;
      if (by) list.scrollBy({ top: by, behavior: "instant" });
    }
    was = now;
    frame = requestAnimationFrame(step);
  };
  frame ||= requestAnimationFrame(step);
}
/** The pointer isn't over the list any more. */
function left() { light(null); overClosed(""); pointerY = null; stayStill(false); }
/** The drag is over, however it ended. */
function over() { if (carried || says?.isConnected) { carried = null; silent(); left(); } }

/** The chat list takes files, from the page's start on. */
export function watchFileDrop() {
  if (!uiNext()) return;
  hooks.fileDrag = { carry, says: saysThere, choose: chooseAgent };
  const list = $("#threads");
  list.addEventListener("dragover", (e) => {
    if (!carried) return;
    stayStill(true);
    pointerY = e.clientY; scrolls();
    const head = (e.target as Element).closest?.<HTMLElement>(".thost");
    overClosed(head?.querySelector(".tcaret")?.getAttribute("aria-expanded") === "false" ? head.dataset.key! : "");
    const row = rowAt(e.target), id = row && chatOf(row), n = carried.length;
    if (!row || !id || n > MOST) { light(null); if (row && id) saysThere(e, `At most ${MOST} files at once`); return; }
    e.preventDefault();
    e.dataTransfer!.dropEffect = e.dataTransfer!.effectAllowed !== "move" && (e.ctrlKey || e.altKey) ? "copy" : "move";
    light(row);
    saysThere(e, `Open ${n > 1 ? `${n} files ` : ""}beside ${hostAgents?.about(id)?.title ?? session.chat(id)?.title ?? "it"}`);
  });
  list.addEventListener("dragleave", (e) => { if (carried && !list.contains(e.relatedTarget as Node | null)) left(); });
  list.addEventListener("drop", (e) => {
    const row = rowAt(e.target), id = row && chatOf(row), files = carried;
    if (!files || !id || files.length > MOST) return;
    e.preventDefault();
    over();
    void openBesideAgent(id, files);
  });
  window.addEventListener("dragover", (e) => { if (e !== saidFor) silent(); });
  document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) silent(); });
  // (what was dragged may be gone from the page before the drag ends, its tab drawn anew: then no dragend is heard. The
  //  pointer says nothing while a drag goes on)
  for (const t of ["dragend", "drop"]) window.addEventListener(t, over);
  for (const t of ["pointerdown", "pointermove"]) window.addEventListener(t, over, true);
}

// ---- the menu's way
/** Which agent, from a list typed to filter; then as if the file had been dropped on it. */
function chooseAgent(file: TreeAddr) {
  const all = listedAgents(), name = file.path.split("/").pop()!;
  const typed = Object.assign(document.createElement("input"), { type: "text", placeholder: "Type a name", autocomplete: "off", spellcheck: false }), list = Object.assign(document.createElement("div"), { id: "beside-agents", className: "beside-agents" });
  typed.setAttribute("role", "combobox"); typed.setAttribute("aria-label", "Which agent"); typed.setAttribute("aria-controls", list.id); typed.setAttribute("aria-expanded", "true");
  list.setAttribute("role", "listbox"); list.setAttribute("aria-label", "Agents");
  const cancel = Object.assign(document.createElement("button"), { type: "button", textContent: "Cancel" }), row = Object.assign(document.createElement("div"), { className: "row" });
  row.append(cancel);
  const d = dialog(`Open ${name} beside…`, typed, list, row);
  cancel.onclick = () => d.close();
  let at = 0, shown = all;
  const pick = (id: string) => { d.close(); void openBesideAgent(id, [file]); };
  const mark = () => { for (const [i, b] of [...list.querySelectorAll("button")].entries()) { b.setAttribute("aria-selected", String(i === at)); if (i === at) { typed.setAttribute("aria-activedescendant", b.id); b.scrollIntoView({ block: "nearest" }); } } };
  const draw = () => {
    const words = typed.value.toLowerCase().split(/\s+/).filter(Boolean);
    shown = all.filter((a) => words.every((w) => `${a.title} ${a.where}`.toLowerCase().includes(w)));
    at = 0;
    typed.removeAttribute("aria-activedescendant");
    list.replaceChildren(...shown.map((a, i) => {
      const b = Object.assign(document.createElement("button"), { type: "button", id: `beside-${i}`, tabIndex: -1, onclick: () => pick(a.id) });
      b.dataset.chat = a.id;
      b.setAttribute("role", "option");
      b.append(Object.assign(document.createElement("span"), { textContent: a.title }), Object.assign(document.createElement("small"), { textContent: a.where }));
      return b;
    }));
    if (!shown.length) list.append(Object.assign(document.createElement("p"), { textContent: "No agent of that name." }));
    mark();
  };
  typed.oninput = draw;
  typed.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (shown.length) { at = (at + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length; mark(); } }
    else if (e.key === "Enter") { e.preventDefault(); if (shown[at]) pick(shown[at].id); }
  };
  draw();
  d.showModal();
  typed.focus();
}
