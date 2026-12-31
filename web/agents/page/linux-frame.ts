// The Agents page's "Claude in browser" and "Codex in browser": the page half of what the /linux/ prototype's client.mjs
// did. The agents themselves (Linux, their CLIs, sign-in, their drivers, the MCP servers) run in /linux/frame on the
// Linux origin (web/cloud/linux on master), never on this origin (launch gate O1, #16718). This module draws what the
// person sees of them here and hosts the frame (web/workspace/agent-frame-host.ts: the port protocol and the grant):
//   - the chooser, per chat: Claude or Codex, then in your browser or on your computer, carrying the conversation over;
//   - each chat's model and thinking menus under the composer (#agent-opts), named with exact versions;
//   - its terminal (where the person signs in) by the button beside the header's status: a tab of the page's one terminal
//     panel, a host's being the others (host-term.ts), in the same colours; the frame draws what's in it;
//   - the reload guard while an agent in this tab is working.
// Each chat's choice (agent, model, thinking level, a carried conversation, a clear the frame hasn't had yet) is kept in
// this origin's localStorage, as before (lp-chat-<id>); its agent's own session or thread is the frame's, on the Linux
// origin. A new chat starts with the agent last chosen, and keeps it as its own from its first turn.
import { hostFrame, MAX_PROMPT, okArg, okChat, type AgentId, type CodexModel, type FrameCall, type FrameHost, type FrameHostOptions, type FrameLook, type FrameMemory, type ToolGrant, type ToolResult } from "../../workspace/agent-frame-host";
import { rowOf, rows } from "./runs-on";
import type { Draft as ChatDraft } from "../../workspace/agent-chat/events";
import type { LocalTurn } from "../../workspace/agent-chat/session";
import type { MessagePictures } from "../../workspace/message-pictures";
import { pinPlaces, readsOthers, setOthers } from "./may-use";
import { locations } from "../../workspace/locations";
import { hostsOffered, openHostsDialog } from "./hosts";
import { linuxProgress } from "./linux-progress";
import { uiNext } from "./ui-flag";
import { withTime, zoneHere } from "../../workspace/person-time";
import type { OwnTab, OwnTerminal } from "./host-term";

export type LinuxAgents = {
  agentOf(chat: string): { name: string; short: string } | null;
  turn(prompt: string, emit: (d: ChatDraft) => void, chat: string, zone?: string | null): LocalTurn;
  /** the page's own words to the person, in the chat's turn that runs now (false: none does) */
  tell(chat: string, text: string): boolean;
  choose(chat: string, opts?: { history?: boolean; carry?: (on: boolean) => void }): Promise<string | null>;
  /** the chat shown, for its menus; null: another agent's is, so they go, and nothing the frame says brings them back */
  showChat(chat: string | null): void;
  clear(chat: string): void;
  setPreamble(chat: string, log: string): void;
  /** the chats with an in-tab turn running now (the reload guard) */
  running(): string[];
  /** the chat shown is `chat`: a chooser open for another one goes, nothing chosen */
  chooserFor(chat: string): void;
  /** what an agent may use changed: the frame told again */
  regrant(): void;
  /** no longer offered: the frame, its button, its menus and an open chooser go; a turn of its ends (`why`: in words) */
  close(why?: string): void;
  release(): void;
  /** another tab is to have Linux: its disk written, its Linux ended and the frame gone, till it's needed here again. False:
   *  it stays, for that couldn't be done */
  leave(): Promise<boolean>;
  /** Linux's terminal, shown */
  openTerminal(): void;
  /** the chat's turn, which waits for Linux, is being stopped to try its message again: Linux with it where nothing else is at
   *  work there, so that the next one starts it anew */
  giveUp(chat: string): void;
};
export type LinuxFrameDeps = {
  /** the Linux origin, exactly */
  origin: string;
  grant(): ToolGrant;
  /** the page's terminal panel: this element is one of its tabs from now on (host-term.ts) */
  panel(its: HTMLElement, o: OwnTerminal): OwnTab;
  /** what the terminal's button shows, where it's as a host's */
  icon?(): Node;
  call(c: FrameCall, signal: AbortSignal): Promise<ToolResult>;
  /** My files at /cloud in that Linux */
  cloud?: FrameHostOptions["cloud"];
  /** the pictures a message of the person's shows, being read (null: it shows none), to go with it */
  pictures?(message: string): Promise<MessagePictures> | null;
  /** what goes to the agent after a message of the person's (their memory: page/global.ts); given: whether it did; afresh:
   *  the chat's agent starts again with nothing */
  more?(chat: string, message: string): Promise<string>;
  /** whether that may still go, asked as the message is sent */
  still?(chat: string): boolean;
  given?(chat: string, ok: boolean): void;
  afresh?(chat: string): void;
  /** a chat on one of the person's hosts has its own terminal: true if the page opened it instead */
  terminal?(): boolean;
  /** the agent, model or thinking level of the chat shown was changed in another tab: to be drawn again */
  changed?(): void;
  /** a short notice to the person */
  say?(text: string): void;
  /** whether anything new may go to an agent now (page/linux-may.ts); release: that has changed */
  may?(): boolean;
  /** the frame is made: Linux is this account's from here on */
  begun?(): void;
  /** one tab of this browser has Linux at a time (page/linux-tab.ts): this one is to; and its frame is gone. Nothing goes to the
   *  frame before the first says yes */
  claim?(): Promise<boolean>;
  /** its frame is an older one, which can't give Linux up: other tabs may have one too */
  shares?(): void;
  dropped?(): void;
  /** another tab has it: true, and the person is asked whether this one is to have it (`open`: once it does) */
  elsewhere?(open: () => void): boolean;
  /** the site says to the frame that it can't be used now (agent-frame-host.ts) */
  off?(why: "other" | "off" | "out", text: string): void;
};

