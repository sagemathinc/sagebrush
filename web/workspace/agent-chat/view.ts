// The agents chat's turn view (web/agents, and the chat panel to come): a person's message and an agent's turn as DOM
// nodes, its tool calls, permission prompts and artifact cards, as the Agents page has always drawn them. What a click
// does (answering a prompt, opening an artifact) and how Markdown is rendered are the caller's, passed in.
import { againAt, type EndKind, END_ROW } from "./turn-end";
import { messageKey } from "./preface";
import { ATTENTION_STATES, TOOL_STATUSES, asText, codeLine, count, errorLine, installOf, langOf, own, pictureOf, toolInput, type Artifact, type Attention, type Thread, type ToolCall, type Turn, type UserEntry } from "./events";
import { creditHelp, creditLinks, creditWords } from "./credit-help";
import { subscriptionHtml, useBox } from "./use-box";
import { PI_MARK, PI_TITLE } from "./pi-mark";
import { modelWords } from "./use-box";
import { isDollars } from "./turn-cost";
import { fileIcon, iconHtml, type IconName } from "../icons";

// (a class name from a known set only, whatever the thread holds: a stored thread from before apply checked it included)
const cls = (v: unknown, xs: readonly string[]) => (typeof v === "string" && xs.includes(v) ? v : "other");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** What a turn's node does when it's used: answer a permission prompt, open an artifact; and its Markdown renderer. */
export interface TurnHooks {
  /** where the chat's agent runs ("on lite"), when that isn't this computer */
  place?: string;
  /** a permission prompt's answer: its id, Allow (true), Deny (false) or a web card's "for this turn" ("turn"), the
   *  turn it was shown in, and the page's token for that very card */
  answer(attention: string, approve: boolean | "turn", turn: string, instance: string): void;
  /** whether a turn runs in another tab, so that its permission prompts are answered there */
  inOtherTab?(turn: Turn): boolean;
  openArtifact(id: string): void;
  /** a picture the agent drew, by its file: its blob: URL, if it is at hand (else it's asked for, and the turn drawn again).
   *  Without this, none is shown */
  picture?(path: string): { url: string } | null;
  md(src: string): string;
  /** An imported answer with files resolved by its host. */
  mdWithFiles?(src: string, attached: string[]): string;
  /** the same for a message of the person's own inside a turn, its lines kept as written; without it, md */
  said?(src: string): string;
  /** the next UI (web/agents ?ui=next): what the person opened in a turn stays open as it's drawn again, finished tool
   *  calls one after the other are one line, an empty code chip isn't drawn, and the turn's speeds and cost are said.
   *  Absent: the view exactly as before. */
  next?: boolean;
  /** why no more comes of a turn that hasn't ended (its host isn't connected): said in place of Working… */
  lost?: string;
  /** Stop, beside the last line of what a running turn has cost (null: it can't be stopped from here) */
  stop?(turn: Turn): (() => void) | null;
  /** Retry on a failed or interrupted turn (the next UI): what it offers (null: none; `other`: "Retry with another
   *  model…" too; `words`: the button's own) */
  retryable?(turn: Turn): { other: boolean; words?: string; goOn?: () => void; /** …the button for another model, in other words */ others?: string; /** which message goes where, said before it does */ says?: string; /** what the page needs to know of the buttons as they were drawn: a press gives it back */ drawn?: unknown } | null;
  retry?(turn: Turn, other: boolean, drawn?: unknown): void;
  /** a turn that was cut off, not by the person, and that the agent's next one would go on with: the person's Stop for it
   *  (null: none is offered) */
  ended?(turn: Turn): { kind: EndKind; again?: number; paused?: boolean; goOn?: () => void; stuck?: boolean; /** its context may be cleared for its agent to go on, with its last messages or not */ afresh?: { why: keyof typeof AFRESH_WHY; go(again: boolean): Promise<void> }; /** its agent can go back to before it; further: to the turn before the one it went back to already; soon: it was asked to, and does once the turn that runs has ended */ back?: { further: boolean; soon?: boolean; go(): Promise<void> } } | null;
  dontGoOn?(turn: Turn): (() => Promise<void>) | null;
  /** a turn's node is to be drawn anew (the person pressed what runs in it now, to see it) */
  redraw?(turn: Turn): void;
  /** Linux in this tab, while a turn of this tab's waits for it: its terminal shown; and its message tried again, with a new
   *  start. Absent: another tab's turn, which only that one can do something about */
  linux?: { terminal(): void; again(turn: Turn): void };
  /** its agent's sign-in on its host: opened there (offered beside Retry) */
  signIn?(turn: Turn): void;
  /** the key an open model asks with was refused: another one for it */
  newKey?(turn: Turn): void;
}

const CUT: Record<string, string> = { stopped: "Sagebrush stopped or restarted there", upgrade: "Sagebrush restarted for an upgrade", halt: "everything on its computer was stopped", disk: "its computer couldn't write to its disk", memory: "its program was ended, probably as memory ran out", signal: "something on its computer ended its program", exit: "its program ended" };
/** Why a chat's context may be cleared for its agent to go on. */
const AFRESH_WHY = {
  stuck: "The provider refused this chat more than once. Something earlier in it probably sets off its filter, and will again.",
  filter: "The provider's filter stopped this. If it does so again, something earlier in this chat may set it off.",
  // (the line above it says all there is)
  full: "",
};
/** …and whether it's given its last messages again, as the person chose: kept as the turn is drawn again. */
const giveChoice = new WeakMap<Turn, boolean>();
/** Who ended a turn that didn't complete, where that's known; the person's Stop is said of any, whatever else is. */
const cutWords = (t: Turn): string => (t.outcome === "completed" ? "" : t.cut?.by === "person" ? "You stopped this turn" : t.cut && t.error?.code !== "host_stopped" ? `Cut off: ${(typeof t.cut.why === "string" && Object.hasOwn(CUT, t.cut.why) && CUT[t.cut.why]) || "it ended early"}` : "");

const STEERING = "Steering: the agent reads it at its next step";
/** A steer's line under the person's message: what the agent said happened to it. */
export function steerTag(e: UserEntry): string {
  if (e.receipt === "delivered") return "Delivered to the running turn";
  if (e.receipt === "rejected") return e.receipt_reason === "busy" ? "Not delivered: the agent had too many messages waiting" : "Not delivered: the agent dropped it when the turn ended";
  // (why the agent queued it, in words of no vendor's: "no_steer", an agent that can't take guidance mid-turn (and
  //  "codex", what agents before it said); "not_steerable", a turn that refuses it (a review or a compaction), it runs
  //  next; "ended", the turn ended first)
  if (e.receipt === "queued") return e.receipt_reason === "no_steer" || e.receipt_reason === "codex" ? "Queued until this turn ends: this agent can't take guidance mid-turn" : e.receipt_reason === "not_steerable" ? "Queued until this turn ends: this turn can't take guidance" : e.receipt_reason === "ended" ? "Queued, runs next: the turn ended first" : "Queued, runs next";
  if (e.settled && (!e.receipt || e.receipt === "steering")) return "Sent during the turn";
  return STEERING;
}

/** Why a message of the person's that the agent refused went nowhere: a steer's, or one that was to begin a turn. */
export const undelivered = (e: UserEntry): string => (e.mode === "steer" || e.receipt_reason === "busy" ? steerTag(e) : "Not delivered: the agent didn't take it");

function disclosure(e: UserEntry) {
  if (typeof e.context !== "string" || !e.context) return "";
  const label = e.receipt === "rejected" ? "Task updates weren’t sent to the agent"
    : e.mode === "steer" && e.receipt !== "delivered" && e.receipt !== "queued" ? "Task updates awaiting confirmation"
    : "Sagebrush also told the agent: task updates (from the task agents' work)";
  return `<details class="told" data-k="told:${esc(messageKey(e.id))}"><summary>${label}</summary><pre>${esc(e.context.slice(0, 4000))}</pre></details>`;
}

/** The author of an imported message and the question it answers, also inside a turn. */
const messageTags = (e: UserEntry) => (e.theirs ? '<div class="tag">Someone else</div>' : "") + (e.answers ? `<div class="tag answers">Answers: ${esc(e.answers)}</div>` : "");

const GOING = "Sending again…";

const UNSENT = {
  unknown: "Not sent: the agent can't say whether it already has this message",
  full: "Not sent: too much was waiting to go to the agent",
  over: "Not sent: it's over this connection's limit",
  disconnected: "Not sent: the agent was disconnected",
  run: "Not sent: the agent has started again since",
  page: "Not sent: the page was closed before its turn came",
  turn: "Not sent: the turn ended before the agent had it",
};
/** What the person can do with a message the page won't send by itself: one marked not sent, or one written for an agent
 *  that isn't connected here (`waitsFor`, its name). `to`: the agent it would go to instead. */
