// The Agents page (web/agents/page.ts): the message board of all the person's agents, on their computers and here (the next UI
// only), a place of its own
// like Home: the sidebar's Board row, with how many threads need the person, its address (?board, or ?board=<computer>/<thread>)
// and the board itself, a file fetched when it's first opened (agents/board.js, board/view.ts).
import { BOARD_DRAFTS, HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";
import { HOSTS_CHANGED } from "../../workspace/hostlink/hosts";
import { openBoards } from "../board/data";
import { $, toast } from "./dom";
import { boardPlace, fileMode, placeMoves, stateOfNew, syncPlaceUrl } from "./home";
import { boardWaits } from "./first-paint";
import { GLOBAL, heldHere, isKnown, knownHere, onBack, onShut, onUndone, threadHere, withGlobal } from "./global";
import { onOurs, openLink } from "./host-live";
import { over } from "./left";
import { keepPlace } from "./read-place";
import { md, renderThread, typeset } from "./render";
import { state } from "./session";
import { sayTitle } from "./sidebar";
import { delegateUi, openArtifact } from "./state";
import { uiNext } from "./ui-flag";

type View = import("../board/view").View;
let view: View | null = null, opening: Promise<View | null> | null = null, at = "";
const row = () => $<HTMLButtonElement>("#side-board"), root = () => $("#board-page");

const boards = openBoards({ hosts: withGlobal.hosts, link: withGlobal.link, open: (r, quiet) => withGlobal.open(r, (x) => openLink(x, undefined, quiet)), hide: { thread: threadHere, note: heldHere }, changed: (host, thread) => { drawRow(); view?.changed(host, thread); } });

/** The sidebar's row: there once a board is (this page has one of its own: page/global.ts). */
function drawRow() {
  const b = row(), all = boards.all(), n = boards.need();
  b.hidden = !boardPlace.on && !all.some((x) => x.has || (x.has === undefined && !!x.failed)) && !boardWaits(all.some((x) => x.has === undefined));
  b.classList.toggle("on", boardPlace.on);
  sayTitle();
  if (boardPlace.on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  const c = $(".bcount", b), text = n ? String(n) : "", title = n ? `${n} ${n === 1 ? "thread needs" : "threads need"} you` : "";
  if (c.textContent !== text) c.textContent = text;
  c.hidden = !n; c.title = title;
  b.setAttribute("aria-label", title ? `Board: ${title}` : "Board");
}
async function load(): Promise<View | null> {
  if (view) return view;
  opening ??= (import(new URL("./board.js", import.meta.url).href) as Promise<typeof import("../board/view")>).then((m) => (view = m.mountBoard(root(), {
    boards, drafts: BOARD_DRAFTS, toast: (text, ms) => toast(text, ms, undefined, true), leave: () => hide(),
    // (a post is an agent's Markdown, shown as an agent's answer in a chat is: the same cleaning, no picture fetched by itself)
    //  But with no style of its own: beside a rule to keep and the person's own posts, a post never says how it looks, or
    //  where it's drawn (board.css keeps what it draws inside its own box)
    markdown: (e, text) => { e.innerHTML = md(text); for (const x of e.querySelectorAll("[style]")) x.removeAttribute("style"); typeset(e); },
    side: () => $("#home-side").click(),
    at: (k) => { at = k; address(true); },
  })), () => { opening = null; return null; });
  return opening;
}
function address(push: boolean) {
  if (over) return; // (as home.ts's: a document that is over no longer moves the address)
  const q = new URLSearchParams(location.search);
  for (const k of ["home", "chat", "file", "task", "new", "board"]) q.delete(k);
  const extra = q.toString(), url = `${location.pathname}?board${at ? `=${encodeURIComponent(at).replace("%2F", "/")}` : ""}${extra ? `&${extra}` : ""}${location.hash}`;
  if (url === location.pathname + location.search + location.hash) return;
  if (push) history.pushState(stateOfNew(), "", url); else history.replaceState(history.state, "", url);
}
/** Show the board: what was shown stays as it is behind it. */
async function show(thread = "", push = true) {
  // (drawn before in this page: what was typed in this tab is the last person's till it's known who is here)
  if (view && !isKnown() && !(await knownHere())) return;
  const was = boardPlace.on;
  boardPlace.on = true; at = thread; under = openArtifact; placeMoves();
  keepPlace();
  document.body.classList.add("board-on");
  document.body.classList.remove("nav-open");
  drawRow();
  if (push) address(!was || !!thread);
  syncPlaceUrl(); // (the place now: what comes after it is a step of its own, whatever was shown before)
  if (!view) root().textContent = "Opening the board…";
  // (the page opened at its address: nobody pressed anything)
  boards.ensure(!push);
  // (or drawn first; nobody signed in: once somebody is)
  if (!(await knownHere())) return waitsHere();
  const v = await load();
  if (!boardPlace.on) return;
  if (!isKnown()) return gone();
  if (!v) { root().textContent = "The board couldn't be loaded. Check your connection, then click Board again."; return; }
  v.open(at);
}
/** Signed out, here or in another tab: nothing of it stays on the page. */
function gone(say = true) { boards.sync(); view?.gone(); at = ""; hide(say); drawRow(); }
/** The page is at the board's address and nothing of it was drawn yet: it stays there, and is shown once somebody is signed in. */
function waitsHere() { if (boardPlace.on && !view) root().textContent = "Sign in to see the board."; }
/** Back to what was shown before it. */
function hide(say = true) {
  if (!boardPlace.on) return;
  boardPlace.on = false;
  document.body.classList.remove("board-on");
  drawRow();
  if (say) syncPlaceUrl();
  // (the chat behind it is seen again: its turn is read now. Not where the same click goes on to another chat, or Home)
  const chat = state.current;
  setTimeout(() => { if (!boardPlace.on && !fileMode && state.current === chat) renderThread(); });
}
/** (a chat opened from elsewhere than the sidebar; `same`: the one behind the board, which nothing else draws: the
 *  address says it again; not with a task's view over it, which goes then, and the address with it: the task is no step
 *  of its own on the way) */
export const leaveBoard = (same = false) => hide(same && delegateUi.showing() === null);
boardPlace.leave = leaveBoard;
let under: string | null = null;
boardPlace.pop = (q) => {
  if (!q.has("board")) { hide(false); return false; }
  void show(q.get("board") ?? "", false);
  return true;
};
// (a file opened, or another place shown, while the board is: it goes)
boardPlace.moved = () => { if (openArtifact !== under) hide(false); };

export function mountBoardPlace() {
  if (!uiNext()) return;
  row().onclick = () => { if (boardPlace.on && !at) document.body.classList.remove("nav-open"); else void show(); };
  // (whatever opens a chat or a file from the sidebar leaves the board, also the one that is shown behind it)
  $("nav.side").addEventListener("click", (e) => {
    const t = (e.target as Element).closest?.<HTMLElement>("#threads .thread");
    if (boardPlace.on && t?.dataset.thread === state.current && !fileMode) leaveBoard(true);
    else if (boardPlace.on && (e.target as Element).closest?.("#brand, #new, #threads .thread, #threads .asks-row, #tasks button.task, #side-files .ft-row:not(.ft-dir)")) hide(false);
  }, true);
  const sync = () => boards.sync();
  onOurs.add(sync);
  window.addEventListener(HOSTS_CHANGED, sync);
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === "sb-hosts-v1") sync(); });
  // (nothing of it was drawn yet: it stays at its address, for whoever is here next)
  window.addEventListener(HOSTS_FORGOTTEN, () => { if (!boardPlace.on || view) return gone(); boards.sync(); void show(at, false); });
  onShut.add(() => { if (!boardPlace.on || view) return gone(); boards.sync(); waitsHere(); drawRow(); });
  onBack.add(() => { if (boardPlace.on && !view) void show(at, false); });
  // (the thread shown again, if it's one that stays)
  onUndone.add(() => { if (!view) return; const on = boardPlace.on, [host, id] = at.split("/"), was = host !== GLOBAL || threadHere({ id, scope: GLOBAL }) ? at : ""; gone(false); if (on) { at = was; address(false); void show(was, false); } });
  sync();
  const q = new URLSearchParams(location.search);
  if (q.has("board")) void show(q.get("board") ?? "", false);
}
