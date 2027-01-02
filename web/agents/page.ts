// The agents chat preview (web/agents): a full-page chat with artifacts beside
// it, the model claude.ai and chatgpt.com have converged on. The chat is
// primary; an artifact opens floating to the right, or full screen. This
// preview drives it with a scripted agent (fake-agent.ts), or with Claude on
// the person's own computer (sagebrush-agent, paired over the loopback
// address like any agent: design/workspace-agent-protocol.md), which speaks
// the same turn events (events.ts). Files the agent writes are workspace
// files (this browser's workspace), shown and edited beside the chat.
// Threads are kept in this browser's localStorage.

// This file starts the page: what it does as it loads, in the order it always has. The page's parts are the modules
// in page/, which declare what it is made of (as they load, only the chat session reads the chats, page/session.ts;
// nothing else runs); their shared state is page/state.ts, and an addition registers in page/hooks.ts's lists. The
// library modules are imported here first, in the order the page always loaded them, so their own load-time effects
// keep that order.

// (first: the pairing code leaves the address bar before anything else runs)
// (first: whether the next UI is on, before anything draws; page/ui-flag.ts)
import { uiNext } from "./page/ui-flag";
import { isHostChat } from "../workspace/hostlink/sign-out";
import "../workspace/pair-arrive";
// (a host's pairing link: its fragment read and taken out of the address bar before anything else reads the URL)
import "./page/hosts";
import "./page/host-files";
import { awaited, newChatMenu } from "./page/host-agents";
import "../workspace/space-gate";
import "../board/blocks";
import "../markdown";
import "./code-color";
import "../code/tokens";
import "../code/langs";
import "../doc-mode";
import "../workspace/agent-chat/events";
import "../workspace/agent-chat/session";
import { turnNode as viewTurnNode } from "../workspace/agent-chat/view";
import { mountDictation } from "./dictation";
import "./fake-agent";
import { markCameBack, RELOAD_KEY } from "../workspace/agent-pair";
import "../workspace/agent-ui";
import "../workspace/agent-made";
import "../workspace/run-holder";
import "../workspace/agent-runs";
import "../notebook/permissions.js";
import "../workspace/git-branch";
import { openReviewDialog, showWhenBranches } from "../workspace/review/open-dialog";
import { Workspace } from "../workspace/api";
import { showLossNotice } from "../workspace/notice";
import { installAgentHistory } from "../workspace/agent-history";
import { IdbPatchStore, IdbStore, openBoardHistoryDb, openHistoryDb } from "../notebook/stores.js";
import "../workspace/db";
import "./notebook-artifact";
import { mountComposer } from "../workspace/agent-chat/composer";
import { mountLayout } from "./layout";
import { filesIcon, modeSwitch, answerAgentsLive } from "../workspace/mode-switch";
import "../workspace/files-toggle";
import "../workspace/entry-url";
import "../workspace/browser";
import { threadMarkdown } from "../workspace/agent-chat/transcript";
import { DelegateTasks } from "./delegate";
import { mountDelegate } from "./delegate-ui";
import { ownClaudeCommand } from "./own-claude";
import { workspaceIO } from "./delegate-merge";
import { toIpynb } from "../notebook/ipynb.js";
import { mountVersionStamp } from "../version";
import { ATTACH_COPY, ATTACH_MAX, mountAttach } from "./attach";
import { inGrant } from "../workspace/agent-grant";
import "../tauri-ipc";
import { agentKnown, agentTried, agentUi, checkOtherTab, mountPairing, wireConnBar } from "./page/connection";
import { $, setText, toast, toastKept } from "./page/dom";
import { mdWanted, mountMd } from "./page/md-composer";
import { mountQuote } from "./quote";
import { filesAdding } from "./page/adding";
import { mountComposerSize } from "./page/composer-size";
import * as pictures from "./page/pictures";
import { draftChanged, draftsPending, draftsUnkept, flushDrafts, putDraft, readDrafts, showDraft, typedAt } from "./page/drafts";
import { LATEX_URL } from "./page/files";
import { mountWhoPopover, renderHeader } from "./page/header";
import { hooks } from "./page/hooks";
import { offerLinuxClaude } from "./page/linux";
import { leaveLinux, onlyAsk, startLinuxMay, stayedLinux } from "./page/linux-may";
import { type Host, artifactBrowser, lastOpen, mayLeaveThread, renderArtifacts } from "./page/pane";
import { drawnAt, firstDone, firstDraw, noneTaken, takenAsNew, unsentShown } from "./page/first-paint";
import { phone } from "./page/phone";
import { keepOffline } from "../keep-offline";
import { keepPlace, mountReadPlaces, toPlace } from "./page/read-place";
import { allOf, copyText, fileLinks, keepEnd, md, mdMine, mountToEnd, renderAll, renderComposer, partHere, typeset, typesetBox } from "./page/render";
import { submit } from "./page/send";
import { keepsNothing } from "../workspace/agent-chat/thread-store";
import { agentName, chatStore, current, interrupt, isRunning, live, save, session, state, stopSession, storeFailed, storeWaiting } from "./page/session";
import { mountSideFiles, mountSideSplit, mountSideToggle, newFromFiles, openFromSide, showLocked, shownUnused, toFiles } from "./page/side";
import { bootCloudFromAddress, locationsUnsaved } from "./page/location-file";
import { loadAfresh, loading, onCalledOff, reload, say, setHold } from "./page/afresh";
import { over, setOver, started } from "./page/left";
import { mountPlus } from "./page/plus-menu";
import { startPageSync } from "../workspace/page-sync";
import { notebooksLate, workspaceOpened } from "./page/my-files";
import { loadOlder } from "./page/locked";
import { openLaunched } from "./page/launched";
import { fileMode, goHome, leaveFiles, mountHome, openedEarly, placeMoves, shownFile, startPlace, syncPlaceUrl, taskListed } from "./page/home";
import { mountSideAccount } from "./page/account";
import { mountSettings } from "./page/settings";
import { followTheme } from "../workspace/theme";
import { followFiles } from "../workspace/account";
import { filesLocked, othersHere, OTHERS_WHY } from "../workspace/signed-in";
import { mountBoardPlace } from "./page/board";
import { mountBookmarksPlace } from "./page/bookmarks";
import "./page/activity";
import "./page/usage";
import "./page/memory";
import "./page/given-notes";
import "./page/new-browser";
import { watchPageBuild } from "./page/page-version";
// (the next UI's open models as a chat's agent in this browser: registers itself, under ?ui=next only)
import { hasOpenModel, whiteboardsHere } from "./page/open-models";
// (the next UI's find in this chat, Search chats and the Turns view: registers itself, under ?ui=next only)
import "./page/search-turns";
import "./page/host-term";
// (and its links to messages)
import "./page/message-links";
// (the next UI's file addresses in chat: chips, the composer's @ files menu; registers itself, under ?ui=next only)
import { composerHighlight, composerRender } from "./page/addresses";
import { startsIn } from "./page/projects";
import { lastIn, renderSidebar, setNewHere, watchSidebarPress } from "./page/sidebar";
import { watchFileDrop } from "./page/drop-file";
import { escapeStops, mountChatPolish } from "./page/chat-polish";
import { KEEP_TYPED } from "./page/keep-typed";
import { LINUX_PROTO, STORE, draftOf, filesKnown, fullscreen, hosts, linuxOf, openArtifact, pairing, setConnectedHere, setDelegateTasks, setDelegateUi, setDictation, setDraftOf, setEditor, setFullscreen, setOpenArtifact, setPersonIn, setPlaceholderTo, hostAgents, setWorkspace, workspace } from "./page/state";

