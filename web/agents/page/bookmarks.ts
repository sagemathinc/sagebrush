// The Agents page's next UI: the bookmarks, a place of its own like the board: the sidebar's
// Bookmarks row, its address (?bookmarks) and the list itself, a file fetched when it's first opened (agents/bookmarks.js,
// bookmarks/view.ts). Here is also what is known now of what each is of (its chat's title now, a host that's off, a chat that
// was deleted), and going to it. The icon that sets one is bookmark-button.ts.
import { projectNames } from "../project-names";
import { HOSTS_CHANGED } from "../../workspace/hostlink/hosts";
import { onLocations } from "../../workspace/locations";
import { copyHidden, HOSTS_FORGOTTEN, isHostChat } from "../../workspace/hostlink/sign-out";
import type { Now, Mark } from "../bookmarks/view";
import { marksChanged, saidKept } from "./bookmark-button";
import { fileNow, isFile, lookFor, openFile } from "./bookmark-files";
import { $, toast } from "./dom";
import { globalNow, globalPart, isKnown, knownHere, onBack, onMarks, onProjects, onShut, pressedPart } from "./global";
import { fileMode, leavePlaces, marksPlace, onlyPlace, placeMoves, showChat, stateOfNew, syncPlaceUrl } from "./home";
import { forget, historyNow, historyOff, historyTrouble, onHistory, setHistoryOff } from "./history";
import { hooks } from "./hooks";
import { onOurs, ourHosts } from "./host-live";
import { over } from "./left";
import { goTo, whyNot } from "./message-links";
import { renderArtifacts, uncoverChat } from "./pane";
import { keptByNone, onKeeps, whereKept } from "./keeps";
import { missing } from "./missing";
import { keepPlace } from "./read-place";
import { state } from "./session";
import { renderSidebar, sayTitle } from "./sidebar";
import { hostAgents, openArtifact } from "./state";
import { uiNext } from "./ui-flag";

type View = import("../bookmarks/view").View;
let view: View | null = null, opening: Promise<View | null> | null = null, at = ""; // (at: the tab, "history" or "")
const row = () => $<HTMLButtonElement>("#side-marks"), root = () => $("#marks-page");