// (the pinned versions, as the frame reports them; until it has, the pins it is built with)
const version: Record<AgentId, string> = { claude: "2.1.354", codex: "0.177.4" };
const AGENTS: Record<AgentId, { short: string; name: string; maker: string }> = {
  claude: { short: "Claude", name: "Claude in browser", maker: "Anthropic's Claude Code" },
  codex: { short: "Codex", name: "Codex in browser", maker: "OpenAI's Codex" },
};
const isAgent = (a: unknown): a is AgentId => a === "claude" || a === "codex";
// (the Claude models offered, each by its exact ID and named with its version: what the menu says is what runs. A chat's
//  older choice (an alias, an older ID, none) reads as the current model of its line, Opus by default)
export const CLAUDE_MODELS: readonly [string, string][] = [["claude-opus-5-6", "Opus 5.6"], ["claude-fable-5-2", "Fable 5.2"], ["claude-sonnet-5-6", "Sonnet 5.6"], ["claude-haiku-5-5", "Haiku 5.5"]];
export const claudeModel = (m: unknown) => {
  if (CLAUDE_MODELS.some(([v]) => v === m)) return m as string;
  const line = /fable|sonnet|haiku/.exec(String(m ?? ""))?.[0] ?? "opus";
  return CLAUDE_MODELS.find(([v]) => v.includes(line))![0];
};
const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"], EFFORTS = ["low", "medium", "high"];
// (its thinking level when none is chosen, till a turn here has said it: what this very version answers for each model
//  offered; another version's isn't known)
const CLAUDE_LEVEL: Record<string, string> = { "2.1.354": "medium" };
const LEVELS = "lp-claude-levels";
const claudeLevels = (): Record<string, string> => { try { const v = JSON.parse(localStorage.getItem(LEVELS) ?? "{}"); return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => CLAUDE_EFFORTS.includes(x as string))) as Record<string, string> : {}; } catch { return {}; } };

// (forget: a clear the frame hasn't taken yet (asked for with no frame connected): sent before the chat's next turn, and
//  kept, across reloads, until the frame has taken that turn's prompt)
type Chat = { agent?: AgentId | null; model?: string; effort?: string; preamble?: string; forget?: number };
const LAST = "lp-agent";
/** Linux's memory as chosen in this browser, in MiB; 0: a size for this device. */
const MEMORY = "lp-linux-memory";
const memoryChosen = (): number => { try { const n = Number(localStorage.getItem(MEMORY)); return Number.isSafeInteger(n) && n > 0 ? n : 0; } catch { return 0; } };
/** The chat shown, with the agent it is shown with: one with none of its own yet has the agent last chosen as it's shown,
 *  and keeps that one while it is, whatever another tab chooses meanwhile: a message goes to the agent the header names. */
let shownAs: { id: string; agent: AgentId } | null = null;
function chatOf(id: string): Chat {
  let c: Chat = {};
  try { if (okChat(id)) c = JSON.parse(localStorage.getItem(`lp-chat-${id}`) ?? "{}") ?? {}; } catch {}
  if (!c || typeof c !== "object") c = {};
  if (!isAgent(c.agent) && shownAs?.id === id) c.agent = shownAs.agent;
  if (!isAgent(c.agent)) { let last: string | null = null; try { last = localStorage.getItem(LAST); } catch {} c.agent = isAgent(last) ? last : null; }
  return c;
}
/** The agent chosen for a chat, by its short name, whether or not it can be used now (null: none was). */
export function agentChosen(id: string): string | null {
  try { const a = okChat(id) ? JSON.parse(localStorage.getItem(`lp-chat-${id}`) ?? "null")?.agent : null; return isAgent(a) ? AGENTS[a].short : null; } catch { return null; }
}
function putChat(id: string, c: Chat) { try { if (okChat(id)) localStorage.setItem(`lp-chat-${id}`, JSON.stringify(c)); } catch {} }

const css = `.lp-dlg{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:2000;display:flex;align-items:center;justify-content:center;font:14px system-ui,sans-serif}
.lp-box{background:light-dark(#fff, #1e211f);color:light-dark(#1d241a, #d6ded3);border-radius:12px;padding:20px 22px;width:min(460px,92vw);box-shadow:0 12px 40px rgba(0,0,0,.25)}
.lp-box h2{margin:0 0 6px;font-size:18px}.lp-box p{margin:0 0 14px;color:light-dark(#4a5546, #afbaab)}
.lp-opt{display:block;width:100%;text-align:left;margin:8px 0;padding:12px 14px;border:1px solid light-dark(#cfd6cb, #41463f);border-radius:10px;background:light-dark(#f7f9f6, #222522);font:inherit;cursor:pointer}
.lp-opt b{display:block;font-size:15px}.lp-two{display:flex;gap:10px}.lp-two .lp-opt{flex:1;text-align:center;padding:16px 12px}
.lp-opt span.lp-logo{display:block;font-size:30px;line-height:1;margin-bottom:6px}.lp-opt span.lp-logo-claude{color:#d97757}.lp-opt span.lp-logo-codex{color:#10a37f}
.lp-why{margin:10px 0 0;font-size:13px;color:light-dark(#4a5546, #afbaab)}.lp-why summary{cursor:pointer}.lp-why p{margin:6px 0}.lp-row.lp-row2{justify-content:space-between}
.lp-carry{display:flex;gap:8px;align-items:flex-start;margin:10px 2px 4px;font-size:13px;color:light-dark(#4a5246, #b3baaf);cursor:pointer}.lp-carry input{margin-top:2px}.lp-link{text-decoration:none;color:inherit;background:light-dark(#fff, #1e211f)}.lp-opt span{color:light-dark(#5b6656, #a3ae9f);font-size:13px}
.lp-row{display:flex;justify-content:flex-end;gap:10px;margin-top:10px}.lp-row button{font:inherit;padding:6px 14px;border-radius:8px;border:1px solid light-dark(#cfd6cb, #41463f);background:light-dark(#fff, #1e211f);cursor:pointer}
.lp-panel{width:100%;height:100%;display:flex;flex-direction:column}.lp-panel iframe{border:0;width:100%;flex:1;min-height:0;display:block}.lp-panel.waits iframe{visibility:hidden}
.lp-trust{flex:0 1 auto;min-height:0;overflow-y:auto;margin:0;padding:8px 12px;font:13px/1.45 system-ui,sans-serif;color:var(--t-ink,#1d241a);background:var(--t-head,#f7f9f6);border-bottom:1px solid var(--t-line,#cfd6cb)}.lp-trust[hidden]{display:none}.lp-trust:not([hidden])+iframe{min-height:120px}@media (pointer:coarse){.lp-trust:not([hidden])+iframe{min-height:190px}}
.lp-mem{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;padding:3px 10px;font:12px system-ui,sans-serif}.lp-mem[hidden]{display:none}.lp-mem select{font:inherit;color:var(--t-ink,#1d241a);background:var(--t-head,#f7f9f6);border:1px solid color-mix(in srgb,currentColor 35%,transparent);border-radius:6px;padding:1px 4px}.lp-mem option{color:#1d241a;background:#fff}
body:not(.ui-next) #lp-term-btn{font:600 12px ui-monospace,monospace;border:1px solid #cfd6cb;background:transparent;color:#4a5546;border-radius:7px;padding:3px 7px;margin-left:6px;cursor:pointer}body:not(.ui-next) #lp-term-btn:hover,body:not(.ui-next) #lp-term-btn[aria-pressed="true"]{background:#1d241a;color:#fff;border-color:#1d241a}
#lp-reload,#lp-tab{border:1px solid var(--line,#d9dfd6);border-radius:12px;padding:18px 20px;box-sizing:border-box;width:min(440px,92vw);box-shadow:0 12px 40px rgba(0,0,0,.25);font:14px/1.45 system-ui,sans-serif;background:var(--card,#fff);color:var(--ink,#1d241a)}:is(#lp-reload,#lp-tab)::backdrop{background:rgba(0,0,0,.35)}:is(#lp-reload,#lp-tab) p{margin:0 0 14px}:is(#lp-reload,#lp-tab) form{display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end}:is(#lp-reload,#lp-tab) button{font:inherit;padding:6px 14px;border-radius:8px;border:1px solid var(--line,#cfd6cb);background:var(--card,#fff);color:inherit;cursor:pointer}`;
// (an element with its properties and children; any, as each use knows its own tag)
const el = (tag: string, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): any => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