// (the build this site serves, under the chat list, for whoever tests it: web/version.ts; first, before anything that
// waits, so it shows even while the workspace opens; nothing where the site doesn't say)
void mountVersionStamp(document.getElementById("sbversion"));

// (the LaTeX editor, in builds that have it: web/build.ts's define)
declare const __SB_LATEX__: boolean | undefined;

// (here, before anything the page waits for: a page left, even while it still opens, keeps its draft, and the chats and
//  the no-demo marker if their save is still waiting (a reload within save()'s 300 ms would lose them); only then, so
//  a tab left idle never writes its chats over another tab's newer ones)
// (gone into the browser's back/forward cache, the document may be shown again as it was, however much later: its chats
//  then older than a newer page's, its connection past the grant's rule. So a cached one ends as a page left does, what
//  it had to save saved, nothing written after, its agent let go; and Back to it finishes what it was still saving, then
//  loads the page afresh, everything from storage as on any reload. The pages this one shares its parts with (Files,
//  boards) keep their documents: a kernel or unsaved work may be in them)
let back = loading(), stopped = false;
let chatsHere = false; // (chats of the classic page, or a draft, that storage refused as it went: in this document alone)
started();
addEventListener(KEEP_TYPED, flushDrafts);
addEventListener("pagehide", (e) => {
  flushDrafts();
  // (the next UI's store: what's waiting goes into this tab's journal at once, and is written; the next page merges it.
  //  Into the cache: the same, and nothing after)
  let refused = storeFailed; // (the classic page's last save, unless one made now is kept)
  if (chatStore) { if (e.persisted) chatStore.cached(); else chatStore.pagehide(); }
  else if (storeWaiting) {
    try {
      localStorage.setItem(STORE, JSON.stringify(state));
      refused = keepsNothing();
    } catch { refused = true; }
    // (what the box's draft had of a message that is there now)
    flushDrafts();
  }
  // (one that stayed, below, then left or reloaded by the person: a return too, its grant's age counted as the new page
  //  starts)
  if (over) try { markCameBack(sessionStorage, location.origin + location.pathname); } catch {} // (no sessionStorage: no record)
  if (!e.persisted || over) return;
  setOver();
  if (refused || draftsUnkept()) chatsHere = true;
  agentUi?.cached();
  stopSession();
  watchUse();
});
function watchUse() {
  // (and a browser that never shows it again as from the cache but goes on with it: used, it comes back all the same.
  //  Used by a person: the page's own focus, given to an element of it as its storage opens, is no use)
  const used = (e: Event) => { if (document.visibilityState === "visible" && (e.type !== "focus" || e.target === window)) void comeBack(); };
  for (const t of ["input", "focus", "pointerdown", "keydown", "click", "drop", "paste"]) addEventListener(t, used, true);
  document.addEventListener("visibilitychange", used);
}
if (over) watchUse(); // (gone into the cache before this ran: page/left.ts)
addEventListener("pageshow", (e) => {
  if (!e.persisted) return;
  // (its load stopped, as leaving again does, nothing in it unsaved then: tried again)
  if (stopped) stopped = back = false;
  void comeBack();
});
/** The pane's hosts that haven't said, surely, that everything in them is kept: asked and still to answer, or answered no. */
const unsure = new Set<Host>();
const knownUnsaved = () => [...hosts.values()].some((h) => h.unsaved?.()) || locationsUnsaved() || chatsHere;
const unsavedText = () => knownUnsaved() || [...hosts.values()].some((h) => unsure.has(h));
/** How long the chats' store, and each thing in the pane, has to save before the page stays: with a database or a place
 *  that never answers, it would wait for ever, taking nothing typed. */
