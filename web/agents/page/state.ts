// The Agents page's shared state (web/agents/page.ts): what more than one of its modules sets, each with its setter,
// and the handles the page makes as it starts. State only one module sets is that module's, exported read only.
import type { mountDictation } from "../dictation";
import type { AgentPairing } from "../../workspace/agent-pair";
import type { Workspace } from "../../workspace/api";
import type { AgentCells } from "../notebook-artifact";
import type { mountComposer } from "../../workspace/agent-chat/composer";
import type { DelegateTasks } from "../delegate";
import type { mountDelegate } from "../delegate-ui";
import type { Host } from "./pane";
import { linuxGiven, linuxMayNow } from "../../workspace/linux-may";
import { signingOut } from "../../workspace/hostlink/sign-out";
import { uiNext } from "./ui-flag";

// (Claude and Codex in the browser (page/linux.ts, linux-frame.ts), known before anything renders: where this page has
//  a Linux origin to frame (workspace/linux-origin.ts) and the site lets this account use them (workspace/linux-may.ts:
//  its last answer here; page.ts sets it as the site answers). The classic page has them only on a loopback page given a
//  Linux origin)
export let LINUX_PROTO = uiNext() ? linuxMayNow() : linuxGiven();
export function setLinuxProto(v: boolean) { LINUX_PROTO = v; }
/** Set from a click on Sign out (or a word of one from another tab) till the site has said yes again (page/linux-may.ts). */
export let linuxHeld = false;
export function setLinuxHeld(v: boolean) { linuxHeld = v; }
/** Linux is open in another tab of this browser (page/linux-tab.ts): one tab at a time has it. */
export let linuxElsewhere = false;
export function setLinuxElsewhere(v: boolean) { linuxElsewhere = v; }
/** Whether anything may begin in Linux here, or go to an agent there, now: an account is known since the last sign-out
 *  that was chosen in this browser, and it may; and no other tab has Linux. Everything that starts or sends asks this one: the session, for a message
 *  sent, queued or tried again (session.ts mayDemo), and the frame's port, as each goes out (agent-frame-host.ts may). */
export const linuxOpen = (): boolean => !linuxElsewhere && linuxHere();
const linuxHere = () => linuxGiven() || (LINUX_PROTO && !linuxHeld && !signingOut());
/** …and it may not only for that: another tab has Linux, and "Use it here" brings it. */
export const linuxMoves = (): boolean => linuxElsewhere && linuxHere();
/** The chats the scripted demo is at work in though Claude and Codex have come meanwhile (page/linux-may.ts): what was
 *  written there was for it, and it answers till nothing waits, or the person chooses an agent there. */