export interface Unsent {
  /** A message stopped before sign-in. */
  resend?: () => void;
  waitsFor?: string;
  /** the open model it goes to once the running turn has ended */
  goesTo?: string;
  /** the agent in this browser it waits for, which can't be used here now */
  gone?: string;
  to?: string;
  send?: () => void;
  remove?: () => void;
  /** one to a chat on a computer that got no answer: which computer, and what the person can do; `going`: it's
   *  being sent again just now */
  doubt?: { host: string; /** it wasn't sent: it waits for its host */ waits?: boolean; back: () => void; again?: () => void; going?: boolean };
  /** one its host keeps till it has updated: taken back; `off`: no update waits there any more, a turn does */
  update?: { back: () => void; off: boolean };
}
export function userNode(e: UserEntry, md: (src: string) => string, un: Unsent = {}): HTMLElement {
  const div = document.createElement("div");
  if (e.marker) {
    div.className = "marker";
    div.setAttribute("role", "separator");
    // (its words in one box: the line is laid out as rule, words, rule, and a chip in them is part of a sentence)
    const words = document.createElement("span");
    words.textContent = e.text;
    div.append(words);
    return div;
  }
  div.className = `user ${cls(e.mode, ["sent", "queued", "note", "steer"])}`;
  div.innerHTML =
    `<div class="bubble board-text">${md(e.text)}</div>` +
    messageTags(e) +
    (e.doubt && un.doubt?.waits ? `<div class="tag" role="status">Not sent yet: it waits for ${esc(un.doubt.host)}</div>` : e.doubt ? `<div class="tag" role="status">No answer${un.doubt ? ` from ${esc(un.doubt.host)}` : ""} yet: it may have arrived</div>` : e.unsent && !(un.gone !== undefined && e.unsent_why === "page") ? `<div class="tag">${UNSENT[cls(e.unsent_why ?? "", ["full", "over", "disconnected", "run", "page", "turn"]) as "full"] ?? UNSENT.unknown}</div>` : e.steers && un.gone === undefined ? `<div class="tag">${STEERING}</div>` : e.mode === "queued" ? `<div class="tag">${e.receipt_reason === "update" && !un.update?.off ? "Goes once Sagebrush there has updated" : un.gone !== undefined ? `Queued: ${esc(un.gone)} can't be used here now` : un.waitsFor === undefined ? un.goesTo ? `<span class="goes-to"><span>Queued: sent to </span><span class="name" title="${esc(un.goesTo)}">${esc(un.goesTo)}</span><span> when the current turn ends</span></span>` : "Queued: sent when the current turn ends" : `Queued for ${esc(un.waitsFor)}: sent once ${esc(un.waitsFor)} is connected and says it doesn't have it`}</div>` : "") +
    (e.mode === "note" ? e.receipt_reason === "stopped" ? `<div class="tag" role="status">Stopped before the agent received it</div>` : `<div class="tag">Note: not sent to the agent</div>` : "") +
    (e.mode === "steer" ? `<div class="tag">${steerTag(e)}</div>` : e.mode === "sent" && e.receipt === "rejected" ? `<div class="tag">${undelivered(e)}</div>` : "") +
    disclosure(e);
  const doubt = e.doubt && un.doubt, kept = e.mode === "queued" && un.update;
  if (un.resend || doubt || kept || (e.mode === "queued" && (un.send || un.remove))) {
    const row = document.createElement("div");
    row.className = "att-actions";
    // (Take back last: the row is aligned to the right, and it's where it was as Send again comes beside it, under a finger
    //  that's down on it too)
    for (const [words, f] of un.resend ? ([["Send again", un.resend]] as const) : doubt ? ([[doubt.going ? GOING : doubt.waits ? "Send" : "Send again", doubt.going ? () => {} : doubt.again], [doubt.waits ? "Don't send" : "Take back", doubt.back]] as const) : kept ? ([["Take back", kept.back]] as const) : [[un.to === undefined ? "Send" : `Send to ${un.to}`, un.send], ["Remove", un.remove]] as const) {
      if (!f) continue;
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = words;
      b.onclick = un.resend ? (ev) => { if (ev.isTrusted) f(); } : f;
      // (still there, and it keeps the focus: a second press must not come to Take back)
      if (words === GOING) b.setAttribute("aria-disabled", "true");
      // (a key held down presses it once: the focus goes on to the next message's)
      b.onkeydown = (ev) => { if (ev.repeat) ev.preventDefault(); };
      row.append(b);
    }
    div.append(row);
  }
  return div;
}

/** the step of a picture an agent draws (host/src/agents/tools.ts, web/cloud/linux/src/frame-client.js) */
const DREW = "Drew a picture";
const TOOL_ICON: Record<string, string> = { terminal: "▸", file: iconHtml("file"), edit: "✎", subagent: "◇", diff: "±", image: iconHtml("image"), [DREW]: iconHtml("image") };

/** A turn that doesn't stand under the message it answers (one tried again, a later message waiting above it): which one, in
 *  short. Turns of the same message may stand between them. */