const SAVE_MS = 30_000;
const inTime = (p: Promise<boolean>) => Promise.race([p, new Promise<boolean>((r) => setTimeout(r, SAVE_MS, false))]);
let chatsLate = false; // (the chats' store hasn't said, in that time, that all is stored)
/** Everything in the pane and the chats, saved now if need be: true once each has said so. Until then, and after a no,
 * the browser asks before the page goes. */
async function allKept(): Promise<boolean> {
  askFirst(true);
  // (the next UI's chats: what wasn't written yet as it left is written now, as any page writes it)
  const saved = await Promise.all([inTime(chatStore?.shownAgain().catch(() => false) ?? Promise.resolve(true)).then((ok) => !(chatsLate = !ok)), ...[...hosts.values()].map(async (h) => {
    unsure.add(h);
    try { if (!(await inTime(h.leave ? h.leave() : Promise.resolve(h.flush?.()).then(() => true)))) return false; } catch { return false; }
    unsure.delete(h);
    return true;
  })]);
  if (!saved.every(Boolean) || unsavedText()) return false;
  askFirst(false);
  return true;
}
// (a listener only while something may be unsaved: a page that has one is reloaded differently by the browser)
const asksFirst = (e: BeforeUnloadEvent) => { if (unsavedText()) { e.preventDefault(); e.returnValue = ""; } };
const askFirst = (on: boolean) => { if (on) addEventListener("beforeunload", asksFirst); else removeEventListener("beforeunload", asksFirst); };
/** A cached document shown again: the page loads afresh (page/afresh.ts), once what is typed in the pane is saved. Text
 * that can't be saved (a conflict, a write refused) is in this document alone: then it stays, and says what it is, as it
 * also does while a save takes over a second. Once: a document that stayed stays. */
async function comeBack() {
  if (back) return;
  back = true;
  setHold("all");
  const slow = setTimeout(() => {
    if (knownUnsaved()) older(true); else say("Checking that what was changed here is saved…", false);
    setHold("text"); // (Copy works, and what the pane may ask)
  }, 1000);
  const kept = await allKept();
  clearTimeout(slow);
  if (!kept) return stay(true);
  // (and once more with everything held, right before it goes: what was changed while the others answered)
  loadAfresh(allKept);
}
/** The newer build's Reload (page/page-version.ts): once everything in the pane and the chats is saved, what was opened or
 * changed meanwhile too. What can't be keeps the page, which goes on as before. */
async function reloadKept() {
  const goOn = () => {
    if (back) return stay(true);
    setHold("");
    for (const h of hosts.values()) h.stay?.();
    // (what isn't saved asks by itself when the page is left, as ever)
    askFirst(false); unsure.clear(); chatsLate = false;
  };
  // (and once more with everything held, right before it goes)
  for (const hold of ["", "all"] as const) {
    if (hold) setHold(hold);
    let asked: Host[];
    do {
      asked = [...hosts.values()];
      if (await allKept()) continue;
      const where = chatsHere || chatsLate || chatStore?.leaveAtRisk() ? "a chat" : "an open file";
      goOn();
      return toast(`Not reloaded: a change in ${where} isn't saved. To reload without it, use the browser's own Reload.`, 8000);
    } while ([...hosts.values()].some((h) => !asked.includes(h)));
  }
  await new Promise((off) => reload(off));
  goOn();
}
/** What a document that stays says of itself: `unsaved`, that a change is in it alone. */
function older(unsaved: boolean) {
  const why = unsaved ? `kept because a change in ${chatsHere || chatsLate || chatStore?.leaveAtRisk() ? "a chat" : "the pane"} isn't saved. Copy what you need from it, then reload.` : "kept because loading the current version was stopped. Reload to get it.";
  say(`This is an older copy of the page, ${why} Chats and drafts changed here aren't saved.`);
}
function stay(unsaved: boolean) {
  setHold("");
  for (const h of hosts.values()) h.stay?.(); // (a .tex whose editor said it could go: written in again)
  older(unsaved);
  askFirst(true);
}
onCalledOff((asked) => { const unsaved = asked || unsavedText(); stay(unsaved); back = true; stopped = !unsaved; });
// (the chat list's press, which holds its redraws: page/sidebar.ts; the connection bar's buttons: page/connection.ts)
watchSidebarPress();
watchFileDrop();
wireConnBar();

// ---------------------------------------------------------------------------
// The page