export const demoStill = new Set<string>();
/** Whether chat `id` is one for them. */
export const linuxFor = (id: string): boolean => LINUX_PROTO && !demoStill.has(id);
// (the in-browser agents: each chat's own agent, chosen per chat; nothing starts until a turn needs it)
type LinuxAgents = {
  regrant(): void;
  agentOf(chat: string): { name: string; short: string } | null;
  turn(prompt: string, emit: (d: import("../../workspace/agent-chat/events").Draft) => void, chat: string, zone?: string | null): import("../../workspace/agent-chat/session").LocalTurn;
  choose(chat: string, opts?: { history?: boolean; carry?: (on: boolean) => void }): Promise<string | null>;
  showChat(chat: string | null): void;
  chooserFor(chat: string): void;
  tell(chat: string, text: string): boolean;
  clear?(chat: string): void;
  setPreamble?(chat: string, log: string): void;
  close?(why?: string): void;
  release?(): void;
  running?(): string[];
  leave?(): Promise<boolean>;
  openTerminal(): void;
  giveUp(chat: string): void;
};
export let linuxClaude: LinuxAgents | null = null;
// (an agent that runs in this page for some chats (the next UI's open models, page/open-models.ts): a chat it has goes
//  to it whatever else is connected; registered by its module as the page starts, none in the classic UI)
export type PageAgent = {
  has(chat: string): boolean;
  /** the chat's agent's name for its turns ("Qwen3.5-9B · OpenRouter in browser") */
  name(chat: string): string | null;
  /** its short name, for the header, the composer's placeholder and Stop ("Qwen3.5-9B · OpenRouter") */
  label(chat: string): string | null;
  turn(prompt: string, emit: (d: import("../../workspace/agent-chat/events").Draft) => void, chat: string, opened?: OpenFile[], by?: () => string | null, zone?: string | null): import("../../workspace/agent-chat/session").LocalTurn;
  /** the files open beside a chat now, by address: taken as the person sends a message, given to its turn */
  opened(chat: string): OpenFile[];
  /** who sends a message in a chat now (om/kept-for.ts sender), given to its turn */
  sender(): () => string | null;
};
type OpenFile = { address: string; shown?: boolean };
export let pageAgent: PageAgent | null = null;
// (the chats on the person's paired hosts (the next UI, page/host-agents.ts): kept and run there, shown as this browser's
//  own are; registered by its module as the page starts, null in the classic UI)
export type HostAgents = {
  /** a chat on a host, by its id */
  thread(id: string): import("../../workspace/agent-chat/events").Thread | null;
  /** what the person changed of how a chat on a host is shown here (its Turns view) is kept in this browser */
  keep(id: string): void;
  /** whether a chat is on a host (asks nothing of it) */
  has(id: string): boolean;
  /** the names of the hosts that can't be reached and haven't said what chats they have since the page opened */
  away(): string[];
  /** those that haven't said yet what chats they have, by name: asked now, or not reached; null: which hosts there are isn't known */
  unheard(): { asked: string[]; away: string[]; /** too old to let this browser in */ old: string[] } | null;
  /** it's the one the page opened at, and it isn't known yet whose the hosts are: blank till then, nothing sent from it */
  opening(id: string): boolean;
  /** a chat as this browser keeps it (asks nothing of its host) */
  kept(id: string): Promise<import("../../workspace/agent-chat/events").Thread | null>;
  /** whether all its host has of a chat is here; and the rest read: null once it is, else why it isn't */
  whole(id: string): boolean;
  read(id: string): Promise<string | null>;
  /** whether only its end is here; more of it read, all of it, some, or back to a turn's beginning; and what was left out of an event (a
   *  tool's output, a file's text) put there: null once it is, else why not */
  isPart(id: string): boolean;
  more(id: string, how?: { turn: string } | "some"): Promise<string | null>;
  fill(id: string, seq: number): Promise<string | null>;
  /** the messages that define macros before what's here of a chat of which only the end is: asked of its host the first
   *  time, and its math typeset again once they've come */
  defines(id: string): string[];
  /** the event of its host's log that a message began with (workspace/message-link.ts); null: its host doesn't say */
  placeOf(id: string, entry: string, part?: string): Promise<number | null>;
  /** a new chat's id once its host has made it (any other id: itself) */
  nowId(id: string): string;
  /** a message there without an answer: its computer's name, and what the person can do with it */
  doubt(id: string, message: string): import("../../workspace/agent-chat/view").Unsent["doubt"];
  /** …and one its computer keeps till it has updated */
  waiting(id: string, message: import("../../workspace/agent-chat/events").UserEntry): import("../../workspace/agent-chat/view").Unsent["update"];
  remote(t: { id: string }): import("../../workspace/agent-chat/session").RemoteChat | null;
  /** the open model that a message waiting behind its running turn goes to, by name; undefined: it has another agent, or none is chosen */
  goesTo(id: string): string | undefined;
  /** its agent and host in words, for the header, the composer and Stop, and how the host is reached */
  label(id: string): { agent: string; /** what it lacks there ("not installed here"), else "" */ lacks: string; /** it lacks a sign-in, and this one can be signed in from here */ signIn?: { agent: "claude" | "codex"; id: string }; model: string; /** its thinking level, if known */ effort: string; /** the words of these its host is still to say: their room is kept */ rest: string; /** …it didn't in time: they aren't waited for */ late: boolean; host: string; state: "on" | "wait" | ""; words: string } | null;
  /** a file or folder was moved: the files open beside each chat of the hosts follow it (`f`: a chat's, true if one did),
   *  those of chats kept in this browser and not opened yet too (`shut`: nothing of theirs is on the page) */
  follow(path: string, f: (t: import("../../workspace/agent-chat/events").Thread, shut?: true) => boolean, liveOnly?: boolean): Promise<void>;
  /** its host was tried and isn't connected: why nothing more comes of a turn that ran, in words; else null */
  lost(id: string): string | null;
  /** the computer a chat is on, by its id, with its name and its agent's as that computer lists it */
  about(id: string): { host: string; title: string; agent: string } | null;
  /** the agent that changed a host's file (its path from the home folder) just now, as the one chat that did says, once for
   *  each change; null: none did, or more than one */
  wrote(host: string, path: string): import("../../workspace/author").Author | null;
  /** whether what this browser kept of a host's chat is still being read */
  keptUnread(id: string): boolean;
  /** a chat the address named that no host has listed yet: shown once one has */
  awaited(id: string): boolean;
  /** a chat there with nothing in it here, though it isn't known to be empty: what to say in its place. `soon`: it's being
   *  read. null: it's empty, or its messages are here */
  unread(id: string): { words: string; soon?: true } | null;
  /** a chat as this browser has it now (asks nothing of its host) */
  here(id: string): import("../../workspace/agent-chat/events").Thread | null;
  /** every chat on a host, the last changed first */
  ids(): string[];
  /** the chats with a turn running, on the computers connected now */
  running(): { id: string; title: string; agent: string; host: string; turn?: string }[];
  /** a turn whose agent's program couldn't be installed on its host, or isn't signed in there, tried again. `install`,
   *  `to`: what the button said as it was pressed: a yes to installing that agent's program, and whose its messages will be */
  retry(id: string, turn: import("../../workspace/agent-chat/events").Turn, install: boolean, to?: { agent: string; model?: string }): Promise<void>;
  /** the chat's agent now, and an open one's model ("": none is chosen) */
  whose(id: string): { agent: string; model?: string } | undefined;
  /** the agent or model chosen for the chat since that turn, which has its message: its name, and what installing it there
   *  first downloads; null: still the turn's own */
  /** the chat's open model isn't on its host any more */
  modelGone(id: string, turn?: import("../../workspace/agent-chat/events").Turn): boolean;
  /** another key for the open model whose key that turn's error says was refused, there; null: the chat has another model now */
  newKey(id: string, turn: import("../../workspace/agent-chat/events").Turn): (() => void) | null;
  insteadOf(id: string, turn: import("../../workspace/agent-chat/events").Turn): { name: string; size?: number } | null;
  /** the person's Stop for its last turn, if that was cut off (not by them) and its agent would go on with it: null if not */
  dontGoOn(id: string, turn: import("../../workspace/agent-chat/events").Turn): (() => Promise<void>) | null;
  /** what the person can do under a chat's last turn, which didn't end well (view.ts `ended`); null: it isn't that one */
  ended(id: string, turn: import("../../workspace/agent-chat/events").Turn): ReturnType<NonNullable<import("../../workspace/agent-chat/view").TurnHooks["ended"]>>;
  /** whether a message there can be sent again now (its host connected, nothing running in the chat); and it sent */
  mayResend(id: string): boolean;
  resend(id: string, text: string): Promise<void>;
  /** what its agent may do there, to choose from the message box's + (null: its host or its agent has nothing to choose) */
  use(id: string): import("./plus-menu").HostUse | null;
  /** its host's sign-in for its agent, opened in a terminal there; what waited for it runs by itself after */
  signIn(id: string, which: { agent: "claude" | "codex"; id: string }): void;
  /** its agent starts afresh, once the person has said so in a dialog; whether there's anything to clear */
  clear(id: string): Promise<void>;
  clearable(id: string): boolean;
  /** its agent, model and thinking level, chosen in a dialog */
  settings(id: string): void;
  /** the agents that may be named in a chat: all on the hosts connected now but its own, as they're written to from it */
  agentsFor(id: string): import("../at-menu").AtAgent[];
  /** the hosts to search with Search chats (host-search.ts), and that its box closed */
  places(): import("../chat-search-ui").SearchPlace[];
  searched(): void;
  /** (tests) how many characters of their chats are in memory for that */
  keptHere(): number;
  /** whether a chat is on a host, once that host has listed its chats */
  isOn(host: string, id: string): Promise<boolean>;
  /** whether a chat there is still being read */
  reading(id: string): boolean;
  /** told as a host comes or goes */
  readonly placesChanged: Set<() => void>;
  /** a chat looked at far back, with only a part of it loaded (host-past.ts) */
  readonly past: {
    open(chat: string, seq: number, hit?: { entry: string; field: import("../../workspace/agent-chat/search").Field; key: string }): Promise<{ show(): void } | string>;
    thread(): import("../../workspace/agent-chat/events").Thread | null;
    whole(): import("../chat-search-ui").WholeChat | null;
    /** the person goes somewhere in the chat: its first messages, still on their way, aren't gone to */
    elseNow(): void;
    /** which part of a chat is here (null: all of it, or none) */
    part(chat: string): { from: number } | null;
    /** what loads the rest of the chat shown, when not all of its words are here */
    lacking(): import("../chat-search-ui").Lacking | null;
    state(): { chat: string; from: number; to: number; last: number; latest: boolean; shown: boolean } | null;
  };
  /** the chat list's sections: each host's chats (`row` draws one; `all`: also the empty ones, which it doesn't list), and
   *  how many hosts there are; `update`: a version of
   *  its own that can be installed there now */
  hosts(all?: boolean): { id: string; name: string; state: "on" | "wait" | "off"; /** it has said which chats it has, since the page was loaded */ listed: boolean; words: string; /** what to say where it lists no chat, if not that there is none */ none?: string; /** it needs an update before this browser can use it */ old?: boolean; /** connected: what's sent now gets there, also while its answers are slow ("not answering…") */ linked: boolean; update?: string; chats: { id: string; title: string; created: number; tags?: string[]; /** its name for messages */ handle?: string; /** when it was last written in (one not made yet: Infinity) */ updated: number; /** one not made yet: when it was last typed in, or begun */ typed?: number; pinned?: boolean; running: boolean; /** how its last turn ended, if not well */ stopped?: import("../../workspace/hostlink/host-chats").Stopped | null; /** …or it ended without an answer: that, cut off, or the person stopped it */ noAnswer?: boolean; waiting: boolean; questions: { id?: string; text: string; at: number }[] }[] }[];
  /** resolves once it's shown, or stays closed */
  open(id: string): void | Promise<void>;
  /** the chat shown with its agent's questions beside it, at `question` */
  answer(id: string, question?: string): void;
  /** the host's own window, at what was pressed */
  panel(host: string, view?: import("./host-page").HostAt): void;
  /** a chat on a host (one not made yet too), as the dialogs about it say it */
  agentIn(id: string): { title: string; host: string; handle?: string; tags: string[] } | null;
  /** whether its host can do that for it (HostChats.can) */
  can(id: string, what: "rename" | "lead" | "archive"): boolean;
  /** that asked of its host again. null once it's known, or why not */
  fresh(id: string): Promise<string | null>;
  /** …and of every host that's connected, for all its chats */
  freshAll(): Promise<string | null>;
  /** its name for messages, or what it's in, said to its host: only what's given here changes. null once it's so, or why not */
  putIn(id: string, a: { handle?: string; tags?: string[] }): Promise<string | null>;
  /** a new chat there, shown: its id once it is; null if it stays closed */
  create(host: string, project?: string): Promise<string | null>;
  /** the hosts a new chat can be made on, by name */
  ours(): { id: string; name: string }[];
  /** the archived chats of every host that's known, the latest first */
  archived(): { id: string; title: string; host: string; at: number }[];
  /** puts one away, after a question; and takes it back out, and shows it */
  archive(id: string): Promise<void>;
  unarchive(id: string): Promise<void>;
  rename(id: string, title: string): void;
  pin(id: string): void;
  remove(id: string): void;
  /** saves a file attached to a chat there, on its host: its path as the agent reads it */
  attach(id: string): ((name: string, bytes: Uint8Array) => Promise<string>) | null;
  /** a picture attached to a chat there, by the path its agent has: a name for it and its bytes; null for any other path */
  picture(id: string, path: string): { key: string; read(): Promise<Uint8Array> } | null;
  /** the address of a file attached to a chat there, by the path its message has; null: another path, or not known yet */
  attachedAt(id: string, path: string): string | null;
  /** files are being attached to a chat (a new one there isn't let go meanwhile), or no more */
  attaching(id: string, on: boolean): void;
};
export let hostAgents: HostAgents | null = null;
export function setHostAgents(v: HostAgents | null) { hostAgents = v; }
/** The chat's in-browser agent, if it has one. */
export const linuxOf = (chat: string) => (demoStill.has(chat) ? null : linuxClaude?.agentOf(chat) ?? null);
// (the message typed before Claude in browser was running: sent once it is signed in and ready)
export let pendingFirst: string | null = null;
// (the composer's placeholder, once the composer is mounted: renderHeader names the agent in it, for later renders too)
export let placeholderTo: ((text: string) => void) | null = null;

