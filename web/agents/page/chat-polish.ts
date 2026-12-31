// The Agents page (web/agents/page.ts): the next UI's chat polish (page landing N6a), the prototype's, under ?ui=next
// only: a copy button on code blocks (copy-code.ts); Retry, and Retry with another model, on a failed or interrupted
// turn; a chat's Clone… and Clear context… (chat-clone.ts, chat-clear.ts; "/clear" in the composer); and which Escape
// may stop a running turn. In the classic UI nothing here runs, and the page is as it was.
import { installOf, type Thread, type Turn, type UserEntry } from "../../workspace/agent-chat/events";
import { messageKey } from "../../workspace/agent-chat/preface";
import type { TurnHooks } from "../../workspace/agent-chat/view";
import { cloneDialog, clonePreamble, openFilesOf, type CloneOpts } from "../chat-clone";
import { clearDialog } from "../chat-clear";
import { mountCopyCode } from "../copy-code";
import { leftWords, tabsOfClone } from "../om/folder";
import { forgetTraining } from "../om/kept-for";
import type { OMThread } from "../om/label";
import { aboutChat } from "./chat-about";
import { ranHere } from "./connection";
import { toast } from "./dom";
import { mountFoldCode } from "./fold-code";
import { offerLinuxClaude } from "./linux";
import { chooseOpenModel, hasOpenModel } from "./open-models";
export { otherKey, refusedNow } from "./open-models";
import { lastOpen, mayLeaveThread } from "./pane";
import { renderAll } from "./render";
import { agentName, current, isRunning, save, session, state } from "./session";
import { addMarker } from "./sidebar";
import { chatMemory, setChatMemory } from "./global";
import { copyPlaces } from "./may-use";
import { GO_ON } from "../../workspace/agent-chat/turn-end";
import { megabytes } from "./host-ready";
import { LINUX_PROTO, editor, hostAgents, linuxClaude, linuxOf, pageAgent, setOpenArtifact } from "./state";
import { DEMO, uiNext } from "./ui-flag";

/** Once, as the page starts (the next UI): the copy button over code blocks, and long ones folded. */
export function mountChatPolish() {
  if (uiNext()) mountCopyCode((s) => toast(s, 4000));
  mountFoldCode();
}

// ---- Retry (a failed or interrupted turn): the person's message it answered, sent again as a new turn below

const asksIt = (e: UserEntry | Turn): e is UserEntry => e.kind === "user" && !e.marker && e.mode !== "note";
/** The person's message a turn answered, as the turn says. One kept from before turns said it: the only message sent
 *  between it and the turn before it; with none there (one still queued was never sent), or more than one (some were
 *  queued behind another turn), not known: null. A steer the agent queued had a turn of its own; one whose fate isn't
 *  known may have. */
function messageOf(t: Thread, turn: Turn): UserEntry | null {
  if (turn.answers !== undefined) return t.entries.find((e): e is UserEntry => asksIt(e) && messageKey(e.id) === messageKey(turn.answers!)) ?? null;
  let one: UserEntry | null = null;
  for (let k = t.entries.indexOf(turn) - 1; k >= 0; k--) {
    const e = t.entries[k];
    if (e.kind === "turn") { if (e.retried) continue; break; }
    if (!asksIt(e) || e.mode === "queued" || (e.mode === "steer" && (e.receipt === "delivered" || e.receipt === "rejected"))) continue;
    if (one || (e.mode === "steer" && e.receipt !== "queued")) return null;
    one = e;
  }
  return one;
}
/** Whether its host has this turn's message still, its agent having had nothing of it. */
const kept = (turn: Turn) => installOf(turn) === "failed" || !!turn.error?.waits;
/** What a button under a host's turn said as it was drawn: whose the message will be, and whether that's a yes to installing
 *  it. A press goes by this, whatever the chat was given since. `none`: no model is chosen, so it goes nowhere yet. */
export type Drawn = { to?: { agent: string; model?: string }; install?: true; none?: true };
/** Whether what was said to go to `a` goes to `b` too: the same agent, and of the open models the same one. */
const sameOne = (a: Drawn["to"], b: Drawn["to"]) => a?.agent === b?.agent && (a?.agent !== "open" || (a.model ?? "") === (b?.model ?? ""));
/** The buttons under such a turn: its agent's program installed, its size said, or tried again; another model chosen; or, once
 *  one is, the message given to it, with which it is and whose it will be. */