const editor: ReturnType<typeof mountComposer> = mountComposer({
  submit,
  stop: () => interrupt(current()),
  // (the chat shown, and how many of its turns have ended: the same from a turn's sending to its end)
  turn: () => { const t = current(); return `${t.id} ${t.entries.filter((e) => e.kind === "turn" && e.outcome).length}`; },
  // (the next UI: an address in what's written is a chip, as in the chat, and marked as it's typed: page/addresses.ts)
  render: uiNext() ? composerRender : mdMine,
  ...(uiNext() ? { highlight: composerHighlight } : {}),
  typeset: (el) => typeset(el),
  changed: draftChanged,
  smartPaste: uiNext(),
});
setEditor(editor);
setPlaceholderTo((text) => editor.setPlaceholder(text));
// (dictation into the draft, #1791: a mic by Send where the browser turns speech into text)
const dictation = mountDictation({
  before: $("#row-gap"),
  conversation: () => draftOf || current().id,
  // (the words heard, at the end of the draft of the chat they were spoken for: the composer's if it is shown)
  draft: (chat) => { const conv = hostAgents?.nowId(chat) ?? chat; return (draftOf || current().id) === conv ? editor.value : draftsPending.get(conv) ?? readDrafts()[conv] ?? ""; },
  append: (chat, text) => {
    const conv = hostAgents?.nowId(chat) ?? chat; // (a new chat for a host, made there meanwhile)
    // (a mark that was said first goes on the word it's put after)
    const join = (a: string) => (/^[.,?!:;)”…\n]/.test(text) ? a.replace(/[ \t]+$/, "") + text : !a || /[\s(“]$/.test(a) ? a + text : a + " " + text);
    if ((draftOf || current().id) === conv) {
      editor.add(join(editor.value));
      putDraft(conv, editor.value);
    } else { putDraft(conv, join(draftsPending.get(conv) ?? readDrafts()[conv] ?? ""), true); renderSidebar(); }
  },
  toast: (t, ms) => toast(t, ms),
});
setDictation(dictation);
// (the chat shown's draft at once, as the composer comes up: the page's first render waits for the workspace, and by
//  then the person may have typed)
setDraftOf("");
showDraft();
// (an image pasted or dropped into the composer: saved in its chat's folder, its path added to that chat's draft)
const addLine = (chat: string, line: string) => {
  const conv = hostAgents?.nowId(chat) ?? chat;
  // (what is there kept as it is, every space of it; the line after a blank line)
  const join = (v: string) => (v ? v + (v.endsWith("\n\n") ? "" : v.endsWith("\n") ? "\n" : "\n\n") : "") + line;
  if (draftOf === conv) { editor.add(join(editor.value), true); putDraft(conv, editor.value, true); }
  else { putDraft(conv, join(draftsPending.get(conv) ?? readDrafts()[conv] ?? ""), true); renderSidebar(); } // (an empty chat with a draft is listed)
};
let mdBox: ReturnType<typeof mountMd> | null = null;
mountToEnd();
const attachments = mountAttach({
  composer: $(".composer"),
  area: $("main"),
  conversation: () => draftOf || current().id,
  // (a file brought in, as an upload: not one made here)
  create: (path, bytes) => (workspace ? workspace.create(path, { content: bytes }) : Promise.reject(new Error("this browser's workspace isn't open"))),
  append: addLine,
  agent: () => (live() && pairing?.grant ? { name: agentName(), reads: (p) => inGrant(p, pairing!.grant!.folders) } : null),
  toast: (t) => toast(t, 6000),
  inText: "#editor .me",
  pictures: () => !!editor.addFiles,
  onWay: filesAdding,
  ...(mdWanted() ? { saved: pictures.put, ready: () => mdBox?.open() ?? Promise.resolve() } : {}),
  anyFile: (conv) => hasOpenModel(conv),
  elsewhere: (conv) => hostAgents?.attach(conv) ?? null,
  attaching: (conv, on) => hostAgents?.attaching(conv, on),
});
// (the new Markdown editor in the box, once the person starts to write: page/md-composer.ts; and the grip that sizes it)
if (mdWanted()) mountComposerSize($(".composer"), $("#editor"));
if (mdWanted()) mdBox = mountMd(editor, $("#editor"), {
  chat: () => draftOf || current().id,
  nowId: (chat) => hostAgents?.nowId(chat) ?? chat,
  line: attachments.line,
  append: addLine,
  few(n) { if (n > ATTACH_MAX) toast(ATTACH_COPY.tooMany, 6000); return n <= ATTACH_MAX; },
  asFile: () => { const c = draftOf || current().id; return hasOpenModel(c) || !!hostAgents?.attach(c); },
  attaching: (chat, on) => hostAgents?.attaching(chat, on),
  picture(src, ready) {
    const own = pictures.inText(src);
    if (own !== undefined) return own;
    const chat = draftOf || current().id, it = pictures.get(chat, src);
    if (!it && !pictures.full()) void pictures.load(chat, src).then((ok) => { if (ok) ready(); });
    return it?.url ?? null;
  },
  // (with the macros the chat's own messages have, and the draft's)
  typeset: typesetBox,
  address: (code) => composerHighlight(`\`${code}\``).includes("addr-hl"),
});
// (the composer's +: pick images, attached as a paste or drop would; any file for an open model's chat. The next UI: its
//  menu, page/plus-menu.ts, for that and for what the chat's agent may use)
{
  const pick = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", multiple: true, hidden: true });
  document.body.append(pick);
  pick.onchange = () => { const fs = [...(pick.files ?? [])]; pick.value = ""; if (!fs.length) return; if (editor.addFiles) editor.addFiles(fs); else void attachments.add(fs); };
  const attach = () => { pick.accept = hasOpenModel(draftOf || current().id) || hostAgents?.remote(current()) ? "" : "image/*"; pick.click(); };
  if (uiNext()) {
    hooks.chats = () => state.threads.map((t) => t.id);
    mountPlus($<HTMLButtonElement>("#attach-add"), { chat: () => current().id, attach, here: (id) => !hostAgents?.has(id) && (hasOpenModel(id) || !!linuxOf(id) || !live()), hostUse: (id) => hostAgents?.use(id) ?? null });
  } else $("#attach-add").onclick = attach;
}
for (const f of hooks.composerExtras) f($(".composer"));
if (uiNext()) mountQuote((md) => {
  // (an empty box is gone into first: then the quote is drawn as one, and the caret is in the line after it)
  if (!editor.value.trim()) editor.focus();
  addLine(draftOf || current().id, `${md}\n\n`);
  const end = editor.value.length;
  if (editor.focusAt) editor.focusAt(end); else editor.focus();
});
if (uiNext()) keepEnd();
// (the page's slots for an addition's controls (page/hooks.ts start): the header's, in the place the next UI's header
//  leaves free (no Use your own Claude or Connect Claude there): its actions on the right, before ☰ Artifacts (n) and
//  the chat's ✕, as the prototype has 🔍 and Turns | Chat)
if (hooks.start.length) {
  const headerTools = Object.assign(document.createElement("span"), { className: "top-tools" });
  headerTools.style.cssText = "display: inline-flex; align-items: center; gap: 8px";
  // (the classic page's header has no room to spare for it, nor anything in it)
  if (uiNext()) $("#arts-top").before(headerTools);
  for (const f of hooks.start) f({ headerTools });
}
// (the next UI: a copy button over code blocks; page/chat-polish.ts)
mountChatPolish();
// (the next UI: the chat the address names is the one shown from the start, its draft in the box, before anything the
//  page waits for: what's typed meanwhile is that chat's)
if (uiNext()) {
  const want = new URLSearchParams(location.search).get("chat");
  if (want && want !== state.current && session.chat(want)) { state.current = want; save(); showDraft(); }
}
const startedOn = state.current;
// (Delegate, for an agent on this computer that offers it: delegate.ts's tasks, drawn by delegate-ui.ts)
const delegateTasks = new DelegateTasks({ changed: () => { delegateUi?.render(); taskListed(); } });
setDelegateTasks(delegateTasks);
const delegateUi = mountDelegate({
  tasks: delegateTasks,
  agent: agentName,
  mayRun: () => pairing?.grant?.run === true,
  // (a workspace file only: a file of another place (a.location) isn't this browser's workspace's to hand over)
  openPath: () => { const a = current().artifacts.find((x) => x.id === shownFile()); return a && !a.location ? (a.path ?? null) : null; },
  draft: () => editor.value,
  onDraft: (f) => { hooks.draftChange.push(f); },
  clearDraft: () => { editor.value = ""; putDraft(draftOf || current().id, "", true); },
  // (a workspace document as the task's copy starts from it: a notebook's .ipynb text, a text file's text; its path as
  //  the protocol has it, relative)
  async readDoc(path) {
    if (!workspace) throw new Error("this browser's workspace isn't open");
    const r = await workspace.read("/" + path);
    if (/\.ipynb$/i.test(path)) return { path, kind: "notebook", content: toIpynb(r.content) };
    if (typeof r.content === "string") return { path, kind: "file", content: r.content };
    if (r.content instanceof Uint8Array) return { path, kind: "file", content: new TextDecoder("utf-8", { fatal: true }).decode(r.content) };
    throw new Error(`${path} isn't a notebook or a text file`);
  },
  // (a task's turns are the paired agent's, on this computer: never shown as the scripted demo's)
  turnNode: (thread, turn) => viewTurnNode(thread, { ...turn, agent: turn.agent ?? agentName() }, { answer: () => {}, openArtifact: () => {}, md }),
  shown: (on, stays) => {
    document.body.classList.toggle("task-shown", on);
    if (on) placeMoves(); else { renderAll(); if (stays) syncPlaceUrl(true); } // (a step of its own at once)
    // (the next UI: a task's view is in the chat's place: Home is left for it, or, if the person stays there, it closes)
    if (on) { if (fileMode) void leaveFiles().then((ok) => { if (ok) renderAll(); else delegateUi.close(); }); else syncPlaceUrl(); }
  },
  site: new URL("../", import.meta.url),
  // (a proposal's .tex rendered under its diff, where this page has the LaTeX editor, as an artifact's .tex is)
  latex: __SB_LATEX__ ? () => import(/* @vite-ignore */ LATEX_URL) : null,
  // (a proposal's .md rendered under its diff with this page's own Markdown renderer, the chat's: safe HTML, remote
  //  pictures click-to-load)
  markdown: md,
  toast,
  // (Merge: this browser's workspace, and the agent's record of it)
  merge: workspaceIO(() => workspace, (task, params) => delegateTasks.merged(task, params), /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? async (op, path) => { if (typeof (window as any).__mergeSeam === "function") await (window as any).__mergeSeam(op, path); } : undefined),
  session: sessionStorage,
});
setDelegateUi(delegateUi);
// (the Files | Agents switch at the right of the chat list's header, Agents pressed: Files opens the notebook page with
//  its files, as the file panel's switch opens this page; William, Nov 12)
// (the next UI: no switch; the brand is Sagebrush, Home: page/home.ts)
if (!uiNext()) { const sw = modeSwitch("agents"), brand = document.querySelector<HTMLElement>("nav.side .brand"); sw.style.marginLeft = "auto"; if (brand) { brand.style.whiteSpace = "nowrap"; brand.append(sw); } const f = sw.querySelector<HTMLButtonElement>('[data-mode="files"]'); if (f) f.onclick = () => void toFiles(); }
// (Files…, at the foot of the chat list; and the switch's own Files, through the same way out)
// (the sidebar's sections: each folds to its heading, kept in this browser; the Files section mounts the workspace's
//  file browser once the workspace is open)
for (const sec of document.querySelectorAll<HTMLElement>("nav.side .side-sec")) {
  const key = `sb-side-${sec.id}`, h = sec.querySelector<HTMLButtonElement>(".sec-h")!;
  let touched = false;
  const show = (open: boolean) => { sec.classList.toggle("open", open); h.setAttribute("aria-expanded", String(open)); };
  const set = (open: boolean) => { show(open); try { localStorage.setItem(key, open ? "1" : "0"); } catch {} };
  try { if (localStorage.getItem(key) === "0") set(false); } catch {}
  // (the next UI on a phone: the files are folded till the person opens them, and stay as they leave them. first-paint.js too)
  if (uiNext() && sec.id === "side-files") {
    const small = matchMedia("(max-width: 900px)"), begin = () => { let v: string | null = null; try { v = localStorage.getItem(key); } catch {} if (v === null && !touched) show(!small.matches); };
    begin(); small.addEventListener("change", begin);
  }
  h.onclick = () => { touched = true; set(!sec.classList.contains("open")); };
}
mountSideSplit();
$("#files-big").prepend(filesIcon());
$("#files-big").onclick = () => void toFiles();
// (the next UI, with paired hosts: asked first where it runs, this browser or a host: page/host-agents.ts)
$("#new").onclick = () => { if (!newChatMenu($("#new"), () => void newHere())) void newHere(); };
const newHere = (project?: string) => newInBrowser().then((made) => { if (made && project) startsIn(project); return made; });
setNewHere(newHere);
// (the + in a phone's header, on Home and over a file: where the person last worked (something said, or typed), at once; asked where there are several
//  computers, or it isn't known yet whose they are. An old chat whose messages have no time isn't the latest)
document.addEventListener("click", (e) => {
  const b = (e.target as Element | null)?.closest?.<HTMLElement>(".new-top");
  if (!b) return;
  const all = hostAgents?.hosts() ?? [];
  if (all.length !== 1 && newChatMenu(b, () => newHere())) return;
  const its = all[0]?.chats ?? [], last = (l: number[]) => Math.max(0, ...l.filter(Number.isFinite)), used = state.threads.filter((t) => t.entries.length || typedAt(t.id));
  const there = !!all.length && (its.some((c) => c.id === state.current) && !fileMode || (!current().entries.length || fileMode) && (!used.length || last(its.map((c) => c.typed ?? c.updated)) >= last(used.flatMap((t) => [lastIn(t), typedAt(t.id)]))));
  // (under the finger, before anything is waited for: a phone brings its keyboard up only then)
  if (!fileMode) editor.focus();
  if (there) hostAgents!.create(all[0].id); else newHere();
});
async function newInBrowser(): Promise<boolean> {
  if (!(await leaveFiles())) return noneTaken(), false;
  if (delegateUi.showing() !== null) delegateUi.close();
  if (!(await mayLeaveThread())) return noneTaken(), false;
  // (the next UI: the first visit's own chat, still unused, is the new one asked for: never a second empty one beside it)
  if (!uiNext() || !shownUnused()) session.newThread();
  takenAsNew(state.current);
  setOpenArtifact(null);
  renderAll();
  editor.focus();
  document.body.classList.remove("nav-open");
  return true;
}
mountSideToggle();
if (uiNext()) {
  // (left for a sign-in or a sign-out, and stayed on after all: the same place again, with its file. Home is left for the
  //  chat on the way, so it is gone back to)
  let home: string | null | undefined;
  mountSideAccount(async () => {
    home = fileMode ? openArtifact : undefined;
    leaveLinux();
    const go = await mayLeaveThread();
    if (!go) stayedLinux();
    return go;
  }, () => void (stayedLinux(), home === undefined ? renderAll() : goHome(true, home)));
}
// (the next UI: a newer build of this page said on the side panel's toggles, with Reload by the brand: page-version.ts)
if (uiNext()) watchPageBuild({ reload: reloadKept });
// (light or dark, as chosen; and Settings, where it is: page/settings.ts)
if (uiNext()) { followTheme(); mountSettings(); }
// (the next UI's Home, its New buttons, the chat's ✕ and "☰ Artifacts (n)", and the address following the place)
mountHome();
mountBoardPlace();
mountBookmarksPlace();
// (C2, William Dec 14: no example prompts with real agents (they were for the scripted stand-in): only the question)
if (LINUX_PROTO) onlyAsk();
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-try]")) {
  b.onclick = () => {
    editor.value = b.dataset.try!;
    submit("sent");
  };
}
addEventListener("keydown", (e) => {
  // (Escape inside an editor in the pane is the editor's: a notebook leaves edit mode, closes its completer)
  // (and in a dialog or a notebook popup, which live on the document body: the shortcuts dialog, a completer, BAC-5)
  if (e.key === "Escape" && (e.defaultPrevented || (e.target instanceof Element && e.target.closest("#artifacts .file-body, #artifacts .nb-root, dialog, .sbnb-pop")))) return;
  if (e.key === "Escape" && fullscreen) {
    setFullscreen(false);
    renderArtifacts();
  } else if (e.key === "Escape" && !e.repeat && isRunning(current()) && (uiNext() ? escapeStops(e) : !editor.field)) {
    // (the next UI: only from the composer, with nothing open to close first; page/chat-polish.ts. A press of its own: the
    //  repeats of one held down, whose first press closed something, stop nothing)
    interrupt(current());
  }
});