function answersWhich(thread: Thread, turn: Turn): string {
  const of = turn.answers === undefined ? undefined : messageKey(turn.answers);
  if (of === undefined) return "";
  for (let i = thread.entries.lastIndexOf(turn) - 1; i >= 0; i--) {
    const e = thread.entries[i];
    if (e.kind === "turn" ? e.answers === undefined || messageKey(e.answers) === of : !!e.marker || e.mode === "note") continue;
    if (e.kind === "user" && messageKey(e.id) === of) return "";
    // (one that went into the turn above as it ran has no answer of its own)
    if (e.kind === "user" && e.mode === "steer" && e.receipt === "delivered") continue;
    const asked = thread.entries.find((x): x is UserEntry => x.kind === "user" && messageKey(x.id) === of), words = asked?.text.trim().replace(/\s+/g, " ") ?? "";
    return !words ? "" : `<div class="tag answers">Answers: ${esc(words.length > 100 ? `${words.slice(0, 99)}…` : words)}</div>`;
  }
  return "";
}
/** Whether a later turn of the chat was answered: what stopped `turn` (a sign-in) is over, and asks nothing any more. */
export const answeredSince = (thread: Thread, turn: Turn): boolean => thread.entries.slice(thread.entries.indexOf(turn) + 1).some((e) => e.kind === "turn" && e.outcome === "completed");
export function turnNode(thread: Thread, turn: Turn, h: TurnHooks): HTMLElement {
  const div = document.createElement("div");
  div.className = "turn";
  const parts: string[] = [];
  // (data-k: a disclosure's key for keepDetails, below; the next UI's only)
  const k = (key: string) => (h.next ? ` data-k="${key}"` : "");
  const rows = new Set<string>(); // (the next UI: the calls drawn: one started again, an agent's retry, has its one row)
  // (what may go into a line of steps, by its place in `parts`: a tool call, the thinking before, between or after them, a
  //  file's card)
  const steps: Step[] = [];
  // (the disclosures' keys, by their place in `parts`)
  const keys: string[] = [];
  // (a thinking block's key: the event that began it (`at`); one kept from before has none, so its count among the
  //  turn's thinking blocks; never its place among all the parts, which moves when a steer revises the reply)
  let thinkN = 0;
  const stop = turn.outcome || turn.away || h.lost ? null : h.stop?.(turn) ?? null, spent = stop ? turn.parts.findLastIndex((p) => p.kind === "message" && isDollars(p.id)) : -1;
  // (each message, tool row and steer says its part's index (data-part): find in the chat (search.ts) finds a hit by it)
  for (let pi = 0; pi < turn.parts.length; pi++) {
    const p = turn.parts[pi];
    if (p.kind === "thinking") {
      // (never an empty disclosure: one kept from before #1789 may have no text)
      if (!p.text.trim()) continue;
      thinkN++;
      steps[parts.length] = "thinking";
      keys[parts.length] = `think:${typeof p.at === "number" ? p.at : `n${thinkN}`}`;
      parts.push(`<details class="thinking"${k(keys[parts.length])}><summary>Thinking</summary><div>${esc(p.text.replace(/^\s*\n/, ""))}</div></details>`);
    } else if (p.kind === "prep") {
      // (a model getting ready on this browser's GPU: the next UI's card; the classic view draws nothing new)
      // (a program that couldn't be installed, tried again since: no longer what's wrong)
      if (h.next) parts.push(p.program && p.state === "failed" && !h.retryable?.(turn) ? `<div class="model-prep stopped" data-prep="retried">${esc(p.text)}</div>` : prepHtml(p.linux && !turn.here ? { ...p, linux: undefined } : p, !!turn.outcome || !!turn.away, turn.started, !!h.linux)); // (Linux is this tab's: a computer's turn has none)
    } else if (p.kind === "message" && pi === spent) {
      parts.push(`<div class="msg board-text spent" data-part="${pi}">${h.md(p.text)}<button type="button" class="retry" data-stop-turn>Stop</button></div>`);
    } else if (p.kind === "message") {
      parts.push(`<div class="msg board-text" data-part="${pi}">${p.attached && h.mdWithFiles ? h.mdWithFiles(p.text, p.attached) : h.md(p.text)}${p.truncated ? `<div class="tag">(cut at 256 KiB)</div>` : ""}</div>`);
    } else if (p.kind === "tool") {
      if (h.next && rows.has(p.call)) continue;
      rows.add(p.call);
      const t = own(turn.tools, p.call);
      if (t) steps[parts.length] = t;
      if (t) keys[parts.length] = `tool:${esc(String(t.call))}`;
      if (t) parts.push(toolHtml(t, !!h.next, pi, turn.cut?.by === "person"));
      // (a picture it drew is no step: it stands under them, in view)
      const drawn = t && h.picture ? drawnHtml(t, h.picture) : "";
      if (drawn) parts.push(drawn);
    } else if (p.kind === "attention") {
      const a = own(turn.attention, p.id);
      if (!a) continue;
      const open = a.state === "open" && !turn.outcome && !turn.away;
      parts.push(
        `<div class="attention ${cls(a.state, ATTENTION_STATES)}" data-attention="${esc(a.id)}" data-instance="${esc(a.instance ?? "")}"><div class="att-title">⚠ ${esc(a.title)}</div>` +
          (a.body ? `<div class="att-body">${esc(a.body)}</div>` : "") +
          (a.summary ? `<div class="att-summary">${esc(a.summary)}</div>` : "") +
          (a.reason ? `<div class="att-reason">${esc(a.reason)}</div>` : "") +
          (a.detail ? `<details class="att-detail"${k(`att:${esc(a.id)}`)}${open ? " open" : ""}><summary>All of the request</summary><pre>${esc(a.detail)}</pre></details>` : "") +
          (open && h.inOtherTab?.(turn)
            ? `<div class="att-state">Answer it in the tab where this runs</div>`
            : open
            ? `<div class="att-actions${a.buttons === "three" ? " three" : ""}">${attButtons(a)}</div>`
            : `<div class="att-state">${esc(a.state === "approved" ? a.allowed || "Allowed" : a.state === "denied" ? a.denied || "Denied" : "No answer")}</div>`) +
          `</div>`,
      );
    } else if (p.kind === "steer") {
      // (the person's steer, where it went into the turn)
      const u = thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === p.id);
      if (u?.marker === "woken") parts.push(`<div class="marker" role="separator"><span>${esc(u.text)}</span></div>`);
      else if (u) parts.push(`<div class="user steer inline-steer" data-steer="${esc(u.id)}" data-part="${pi}"><div class="bubble board-text">${(h.said ?? h.md)(u.text)}</div>${messageTags(u)}<div class="tag">${steerTag(u)}</div>${disclosure(u)}</div>`);
    } else if (p.kind === "artifact") {
      const a = thread.artifacts.find((x) => x.id === p.id);
      if (a) steps[parts.length] = "card";
      if (a) parts.push(`<button class="artifact-card" data-artifact="${esc(a.id)}"><span class="ai">${artifactIcon(a)}</span><span><b>${esc(a.title)}</b><small>${artifactLabel(a)} · click to open</small></span></button>`);
    }
  }
  const scope = `${thread.id}|${turn.turn_id}`, going = !turn.outcome && !turn.away && !h.lost;
  // (what goes on now is said in the turn's last line, not in a row that comes and goes)
  const now = h.next ? nowAtEnd(parts, steps, keys, going, scope) : [];
  if (h.next) foldSteps(parts, steps, going, scope, turn.cut?.by === "person");
  // (its last line stands under a line of steps: that one takes the turn's own space below, so it moves nothing as it comes)
  if (h.next && /^<details class="(?:steps|tool)\b/.test(parts.at(-1) ?? "")) div.className += " step-last";
  if (h.next && going) div.className += " going";
  // (a failed or interrupted turn: Retry, which sends the same message again as a new turn below; once retried, said so)
  const failed = turn.outcome === "error" || turn.outcome === "interrupted";
  // (the provider refuses every message: another try is no way on)
  const end = failed ? h.ended?.(turn) ?? null : null;
  const rt = failed && !turn.retried && !end?.stuck ? h.retryable?.(turn) ?? null : null;
  // (it goes on by itself later: only sooner, or not at all)
  const later = !!(end?.again || end?.paused) && !turn.retried;
  // (it had begun, or the person sent none of what it was for: asked to go on, not the same again)
  const goOn = end?.goOn && (later || !rt || turn.parts.some((p) => p.kind !== "prep")) ? end.goOn : null;
  // (a program not on its host yet is no error: its card says it all)
  const install = installOf(turn), prep = turn.parts.find((p) => p.kind === "prep"), older = turn.error && OLD_INSTALL.exec(turn.error.message)?.[1];
  if (older) parts.push(`<div class="model-prep">${older} is being installed there. Send your message again in a minute.</div>`);
  else if (install === "failed") { if (!h.next && prep?.kind === "prep") parts.push(prepHtml(prep)); }
  else if (turn.error?.signIn) parts.push(`<div class="turn-error${answeredSince(thread, turn) ? " past" : ""}">${turn.error.signIn.agent === "codex" ? "Codex" : "Claude Code"} isn't signed in ${esc(h.place ?? "on its computer")}.${turn.error.waits && rt && !rt.says ? " Your message waits until it is." : ""}</div>`);
  else if (turn.error) parts.push(`<div class="turn-error">${esc((h.next && creditWords(turn.error)) || errorLine(turn.error.code, turn.error.message, !!h.next))}</div>`);
  // (an agent may end a turn in error and say no more: never drawn as one that went well)
  else if (turn.outcome === "error") parts.push(`<div class="turn-error">This turn ended with an error. The agent didn't say why.</div>`);
  // (Linux getting ready says itself what goes on now)
  const starts = h.next && !turn.outcome && !turn.away && !h.lost && prep?.kind === "prep" && !!prep.linux && prep.state === "load";
  const status = starts ? "" :
    install && !turn.away && !(h.lost && !turn.outcome) && (h.next ? turn.outcome !== "error" : !turn.outcome)
      ? h.next ? "" : `<div class="status working"><span class="spinner"></span>Installing…</div>`
      : turn.outcome && cutWords(turn)
      ? `<div class="status">${esc(cutWords(turn))}</div>${h.next && turn.usage ? turnMeta(turn, true, h.place) : ""}`
      : turn.outcome === "interrupted"
      ? `<div class="status">${esc((h.next && reloaded(thread, turn)) || "Interrupted")}</div>${h.next && turn.usage ? turnMeta(turn, true, h.place) : ""}`
      : !turn.outcome && turn.away
        ? `<div class="status">The connection to the agent was lost while this ran. Connect again to see how it went.</div>`
      : !turn.outcome && h.lost
        ? `<div class="status">${esc(h.lost)}</div>`
      : !turn.outcome
        ? `<div class="status working"><span class="spinner"></span>${h.next ? nowWords(turn, nowShown(scope, now), !!h.redraw) : "Working…"}</div>`
        : turn.usage
          ? turnMeta(turn, !!h.next, h.place)
          : "";
  const goesOn = turn.outcome ? h.dontGoOn?.(turn) ?? null : null;
  const why = end && end.kind !== "unknown" ? `Stopped: ${END_ROW[end.kind]}.` : "";
  const when = later && end?.paused ? "The next try is paused with wake-ups." : later ? `It goes on by itself ${againAt(end!.again!)}.` : "";
  // The reset is when this subscription has room again, even if the host won't retry or will use another.
  const at = turn.limitReset;
  const reset = typeof at === "number" && at > 0 && at < 8e15 ? new Date(at) : null;
  // Claude Code can give the time in its error alone ("resets 7pm (UTC)"), including on older hosts.
  // Leave those words in place without trying to interpret their time zone.
  const stated = /\b(?:resets?|try again (?:at|on|in))\b[^\n]{0,40}\b\d{1,2}(?::[0-5]\d|\s*(?:am|pm)\b)/i.test(turn.error?.message ?? "");
  const limit = stated || (at === undefined && end?.kind !== "limit") ? "" : reset
    ? `The limit resets ${at! - Date.now() > 60_000 ? againAt(at!) : `on ${reset.toLocaleDateString("en-US", { month: "short", day: "numeric" })} at ${reset.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`}.`
    : "The reset time is unknown.";
  const goesOnLine = why || limit || when ? `<div class="status">${esc([why, limit, when].filter(Boolean).join(" "))}</div>` : "";
  // (its credit is used up: the page of OpenRouter's that helps, whether or not this turn can be tried again)
  const help = h.next && turn.error ? creditLinks(creditHelp(turn.error)) : "";
  const resume = rt?.goOn ?? goOn;
  const goOnLine = resume ? `<button type="button" class="retry" data-go-on title="Asks the agent to go on where it was cut short">Go on${later ? " now" : ""}</button> ` : "";
  const dontLine = goesOn ? `<button type="button" class="retry" data-dont title="The agent's next turn is told that you stopped this one">Don't go on</button> ` : "";
  const same = rt && !goOn && !later ? `<button type="button" class="retry" data-retry="same"${rt.drawn === undefined ? "" : ` data-drawn="${esc(JSON.stringify(rt.drawn))}"`}>${esc(rt.words ?? "Retry")}</button> ` : "";
  const other = rt?.other && !later ? `<button type="button" class="retry" data-retry="other">${esc(rt.others ?? "Retry with another model…")}</button>` : "";
  // (also where the provider refuses every message: with another key it may not)
  const key = failed && !turn.retried && turn.error?.code === "key_refused" && h.newKey ? `<button type="button" class="retry" data-retry="key">Replace key…</button> ` : "";
  const ways = `${goOnLine}${rt && turn.error?.signIn && h.signIn && !rt.says ? `<button type="button" class="retry" data-retry="signin">Sign in</button> ` : ""}${key}${same}${dontLine}${other} ${help}`.trim();
  const afresh = turn.outcome && !turn.retried ? end?.afresh : undefined;
  const goBack = turn.outcome && !turn.retried ? end?.back : undefined;
  // (what its agent can do about its context stands in the row with the other buttons, what it does under them; where it can
  //  go back, clearing is in a fold)
  const back = goBack?.soon ? `<span class="back-soon" role="status">Goes back when the running turn ends, unless it's answered</span> ` : goBack ? `<button type="button" class="retry" data-go-back>${goBack.further ? "Go back one turn further" : "Go back to before this"}</button> ` : "";
  const clear = afresh ? `<button type="button" class="retry" data-afresh>Clear context and go on</button> ` : "";
  const first = back || clear, row = first || ways ? `<div class="retry-row">${first}${ways}</div>` : "";
  const cleared = afresh ? `<label><input type="checkbox"${giveChoice.get(turn) ?? afresh.why === "full" ? " checked" : ""}> Give it the last message again</label><small>The chat stays here for you. Its agent forgets it, and starts again from its instructions, its notes and its files.</small>` : "";
  const does = !back ? cleared : `<small>Going back, the agent forgets what came after, and keeps the rest. The chat stays here for you, and files stay as they are.</small>${clear ? `<details data-k="afresh"><summary>Or clear its context</summary>${clear}${cleared}</details>` : ""}`;
  const reason = first ? AFRESH_WHY[afresh?.why ?? "filter"] : "";
  const retryLine = goesOnLine + (same && rt?.says ? `<div class="status retry-says">${esc(rt.says)}</div>` : "") + (first ? `<div class="turn-afresh">${reason && `<p>${reason}</p>`}${row}${does}</div>` : row) + (failed && turn.retried && h.retryable ? `<div class="status retried">Retried below</div>` : "");
  // (an agent in this tab: just its name, as William asked (Dec 14, C17): the header already says where it runs)
  const inTab = / in browser$/.test(turn.agent ?? "");
  const tag = inTab ? "" : turn.agent ? `<span class="demo live">${esc(h.place ?? "on your computer")}</span>` : `<span class="demo">demo</span>`;
  const name = inTab ? turn.agent!.replace(/ in browser$/, "") : turn.agent ?? "Claude";
  // (W3: the model and thinking level this turn runs with, quietly under the name, only as the agent reported them)
  //  (checked again here, as a thread kept from before may hold anything)
  const model = typeof turn.info?.model === "string" && /^[A-Za-z0-9._:\/@[\]-]{1,128}$/.test(turn.info.model) ? turn.info.model : undefined;
  const effort = typeof turn.info?.effort === "string" && /^[a-z0-9]{1,16}$/.test(turn.info.effort) ? turn.info.effort : undefined;
  const info = [h.next && model ? modelWords(model) : model, effort ? `thinking: ${effort}` : undefined].filter(Boolean).join(" · ");
  // (the next UI: beside the name, no line of its own; the model's exact id in its title)
  const beside = h.next && info ? ` <span class="who-info"${model ? ` title="${esc(model)}"` : ""}>${esc(info)}</span>` : "", under = info && !h.next ? `<div class="who-info">${esc(info)}</div>` : "";
  // (the agent's logo: Claude's and Codex's ✳; the next UI's open model in this tab, Pi's mark (its agent loop))
  const kind = /^Codex/.test(name) ? "codex" : /^Claude/.test(name) ? "claude" : h.next && inTab ? "open" : "";
  if (h.next) parts.unshift(answersWhich(thread, turn));
  div.innerHTML = `<div class="who"><span class="avatar" data-agent="${kind}"${kind === "open" ? ` title="${PI_TITLE}"` : ""}>${kind === "open" ? PI_MARK : "✳"}</span>${esc(name)}${beside}${tag ? " " + tag : ""}</div>${under}${turn.above ? `<div class="status above">Earlier steps of this turn load as you scroll up.</div>` : ""}${parts.join("")}${status}${retryLine}`;
  if (h.lost && !turn.outcome) div.classList.add("lost");
  if (h.next) keepDetails(div, scope);
  if (h.next && going) keepNow(div, turn, scope, now, h);
  for (const b of div.querySelectorAll<HTMLButtonElement>("[data-approve]")) {
    b.onclick = () => {
      const card = b.closest<HTMLElement>("[data-attention]")!;
      const v = b.dataset.approve;
      h.answer(card.dataset.attention!, v === "turn" ? "turn" : v === "1", turn.turn_id, card.dataset.instance ?? "");
    };
  }
  // (the box opened under the last message: in view, not under the message box)
  for (const s of div.querySelectorAll<HTMLElement>("details[data-k='meta:tokens'] > summary")) s.addEventListener("click", () => setTimeout(() => s.nextElementSibling?.scrollIntoView({ block: "nearest" })));
  for (const b of div.querySelectorAll<HTMLButtonElement>("[data-artifact]")) {
    b.onclick = () => h.openArtifact(b.dataset.artifact!);
  }
  for (const b of div.querySelectorAll<HTMLButtonElement>("[data-linux]")) b.onclick = (e) => { if (!e.isTrusted) return; if (b.dataset.linux === "terminal") h.linux?.terminal(); else { b.disabled = true; h.linux?.again(turn); } };
  const giveAgain = div.querySelector<HTMLInputElement>(".turn-afresh input");
  if (giveAgain) giveAgain.onchange = () => { giveChoice.set(turn, giveAgain.checked); };
  for (const b of div.querySelectorAll<HTMLButtonElement>("[data-go-back]")) b.onclick = (e) => { if (e.isTrusted) { b.disabled = true; void goBack!.go().finally(() => { b.disabled = false; }); } };
  for (const b of div.querySelectorAll<HTMLButtonElement>("[data-afresh]")) b.onclick = (e) => { if (e.isTrusted) { b.disabled = true; void afresh!.go(giveAgain!.checked).finally(() => { b.disabled = false; }); } };
  for (const b of div.querySelectorAll<HTMLButtonElement>("[data-go-on]")) b.onclick = (e) => { if (e.isTrusted) resume!(); };
  for (const b of div.querySelectorAll<HTMLButtonElement>("[data-stop-turn]")) b.onclick = (e) => { if (e.isTrusted) { b.disabled = true; stop!(); } };
  for (const b of div.querySelectorAll<HTMLButtonElement>("[data-dont]")) b.onclick = (e) => { if (e.isTrusted) { b.disabled = true; void goesOn!().finally(() => { b.disabled = false; }); } };
  for (const b of div.querySelectorAll<HTMLButtonElement>("[data-retry]")) b.onclick = (e) => { if (!e.isTrusted) return; if (b.dataset.retry === "signin") h.signIn?.(turn); else if (b.dataset.retry === "key") h.newKey?.(turn); else h.retry?.(turn, b.dataset.retry === "other", b.dataset.drawn === undefined ? undefined : JSON.parse(b.dataset.drawn)); };
  return div;
}

type Step = ToolCall | "thinking" | "card" | undefined;
/** The end of a running turn, what came since its last words: one line of steps, of whatever they are, the files it changes
 *  and their cards too (which have rows of their own as before once it says more, or ends); and nothing at all where
 *  there's only thinking, or one step that hasn't ended, unless the person opened it. The turn's last line says what goes
 *  on now, so return all the running keys in order. */
function nowAtEnd(parts: string[], steps: Step[], keys: string[], going: boolean, scope: string): string[] {
  const call = (x: Step): x is ToolCall => typeof x === "object";
  let from = parts.length;
  while (going && from > 0 && steps[from - 1]) from--;
  // (what isn't a step of its own outside that end; a card with no step beside it isn't one there either)
  if (!steps.slice(from).some(call)) from = Math.max(from, steps.lastIndexOf("card") + 1);
  for (let i = 0; i < from; i++) { const x = steps[i]; if (x === "card" || (call(x) && leaves(x))) steps[i] = undefined; }
  const at = steps.slice(from);
  const now = at.flatMap((x, i) => call(x) && x.status === "running" ? [keys[from + i]] : []);
  if (!now.length && at.at(-1) === "thinking") now.push(keys[parts.length - 1]);
  if (at.length === 1 && call(at[0]) && now.length && !openChoice.get(`${scope}|${keys[from]}`)) {
    // No second visible row, but Find can still open the command to show its input or live output.
    parts[from] = parts[from].replace("<details ", "<details data-live ");
    steps[from] = undefined;
  } else if (!at.some(call)) {
    for (let i = parts.length - 1; i >= from; i--) if (!openChoice.get(`${scope}|${keys[i]}`)) for (const l of [parts, steps, keys]) l.splice(i, 1);
  }
  return now;
}

/** What each running turn's last line says now: a step only once it has gone on for a second, then for a second at least,
 *  so nothing flashes by. By chat and turn. */
const NOW_MS = 1000;
type Said = {
  started: Map<string, number>;
  want: string | null; since: number;
  shown: string | null; at: number; fallback?: number;
  /** Its words as it began. What came of it may change them. */
  words?: string;
};
const nowSaid = new Map<string, Said>();
const changeAt = (s: Said) => Math.max(s.at + NOW_MS, Math.min(s.since + NOW_MS, s.fallback ?? Infinity));
function nowShown(scope: string, now: string[]): Said {
  const t = performance.now(), want = now[0] ?? null;
  const s: Said = nowSaid.get(scope) ?? { started: new Map(), want, since: t, shown: null, at: -Infinity };
  // A parallel call may already have run for a second by the time the first finishes.
  s.started = new Map(now.map((key) => [key, s.started.get(key) ?? t]));
  if (s.want !== want) { s.want = want; s.since = want ? s.started.get(want)! : t; }
  // Wait for the replacement, including a return to Working, instead of flashing Working between calls.
  // A stream of short calls mustn't leave a finished command's name up indefinitely.
  if (s.shown && s.shown !== want) s.fallback ??= t + 2 * NOW_MS;
  else s.fallback = undefined;
  if (s.shown !== want && t >= changeAt(s) - 5) {
    s.shown = t - s.since >= NOW_MS - 5 ? want : null;
    s.at = t; s.words = undefined; s.fallback = undefined;
  }
  remember(nowSaid, scope, s);
  return s;
}
/** The running turn's last line: what goes on (a click opens it), or that it works; and its figures. */
function nowWords(turn: Turn, s: Said, opens: boolean): string {
  const key = s.shown;
  const t = key?.startsWith("tool:") ? Object.values(turn.tools).find((x) => `tool:${esc(String(x.call))}` === key) : undefined;
  if (!t && !key?.startsWith("think:")) return `<span class="more">Working…${liveWords(turn)}</span>`;
  const words = s.words ??= t ? stepWords(t, true, true) : "Thinking…";
  return (opens ? `<button type="button" class="now" data-now="${key}" title="Show it">${words}</button>` : `<span class="now">${words}</span>`) + `<span class="more">${liveWords(turn)}</span>`;
}
/** That line, as long as its turn's node is in the page: what it says changes by itself after a while (nowShown), and a
 *  click opens what it says. */
function keepNow(div: HTMLElement, turn: Turn, scope: string, now: string[], h: TurnHooks) {
  const line = div.querySelector<HTMLElement>(".status.working");
  if (!line) return;
  const press = () => {
    const b = line.querySelector<HTMLElement>("[data-now]");
    if (b) b.onclick = () => {
      const key = b.dataset.now!, det = [...div.querySelectorAll<HTMLElement>("details")].find((d) => d.dataset.k === key)?.closest<HTMLElement>("details.steps");
      if (det) stepsLine(det, scope).choose(true);
      else if (key.startsWith("tool:")) remember(openChoice, `${scope}|steps:${key.slice(5)}`, true);
      remember(openChoice, `${scope}|${key}`, true);
      h.redraw?.(turn);
    };
  };
  press();
  const again = () => {
    const s = nowSaid.get(scope);
    if (!s || s.shown === s.want) return;
    const t = performance.now(), due = changeAt(s);
    setTimeout(() => {
      if (!div.isConnected) return;
      const was = s.shown;
      // (never from under a press)
      if (!line.matches(":active") && nowShown(scope, now).shown !== was) { const on = line.contains(document.activeElement); line.innerHTML = `<span class="spinner"></span>${nowWords(turn, s, !!h.redraw)}`; press(); if (on) line.querySelector<HTMLElement>("[data-now]")?.focus({ preventScroll: true }); }
      again();
    }, Math.max(30, due - t));
  };
  again();
}

/** Whether a call left something the person should see without opening anything: a file it changed or kept (the words are
 *  the agents' own for it: host/src/agents/tools.ts, web/agents/om). */
const CHANGES = /^(?:wrote|edited|copied|moved|trashed|write|edit|multiedit|notebookedit|copy|move|trash|diff|image)$/i;
const leaves = (t: ToolCall) => (t.tool === DREW && t.status === "error") || !!t.diff || !!t.left?.diff || !!t.saved?.length || (t.status !== "error" && (CHANGES.test(t.tool) || CHANGES.test(t.name ?? "")));
/** A length of time, in short: "0.9 s", "2 min 5 s". */
const secs = (ms: number) => (ms < 59_950 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(Math.round(ms / 1000) / 60)} min ${Math.round(ms / 1000) % 60} s`);
/** The next UI: calls one after the other, with any thinking before, between and after them, made one quiet line in
 *  `parts` ("3 steps, 1 failed · 0.9 s") that opens to their rows. One alone is a line already, except at the end of a running turn,
 *  where more may come: however many there are, and whatever comes between them, it's one line there. */
function foldSteps(parts: string[], steps: Step[], going: boolean, scope: string, byPerson: boolean): void {
  for (let i = parts.length - 1; i >= 0; i--) {
    if (typeof steps[i] !== "object") continue;
    let end = i, from = i;
    while (steps[end + 1]) end++;
    while (from > 0 && steps[from - 1]) from--;
    i = from;
    const calls = steps.slice(from, end + 1).filter((x): x is ToolCall => typeof x === "object");
    // Keep the summary over an open row. Removing it when the reply arrives moves the output being read.
    if (end === from && !(going && end === parts.length - 1) && !openChoice.get(`${scope}|steps:${calls[0].call}`)) continue;
    const n = (s: string) => calls.filter((t) => (s === "error" ? t.status === s : t.status !== "ok" && t.status !== "error" && t.status !== "running")).length;
    const bad = [[n("error"), "failed"], [n(""), byPerson ? "stopped" : "unknown"]].filter(([k]) => k).map(([k, w]) => `, <span class="bad">${k} ${w}</span>`).join("");
    const ms = calls.reduce((sum, t) => sum + (count(t.duration_ms) ?? 0), 0);
    // (its key is its first call's, which stays as more are added)
    parts.splice(from, end + 1 - from, `<details class="steps" data-k="steps:${esc(String(calls[0].call))}"><summary>${calls.length} step${calls.length === 1 ? "" : "s"}${bad}${ms ? ` · ${secs(ms)}` : ""}</summary>${parts.slice(from, end + 1).join("")}</details>`);
  }
}

// What the person opened or closed in a turn, kept as the turn is drawn again (the next UI). A turn's node is rebuilt
// whole whenever anything in it changes (a step starts, output streams, the turn ends), and when the person switches
// chats and back; each disclosure in it (a tool's row, a thinking block, a card's text, the time and token lines) has a
// stable key (data-k: the tool call's id, the part's index, ...), and its open state is the person's choice once they've
// made one, else the default it was drawn with (closed; in the classic view a running tool's row open). An expanded output's
// scroll is kept too. In memory only: for this page's life, at most KEEP_MAX choices.
const KEEP_MAX = 4000;
const openChoice = new Map<string, boolean>();
const scrollAt = new Map<string, number>();
/** a line of steps the person closed: the rows that were in it then */
const shutWith = new Map<string, Set<string>>();
const remember = <V>(m: Map<string, V>, k: string, v: V) => { m.delete(k); m.set(k, v); if (m.size > KEEP_MAX) m.delete(m.keys().next().value!); };
/** A line of steps, as the person left it. Its key is its first call's, and a call still running when the line was opened
 *  can come before that one: so any of its calls' lines say how it is. It's open, too, if a row in it is one the person
 *  opened, unless they closed the line with that row in it. */
function stepsLine(det: HTMLElement, scope: string) {
  const rows = [...det.querySelectorAll<HTMLElement>("details")].map((d) => d.dataset.k ?? ""), lines = rows.filter((k) => k.startsWith("tool:")).map((k) => `${scope}|steps:${k.slice(5)}`);
  const said = lines.filter((k) => openChoice.has(k)), with_ = new Set(said.flatMap((k) => [...(shutWith.get(k) ?? [])]));
  return {
    was: said.some((k) => openChoice.get(k)) || rows.some((k) => openChoice.get(`${scope}|${k}`) && !with_.has(k)) || (said.length ? false : undefined),
    choose(open: boolean) {
      // (each of its calls' lines: a file's row that leaves it makes two of it)
      const shut = new Set(rows);
      for (const k of lines) { shutWith.delete(k); remember(openChoice, k, open); if (!open) remember(shutWith, k, shut); }
    },
  };
}
/** Keep a node's disclosures as the person left them (see above): `scope` is the chat and turn. */
export function keepDetails(root: HTMLElement, scope: string): void {
  // (one without a key of its own: its place among the turn's unkeyed ones, which only grow at the end)
  let n = 0;
  for (const det of root.querySelectorAll<HTMLDetailsElement>("details")) {
    const key = `${scope}|${det.dataset.k ?? `d${n++}`}`;
    const def = det.open;
    const line = det.className === "steps" ? stepsLine(det, scope) : null, was = line ? line.was : openChoice.get(key);
    const choose = line ? line.choose : (open: boolean) => remember(openChoice, key, open);
    if (was !== undefined && was !== det.open) det.open = was;
    // (only the person's toggles count: one from drawing it with its default isn't a choice)
    det.addEventListener("toggle", () => { if (det.open !== def || openChoice.has(key)) choose(det.open); });
    // (known at the press itself, too: "toggle" comes a moment later, and a turn drawn again in between, as an answer
    //  streams, would draw it as it was)
    [...det.children].find((c) => c.tagName === "SUMMARY")?.addEventListener("click", (e) => { if (!e.defaultPrevented) choose(!det.open); });
    // (its own, not those of the rows in a line of steps)
    [...det.querySelectorAll<HTMLElement>("pre")].filter((pre) => pre.closest("details") === det).forEach((pre, i) => {
      const sk = `${key}|${i}`;
      const top = scrollAt.get(sk);
      // (only the person's scrolling of the one in the page counts: not a node's that was taken out (its scroll goes to
      //  0 as it's removed), nor this one's before its place is given back)
      let back = !top;
      pre.addEventListener("scroll", () => { if (back && pre.isConnected) remember(scrollAt, sk, pre.scrollTop); }, { passive: true });
      // (set once it's in the page: the caller puts the node in place right after it's made, so by the end of this task,
      //  before anything is painted; a frame later would be too late for a turn drawn again at every frame, its output
      //  jumping to the top meanwhile)
      const restore = () => { if (pre.isConnected) { pre.scrollTop = top!; back = true; } return back; };
      if (top) queueMicrotask(() => { if (!restore()) requestAnimationFrame(restore); });
    });
  }
}
/** Forget what the person opened (tests). */
export function forgetDetails(): void { openChoice.clear(); scrollAt.clear(); shutWith.clear(); }

/** A card's buttons: a web card's three (for this turn, this request, Deny), two, or Deny alone, as it was admitted;
 *  any other card's Allow and Deny. Deny is set apart (att-deny), so on a phone it stands alone below the others. */
function attButtons(a: Attention): string {
  const deny = `<button class="att-deny" data-approve="0">${esc(a.deny || "Deny")}</button>`;
  if (a.buttons === "deny") return deny;
  const allow = `<button class="primary" data-approve="1">${esc(a.allow || "Allow")}</button>`;
  // (the primary style on Allow this request: the narrowest grant is the default-looking answer)
  if (a.buttons === "three" && a.turn_label) return `<button data-approve="turn">${esc(a.turn_label)}</button>${allow}${deny}`;
  return allow + deny;
}

/** A step's words while it runs ("Ran Python": "Running Python"). */
const DOING: Record<string, string> = { Ran: "Running", Read: "Reading", Wrote: "Writing", Edited: "Editing", Listed: "Listing", Opened: "Opening", Searched: "Searching", Checked: "Checking", Fetched: "Fetching", Drew: "Drawing", Looked: "Looking" };
const doing = (name: string) => { const [first] = name.split(" ", 1); return Object.hasOwn(DOING, first) ? DOING[first] + name.slice(first.length) : name; };
/** What a step is, on its row, and on a running turn's last line (`now`). */
function stepWords(t: ToolCall, next: boolean, now = false): string {
  // (the next UI: a Python call without a line of its own says its code's; no empty code chip, which drew as a dash:
  //  "Ran Python —")
  const line = next && !t.summary?.trim() ? codeLine(toolInput(t.tool, t.name, t.input)) : t.summary ?? "";
  const chip = next && !line ? "" : ` <code>${esc(line)}</code>`;
  return t.tool === "terminal" ? `${now ? "Running " : ""}<code>${esc(t.summary ?? t.name ?? "")}</code>` : `${esc(now ? doing(t.name ?? t.tool).replace(/^Running command$/, "Running") : next && t.status === "running" ? doing(t.name ?? t.tool) : t.tool === DREW && t.status !== "ok" ? "Picture" : t.name ?? t.tool)}${chip}`;
}
export function toolHtml(t: ToolCall, next = false, part?: number, byPerson = false): string {
  const stopped = byPerson && t.status === "unknown";
  const icon = Object.hasOwn(TOOL_ICON, t.tool) ? TOOL_ICON[t.tool] : "•";
  const mark = t.status === "running" ? `<span class="spinner"></span>` : t.status === "ok" ? `<span class="ok">✓</span>` : `<span class="bad">${stopped ? "■" : t.status === "unknown" ? "?" : "✗"}</span>`;
  // (the next UI: one mark a row, what kind of step it was or, while it runs or if it failed, that)
  const state = !next ? `${mark}<span class="ti">${icon}</span>` : t.status === "ok" ? `<span class="ti">${icon}</span>` : mark;
  const ran = next ? toolInput(t.tool, t.name, t.input) : undefined;
  const label = stepWords(t, next);
  const meta = [stopped ? "stopped" : t.status !== "running" && t.status !== "ok" ? cls(t.status, TOOL_STATUSES) : "", count(t.duration_ms) !== undefined ? `${(count(t.duration_ms)! / 1000).toFixed(1)} s` : ""].filter(Boolean).join(" · ");
  // (what it ran (a Python call's code), then what came back; its leading blank lines dropped: a model's code may start
  //  with some, and a pre's first newline is lost anyway)
  // (what isn't here is asked for as the row is opened (page/left-out.ts); the first letters of a long code are for its line)
  const input = t.left?.in ? "" : ran?.trim() ? `<pre class="in">${esc(ran.replace(/^(?:[ \t]*(?:\r\n|\n|\r))+/, ""))}</pre>` : "";
  const body = input + (t.left ? `<p class="left-out" data-call="${esc(String(t.call))}" data-seqs="${[t.left.in, t.left.out].filter(Boolean).join()}">Loading…</p>` : t.diff ? diffHtml(t.diff.before, t.diff.after) : t.output ? `<pre class="out">${esc(asText(t.output))}${t.body_cut ? "\n… (cut)" : ""}</pre>` : "");
  // (the classic view: open while it runs, so its output streams in view; closed once it's done)
  return `<details class="tool ${cls(t.status, TOOL_STATUSES)}"${next ? ` data-k="tool:${esc(String(t.call))}"` : ""}${part !== undefined ? ` data-part="${part}"` : ""}${t.status === "running" && !next ? " open" : ""}><summary>${state}${label}${meta ? `<span class="meta">${esc(meta)}</span>` : ""}</summary>${body}</details>`;
}

/** The picture a call drew, under its row, in a box of its own size before it's there: a click opens it beside. */
function drawnHtml(t: ToolCall, get: NonNullable<TurnHooks["picture"]>): string {
  const p = pictureOf(t.picture);
  if (!p) return "";
  const it = get(p.path), what = esc(t.summary?.trim() || "A picture the agent drew");
  return `<button type="button" class="drawn" data-picture="${esc(p.path)}" title="Open it beside the chat" style="--w:${p.w};--h:${p.h}">${it ? `<img src="${esc(it.url)}" alt="${what}">` : `<span role="img" aria-label="${what}">${iconHtml("image")}</span>`}</button>`;
}

const isText = (a: Artifact) => a.kind === "code" && /\.(txt|log|csv|tsv)$/i.test(a.path ?? a.title);
export const artifactIconName = (a: Artifact): IconName => (a.kind === "markdown" ? "document" : a.kind === "diff" ? "diff" : a.kind === "notebook" ? "notebook" : a.kind === "board" ? "board" : isText(a) ? "file" : a.path && fileIcon(a.path) !== "file" ? fileIcon(a.path) : "code");
/** …as HTML */
export const artifactIcon = (a: Artifact): string => iconHtml(artifactIconName(a));
export function artifactLabel(a: Artifact) {
  return a.kind === "markdown" ? "Document" : a.kind === "diff" ? "Changes" : a.kind === "notebook" ? "Notebook" : a.kind === "board" ? "Board" : /\.pdf$/i.test(a.path ?? "") ? "PDF" : isText(a) ? "Text" : `Code${langOf(a.lang) ? ` · ${esc(langOf(a.lang)!)}` : ""}`;
}

/** The largest table a diff here makes, in (removed-side lines × added-side lines) of its changed middle: the notebook
 *  merge's bound (TEXT_DIFF_PRODUCT_LIMIT, web/notebook/text-overlap.ts). */
export const DIFF_PRODUCT_LIMIT = 4_000_000;
export const DIFF_TOO_LARGE = "Too many changed lines to compare here: the old lines are shown removed, then the new ones added.";

// A line diff (longest common subsequence). The common head and tail are taken first, in linear time; the changed
// middle's table is admitted only within DIFF_PRODUCT_LIMIT, counted before anything is allocated, so no diff an agent
// sends can stall the page. Past it, the middle is shown whole, removed then added, with a note: still the change,
// only not the shortest way to show it.
export function diffHtml(before: string, after: string): string {
  const a = before.split("\n"), b = after.split("\n");
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const X = a.slice(p, a.length - s), Y = b.slice(p, b.length - s);
  const n = X.length, m = Y.length;
  const rows: string[] = a.slice(0, p).map((l) => `<div class="dl"> ${esc(l)}</div>`);
  const del = (l: string) => rows.push(`<div class="dl del">-${esc(l)}</div>`), add = (l: string) => rows.push(`<div class="dl add">+${esc(l)}</div>`);
  if (n > 0 && m > 0 && n * m > DIFF_PRODUCT_LIMIT) {
    rows.push(`<div class="dl note">${esc(DIFF_TOO_LARGE)}</div>`);
    X.forEach(del);
    Y.forEach(add);
  } else if (n > 0 && m > 0) {
    // (one flat table, (n + 1) x (m + 1), row i at i * w: memory in proportion to the admitted product, however skewed)
    const w = m + 1, L = new Int32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = X[i] === Y[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      // (a removed line before an added one, as git shows them)
      if (i < n && j < m && X[i] === Y[j]) rows.push(`<div class="dl"> ${esc(X[i++])}</div>`), j++;
      else if (i < n && (j === m || L[(i + 1) * w + j] >= L[i * w + j + 1])) del(X[i++]);
      else add(Y[j++]);
    }
  } else {
    X.forEach(del);
    Y.forEach(add);
  }
  for (const l of a.slice(a.length - s)) rows.push(`<div class="dl"> ${esc(l)}</div>`);
  return `<div class="diff">${rows.join("")}</div>`;
}
// (C12: the turn's time and tokens, each a click away from more: when it ran (absolute, and how long ago), and the
//  tokens by kind: new input, read from the cache, written to the cache, output; in the next UI, the box of use-box.ts)
function turnMeta(turn: Turn, next = false, place?: string): string {
  const sub = next && subscriptionHtml(turn, place);
  // (each count as a number, 0 when missing or malformed: a usage without, say, its input count still shows, as before)
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0);
  const raw = turn.usage!;
  const u = { input_tokens: num(raw.input_tokens), output_tokens: num(raw.output_tokens), ...(raw.cache_read_tokens !== undefined ? { cache_read_tokens: num(raw.cache_read_tokens) } : {}), ...(raw.cache_write_tokens !== undefined ? { cache_write_tokens: num(raw.cache_write_tokens) } : {}) };
  // (the turn's own time: a model's download and load onto this browser's GPU are said on its card, not counted here)
  const secs = ((turn.finished ?? 0) - turn.started - (next ? num(turn.prep_ms) : 0)) / 1000;
  const fmt = (n: number) => num(n).toLocaleString();
  const total = u.input_tokens + u.output_tokens + (u.cache_read_tokens ?? 0) + (u.cache_write_tokens ?? 0);
  const when = new Date(turn.started);
  const ago = (() => { const s = Math.max(0, (Date.now() - turn.started) / 1000); return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; })();
  const rows = [["New input", u.input_tokens], ...(u.cache_read_tokens !== undefined ? [["Read from cache", u.cache_read_tokens]] : []), ...(u.cache_write_tokens !== undefined ? [["Written to cache", u.cache_write_tokens]] : []), ["Output", u.output_tokens]] as [string, number][];
  const time = secs > 0 ? `<details class="meta"${next ? ` data-k="meta:time"` : ""}><summary>${secs.toFixed(1)} s</summary><span>Started ${esc(when.toLocaleString())} (${ago})${turn.finished ? `, ended ${esc(new Date(turn.finished).toLocaleTimeString())}` : ""}${sub ? `<br>Subscription · ${sub}` : ""}</span></details> · ` : "";
  // (the next UI: how fast the model read and wrote, where it's known (a model on this browser's GPU most of all), and
  //  what the turn cost, as its provider reported)
  const usd = next && typeof raw.cost_usd === "number" && Number.isFinite(raw.cost_usd) && raw.cost_usd >= 0 ? raw.cost_usd : undefined;
  const cost = usd !== undefined ? ` · <span class="cost" title="What this turn cost, as its provider reported">$${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2)}</span>` : "";
  const tps = (x: number) => (x >= 100 ? Math.round(x).toLocaleString() : x.toFixed(1));
  const pt = next ? num(raw.prefill_tps) : 0, dt = next ? num(raw.decode_tps) : 0;
  // (each its own piece, so a narrow chat wraps between them rather than cutting the second off)
  const speed = [pt ? `input ${fmt(u.input_tokens)} at ${tps(pt)} tok/s` : "", dt ? `output ${fmt(u.output_tokens)} at ${tps(dt)} tok/s` : ""].filter(Boolean).map((x) => ` · <span class="speed" title="How fast the model read its input and wrote its output">${x}</span>`).join("");
  return `<div class="status done">${time}<details class="meta"${next ? ` data-k="meta:tokens"` : ""}><summary>${fmt(total)} tokens</summary>${next ? useBox(turn, secs > 0 ? `${secs.toFixed(1)} s` : "", place) : `<span>${rows.map(([k, v]) => `${k}: ${fmt(v)}`).join(" · ")}</span>`}</details>${speed}${cost}</div>`;
}

/** The Working line's live figures: a streaming model's speed and tokens so far; a model that answers all at once,
 *  "generating" and for how long; nothing while a tool runs (and nothing for an agent that doesn't say). */
export function liveWords(turn: Turn): string {
  const l = turn.live;
  if (!l || l.phase === "tool") return "";
  const secs = typeof l.ms === "number" ? `${Math.round(l.ms / 1000)} s` : "";
  if (l.phase === "streaming") return esc([l.tps ? `${l.tps >= 100 ? Math.round(l.tps) : l.tps.toFixed(1)} tok/s` : "", l.tokens ? `${l.tokens.toLocaleString()} tokens` : ""].filter(Boolean).map((x) => ` · ${x}`).join(""));
  return esc(` · ${l.phase === "generating" ? "generating" : l.phase === "credit" ? "waiting for your OpenRouter credit: other requests on it still run" : "waiting for the model"}${secs ? ` · ${secs}` : ""}`);
}

/** What a host from before it waited for its agent's program says while it installs it. */
const OLD_INSTALL = /^Couldn't start (Claude Code|Codex): \1 isn't installed here \(or /;
/** An agent's program being installed on its host: what it is, how far (its size first of all), and a bar. Its lines are
 *  the same height from start to end, so nothing below it moves. */
function installHtml(p: Extract<Turn["parts"][number], { kind: "prep" }>, stopped: boolean): string {
  if (stopped) return `<div class="model-prep stopped" data-prep="stopped">Stopped before ${esc(p.program!)} was installed: it didn't get your message.</div>`;
  const amount = (n: number) => n < 1000 ? `${n} B` : n < 1e6 ? `${Math.floor(n / 1000)} kB` : `${Math.round(n / 1e6)} MB`;
  const frac = !p.unpack && p.done !== undefined && p.total ? Math.min(1, p.done / p.total) : undefined;
  const far = p.unpack || p.done === undefined ? "" : !p.total ? amount(p.done)
    : `${Math.floor(frac! * 100)}% · ${!p.done || p.done >= 1e6 ? Math.round(p.done / 1e6) : amount(p.done)} of ${amount(p.total)}`;
  const what = `${p.unpack ? "Installing" : "Downloading"} ${p.program}`;
  return `<div class="model-prep install" data-prep="${p.unpack ? "unpack" : "install"}"><div class="prep-line"><b class="prep-text">${esc(what)}</b><span class="prep-far">${far}</span></div><progress aria-label="${esc(what)}"${frac === undefined ? "" : ` max="1" value="${frac.toFixed(4)}"`}></progress></div>`;
}
/** What a turn of Claude's or Codex's in this tab says that ended because its page did: what went on then, and after two such
 *  in a row, whose pages the browser ended itself, what may be the matter. "": it ended some other way. */