function keptRow(t: Thread, turn: Turn): ReturnType<typeof retryableOf> {
  const now = hostAgents!.insteadOf(t.id, turn), to = hostAgents!.whose(t.id);
  const prep = turn.parts.find((p) => p.kind === "prep"), asks = prep?.kind === "prep" ? prep.asks : undefined;
  // (all that no agent has had since the last turn that ran, and what is queued since before it: they go together. An answer
  //  goes only with the turn that failed with it: after another its question is open again)
  const ran = (x: UserEntry | Turn): x is Turn => x.kind === "turn" && !kept(x), had = new Set(t.entries.filter(ran).map((x) => x.turn_id)), last = t.entries.findLastIndex(ran);
  const own = (x: UserEntry) => x.in_turn === turn.turn_id;
  const all = t.entries.filter((x, i): x is UserEntry => asksIt(x) && !x.closed && (i > last || own(x) || x.mode === "queued") && !x.unsent && !x.doubt && x.receipt !== "delivered" && x.receipt !== "rejected" && !had.has(x.in_turn ?? "") && !(x.answers !== undefined && x.in_turn && !own(x)));
  // (what failed was an answer, its question closed since, and nothing waits behind it: there's nothing to give anybody)
  if (!all.length && messageOf(t, turn)?.closed) return null;
  if (!now) return { other: true, others: "Another model…", words: asks === undefined ? "Try again" : asks ? `Install it (${megabytes(asks)})` : "Install it", drawn: { to } satisfies Drawn };
  // (an answer whose own turn failed goes by the button alone: a next message leaves it, its question open to be answered. One
  //  that waits behind goes with the next message, as any)
  const first = all[0] ?? messageOf(t, turn), answer = all.some((x) => x.answers !== undefined && own(x)) || (!all.length && first?.answers !== undefined);
  const text = (first?.text ?? "").replace(/\s+/g, " ").trim(), more = Math.max(0, all.length - 1);
  const what = `${text ? `“${text.length > 80 ? `${[...text].slice(0, 80).join("")}…` : text}”` : "Your message"}${more ? ` and ${more} more` : ""} ${more ? "wait" : "waits"} here.`;
  if (to?.agent === "open" && !to.model) return { other: false, words: "Choose a model…", says: `${what} No model is chosen yet.`, drawn: { none: true } satisfies Drawn };
  return { other: true, others: "Another model…", words: `Send it to ${now.name}${now.size ? ` and install it (${megabytes(now.size)})` : ""}`, says: `${what} ${now.name} gets ${more ? "them" : "it"} once you say so${answer ? "" : ", or with your next message"}.`, drawn: { to, ...(now.size ? { install: true as const } : {}) } satisfies Drawn };
}
/** Retry is offered on the latest exchange's failed or interrupted turn (a later message of the person's, or a later
 *  turn, has moved on), where the chat's agent runs in this page, or on a host that's connected; with "another model"
 *  where that agent is an open model in this page. `again`: the person tries a turn again that waits still: what they wrote behind
 *  it goes on waiting, behind the new one. */
export function retryableOf(t: Thread, turn: Turn, again = false): ReturnType<NonNullable<TurnHooks["retryable"]>> {
  if (!uiNext()) return null;
  const onHost = !!hostAgents?.has(t.id);
  // (an agent's program that couldn't be installed on its host, or isn't signed in there: the host has the message, and
  //  runs it once it is)
  if (onHost && kept(turn)) return !turn.parts.some((p) => p.kind === "prep" && p.back) && t.entries.findLast((e) => e.kind === "turn") === turn ? keptRow(t, turn) : null;
  const e = messageOf(t, turn);
  // (an answer to a question isn't said again without it: the question is open again if its agent never had it)
  if (!e || !(onHost ? !e.answers && hostAgents!.mayResend(t.id) : session.canRetry(t))) return null;
  const i = t.entries.indexOf(turn);
  const after = t.entries.slice(i + 1);
  if (after.some((e) => e.kind === "turn" || (asksIt(e) && !(again && e.mode === "queued")))) return null;
  // (its open model was taken off its host: tried again, it would only say so again)
  if (onHost && hostAgents!.modelGone(t.id, turn)) return { other: false, words: "Choose another model…" };
  const drawn = onHost ? { drawn: { to: hostAgents!.whose(t.id) } satisfies Drawn } : {};
  // Only the agent's own work shows it got the task. Installing its program or queuing a correction doesn't.
  // Once the context is gone, Retry can still send the task again.
  if (onHost && turn.cut?.by === "person" && turn.parts.some((p) => p.kind !== "prep" && p.kind !== "steer")
    && !after.some((e) => e.kind === "user" && e.marker === "context-cleared")) return { other: false, ...drawn, goOn: () => {
    if (!turn.retried && retryableOf(t, turn)?.goOn) void hostAgents?.resend(t.id, GO_ON);
  } };
  return { other: !onHost && hasOpenModel(t.id), ...drawn };
}
/** Retry: with another model, the picker first (its Cancel retries nothing); then the message sent again. A host keeps its
 *  chats' logs: there it's a message like any other, below. `drawn`: what the button said (Drawn). */