const WAYS_HELP = [
  ["In your browser", "Nothing to install: the agent runs inside this tab, sandboxed from your computer. It starts by itself the first time (about half a minute; you sign in once), then in seconds. It works on your Sagebrush files."],
  ["On your computer", "You install Claude Code or Codex and run Sagebrush's agent in a terminal each time you want it. It starts at once and can use your computer's files and programs, so it is less sandboxed. Harder to set up."],
];
const ON_COMPUTER: Record<AgentId, string> = { claude: "/agents/connect/#chat", codex: "/agents/" };
const PREAMBLE_MAX = 24000;
/** What stands above the terminal while an agent asks for its sign-in there, always in sight (William, Dec 28 2026): the
 *  frame's short status says when (web/cloud/linux/src/frame-client.js, "Claude Code: sign in"). Each
 *  word is to stay true: what an agent may read is page/may-use.ts's; the sign-in is kept on the Linux origin's disk in this
 *  browser, where the agent itself can read it, and leaves it only on the agent's own encrypted connections, which the
 *  relay passes on and can't read. `lasts`: this browser keeps that disk. */
function signInWords(whose: string, lasts: boolean): string {
  if (!whose) return "";
  const [account, to] = whose === "Codex" ? ["ChatGPT", "OpenAI"] : ["Claude", "Anthropic"];
  // (a phone has little room, and the keyboard takes half of it: the same in fewer words)
  if (lasts && onTouch()) return `The agent can't see your phone or your other tabs, only your Sagebrush files, unless you allow more. Your ${account} sign-in is kept in this browser and sent only to ${to}. You're trusting this page and the agent with it.`;
  return `The agent can't see your computer or your other tabs, only your Sagebrush files, unless you allow more in a chat. ${lasts ? `Your ${account} sign-in is kept in this browser, apart from the rest of the site, and this page sends it only to ${to}.` : `This browser gives Linux no room to keep its files, so your ${account} sign-in lasts only until this page is closed or loaded again. This page sends it only to ${to}.`} You're trusting this page and the agent with it.`;
}

/** Said once in each chat, in sight, while this browser keeps nothing of Linux's. */
const NOT_KEPT = "This browser gives Linux no room to keep its files: its storage is full, or closed to this page. What the agent makes inside Linux, and your sign-in, are gone once this page is closed or loaded again.";

/** That Claude Code's sign-in is open in this tab, on a phone: that may drop the page while claude.ai is in front, and the page that
 *  comes back opens it again (the frame then says why, on its own card: web/cloud/linux/src/frame-client.js). */
const SIGN_IN_OPEN = "lp-sign-in-open";
const onTouch = () => matchMedia("(pointer: coarse)").matches;
const signInOpen = (whose: string) => { try { if (whose === "Claude Code" && onTouch()) sessionStorage.setItem(SIGN_IN_OPEN, "1"); else sessionStorage.removeItem(SIGN_IN_OPEN); } catch {} };
const signInWasOpen = () => { try { return onTouch() && !!sessionStorage.getItem(SIGN_IN_OPEN); } catch { return false; } };

/** Whose sign-in waits in the terminal after the frame's next short status ("": none's): it ends as that program is
 *  signed in, or isn't asked for any more, or all of it is turned off. What the frame says meanwhile of the other one
 *  (Codex being installed for another chat, or failing to be) ends nothing. */
const signInAfter = (whose: string, short: string): string =>
  /^(Claude Code|Codex): sign in$/.exec(short)?.[1] ?? (short === "turned off" || (whose && short.startsWith(whose)) ? "" : whose);

/** how long an answer to the look is waited for: without one it's an older frame, shown as it is */
const DRESS_MS = 700;