function reloaded(thread: Thread, turn: Turn): string {
  const who = /^(Claude|Codex)\b.* in browser$/.exec(turn.agent ?? "")?.[1];
  if (!who || !turn.here || !turn.left) return "";
  const p = turn.parts.find((x) => x.kind === "prep"), prep = p?.kind === "prep" && p.linux && p.state === "load" ? p : null, t = prep?.text ?? "";
  const on = !prep ? `${who} was at work` : prep.linux!.waits ? "it waited for your sign-in" : prep.linux!.turns ? "it waited for another chat's turn to end" : prep.linux!.first ? `${who} was being installed` : /^(Starting|Getting) (Claude|Codex)/.test(t) ? `${who} was starting` : "Linux was starting";
  const before = thread.entries.slice(0, thread.entries.indexOf(turn)).findLast((e): e is Turn => e.kind === "turn");
  const phone = typeof navigator !== "undefined" && /iPhone|iPad|Android/.test(navigator.userAgent);
  return `This page was loaded again while ${on}.${turn.cutOff && before?.cutOff ? ` That is twice in a row. ${phone ? `This phone may not have enough memory for Linux and ${who}. It works on a computer.` : `This browser may not have enough memory for Linux and ${who}. Closing other tabs may help.`}` : ""}`;
}
/** How long Linux may say nothing new before the card says so (`slow`: at a step that never does). */
const QUIET_MS = 20_000, QUIET_SLOW_MS = 60_000;
const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const quietWords = (ms: number, slow = false) => (slow ? `This step has taken ${Math.floor(ms / 1000)} seconds so far. On a slow connection or device it can take some minutes.` : `Nothing has moved for ${Math.floor(ms / 1000)} seconds.`);
/** Linux and an agent's program getting ready in this tab: what happens now, how far where that's known, how long it has taken,
 *  and what the person can do if nothing moves. Its time goes on by tickPrep. `mine`: this tab runs it: of another's, what it said
 *  as the chat was last kept, so never that nothing moves, and nothing to press. */