export const STORE = "sagebrush-agents-preview-v1";
/** The chat whose draft the composer holds (null until the composer is up). */
export let draftOf: string | null = null;
export let pairing: AgentPairing | null = null;
export let workspace: Workspace | null = null; // this browser's workspace: where the paired agent's files are
export let openArtifact: string | null = null;
export let fullscreen = false;
export const hosts = new Map<string, Host>();
export let headKey = "";
// The cells the agent wrote in each notebook (path -> cell id -> source), for the written-by label.
export const agentCellsByPath = new Map<string, Promise<AgentCells | null>>();
// (connected on this page, or a reload record found: a chat made since isn't the demo's either)
export let connectedHere = false;
// (the person in another artifact: the one shown is the one they last used in the pane (focused, pointed at, typed in);
//  an artifact of the agent's own left shown, untouched, is no reason to keep the pane there)
export let personIn: string | null = null;

// (a press in the chat list holds the pane's redraw too: renderArtifacts asks for it, the release draws it)
export let artifactsPending: boolean | "received" = false;

// The page's handles, made by page.ts in its order as the page starts (the composer, dictation, Delegate), each given
// here at once, for the modules that use them after.
export let editor: ReturnType<typeof mountComposer>;
export let dictation: ReturnType<typeof mountDictation>;
export let delegateTasks: DelegateTasks;
export let delegateUi: ReturnType<typeof mountDelegate>;