/** The in-browser agents, their frame made at the first turn (or >_) that needs it. */
/** A frame closed whose Linux still ends (nothing new begins here till then: the disk is that one's). */
let ending: Promise<void> | null = null;
export function linuxAgents(d: LinuxFrameDeps): LinuxAgents {
  if (!document.getElementById("lp-css")) document.head.append(el("style", { id: "lp-css", textContent: css }));
  let host: FrameHost | null = null, tab: OwnTab | null = null, look: FrameLook | null = null;
  // (dressed: the frame draws its terminal as the page's; unasked: it's shown because the frame asked, for a sign-in)
  let dressed = false, unasked = false, late: ReturnType<typeof setTimeout> | undefined;
  /** this tab has Linux: what is to go to the frame may */
  let has = !d.claim && !ending;
  const progress = linuxProgress();
  /** an agent has been signed in and running in this frame's Linux */
  let ran = false;
  /** where the keyboard was as the person opened it: the terminal's once it's there, if it's there still */
  let from: Element | null = null;
  // (Linux's memory: a line under its terminal, there when the person opened that, not while a sign-in is in it; and
  //  only with a frame that knows of sizes)
  let sized: FrameMemory | null = null;
  /** the frame is one from before Linux could be given up: it said nothing of its memory before it was ready (both came to it
   *  together). It goes at once, as it always did: asked to leave, it would refuse, and no more is known of its disk */
  let older = false;
  /** whose sign-in the terminal shows now ("": nobody's) */
  let asking = "";
  /** this browser keeps what is made in the Linux that runs; and the chats that were told it doesn't */
  let lasts = true;
  const toldNot = new Set<string>();
  const sizes: HTMLSelectElement = el("select"), sizeSays = el("span", { role: "status" });
  const memory = el("div", { className: "lp-mem", hidden: true }, el("label", {}, "Linux's memory ", sizes), sizeSays);
  const mb = (n: number) => `${n.toLocaleString("en-US")} MB`;
  let offers = "";
  // (changed in place: this comes also as the person comes back to the tab, with the menu open or the keyboard on it)
  function drawMemory() {
    memory.hidden = !sized || !tab?.shown || unasked || !!asking;
    if (!sized) return;
    if (offers !== (offers = sized.sizes.join())) sizes.replaceChildren(new Option("Right for this device", "0"), ...sized.sizes.map((n) => new Option(mb(n), String(n))));
    const { asked, runs } = sized, now = memoryChosen(), own = sized.sizes.includes(now) ? now : 0;
    if (sizes.value !== String(own)) sizes.value = String(own);
    const says = runs === null ? "" : `Linux runs with ${mb(runs)}${own !== asked ? ". To use the new size, reload this page." : asked && runs < asked ? ": this browser didn't give it more." : "."}`;
    if (sizeSays.textContent !== says) sizeSays.textContent = says;
  }
  sizes.onchange = () => {
    try { if (sizes.value === "0") localStorage.removeItem(MEMORY); else localStorage.setItem(MEMORY, sizes.value); } catch {}
    host?.resize();
    drawMemory();
  };
  let shownChat: string | null = null, drawnFor = ""; // (and what its menus were drawn for)
  const saysOf = (c: Chat) => JSON.stringify([c.agent ?? "", c.model ?? "", c.effort ?? ""]);
  // (a chat's agent told to forget: at once while the frame is connected; otherwise marked in the chat's settings (the
  //  caller saves them) and told before its next turn, so a reload meanwhile loses nothing)
  const forget = (id: string, c: Chat) => { d.afresh?.(id); progress.forget(id); if (host?.connected()) host.clear(id); else c.forget = Date.now() + Math.random(); };
  let codexModels: CodexModel[] = (() => { try { const v = JSON.parse(localStorage.getItem("lp-codex-models") ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } })();
  const termBtn = el("button", { id: "lp-term-btn", type: "button", title: "Linux in this tab: show the terminal" }, d.icon?.() ?? ">_");
  if (d.icon) termBtn.className = "ghost";
  termBtn.setAttribute("aria-label", "Terminal of Linux in this tab");
  termBtn.setAttribute("aria-pressed", "false");
  (document.getElementById("who") ?? document.body).after(termBtn);
  /** The frame shows its terminal (a sign-in), or is done with it: what the person opened stays open. */
  const show = (on: boolean) => {
    if (!tab) return;
    if (on) { if (!tab.shown) unasked = true; tab.show(false); } else if (!dressed || unasked || !tab.shown) { unasked = false; tab.hide(); }
    drawMemory();
  };
  /** The frame, made once: an iframe on the Linux origin, in the terminals' panel, out of sight until the person or a
   *  sign-in needs it. */
  function ensure(): FrameHost {
    if (host) return host;
    const frame: HTMLIFrameElement = el("iframe", { title: "Linux in this tab", src: `${d.origin}/linux/frame` });
    // (cross-origin isolated, as unkernel needs; sandboxed: its own origin and scripts, popups for its sign-in links
    //  (outside the sandbox), and never this page's navigation)
    frame.setAttribute("allow", "cross-origin-isolated");
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    frame.setAttribute("referrerpolicy", "no-referrer");
    // (until it's drawn as the panel is, only the panel's own colour shows)
    const trust: HTMLElement = el("p", { className: "lp-trust", hidden: true }), box: HTMLElement = el("div", { className: "lp-panel waits" }, trust, frame, memory);
    asking = "";
    const signsIn = (whose: string) => { if (whose === asking) return; asking = whose; signInOpen(older ? "" : whose); trust.textContent = signInWords(whose, lasts); trust.hidden = !whose; drawMemory(); own.placed(); };
    const seen = () => {
      clearTimeout(late);
      if (!box.classList.contains("waits")) return;
      box.classList.remove("waits");
      own.say("");
      const a = document.activeElement;
      if (tab?.shown && (!a || a === document.body || a === from)) frame.focus();
    };
    const own = tab = d.panel(box, {
      name: "Linux in this tab",
      look: (l) => { look = l; host?.relook(); },
      focus: () => frame.focus(),
      shown: (on) => { termBtn.setAttribute("aria-pressed", String(on)); if (!on) unasked = false; drawMemory(); },
      again: () => host?.terminal(),
      // (the words, and under them the sign-in itself, with what the smallest panel gives it alone; in a window too low for
      //  both, the words scroll)
      least: () => (asking ? trust.scrollHeight + (onTouch() ? 236 : 121) : 0),
    });
    own.say("Loading…");
    d.begun?.();
    host = hostFrame({
      win: window, frame, origin: d.origin, grant: d.grant, call: d.call, ...(d.cloud ? { cloud: d.cloud } : {}),
      look: () => look,
      dressed: () => { dressed = true; seen(); },
      memory: memoryChosen,
      sized: (m) => { sized = m; drawMemory(); },
      lasts: (on) => { lasts = on; toldNot.clear(); for (const id of telling.keys()) notKept(id); },
      ready: (v) => { if ((older = !sized)) d.shares?.(); signsIn(""); dressed = false; clearTimeout(late); late = setTimeout(seen, DRESS_MS); version.claude = v.claude; version.codex = v.codex; if (shownChat) drawOptions(shownChat); },
      status: (s) => { progress.status(s); if (/ · signed in$/.test(s.short)) { ran = true; signedIn(s.short); } signsIn(signInAfter(asking, s.short)); termBtn.title = `Linux in this tab: ${s.short || s.text}`.slice(0, 200); if (dressed) own.say(s.frac === null ? "" : s.text.slice(0, 200), s.short === "couldn't start" ? "Try again" : null); },
      // (off: no sign-in is open there any more, nor one to go on with; asked for again, it's a new one)
      show: (on) => { if (!on) { signsIn(""); signInOpen(""); } show(on); },
      off: d.off,
      catalog: (m) => { codexModels = m; try { localStorage.setItem("lp-codex-models", JSON.stringify(m)); } catch {} if (shownChat) drawOptions(shownChat); },
      may: () => has && (d.may?.() ?? true),
      unsaid: () => d.say?.("A picture in your message couldn't be shown to the agent, and the message is too long for a line telling it so: send the picture again on its own."),
      lost: () => d.say?.("Linux in this tab restarted: the agent's turn stopped."),
      dropped: (why) => console.warn(`linux frame: ${why}`),
    });
    const h = host;
    // (a page there that never comes: what waits for it isn't left without a word. Counted while this page is awake: a locked phone
    //  stops it)
    let n = 0;
    const waits = setInterval(() => {
      if (host !== h || h.connected()) return clearInterval(waits);
      if (++n < 45) return;
      clearInterval(waits);
      away("Linux's page didn't load within 45 seconds. Look at your connection, then try again.");
    }, 1000);
    if (!has) void (ending ?? Promise.resolve()).then(() => d.claim?.() ?? true).then((ok) => {
      if (host !== h) { if (ok && !host) d.dropped?.(); return; }
      // (an older frame may have been ready before this tab had Linux: another's was loading at the same moment)
      if ((has = ok)) { if (older) d.shares?.(); return h.release(); }
      away("Linux is open in another tab of this browser, so nothing was sent. Press Use it here, then Retry.");
    });
    return host;
  }
  /** The frame gone, and its Linux with it: made anew when it's needed. */
  function away(why?: string) {
    host?.close(why); host = null;
    tab?.gone(); tab = null;
    afresh();
    if (d.claim && has) { has = false; d.dropped?.(); }
  }
  /** …closed at once, and out of sight; the frame gone once its Linux has written its disk and ended. */
  function ends(why?: string) {
    const h = host, t = tab, lock = !!d.claim && has;
    if (!h?.connected() || !t || older) return away(why);
    host = tab = null;
    t.going();
    afresh();
    if (lock) has = false;
    const mine = ending = h.end(why).then((written) => {
      t.gone();
      if (lock) d.dropped?.();
      if (!written) d.say?.("Linux in this tab was closed before it could say that everything was saved: what was written in its last moments can be missing.");
    }).finally(() => { if (ending === mine) ending = null; });
  }
  function afresh() {
    clearTimeout(late);
    if (asking) signInOpen("");
    dressed = unasked = ran = false; older = false; sized = null; asking = ""; lasts = true;
    progress.gone();
    termBtn.title = "Linux in this tab: show the terminal";
    termBtn.setAttribute("aria-pressed", "false");
  }
  termBtn.onclick = () => {
    if (d.terminal?.() || (!tab?.shown && d.elsewhere?.(openTerminal)) || d.may?.() === false) return;
    ensure();
    if (tab!.shown) { tab!.hide(); return; }
    openTerminal();
  };
  function openTerminal() {
    const h = ensure();
    unasked = false;
    from = document.activeElement;
    tab!.show(true);
    h.terminal();
  }
  // (the reload guard: reloading while an agent here is mid-turn stops it (its Linux is this tab's), so it asks first.
  //  The reload keys get this page's own dialog; the browser's button and closing the tab, the browser's)
  let reloadOk = false;
  const busy = () => host?.running() ?? [];
  addEventListener("beforeunload", (e) => { if (reloadOk || !busy().length) return; e.preventDefault(); e.returnValue = ""; });
  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || !(e.key === "F5" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r"))) return;
    const chats = busy();
    if (!chats.length) return;
    e.preventDefault();
    const had = document.getElementById("lp-reload") as HTMLDialogElement | null;
    if (had?.open) return;
    const dlg: HTMLDialogElement = had ?? el("dialog", { id: "lp-reload" }, el("p", { id: "lp-reload-t" }), el("form", { method: "dialog" }, el("button", { value: "", textContent: "Keep working" }), el("button", { value: "reload", textContent: "Reload anyway" })));
    if (!had) document.body.append(dlg);
    const who = AGENTS[chatOf(chats[0]).agent ?? "claude"]?.name ?? "The agent";
    dlg.querySelector("#lp-reload-t")!.textContent = chats.length > 1 ? `${chats.length} agents are working in this tab. Reloading the page stops them, in the middle of what they're doing.` : `${who} is working in this tab. Reloading the page stops it, in the middle of what it's doing.`;
    dlg.returnValue = "";
    dlg.showModal();
    dlg.addEventListener("close", () => { if (dlg.returnValue === "reload") { reloadOk = true; location.reload(); } }, { once: true });
  }, true);

  function setAgent(id: string, agent: AgentId) {
    const c = chatOf(id);
    if (c.agent !== agent) {
      // (the agent switched to starts a new session; its process in the frame ends; a conversation given at an
      //  earlier switch goes (the page gives it again if this switch keeps it))
      c.agent = agent; delete c.model; delete c.effort; delete c.preamble;
      forget(id, c);
    }
    putChat(id, c);
    try { localStorage.setItem(LAST, agent); } catch {}
  }
  /** The chooser that is open, closed with nothing chosen. */
  let unchoose: (() => void) | null = null, choosing = "";
  function choose(id: string, opts: { history?: boolean; carry?: (on: boolean) => void } = {}): Promise<string | null> {
    return new Promise((done) => {
      const dlg = el("div", { className: "lp-dlg" });
      dlg.setAttribute("role", "dialog");
      // (wherever the keyboard is, and taken: the Escape that closes the chooser doesn't also stop a running turn. One in a
      //  dialog opened over it is that dialog's)
      const esc = (e: KeyboardEvent) => { if (e.key !== "Escape" || (e.target instanceof Element && e.target.closest("dialog"))) return; e.preventDefault(); e.stopPropagation(); close(null); };
      const close = (v: string | null) => { removeEventListener("keydown", esc, true); dlg.remove(); if (unchoose === none) unchoose = null; done(v); };
      const none = () => close(null);
      unchoose?.();
      unchoose = none; choosing = id;
      const box = el("div", { className: "lp-box" });
      const cancel = () => { const b = el("button", { type: "button", textContent: "Cancel" }); b.onclick = () => close(null); return el("div", { className: "lp-row" }, b); };
      const step1 = () => {
        const picks = (Object.keys(AGENTS) as AgentId[]).map((aid) => {
          const b = el("button", { type: "button", className: "lp-opt lp-agent" }, el("span", { className: `lp-logo lp-logo-${aid}`, textContent: aid === "claude" ? "✳" : "◎" }), el("b", { textContent: AGENTS[aid].short }), el("span", { textContent: AGENTS[aid].maker }));
          b.onclick = () => step2(aid);
          return b;
        });
        box.replaceChildren(el("h2", { textContent: "Agent for this chat" }), el("p", { textContent: "Who answers in this chat?" }), el("div", { className: "lp-two" }, ...picks), cancel());
        picks[Math.max(0, (Object.keys(AGENTS) as AgentId[]).indexOf(chatOf(id).agent ?? "claude"))].focus();
      };
      const step2 = (aid: AgentId) => {
        const a = AGENTS[aid];
        const here = el("button", { type: "button", className: "lp-opt" }, el("b", { textContent: `${a.short} in your browser` }), el("span", { textContent: "Nothing to install; starts by itself. Recommended." }));
        const was = chatOf(id).agent;
        const switching = !!opts.history && !!was && was !== aid;
        const carryBox = switching ? el("input", { type: "checkbox", checked: true }) : null;
        here.onclick = () => { setAgent(id, aid); if (switching) opts.carry?.(!!carryBox?.checked); close(aid); };
        const there = el("a", { className: "lp-opt lp-link", href: ON_COMPUTER[aid] }, el("b", { textContent: `${a.short} on your computer` }), el("span", { textContent: aid === "claude" ? "Run Sagebrush's agent with Claude Code on your computer, and chat here." : "Add your computer as a host on the Agents page, and use Codex there." }));
        // (this page has the way itself: its hosts' window, where it's offered)
        there.onclick = (e: MouseEvent) => { if (aid !== "codex" || !hostsOffered()) return; e.preventDefault(); close(null); openHostsDialog(); };
        const why = el("details", { className: "lp-why" }, el("summary", { textContent: "Which should I choose?" }), ...WAYS_HELP.map(([t, x]) => el("p", {}, el("b", { textContent: t + ": " }), x)));
        const back = el("button", { type: "button", textContent: "← Back" });
        back.onclick = step1;
        const carryRow = carryBox ? el("label", { className: "lp-carry" }, carryBox, el("span", { textContent: `Give ${a.short} the conversation so far (its recent part), so it can carry on. Untick to start fresh.` })) : null;
        box.replaceChildren(el("h2", { textContent: a.short }), el("p", { textContent: "Where should it run?" }), here, there, ...(carryRow ? [carryRow] : []), why, el("div", { className: "lp-row lp-row2" }, back, cancel().firstChild!));
        here.focus();
      };
      addEventListener("keydown", esc, true);
      dlg.onpointerdown = (e: PointerEvent) => { if (e.target === dlg) close(null); };
      dlg.append(box);
      document.body.append(dlg);
      step1();
    });
  }

  // ---- each chat's model and thinking level: the menus under the composer, for the chat shown
  /** Claude Code's thinking level for a model when none is chosen: as its latest turn said, else as this version has it. */
  const claudeLevel = (model: string | undefined): string | null => claudeLevels()[model ?? ""] ?? CLAUDE_LEVEL[version.claude] ?? null;
  const defaultCodex = () => codexModels.find((x) => x.isDefault) ?? null;
  /** The model and thinking level a chat's settings come to: what its menus show, and what goes with its next message ("":
   *  the default). One no longer offered counts as the default; Codex's are known from its list only, so until that is
   *  here they are as chosen. Nothing is written: another tab, with the list, may show the same chat. */
  function comesTo(c: Chat): { model: string; effort: string } {
    const own = okArg(c.effort) ? c.effort ?? "" : "";
    if (c.agent !== "codex") return { model: claudeModel(c.model), effort: CLAUDE_EFFORTS.includes(own) ? own : "" };
    const as = okArg(c.model) ? c.model ?? "" : "";
    if (!codexModels.length) return { model: as, effort: own };
    const m = codexModels.find((x) => x.slug === as);
    return { model: m ? as : "", effort: ((m ?? defaultCodex())?.efforts ?? EFFORTS).includes(own) ? own : "" };
  }
  function drawOptions(id: string) {
    shownChat = id;
    if (shownAs?.id !== id) shownAs = null;
    const c = chatOf(id);
    shownAs = c.agent ? { id, agent: c.agent } : null;
    drawnFor = saysOf(c);
    const box = document.getElementById("agent-opts");
    if (!box) return;
    if (!c.agent) { box.replaceChildren(); box.hidden = true; return; }
    const codex = c.agent === "codex";
    const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
    const dm = defaultCodex();
    const models: [string, string][] = codex ? rows(codexModels.map((m) => ({ v: m.slug, t: m.name })), dm ? { v: dm.slug, t: dm.name } : undefined, "Default model").map((x) => [x.v, x.t] as [string, string]) : CLAUDE_MODELS.map(([v, t]) => [v, `${t}`]);
    if (!codex && c.model !== claudeModel(c.model)) { c.model = claudeModel(c.model); putChat(id, c); }
    drawnFor = saysOf(c);
    // (the default's own row stands for it, also when it's chosen by name)
    const at = comesTo(c), as = codex ? rowOf(at.model, dm?.slug) : at.model;
    if (!models.some(([v]) => v === as)) models.push([as, as]);
    const listed = codexModels.find((m) => m.slug === at.model) ?? dm;
    const efforts = [...(codex ? listed?.efforts ?? EFFORTS : CLAUDE_EFFORTS)];
    if (at.effort && !efforts.includes(at.effort)) efforts.push(at.effort);
    const de = codex ? listed?.defaultEffort ?? null : claudeLevel(at.model);
    const sel = (opts: [string, string][], value: string, label: string) => { const s = el("select"); s.setAttribute("aria-label", label); for (const [v, t] of opts) s.append(new Option(t, v, false, v === value)); return s; };
    const m = sel(models, as, "Model"), e = sel(rows(efforts.map((x) => ({ v: x, t: cap(x) })), de ? { v: de, t: cap(de) } : undefined, "Default thinking").map((x) => [x.v, x.t] as [string, string]), rowOf(at.effort, de ?? undefined), "Thinking level");
    m.onchange = () => { const k = chatOf(id); k.model = m.value; k.effort = comesTo(k).effort; putChat(id, k); drawOptions(id); };
    e.onchange = () => { const k = chatOf(id); k.effort = e.value; putChat(id, k); drawnFor = saysOf(k); };
    // (what runs, by its exact version: "Claude Code 2.1.354", "Codex 0.177.4")
    const ver = el("span", { className: "lp-ver", textContent: codex ? `Codex ${version.codex}` : `Claude Code ${version.claude}` });
    // (the classic page has no + menu: there, what this chat may read is one checkbox (page/may-use.ts))
    const wide = uiNext() ? [] : [el("label", { className: "lp-wide", title: "Off: the agent reads only this browser's files. On: also your paired computers and Cloud, for this chat. Anything it can read, it could send elsewhere if text it reads tells it to." })];
    if (wide.length) {
      const cb = el("input", { type: "checkbox", checked: readsOthers(id, locations().map((l) => l.id)) });
      cb.onchange = () => { setOthers(id, cb.checked); };
      wide[0].append(cb, " Also read my computers and Cloud");
    }
    box.replaceChildren(ver, m, e, ...wide);
    box.hidden = false;
  }

  // (each chat's settings are this browser's: changed in another tab, they're what the next message goes with, so shown;
  //  looked at again as the person comes back to this tab too, for one in the background may not have been told)
  const changed = () => { drawMemory(); if (shownChat !== null && saysOf(chatOf(shownChat)) !== drawnFor) d.changed?.(); };
  const TOLD = ["storage", "focus", "visibilitychange"];
  for (const e of TOLD) addEventListener(e, changed);

  // (a message with the person's local time after it, one into a running turn too, which may have run for hours, by the zone
  //  they sent it in; never a /command of Claude's, whose words it would be, nor where it would make the message too long to go)
  const timed = (text: string, agent: AgentId, zone: string | null, room = MAX_PROMPT) => withTime(text, zone, { command: agent === "claude", room });
  // (the turns that run, each by its chat, for tell)
  const telling = new Map<string, { emit: (d: ChatDraft) => void }>();
  let told = 0;
  /** A word of the page's own in the chat's running turn. */
  const tell = (id: string, text: string) => {
    const t = telling.get(id), message = `page-${++told}`;
    if (!t) return false;
    t.emit({ type: "message_revised", message, revision: 1 });
    t.emit({ type: "text_delta", message, revision: 1, text });
    return true;
  };
  const notKept = (id: string) => { if (!lasts && !toldNot.has(id) && tell(id, NOT_KEPT)) toldNot.add(id); };
  // (the page dropped or loaded again in the middle of a sign-in on a phone: that opens again by itself. Its turn ended with the page)
  let reopened = false;
  /** An agent is signed in: Claude Code's mark goes, also where no sign-in was open. What to do next is said of it only: another
   *  agent's sign-in came with a turn, which goes on by itself. */
  function signedIn(short: string) {
    const claude = short.startsWith("Claude Code ");
    if (claude) signInOpen("");
    if (claude && reopened) d.say?.("Signed in to Claude Code. Press Retry under your message, or send another.");
    reopened = false;
  }
  setTimeout(() => {
    if (!signInWasOpen() || host || d.may?.() === false || d.elsewhere?.(openTerminal)) return;
    reopened = true;
    openTerminal();
    // (shown for the sign-in: it goes with it)
    unasked = true;
  });
  return {
    agentOf: (id) => { const a = chatOf(id).agent; return a ? { name: AGENTS[a].name, short: AGENTS[a].short } : null; },
    turn(prompt, emit, id, zone = zoneHere()) {
      const c = chatOf(id);
      if (!c.agent || !okChat(id)) {
        let finish!: () => void; const done = new Promise<void>((r) => (finish = r));
        emit({ type: "turn_started" }); emit({ type: "turn_error", code: "no_agent", message: "Choose this chat's agent above (Claude or Codex in your browser)." }); emit({ type: "turn_finished", outcome: "error" }); finish();
        return { interrupt() {}, answer() {}, done };
      }
      // (the chat's agent its own from its first turn: one inherited from the agent last chosen is saved with the chat, so
      //  another chat's later choice never changes it)
      putChat(id, c);
      pinPlaces(id);
      const h = ensure(), agent = c.agent;
      // (a sign-in this turn waits for needs no Retry after it)
      reopened = false;
      // (begun here, not once the frame says so: with the page closed before that, the message has a turn that says it was
      //  interrupted, and Retry)
      emit({ type: "turn_started" });
      // (its pictures: those of the person's own message, never of a conversation given before it, below)
      const pictures = d.pictures?.(prompt) ?? null, more = d.more?.(id, prompt);
      // (a clear the frame hasn't had: first, on the same port as the turn)
      const forgot = c.forget;
      if (forgot !== undefined) h.clear(id);
      // (the conversation so far, given to an agent switched to, before the person's message: kept until the frame has
      //  taken a turn's prompt, so a turn that failed before that (its agent didn't start) and its Retry give it again)
      const preamble = typeof c.preamble === "string" && c.preamble ? c.preamble : null;
      const before = preamble ? `${preamble}\n\n---\n\nThe person's new message:\n\n` : "";
      prompt = before + timed(prompt, c.agent, zone, MAX_PROMPT - before.length);
      const accepted = (sent: boolean) => {
        progress.had(id);
        if (forgot === undefined && !preamble && !more) return;
        if (more) d.given?.(id, sent);
        const k = chatOf(id);
        if (forgot !== undefined && k.forget === forgot) delete k.forget;
        if (preamble && k.preamble === preamble) delete k.preamble;
        putChat(id, k);
      };
      // (Codex keeps a thread's model and thinking level for its next turns, so a default is sent by name too, as the menus
      //  name it: after another choice, nothing sent would go on with that one)
      const at = comesTo(c), listed = c.agent === "codex" ? codexModels.find((m) => m.slug === at.model) ?? (at.model ? null : defaultCodex()) : null;
      const model = at.model || (okArg(listed?.slug) ? listed!.slug : "");
      const effort = at.effort || (okArg(listed?.defaultEffort) ? listed!.defaultEffort! : "");
      const seen = progress.turn(id, c.agent, emit);
      const boardCalls = new Set<string>();
      const told = (e: Record<string, unknown> & { type: string }) => {
        if (!seen(e)) return;
        // The frame adds the result to the path when it finishes. Keep the original path for the link,
        // with the result inside the step. The earlier frame's "whiteboard run" has no path to begin with.
        if (typeof e.call === "string") {
          if (e.type === "tool_call_started" && typeof e.tool === "string" && /^(?:(?:Read|Added to|Changed|Deleted from|Ran code of) whiteboard|whiteboard run)$/.test(e.tool)) boardCalls.add(e.call);
          if (e.type === "tool_call_finished" && boardCalls.delete(e.call) && e.status === "ok" && e.body) delete e.summary;
        }
        // (no level chosen: the one it says it runs at is that model's own)
        if (e.type === "turn_info" && c.agent === "claude" && !effort && e.model === model && typeof e.effort === "string" && claudeLevel(model) !== e.effort) {
          try { localStorage.setItem(LEVELS, JSON.stringify({ ...claudeLevels(), [model]: e.effort })); } catch {}
          if (shownChat) drawOptions(shownChat);
        }
        (emit as (d: Record<string, unknown> & { type: string }) => void)(e);
      };
      const t = h.turn({ chat: id, agent: c.agent, model, effort, prompt, pictures, ...(more ? { more, still: () => d.still?.(id) ?? true } : {}) }, told, accepted);
      const mine = { emit }, over = () => { if (telling.get(id) === mine) telling.delete(id); };
      telling.set(id, mine);
      notKept(id);
      void t.done.then(over, over);
      return { ...t, steer: (text) => t.steer(timed(text, agent, zoneHere()), d.pictures?.(text) ?? null) } as LocalTurn;
    },
    tell,
    choose,
    chooserFor(id) { if (id !== choosing) unchoose?.(); },
    showChat(id) {
      if (id !== null) return drawOptions(id);
      shownChat = shownAs = null;
      // (the line there may be an open model's own: only these menus are taken away)
      const box = document.getElementById("agent-opts");
      if (box?.querySelector(":scope > .lp-ver")) { box.replaceChildren(); box.hidden = true; }
    },
    clear(id) { const c = chatOf(id); delete c.preamble; forget(id, c); putChat(id, c); },
    setPreamble(id, log) {
      const c = chatOf(id);
      const text = String(log ?? "");
      const kept = text.length > PREAMBLE_MAX ? `(earlier parts left out)\n\n${text.slice(-PREAMBLE_MAX)}` : text;
      c.preamble = `You are continuing a conversation that another coding agent had with this person in Sagebrush. Here it is, as Markdown, so you know what was asked and done (files it made are in the workspace):\n\n${kept}`;
      putChat(id, c);
    },
    running: busy,
    release: () => host?.release(),
    giveUp(id) {
      // (its disk written first, as far as it answers: the next one starts from that)
      if (!ran && busy().every((x) => x === id)) ends("Linux in this tab is started again.");
    },
    regrant() { host?.regrant(); },
    openTerminal,
    async leave() {
      // (its disk can't be written: Linux stays, as with any other that can't, and nothing of it is stopped)
      if (host && !lasts) return false;
      if (host && !(await host.leave())) return false;
      away("Linux was opened in another tab of this browser, so this turn was stopped.");
      return true;
    },
    close(why) {
      ends(why);
      unchoose?.();
      for (const e of TOLD) removeEventListener(e, changed);
      (document.getElementById("lp-reload") as HTMLDialogElement | null)?.close();
      termBtn.remove();
      const box = document.getElementById("agent-opts");
      if (box) { box.replaceChildren(); box.hidden = true; }
    },
  };
}