function linuxHtml(p: Extract<Turn["parts"][number], { kind: "prep" }>, stopped: boolean, started: number, mine: boolean): string {
  if (stopped) return `<div class="model-prep stopped" data-prep="stopped">${esc(p.text)} · stopped</div>`;
  const l = p.linux!, now = Date.now(), at = Number(l.at) || now, asks = !!l.waits || !!l.turns || !mine, still = asks ? 0 : now - at, quiet = still >= (l.slow ? QUIET_SLOW_MS : QUIET_MS);
  const terminal = `<button type="button" class="retry" data-linux="terminal">Show the terminal</button>`;
  const bar = l.waits ? "" : `<progress aria-label="${esc(p.text)}"${p.frac === undefined ? "" : ` max="1" value="${p.frac.toFixed(4)}"`}></progress>`;
  return `<div class="model-prep linux" data-prep="linux" data-started="${Number(started) || now}" data-at="${asks ? 0 : at}"${l.slow ? " data-slow" : ""}><div class="prep-line">${l.waits ? "" : `<span class="spinner"></span>`}<span class="prep-text" role="status">${esc(p.text)}</span><span class="prep-far">${clock(now - started)}</span></div>${bar}` +
    (l.first ? `<small class="prep-note">Only the first time: after that it starts in seconds.</small>` : "") +
    (!mine ? `<small class="prep-note">In another tab of this browser.</small>` : l.turns ? "" : l.waits ? `<div class="retry-row">${terminal}</div>` : `<div class="prep-quiet"${quiet ? "" : " hidden"}><span role="status">${quiet ? quietWords(still - still % 10_000, l.slow) : ""}</span><div class="retry-row">${terminal} <button type="button" class="retry" data-linux="again">Try again</button></div></div>`) + `</div>`;
}
/** The time on the cards of Linux getting ready in `root`, and that nothing has moved: in place, so a button stays under the
 *  finger that is on it. */
