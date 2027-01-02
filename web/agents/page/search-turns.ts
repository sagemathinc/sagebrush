// The Agents page's next UI (?ui=next): find in this chat (Ctrl/Cmd+F, or the header's search icon), Search chats
// (Ctrl/Cmd+Shift+F, or the Agents heading's search icon) and the chat's Turns view (the header's Turns | Chat), from
// chat-search-ui.ts and agent-chat/reader.ts. It registers itself through page/hooks.ts; in the classic UI nothing here
// runs.
import { agentsFound } from "./sidebar";
import { mountChatsSearch, mountFindBar, type ChatsSearch, type FindBar, type OpenHit } from "../chat-search-ui";
import { mountReader } from "../../workspace/agent-chat/reader";
import type { Thread } from "../../workspace/agent-chat/events";
import { $, toast } from "./dom";
import { fileMode, leaveFiles, leavePlaces, overPlace } from "./home";
import { hooks, type PageSlots } from "./hooks";
import { setStays } from "./host-past";
import { mountLeftOut } from "./left-out";
import { lastOpen, mayLeaveThread, renderArtifacts, uncoverChat } from "./pane";
import { letGo } from "./read-place";
import { drawAbove, isAbove, renderAll, renderThread, renderedNode } from "./render";
import { current, save, state } from "./session";
import { fullscreen, delegateUi, editor, hostAgents, setOpenArtifact, setFullscreen } from "./state";
import { uiNext } from "./ui-flag";

let findBar: FindBar | null = null;
let chatsSearch: ChatsSearch | null = null;
let reader: ReturnType<typeof mountReader> | null = null;
/** An entry the page hasn't drawn, drawn: one further up in a long chat, or in the Turns view, the turn holding it,
 *  opened; false: it was drawn, or isn't there. */
export const revealEntry = (entry: string): boolean => drawAbove(entry) || (reader?.reveal(entry) ?? false);

// (a task's view over the chat (delegate-ui.ts): neither the find bar nor the Turns view is the chat's then)
const taskShown = () => document.body.classList.contains("task-shown");
const shown = () => (taskShown() ? null : hostAgents?.past.thread() ?? current());
/** the same for the Turns view: never of a part of a chat, far back */
const inTurns = () => (taskShown() || hostAgents?.past.thread() ? null : current());

/** A chat shown, as its row in the chat list shows it, but left where it's scrolled to, for the caller to scroll. `there`:
 *  whether it's still in this browser, or on its host; `at`: only the part of it far back that this shows (host-past.ts).
 *  False: what was shown stays (the person kept it, or the chat is gone). */
export async function showChatAt(chat: string, there: () => boolean | Promise<boolean>, at?: { show(): void } | null): Promise<boolean> {
  const same = chat === state.current && !fileMode;
  if (delegateUi && delegateUi.showing() !== null) delegateUi.close();
  // (from Home, its files saved first: mayLeaveThread leaves it for another chat; for the chat shown before it, here)
  if (chat === state.current) {
    if (fileMode && !(await leaveFiles())) return false;
    // (the board gone from over it, once it's sure to be shown)
    leavePlaces(same);
    at?.show();
    uncoverChat();
    renderAll();
  } else {
    if (!(await mayLeaveThread())) return false;
    // (gone meanwhile: its host forgotten, or removed there)
    if (!(await there())) return false;
    leavePlaces();
    at?.show();
    state.current = chat;
    setOpenArtifact(lastOpen(current()));
    uncoverChat();
    save();
    renderAll();
  }
  document.body.classList.remove("nav-open");
  return true;
}
/** the results pressed: only the last one opens */
let pressed = 0;
/** A result of Search chats: its chat shown, then found in it at its place. One far back in a chat on a host: with what's
 *  around it read first (host-past.ts). */
async function openHit(hit: OpenHit, closeSearch: () => void) {
  // (a new chat found by its name may have been made on its host since)
  const h = { ...hit, chat: hit.source === "browser" ? hit.chat : hostAgents?.nowId(hit.chat) ?? hit.chat };
  // (a host's results are of its own chats only)
  const mine = ++pressed, there = async () => (h.source === "browser" ? state.threads.some((x) => x.id === h.chat) : !!(await hostAgents?.isOn(h.source, h.chat)));
  const lost = () => toast(h.source === "browser" ? "That chat isn't in this browser any more." : "That chat isn't on that computer any more.", 4000), was = state.current;
  if (!(await there())) { lost(); return; }
  // (0: found in what this browser keeps of the chat; its name, or its agent's, is no place in it)
  const named = h.field === "title" || h.field === "name";
  const at = h.source !== "browser" && (h.seq !== undefined || !named) ? await hostAgents!.past.open(h.chat, h.seq ?? 0, h.field === "title" || h.field === "name" ? undefined : { entry: h.entry, field: h.field, key: h.key ?? "" }) : null;
  // (nor once the person has gone to another chat meanwhile)
  if (mine !== pressed || state.current !== was) return;
  if (!(await there())) { lost(); return; }
  if (typeof at === "string") { toast(`Couldn't open it: ${at}`, 5000); return; }
  if (!(await showChatAt(h.chat, there, at))) return;
  closeSearch();
  if (h.field === "title" || h.field === "name") { findBar?.close(); return; }
  // (a host's result says which side of a steer it's on, but for the first)
  const exact = h.source !== "browser" && h.seq !== undefined;
  findBar?.open(h.query, { matchCase: h.matchCase, wholeWord: h.wholeWord, target: { entry: h.entry, part: h.part, piece: h.piece ?? (exact ? 0 : undefined), beforeWakes: h.beforeWakes, field: h.field, key: h.key, exact } });
}