export async function retryTurn(t: Thread, turn: Turn, other: boolean, again = false, drawn: Drawn = {}) {
  if (hostAgents?.has(t.id) && kept(turn)) return other || drawn.none ? hostAgents.settings(t.id) : hostAgents.retry(t.id, turn, !!drawn.install, drawn.to);
  const had = messageOf(t, turn);
  if (!had || !retryableOf(t, turn, again)) {
    // (pressed as something came after it: what its button offered is there still, or why it isn't done is said)
    if (hostAgents?.has(t.id) && hostAgents.modelGone(t.id)) return hostAgents.settings(t.id);
    if (had && t.entries.slice(t.entries.indexOf(turn) + 1).some((e) => e.kind === "turn" || asksIt(e))) toast("Not sent again: this chat has gone on since.", 5000);
    return;
  }
  // (the chat has another by now, chosen as the button was pressed: that one gets nothing unasked)
  if (hostAgents?.has(t.id) && drawn.to && !sameOne(drawn.to, hostAgents.whose(t.id))) { renderAll(); return void toast("Not sent: this chat has another model now. Press again to send it there.", 6000); }
  if (hostAgents?.has(t.id)) return hostAgents.modelGone(t.id) ? hostAgents.settings(t.id) : hostAgents.resend(t.id, had.text);
  if (other && !(await chooseOpenModel(t))) return;
  // (the turn and its message as the chat has them now: another tab may have written in it, or deleted it, meanwhile)
  const now = t.entries.find((x): x is Turn => x.kind === "turn" && x.turn_id === turn.turn_id), e = now && messageOf(t, now);
  if (!e || session.chat(t.id) !== t || !retryableOf(t, now, again)) return;
  if (session.retry(t, e)) { now.retried = true; save(); renderAll(); }
}

// ---- Clear context (chat-clear.ts): the confirm, then the agent fresh, and the line in the log

/** The chat's agent in this page, in words, if it can be cleared from here (an open model; an agent in browser). */
function clearableAgent(t: Thread): string | null {
  return pageAgent?.label(t.id) ?? (LINUX_PROTO ? linuxOf(t.id)?.short ?? null : null);
}
/** Whether a chat's ⋯ offers Clear context…: its agent is in this page and has answered in it. */
export const clearable = (t: Thread) => uiNext() && !!clearableAgent(t) && t.entries.some((e) => e.kind === "turn");

export async function clearContext(t: Thread) {
  if (hostAgents?.has(t.id)) return hostAgents.clear(t.id);
  // (typed as the page starts: the agents of this browser are made once its files are open, or here, so the chat's is known)
  if (LINUX_PROTO && !clearableAgent(t)) await offerLinuxClaude();
  const who = clearableAgent(t);
  if (!who) {
    toast(session.marked(t) ? `${agentName()} on your computer keeps its own session: start a new chat for a fresh one.` : "This chat has no agent of its own yet: nothing to clear.", 5000);
    return;
  }
  // (a turn in another tab goes on, and only that tab can stop it: a line put in now would stand above its answer)
  const elsewhere = () => session.busyElsewhere(t) && (toast("This chat's agent is working in another tab. Stop it there, or clear once it's done.", 6000), true);
  if (elsewhere()) return;
  const got = await clearDialog({ about: aboutChat(t.id), agent: who, host: null, sensors: null, running: isRunning(t) });
  if (!got || elsewhere()) return;
  const clear = () => {
    // (an open model's context is cut at the line itself (om/open-model.ts historyOf), and a clone's summary not yet
    //  given goes; an agent in browser forgets its session)
    if (pageAgent?.has(t.id)) delete (t as OMThread).openModel?.preamble;
    else linuxClaude?.clear?.(t.id);
    addMarker(t, "context-cleared", `Context cleared · ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${pageAgent?.has(t.id) ? leftWords(t) : ""}`, session.queues.get(t.id));
  };
  // (stopped first: cleared as its turn ends, before a message waiting in the queue is answered)
  if (!got.stop) clear();
  else if (!(await session.stopThen(t, clear))) toast("It didn't stop: try again in a moment.", 5000);
}

// ---- Clone (chat-clone.ts): the dialog, then the clone made here and shown