export function tickPrep(root: ParentNode, now = Date.now()) {
  for (const c of root.querySelectorAll<HTMLElement>('[data-prep="linux"]')) {
    c.querySelector(".prep-far")!.textContent = clock(now - Number(c.dataset.started));
    const at = Number(c.dataset.at), q = c.querySelector<HTMLElement>(".prep-quiet");
    if (!at || !q) continue;
    const still = now - at, quiet = still >= ("slow" in c.dataset ? QUIET_SLOW_MS : QUIET_MS);
    if (q.hidden === quiet) q.hidden = !quiet;
    if (quiet) q.firstElementChild!.textContent = quietWords(still - still % 10_000, "slow" in c.dataset);
  }
}
const GB = (n: number) => `${(n / 1e9).toFixed(2)}\u00a0GB`;
/** A model getting ready on this browser's GPU: its one line and a bar while it downloads and loads; then one quiet line
 *  (ready, how long, downloaded or loaded from this browser); or what went wrong. `stopped`: its turn ended (or its agent
 *  is gone) before it was ready: how far it got, and nothing that moves. */
export function prepHtml(p: Extract<Turn["parts"][number], { kind: "prep" }>, stopped = false, started = 0, mine = true): string {
  if (p.state === "ready") return `<div class="model-prep ready" data-prep="ready">${esc(p.text)}</div>`;
  // (a question, not an error: its buttons are under it)
  if (p.state === "failed" && p.asks !== undefined) return `<div class="model-prep asks" data-prep="asks">${esc(p.text)}</div>`;
  if (p.state === "failed") return `<div class="model-prep failed" data-prep="failed" role="alert">${esc(p.text)}</div>`;
  if (p.linux) return linuxHtml(p, stopped, started, mine);
  if (p.program) return installHtml(p, stopped);
  // (how far: the bytes where they're said, else the fraction)
  const total = p.state === "download" && p.total ? p.total : 0;
  const byBytes = total > 0 && p.done !== undefined;
  const frac = byBytes ? Math.min(1, p.done! / total) : p.frac;
  const bytes = byBytes ? ` · ${GB(p.done!)} of ${GB(total)}` : p.frac !== undefined ? ` · ${Math.round(p.frac * 100)}%${total ? ` of ${GB(total)}` : ""}` : total ? ` · ${GB(total)}` : "";
  if (stopped) return `<div class="model-prep stopped" data-prep="stopped">${esc(p.text)}${esc(bytes)} · stopped</div>`;
  const bar = typeof frac === "number" && Number.isFinite(frac) ? `<progress max="1" value="${frac.toFixed(4)}"></progress>` : `<progress></progress>`;
  const sub = p.state === "download" ? `<small>once; kept in this browser</small>` : "";
  return `<div class="model-prep" data-prep="${cls(p.state, ["download", "load", "shaders"])}"><div class="prep-line"><span class="spinner"></span><span class="prep-text">${esc(p.text)}${esc(bytes)} ${sub}</span></div>${bar}</div>`;
}