// (a turn that was running when the page closed can't go on: it ends interrupted; the next UI: not one another tab of
//  this browser is running now, which is left to it)
{ const elsewhere = chatStore?.liveElsewhere(); session.endInterrupted(elsewhere ? (id) => elsewhere.has(id) : undefined); }
// (one of a tab that is gone, by its lock: at once, and again a little later, should the browser still be letting go of it)
if (chatStore) for (const ms of [0, 1000, 5000]) setTimeout(() => void chatStore!.liveGone().then((some) => { if (some) session.lookNow(); }), ms);
// (the next UI: leaving while changes can't be kept (a write failed and storage is full): the browser asks first)
if (chatStore) addEventListener("beforeunload", (e) => { if (chatStore!.leaveAtRisk()) { e.preventDefault(); e.returnValue = ""; } });
// (A14: a reload record of this page waiting for its restore says this page was connected: no demo, even before the
// workspace is open and the restore decided; only its page is read here (another page's record, left in the tab for that
// page, A5, says nothing about this one))
try {
  const raw = sessionStorage.getItem(RELOAD_KEY);
  let page: unknown = null;
  try { page = raw === null ? null : JSON.parse(raw)?.page ?? null; } catch {}
  if (raw !== null && (typeof page !== "string" || page === location.origin + location.pathname)) setConnectedHere(true);
} catch {
  // (no sessionStorage: no record)
}
renderHeader();
// (the chat list and the chat, drawn before anything below that waits, over what first-paint.js drew: page/first-paint.ts)
let offered: Promise<unknown> | null = null; // (the in-browser agents, asked for)
mountReadPlaces();
// (what a press on each of these does, before the first drawing shows them: the browser's files, waited for below, can take long)
$("#howto").onclick = () => ($("#help").hidden = !$("#help").hidden);
// Outside production, ask for a link back to this site (#1604).
{ const pre = document.querySelector<HTMLElement>("#help pre"); if (pre) pre.textContent = ownClaudeCommand(pre.textContent?.trim() ?? "", location.origin); }