// The setters: another module changes these through them (an imported binding can't be assigned).
export function setLinuxClaude(v: typeof linuxClaude) { linuxClaude = v; }
export function setPageAgent(v: typeof pageAgent) { pageAgent = v; }
export function setPendingFirst(v: typeof pendingFirst) { pendingFirst = v; }
export function setPlaceholderTo(v: typeof placeholderTo) { placeholderTo = v; }
export function setDraftOf(v: typeof draftOf) { draftOf = v; }
export function setPairing(v: typeof pairing) { pairing = v; }
export function setWorkspace(v: typeof workspace) { workspace = v; }
/** What waits for this browser's files as the page starts (a file of theirs open beside the chat); null once they're open, or
 *  can't be. */
export let filesWait: (() => void)[] | null = [];
export function filesKnown() { const l = filesWait; filesWait = null; for (const f of l ?? []) try { f(); } catch (e) { reportError(e); } }
/** A file shown or the panel closed, even if the panel ends up as it was. */
export let paneChanges = 0;
export function setOpenArtifact(v: typeof openArtifact) { if (v !== openArtifact) paneChanges++; openArtifact = v; }
export function setFullscreen(v: typeof fullscreen) { fullscreen = v; }
export function setHeadKey(v: typeof headKey) { headKey = v; }
export function setConnectedHere(v: typeof connectedHere) { connectedHere = v; }
export function setPersonIn(v: typeof personIn) { personIn = v; }
export function setArtifactsPending(v: typeof artifactsPending) {
  // A local redraw already waiting for release still needs to be kept.
  if (v !== "received" || artifactsPending !== true) artifactsPending = v;
}
export function setEditor(v: typeof editor) { editor = v; }
export function setDictation(v: typeof dictation) { dictation = v; }
export function setDelegateTasks(v: typeof delegateTasks) { delegateTasks = v; }
export function setDelegateUi(v: typeof delegateUi) { delegateUi = v; }
