// The Agents page's next UI (?ui=next): find in this chat (Ctrl/Cmd+F, or the header's search icon), Search chats
// (Ctrl/Cmd+Shift+F, or the Agents heading's search icon) and the chat's Turns view (the header's Turns | Chat), from
// chat-search-ui.ts and agent-chat/reader.ts. It registers itself through page/hooks.ts; in the classic UI nothing here
// runs.
import { mountChatsSearch, mountFindBar, type ChatsSearch, type FindBar, type OpenHit } from "../chat-search-ui";
import { mountReader } from "../../workspace/agent-chat/reader";
import { $, toast } from "./dom";
import { fileMode, leaveFiles } from "./home";
import { hooks, type PageSlots } from "./hooks";
import { lastOpen, mayLeaveThread } from "./pane";
import { hostPlaces, onHostPlaces, openHostHit } from "./search-hosts";
import { renderAll, renderThread, renderedNode } from "./render";
import { current, save, state } from "./session";
import { delegateUi, editor, setOpenArtifact } from "./state";
import { uiNext } from "./ui-flag";

let findBar: FindBar | null = null;
let chatsSearch: ChatsSearch | null = null;
let reader: ReturnType<typeof mountReader> | null = null;
/** In the Turns view, the turn holding an entry opened, so the page draws it; false: it was, or that view is off. */
export const revealEntry = (entry: string): boolean => reader?.reveal(entry) ?? false;

// (a task's view over the chat (delegate-ui.ts): neither the find bar nor the Turns view is the chat's then)
const taskShown = () => document.body.classList.contains("task-shown");
const shown = () => (taskShown() ? null : current());

/** A result of Search chats: its chat shown (as its row in the chat list shows it), then found in it at its place. */
async function openHit(h: OpenHit) {
  if (h.source !== "browser") { await openHostHit(h, findBar!); return; }
  const t = state.threads.find((x) => x.id === h.chat);
  if (!t) { toast("That chat isn't in this browser any more.", 4000); return; }
  if (delegateUi && delegateUi.showing() !== null) delegateUi.close();
  // (from Home, its files saved first: mayLeaveThread leaves it for another chat; for the chat shown before it, here)
  if (t.id === state.current) {
    if (fileMode) { if (!(await leaveFiles())) return; renderAll(); }
  } else {
    if (!(await mayLeaveThread())) return;
    state.current = t.id;
    setOpenArtifact(lastOpen(t));
    save();
    renderAll();
  }
  document.body.classList.remove("nav-open");
  findBar?.open(h.query, { matchCase: h.matchCase, wholeWord: h.wholeWord, target: { entry: h.entry, part: h.part, field: h.field, key: h.key } });
}

/** The chat list's section in view, as the person's own clicks would show it: unfolded, its sidebar shown (kept so, as
 *  those are), and where the sidebar is the narrow window's overlay, that opened. */
function showChats() {
  const sec = $("#side-agents"), is = (c: string) => document.body.classList.contains(c);
  if (!sec.classList.contains("open")) $(".sec-h", sec).click();
  if (is("side-hidden")) $("#menu").click();
  if (matchMedia("(max-width: 900px)").matches || is("side-collapsed")) document.body.classList.add("nav-open");
}

function start({ headerTools }: PageSlots) {
  // (the header's search icon, then the Turns | Chat toggle)
  findBar = mountFindBar({
    header: $(".top"), actions: headerTools, log: $("#log"),
    thread: shown,
    node: renderedNode,
    reveal: (entry) => reader?.reveal(entry) ?? false,
    active(e) {
      if (taskShown() || !$("main").getClientRects().length) return false;
      const t = e.target instanceof Element ? e.target : null;
      if (t && t !== document.body && !t.closest("main")) return false;
      return !document.querySelector("dialog[open]");
    },
    focusBack: () => editor.focus(),
  });
  reader = mountReader({ slot: headerTools, thread: shown, save: () => save(), redraw: () => renderThread() });
  chatsSearch = mountChatsSearch({
    head: $("#side-agents .sec-hrow"), body: $("#side-agents .sec-b"), list: $("#threads"),
    local: () => state.threads,
    places: hostPlaces,
    show: showChats,
    open: (h) => void openHit(h),
  });
  onHostPlaces(() => chatsSearch!.changed());
  // (tests: the find bar's, the search's and the Turns view's state)
  (window as unknown as { __sbFind: unknown }).__sbFind = { state: () => findBar!.state(), search: () => chatsSearch!.state(), openTurn: () => reader!.openId() };
}

if (uiNext()) {
  hooks.start.push(start);
  hooks.threadEntries.push(() => reader?.paint() ?? null);
  hooks.sent.push(() => reader?.sent());
  hooks.threadRender.push(() => findBar?.refresh());
}