$("#all-arts-chat").onclick = () => artifactBrowser();
$("#copychat").onclick = () => { const c = current(); void copyText(async () => { const t = await allOf(c); return threadMarkdown(t, { agent: agentName(), link: await fileLinks(t) }); }, "Copied the chat", partHere(c)); };
const whoReady = mountWhoPopover();
firstDraw();
// The workspace, and the pairing with an agent on this computer (a ?pair=CODE&port=N link opens it at once).
// (a workspace that can't be opened is said, in words, with its error and a [Retry]: never a silent demo, which hid
// exactly this; the chats here still work as a preview)
// (an agent's write of a notebook here keeps the version before it and its result in the notebook's TimeTravel, with
// who made it (S6): this page shows no notebook, so the history is one opened for the write, from TimeTravel's own
// bundle beside this page's)
let historyDb: Promise<IDBDatabase | null> | null = null, boardDb: typeof historyDb = null;
installAgentHistory({
  load: () => import(/* @vite-ignore */ new URL("../sagebrush-history.js", import.meta.url).href),
  db: () => (historyDb ??= openHistoryDb({ onVersionChange: () => { historyDb = null; } }).catch(() => null)),
  IdbPatchStore: IdbPatchStore as any,
  IdbStore,
  // (a whiteboard's as well)
  boards: { db: () => (boardDb ??= openBoardHistoryDb({ onVersionChange: () => { boardDb = null; } }).catch(() => null)), open: async (mod, store) => (await whiteboardsHere()).boardHistory(mod, store) },
});
let retrying = false;
/** What it does with the files it has open is said by its account hooks (page/my-files.ts). */
const HOOKED = { close() {} };
let stopReviewButton: (() => void) | null = null; // (the "Review changes" button shown while a branch exists)
async function openWorkspace(again = false): Promise<boolean> {
  let why = "", locked = false;
  try {
    followFiles(); // (also where the page shows no account: signed out in another tab, it lets the files go too)
    const w = await Workspace.open();
    // (what this page has may be another account's, in here since it was loaded)
    if (again && othersHere()) { w.letGo(OTHERS_WHY); throw Object.assign(new Error(OTHERS_WHY), { code: "locked" }); }
    setWorkspace(w);
    followFiles(HOOKED);
    // (this browser's files lost, or missing changes: said, with the person's choices; until then nothing here changes, and
    //  My files doesn't sync)
    const loss = () => { if (["confirmed", "suspected", "resetting", "purging"].includes(w.durability.state)) showLossNotice(w); };
    loss();
    w.onDurability(loss);
    mountSideFiles();
    openLaunched(w, (e) => openFromSide(e, "here"));
    // (the next UI, signed in: My files, this workspace its local copy, where the site has it)
    workspaceOpened();
    // (what this browser kept before its files were listed, or while they couldn't be opened: listed with them)
    (globalThis.requestIdleCallback ?? ((f: () => void, _?: object) => setTimeout(f, 0)))(() => void loadOlder().then((m) => {
      void m.apartLine($("#side-files-body"), toast);
      return m.bringOlder(w, { open: (e) => void openFromSide(e, "here"), toast, toastKept });
    }).catch((e) => console.warn("older files:", e)), { timeout: 2_000 });
    // (the account's sync, where it's on in this browser: what is changed here goes up with no other page open)
    if (workspace) void startPageSync(workspace, notebooksLate);
    // (the next UI: ?cloud= loads the Cloud chunk as the notebook page does (?cloud=mock: the mock Cloud's volumes as
    //  Files locations), so the Files tree beside the chat shows them)
    if (uiNext() && workspace) bootCloudFromAddress(workspace);
    // (the in-browser agents: ready at once, nothing started until a chat's turn needs its agent (B2))
    if (LINUX_PROTO) offered = offerLinuxClaude().then(() => { for (const t of state.threads) session.strays(t); renderComposer(); renderHeader(); });
  } catch (e) {
    setWorkspace(null);
    why = String((e as Error)?.message ?? e).slice(0, 300);
    // (the files here are an account's My files, and it isn't signed in (signed-in.ts))
    locked = (e as { code?: string })?.code === "locked";
  }
  filesKnown();
  $("#connect").hidden = !workspace;
  $("#review").hidden = true;
  if (workspace) { stopReviewButton?.(); stopReviewButton = showWhenBranches(workspace, $("#review")); }
  // (an account's files, and it isn't signed in here: said where the files would be; nothing went wrong)
  // (the next UI. The classic one has no Files beside the chat: it says so here; so does each once another account has been in
  //  since this page was loaded, and its own is in again)
  const inFiles = locked && uiNext() && filesLocked();
  $("#ws-error").hidden = !!workspace || inFiles;
  showLocked(inFiles, () => $("#ws-retry").click());
  // (the sentence once, then the error's own words in the muted details; a failed [Retry] says so anew, and the same
  // text is cleared first, so role=alert announces it again)
  const msg = workspace || inFiles ? "" : locked ? `${why.charAt(0).toUpperCase()}${why.slice(1)}.` : `${again ? "Still couldn't open the storage. " : ""}This browser's storage couldn't be opened, so Claude can't connect on this page. If Sagebrush is open in another tab, close it, then try again.`;
  const t = $("#ws-error-text");
  if (again && msg && t.textContent === msg) {
    t.textContent = "";
    await new Promise((r) => setTimeout(r, 100));
  }
  setText(t, msg);
  setText($("#ws-error-why"), workspace || locked ? "" : `(${why.replace(/^this browser's storage can't be opened: /, "")})`);
  return !!workspace;
}
await openWorkspace();