/** The Turns view's state of the chat shown changed: kept with the chat, one on a host too. */
function keepReader() { save(); hostAgents?.keep(current().id); }

/** The chat list's section in view, as the person's own clicks would show it: unfolded, its sidebar shown (kept so, as
 *  those are), and where the sidebar is the narrow window's overlay, that opened. */
function showChats() {
  // (a file in full screen lies over the list)
  if (fullscreen) { setFullscreen(false); renderArtifacts(); }
  const sec = $("#side-agents"), is = (c: string) => document.body.classList.contains(c);
  if (!sec.classList.contains("open")) $(".sec-h", sec).click();
  if (is("side-hidden")) $("#menu").click();
  if (matchMedia("(max-width: 900px)").matches || is("side-collapsed")) document.body.classList.add("nav-open");
}

/** Of a host's chat of which only the end is here: what loads more. */
const earlierTurns = (t: Thread) => (hostAgents?.isPart(t.id) ? async (all: boolean) => { const no = await hostAgents!.more(t.id, all ? undefined : "some"); if (no !== null) toast(`Couldn't load earlier turns: ${no}`, 5000); } : null);
function start({ headerTools }: PageSlots) {
  // (the header's search icon, then the Turns | Chat toggle)
  findBar = mountFindBar({
    header: $(".top"), actions: headerTools, log: $("#log"),
    thread: shown,
    whole: () => (taskShown() ? null : hostAgents?.past.whole() ?? null),
    lacking: () => (taskShown() ? null : hostAgents?.past.lacking() ?? null),
    reading: () => !hostAgents?.past.thread() && !!hostAgents?.reading(current().id),
    missing: () => toast("That match isn't shown in this chat.", 4000),
    node: renderedNode,
    above: isAbove,
    reveal: revealEntry,
    active(e) {
      if (taskShown() || !$("main").getClientRects().length) return false;
      const t = e.target instanceof Element ? e.target : null;
      if (t && t !== document.body && !t.closest("main")) return false;
      return !document.querySelector("dialog[open]");
    },
    focusBack: () => editor.focus(),
    going: () => { letGo(); hostAgents?.past.elseNow(); },
  });
  reader = mountReader({ slot: headerTools, thread: inTurns, shown: () => !fileMode && !overPlace(), save: keepReader, before: earlierTurns, redraw: () => renderThread(), going: letGo });
  chatsSearch = mountChatsSearch({
    head: $("#side-agents .sec-hrow"), body: $("#side-agents .sec-b"), list: $("#threads"),
    local: () => state.threads,
    places: () => hostAgents?.places() ?? [],
    closed: () => hostAgents?.searched(),
    show: showChats,
    open: openHit,
    agents: agentsFound,
    openAgent: async (id) => showChatAt(id, async () => state.threads.some((x) => x.id === id) || !!(hostAgents?.hosts() ?? []).some((h) => h.chats.some((c) => c.id === id)), null),
  });
  mountLeftOut();
  setStays(() => reader!.turns(current()));
  hostAgents?.placesChanged.add(() => chatsSearch!.placesChanged());
  // (tests: the find bar's, the search's and the Turns view's state)
  (window as unknown as { __sbFind: unknown }).__sbFind = { state: () => findBar!.state(), search: () => chatsSearch!.state(), openTurn: () => reader!.openId(), past: () => hostAgents?.past.state() ?? null, part: () => hostAgents?.past.part(state.current) ?? null, kept: () => hostAgents?.keptHere() ?? 0 };
}

if (uiNext()) {
  hooks.start.push(start);
  hooks.threadEntries.push(() => reader?.paint() ?? null);
  hooks.sending.push((text) => reader?.sending(text));
  hooks.sent.push(() => reader?.sent());
  hooks.threadRender.push(() => findBar?.refresh());
}