function drawRow() {
  const b = row();
  b.hidden = copyHidden();
  document.body.classList.toggle("no-marks", b.hidden);
  b.classList.toggle("on", marksPlace.on);
  if (marksPlace.on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  sayTitle();
}

// ---- what each is of, now
const chatOf = (m: Mark) => (m.kind === "chat" ? m.to : m.kind === "message" ? /^message:([^/]+)\//.exec(m.to)?.[1] ?? "" : "");
function now(m: Mark): Now {
  if (isFile(m)) return fileNow(m);
  const id = chatOf(m);
  if (!id) return {};
  const h = hostAgents?.about(id), own = state.threads.find((t) => t.id === id);
  if (h || own) {
    const a = h ? hostAgents!.agentIn(id) : null, no = m.kind === "message" ? whyNot(m.to) : null;
    return { title: h?.title ?? own!.title, ...(a ? { where: a.host } : {}), ...(a && hostAgents!.label(id)?.state === "" ? { off: `${a.host} is offline` } : {}), ...(no ? { gone: "the message isn't there any more", why: `${no} Its words stay here until you remove the bookmark.` } : {}) };
  }
  if (!isHostChat(id)) return { gone: "in another browser", why: "That chat is in the browser it was made in, and isn't here." };
  const l = ourHosts(), on = l?.find((r) => r.id === m.host), name = m.where ?? "its computer";
  if (l === null || (on && hostAgents?.unheard()?.asked.includes(on.name))) return {};
  if (!on) return { gone: `${name} isn't connected here`, why: `That chat is on ${name}, which this browser isn't connected to.` };
  if (hostAgents?.unheard()?.old.includes(on.name)) return { gone: `${on.name} needs an update`, why: `${on.name} needs an update before this browser can use it. These are the words from when you bookmarked it.` };
  if (hostAgents?.unheard()?.away.includes(on.name)) return { gone: `${on.name} is offline`, why: `${on.name} is offline. These are the words from when you bookmarked it.` };
  return { gone: "the chat was deleted", why: "That chat was deleted. Its words stay here until you remove the bookmark." };
}
/** Where a press on one goes. */
function go(m: Mark) {
  const id = chatOf(m), n = now(m);
  if (isFile(m) && !n.gone) { leavePlaces(true); openFile(m); return; }
  if (n.gone || !id) { toast(n.why ?? "This can't be opened here.", 6000, undefined, true); return; }
  const same = id === state.current && !fileMode;
  leavePlaces(same);
  // (the one behind the bookmarks has its step in the history by then)
  if (m.kind === "message") void goTo(m.to, same);
  else if (same) { if (uncoverChat()) renderArtifacts(); }
  else if (hostAgents?.about(id)) void hostAgents.open(id);
  else void showChat(id);
}

async function load(): Promise<View | null> {
  if (view) return view;
  opening ??= (import(new URL("./bookmarks.js", import.meta.url).href) as Promise<typeof import("../bookmarks/view")>).then((m) => (view = m.mountBookmarks(root(), {
    all: () => globalNow()?.marks.all() ?? null,
    async set(m, on) {
      const p = await pressedPart(), r = p ? await (on ? p.marks.set(m) : p.marks.remove(m.to)) : { why: "nobody is signed in" };
      if ("why" in r) toast(`It wasn't ${on ? "kept" : "taken off"}: ${r.why}.`, 5000);
      else if (on) void saidKept();
      marksChanged();
    },
    now, go,
    history: { all: historyNow, off: historyOff, trouble: historyTrouble, setOff: setHistoryOff, async remove(to) { const why = await forget(to); if (why) toast(`It wasn't ${to === null ? "cleared" : "removed"}: ${why}.`, 5000); } },
    at: (tab) => { at = tab; address(false); },
    missing, where: whereKept, alone: keptByNone,
    projects: () => projectNames().filter((p) => !p.gone).map((p) => ({ id: p.id, name: p.name })),
    side: () => $("#home-side").click(),
  })), () => { opening = null; return null; });
  return opening;
}
function address(push: boolean) {
  if (over) return;
  const q = new URLSearchParams(location.search);
  for (const k of ["home", "chat", "msg", "file", "task", "new", "board", "bookmarks", "agents"]) q.delete(k);
  const extra = q.toString(), url = `${location.pathname}?bookmarks${at ? `=${at}` : ""}${extra ? `&${extra}` : ""}${location.hash}`;
  if (url === location.pathname + location.search + location.hash) return;
  if (push) history.pushState(stateOfNew(), "", url); else history.replaceState(history.state, "", url);
}
/** Show them: what was shown stays as it is behind. */
async function show(push = true, tab = "") {
  if (view && !isKnown() && !(await knownHere())) return;
  const was = marksPlace.on;
  onlyPlace(marksPlace);
  marksPlace.on = true; at = tab === "history" ? tab : ""; under = openArtifact; placeMoves();
  keepPlace();
  document.body.classList.add("marks-on");
  document.body.classList.remove("nav-open");
  drawRow();
  if (push) address(!was);
  syncPlaceUrl();
  if (!view) root().textContent = "Opening your bookmarks…";
  if (!(await knownHere())) return waitsHere();
  // (the page's copy opens a moment after the page: the list is drawn with it, not as if there were none)
  const [v] = await Promise.all([load(), globalPart(push)]);
  if (!marksPlace.on) return;
  if (!isKnown()) return gone();
  if (!v) { root().textContent = "Your bookmarks couldn't be loaded. Check your connection, then click Bookmarks again."; return; }
  v.open(at);
  void lookFor([...(globalNow()?.marks.all() ?? []), ...(historyNow() ?? []).slice(0, 300)]).then((news) => { if (news && marksPlace.on) v.changed(); });
}
/** Signed out, here or in another tab: nothing of them stays on the page. */
function gone() { view?.gone(); hide(); drawRow(); }
function waitsHere() { if (marksPlace.on && !view) root().textContent = "Sign in to see your bookmarks."; }
function hide(say = true) {
  if (!marksPlace.on) return;
  marksPlace.on = false;
  document.body.classList.remove("marks-on");
  drawRow();
  if (say) syncPlaceUrl();
  // (the chat behind them is seen again)
  setTimeout(renderSidebar);
}
let under: string | null = null;
marksPlace.hide = hide;
marksPlace.pop = (q) => {
  if (!q.has("bookmarks") || q.has("board")) { hide(false); return false; }
  void show(false, q.get("bookmarks") ?? "");
  return true;
};
marksPlace.moved = () => { if (openArtifact !== under) hide(false); };
marksPlace.begun = () => { under = openArtifact; };

export function mountBookmarksPlace() {
  if (!uiNext()) return;
  row().onclick = () => { if (marksPlace.on && !view) void show(false, at); else if (marksPlace.on) document.body.classList.remove("nav-open"); else void show(); };
  $("nav.side").addEventListener("click", (e) => {
    if (!marksPlace.on) return;
    const t = (e.target as Element).closest?.<HTMLElement>("#threads .thread");
    if (t?.dataset.thread === state.current && !fileMode) leavePlaces(true);
    else if ((e.target as Element).closest?.("#brand, #new, #threads .thread, #threads .asks-row, #tasks button.task, #side-files .ft-row:not(.ft-dir)")) hide(false);
  }, true);
  const draw = () => { if (marksPlace.on) view?.changed(); };
  onMarks.add(draw); onKeeps.add(draw); onProjects.add(draw); onHistory.add(draw);
  hooks.sideRender.push(() => setTimeout(draw));
  // (what may still come has changed: a host there, or found to need an update)
  let miss = "";
  hooks.sideRender.push(() => { if (marksPlace.on && miss !== (miss = missing().map((m) => m.text).join())) view?.changed(); });
  onOurs.add(drawRow);
  onLocations(draw);
  window.addEventListener(HOSTS_CHANGED, draw);
  window.addEventListener(HOSTS_FORGOTTEN, gone);
  onShut.add(() => { if (!marksPlace.on || view) return gone(); waitsHere(); drawRow(); });
  onBack.add(() => { drawRow(); if (marksPlace.on && !view) void show(false, at); });
  drawRow();
  if (marksPlace.on) void show(false, new URLSearchParams(location.search).get("bookmarks") ?? "");
}