const settingsWords = (t: Thread): string => {
  const m = (t as OMThread).openModel;
  if (m) return [`temperature ${m.temperature ?? 0}`, m.maxSteps === 0 ? "no step limit" : m.maxSteps ? `at most ${m.maxSteps} steps` : ""].filter(Boolean).join(" · ");
  if (LINUX_PROTO && linuxOf(t.id)) {
    try { const c = JSON.parse(localStorage.getItem(`lp-chat-${t.id}`) ?? "{}"); return [c.model ? `model ${c.model}` : "", c.effort ? `thinking ${c.effort}` : ""].filter(Boolean).join(" · "); } catch {}
  }
  return "";
};
const agentWords = (t: Thread): string =>
  pageAgent?.label(t.id) ?? (LINUX_PROTO && linuxOf(t.id) ? `${linuxOf(t.id)!.short} in your browser` : session.marked(t) ? `${agentName()} on your computer` : ranHere(t) ? `${ranHere(t)} in your browser` : DEMO ? "The scripted preview" : "None yet");

/** A chat's ⋯ ▸ Clone…: the dialog, then the clone shown. */
export async function cloneChat(t: Thread) {
  const id = await cloneDialog(t, {
    about: aboutChat(t.id),
    hostOf: () => null,
    agentWords,
    settingsWords,
    nextHandle: (h) => h,
    sensorsOf: () => null,
    // (a summary goes with the first message to an agent in this page; the paired agent keeps its own conversation)
    summarizes: (x) => !!pageAgent?.has(x.id) || (LINUX_PROTO && !!linuxOf(x.id) && !!linuxClaude?.setPreamble),
    make: async (x, o) => makeClone(x, o),
    toast,
  });
  if (!id) return;
  // (the chat shown is left as New chat leaves it: a running cell stopped only if the person says so; else the clone
  //  waits in the list)
  if (!(await mayLeaveThread())) { renderAll(); return; }
  state.current = id;
  setOpenArtifact(lastOpen(current()));
  save();
  renderAll();
  editor.focus();
}
/** The clone itself, in this browser: a new chat with the same files open and the same agent's settings (an open
 *  model's, never its transcript; an agent in browser's), never its log. */
function makeClone(t: Thread, o: CloneOpts): { id: string } {
  const files = openFilesOf(t);
  const was = state.current;
  const nt = session.newThread() as OMThread;
  state.current = was;
  nt.title = o.title;
  nt.named = true; delete nt.made;
  nt.artifacts = files;
  tabsOfClone(nt, t, files);
  const pre = o.summary ? clonePreamble(t, o.summary) : "";
  const m = (t as OMThread).openModel;
  if (m) {
    const { preamble: _p, chatName: _n, ...rest } = m;
    nt.openModel = { ...rest, ...(pre ? { preamble: pre } : {}) };
    // An answer given for this chat stays here. A summary still includes the original writers' words.
    forgetTraining(nt.openModel);
    if (m.allowCollection) nt.openModel.allowCollection = true;
    if (pre && t.omWriters) nt.omWriters = [...t.omWriters];
  }
  else if (LINUX_PROTO && linuxOf(t.id)) {
    // (the agent in browser's settings for the chat (client.mjs's lp-chat-<id>): its agent, model and thinking; never
    //  its session, which is the old chat's)
    try { const c = JSON.parse(localStorage.getItem(`lp-chat-${t.id}`) ?? "{}"); localStorage.setItem(`lp-chat-${nt.id}`, JSON.stringify({ ...(c.agent ? { agent: c.agent } : {}), ...(c.model ? { model: c.model } : {}), ...(c.effort ? { effort: c.effort } : {}) })); } catch {}
    if (pre) linuxClaude?.setPreamble?.(nt.id, pre);
  }
  if (session.marked(t)) session.mark(nt);
  copyPlaces(t.id, nt.id);
  if (!chatMemory(t.id)) setChatMemory(nt.id, false);
  save();
  return { id: nt.id };
}

// ---- Escape: it stops a running turn only from the composer, with nothing open over the page to close first

/** Whatever Escape closes first: a dialog, a menu, a popover, the find bar, a paste's choices. */
const OPEN = "dialog[open], .cl-dlg, .tmenu, #who-info:not([hidden]), #send-menu:not([hidden]), .sp-bar:not([hidden]), .sb-find:not([hidden]), .sb-cs:not([hidden]), [role=dialog], [role=menu], [role=listbox]";
/** Whether this Escape may stop the chat's running turn (the next UI): pressed in the composer, with nothing open
 *  (William, Dec 17: a turn "Interrupted" he never stopped; Escape closes menus, dialogs and panels, and must never
 *  stop a long-running agent by the way). The Stop button always stops. */
export function escapeStops(e: KeyboardEvent): boolean {
  const t = e.target instanceof Element ? e.target : null;
  // (an Escape that ends an input method's composition is the input method's; a held Escape's repeats are the press that
  //  closed something, never a new one)
  if (e.isComposing || e.repeat || !t || !t.closest(".composer")) return false;
  for (const el of document.querySelectorAll<HTMLElement>(OPEN)) if (el.isConnected && !el.closest("[hidden]") && el.getClientRects().length) return false;
  return true;
}