for (const t of ["focusin", "pointerdown", "keydown", "input"]) $("#artifacts").addEventListener(t, () => { setPersonIn(openArtifact); }, true);
if (workspace && !over) mountPairing(workspace);
// (a Files tab this page opened asks whether its agent is still connected here, to come back to this tab: #1620)
answerAgentsLive(() => pairing?.state === "granted", {
  // ("Use Claude here" in another tab: this page's connection, if local and remembered, may be asked to let go; that
  //  is all a message on the channel can do, #1550)
  remembered: () => !!agentUi?.releasable(),
  release: () => void agentUi?.release(),
  // (the Files tab's Agents section: the chat chosen there, or a new chat, opened here as that tab closes)
  openChat: (id) => {
    if (id === null) { newFromFiles(); return; }
    // (the next UI: Home shown is left for it first)
    if (fileMode) { void leaveFiles().then((ok) => { if (!ok) return; if (id !== state.current && state.threads.some((t) => t.id === id)) { state.current = id; setOpenArtifact(lastOpen(current())); save(); } renderAll(); }); return; }
    if (id !== state.current && state.threads.some((t) => t.id === id)) { state.current = id; setOpenArtifact(lastOpen(current())); save(); renderAll(); }
  },
});
const known = agentKnown(), tried = agentTried();
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void checkOtherTab(); });
// (the person's review of an agent's branches: in a dialog, its chunk fetched at the first click)
$("#review").onclick = () => { if (workspace) void openReviewDialog(workspace.reviewHost(), new URL("../", import.meta.url)); };
// (the storage message's [Retry]: the open again, then the pairing, as a load would; never `disabled` while it runs)
$("#ws-retry").onclick = async () => {
  if (retrying) return;
  retrying = true;
  const b = $("#ws-retry");
  b.setAttribute("aria-busy", "true");
  b.setAttribute("aria-disabled", "true");
  setText(b, "Retrying…");
  let there = false;
  try {
    if ((await openWorkspace(true)) && workspace && !over) {
      there = true;
      mountPairing(workspace);
    }
  } finally {
    retrying = false;
    b.removeAttribute("aria-busy");
    b.removeAttribute("aria-disabled");
    setText(b, "Retry");
    renderHeader();
    // (the focused [Retry] was inside the message that just hid: focus goes to the next step that is on the screen, once the
    // header is as it stays: Connect Claude, the choice of an agent, New chat, or Home's own (a phone's list is closed, the
    // section may be folded), unless a dialog (the pairing link's) has taken it)
    if (there && (document.activeElement === b || document.activeElement === document.body)) ["#connect", "#who", "#new", '[data-home="chat"]'].map((q) => document.querySelector<HTMLElement>(q)).find((e) => e?.checkVisibility({ visibilityProperty: true }))?.focus();
  }
};
whoReady();
renderHeader();
// (from the Files page's Agents section: ?chat=<id> shows that chat, ?new a new one; the address then made plain)
{
  const q = new URLSearchParams(location.search), want = q.get("chat");
  // (the next UI: not once the person has gone to another chat while the page opened)
  if (want && session.chat(want) && want !== state.current && (!uiNext() || state.current === startedOn)) {
    state.current = want;
    setOpenArtifact(lastOpen(current()));
    save();
    renderAll();
  }
  // (a link to a chat that isn't here: said, as another chat is shown; one of a host's: page/host-agents.ts says it.
  //  Said already with a message that wasn't sent for it: that stays)
  if (uiNext() && want && !session.chat(want) && !isHostChat(want) && !awaited(want) && state.current === startedOn && !unsentShown()) toast("The chat this link names isn't in this browser: it was deleted, or it's in another browser.", 10_000);
  if (q.has("new")) newFromFiles(true);
  // (the next UI: the address says the place from now on, page/home.ts)
  // (not in a document that is over: it loads afresh where the address says)
  if (!over && !uiNext() && (want !== null || q.has("new"))) history.replaceState(history.state, "", location.pathname);
}
const opened = openedEarly();
if (!opened) setOpenArtifact(lastOpen(current()));
// (the next UI: Home where the address opens on it, and the address following the place from here on)
startPlace(opened);
mountLayout();
{
  // (drawn already, and read since: left where it is)
  const at = drawnAt(), log = $("#log"), was = log.scrollTop;
  keepPlace();
  renderAll();
  if (at !== "kept") toPlace(current().id); else log.scrollTop = was;
}
// (the message box, unless the person is somewhere already: a terminal opened as the page started, whose next keys would
//  come in the message box, and Enter send them; or a button or a link they have gone to with the keyboard meanwhile)
// (not from words being selected already: the selection would be gone)
// (not in an empty one on a phone: it is one row until it is tapped, page/phone.ts)
if (!(phone() && !editor.value.trim()) && (!document.activeElement || document.activeElement === document.body) && getSelection()?.isCollapsed !== false) editor.focus();
// (on a slow line this browser's agents come late: half a minute at most, for what's sent meanwhile waits too)
void firstDone(uiNext() ? Promise.allSettled([Promise.race([offered, new Promise((r) => setTimeout(r, 30_000))]), known]) : offered, () => { renderHeader(); renderComposer(); }, tried);
// (whether this account may use Claude and Codex in the browser, asked anew at each load: drawn already as the last answer
//  was, so this changes the page only when the answer has changed)
if (uiNext()) startLinuxMay();
// (its own address: the site's first page, or /agents/ in a build that has the notebook page there: web/build.ts SITE_MOVED)
keepOffline(location.pathname === "/" ? "/" : "/agents/");
