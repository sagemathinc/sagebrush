// The Agents page's hooks (web/agents/page.ts): where an addition to the page registers, in a module of its own, rather
// than editing the page's modules. Each list is run in its order where its kind of addition goes; with none
// registered, the page is as it was.
import type { Artifact, Thread, Turn, UserEntry } from "../../workspace/agent-chat/events";
import type { HostRecord } from "../../workspace/hostlink/hosts";
import type { SessionHost } from "../../workspace/agent-chat/session";
import type { Host } from "./pane";

/** An item of a chat's ⋯ menu in the chat list, before Delete: shown where `shows` says (always without it). `host`: one
 *  for the chats on the person's hosts, and only those; else for this browser's. */
export type SideMenuItem = { label: string; host?: boolean; shows?: (t: Thread) => boolean; run: (t: Thread) => void };
/** A pane host for the artifacts it claims, asked before the page's own (notebook, board, 3D, LaTeX, file, text): it
 *  fills `h.el`, and sets on `h` what it can do (copy, flush, release, dispose, download), as mountHost's own do. */
export type PaneHost = { claims: (a: Artifact) => boolean; mount: (threadId: string, a: Artifact, h: Host) => void };

/** A line of "What it may use" (the message box's +, page/plus-menu.ts) that is on or off for a chat: kept, and acted on,
 *  by whoever adds it. */
export type MayUseRow = { label: string; shows?: (chat: string) => boolean; on: (chat: string) => boolean; set: (chat: string, on: boolean) => void };

/** The page's places for an addition's controls, given once as the page starts. `headerTools`: in the chat's header,
 *  among its actions, before ☰ Artifacts (n) and the chat's ✕ (find in this chat, the Turns | Chat toggle); a header
 *  redrawn keeps it, moved where its tools go. */
export type PageSlots = { headerTools: HTMLElement };

/** (`more`: under its Details, not among its buttons) */
export type HostButton = { label: string; more?: true; run: (host: string) => void; waits?: (host: string) => number };
/** What such a button says. */
export const saysWaits = (b: HostButton, host: string) => { const n = b.waits?.(host); return n ? `${b.label} ${n} ${n === 1 ? "waits" : "wait"} for you` : b.label; };
export const hooks = {
  /** The line at the end of the menu under the message box: how much is left of the sign-in a chat uses, or what its open
   *  model cost, on that chat's computer (page/usage.ts). `signIn`: not there where it isn't known which one it uses. */
  usageLine: undefined as ((q: { record: HostRecord; agent: "claude" | "codex" | "open"; signIn?: string; model?: { name: string; id: string } }) => { t: string; live: (say: (t: string) => void) => void; run: () => void }) | undefined,
  /** Optional context supplied at send time, only for a paired chat. */
  preface: undefined as SessionHost["preface"],
  prefaceEnd: undefined as SessionHost["prefaceEnd"],
  /** Once, as the page starts, after the composer is mounted: its slots for controls. */
  start: [] as ((slots: PageSlots) => void)[],
  /** What the chat's log shows of the chat shown, asked as it's drawn: the first answer that isn't null wins (the Turns
   *  view: one turn's entries, or none while its list shows); none, every entry. */
  threadEntries: [] as ((thread: Thread) => (UserEntry | Turn)[] | null)[],
  /** A thread drawn in place of the chat shown, of the same id: the part of a host's chat the person looks at far back
   *  (host-past.ts). The first answer that isn't null. */
  threadInstead: [] as ((thread: Thread) => Thread | null)[],
  /** The person goes to the chat's start: whether that was seen to (a chat of which only a part is here). */
  toStart: [] as (() => boolean)[],
  /** As the person sends one from the composer, before anything of it is in the chat: its text. null: it wasn't taken. */
  sending: [] as ((text: string | null) => void)[],
  /** After the person sent a message or a note from the composer, before the chat is drawn, with its chat. True: the chat
   *  isn't scrolled to its end (the Turns view, at an older turn). */
  sent: [] as ((thread: Thread) => boolean | void)[],
  /** After the composer's draft changes. */
  draftChange: [] as (() => void)[],
  /** Each entry's node of the chat shown as it's made (a person's message or a turn), before it's typeset, with its chat. */
  entryNode: [] as ((node: HTMLElement, thread: Thread, entry: UserEntry | Turn) => void)[],
  /** After the chat shown is drawn (renderThread), with that chat. */
  threadRender: [] as ((thread: Thread) => void)[],
  /** more of the chat is about to be drawn above: what's in view is put right first where something there grew */
  drawsAbove: [] as (() => void)[],
  /** more of the chat was drawn above, what's in view kept in its place */
  drewAbove: [] as (() => void)[],
  /** After the header is drawn (renderHeader), with the chat shown. */
  headerRender: [] as ((thread: Thread) => void)[],
  /** Once, as the page starts, after the composer and its attachments are mounted: the composer's element. */
  composerExtras: [] as ((composer: HTMLElement) => void)[],
  /** Buttons of a computer's own page (host-agents.ts panel), each given the computer's id once it's pressed. `waits`: how
   *  many things there wait for the person, said on the button and beside the computer's name in the chat list. */
  hostPanel: [] as HostButton[],
  /** After the person's Stop reached a chat's computer, with the chat's id. */
  stopped: [] as ((chat: string) => void)[],
  /** Whenever the chat list may have changed (renderSidebar), before it's drawn. */
  sideRender: [] as (() => void)[],
  /** "What it may use": its lines after the places, in this order ("Memory and board", say). */
  mayUse: [] as MayUseRow[],
  /** The ids of this browser's chats (page.ts). */
  chats: (() => []) as () => string[],
  /** A chat's ⋯ menu's items. */
  sideMenuItems: [] as SideMenuItem[],
  /** After the person opened a file beside a chat (its tab, its card in the log, the Files tree), with the artifact's id and whether the tab was added or reopened. */
  fileOpened: [] as ((thread: Thread, id: string, added: boolean) => void)[],
  /** a file or folder the person moved or renamed in the Files tree (a folder: everything in it) */
  fileMoved: [] as ((from: { place: string; path: string }, to: { place: string; path: string }) => void)[],
  /** Opens a terminal of a host's running the program's own sign-in for one of its sign-ins (host-accounts.ts), `done` once
   *  it ends; null where the page has no such terminal. */
  hostSignIn: null as ((host: HostRecord, which: { agent: "claude" | "codex"; id: string }, done: () => void) => void) | null,
  /** A file dragged onto an agent (page/drop-file.ts): files are carried from now on (null: that drag is over), what
   *  letting go does said beside the pointer, and the same without a drag, the agent picked from a list. */
  fileDrag: null as { carry: (files: { place: string; path: string }[] | null) => void; says: (e: DragEvent, text: string) => void; choose: (file: { place: string; path: string }) => void } | null,
  /** The pane's hosts for kinds of artifact. */
  paneHosts: [] as PaneHost[],
  /** A notebook's cell started or stopped running, in the pane or behind it. */
  notebooks: [] as (() => void)[],
  /** Each time the pane is drawn (renderArtifacts), with the artifact it shows (null: none). */
  paneShown: [] as ((a: Artifact | null, liveOnly: boolean) => void)[],
};
/** The person opened a file beside a chat. */
export const fileOpened = (thread: Thread, id: string, added = false) => {
  // Cards and All artifacts call here before the pane reopens the tab.
  const reopened = Array.isArray(thread.closed) && thread.closed.includes(id);
  for (const f of hooks.fileOpened) f(thread, id, added || reopened);
};
