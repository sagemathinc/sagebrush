// The Agents page (web/agents/page.ts): the connection to the agent, and the pairing.
import type { Thread } from "../../workspace/agent-chat/events";
import { parseReloadRecord, RELOAD_KEY, type Kept } from "../../workspace/agent-pair";
import { mountAgentPairing, PAGE_LEFT, RELEASED, RESTORE_MS, type RestoreState } from "../../workspace/agent-ui";
import { runVerbsFor } from "../../workspace/run-holder";
import * as gitBranches from "../../workspace/git-branch";
import type { Workspace } from "../../workspace/api";
import { WS_DB } from "../../workspace/db";
import type { LegEnd } from "../../workspace/agent-relay";
import { agentsTabLive, agentsTabRemembered, releaseAgentsTab } from "../../workspace/mode-switch";
import { dropClaimedChoices } from "../delegate";
import { grantField } from "../delegate-ui";
import { agentMade, agentRuns, editNotebook, madeAt } from "./agent-pane";
import { $, setText } from "./dom";
import { commandLine } from "./host-install";
import { renderHeader } from "./header";
import { pairPasted } from "./hosts";
import { noAgent, showWays } from "./no-agent";
import { renderComposer } from "./render";
import { over } from "./left";
import { cards, current, live, session } from "./session";
import { hooks } from "./hooks";
import { agentChosen } from "./linux-frame";
import { followLinuxMay, linuxAsked, linuxOver } from "./linux-may";
import { DEMO, uiNext } from "./ui-flag";
import { LINUX_PROTO, chatHereSection, linuxFor, linuxOf, linuxOpen, connectedHere, delegateTasks, editor, hostAgents, pageAgent, pairing, setConnectedHere, setConnectingTo, setPairing } from "./state";

// ---------------------------------------------------------------------------
// The connection (A14): a reload reconnects; a lost connection is never silent; a chat Claude was in never falls back
// to the scripted demo.

// (the no-demo marker: a real agent was in this chat. It holds no credential; it is kept with the chats)
const marked = (t: Thread) => session.marked(t);
// (another Agents tab of this browser has the agent, as it answers "live": this one isn't the demo meanwhile, #1688)
export let otherTabLive = false;
// (nor is a chat an agent in this browser was in: with none to be had, it waits. The scripted demo itself: DEMO alone)
export const mayDemo = (t: Thread) => !marked(t) && (LINUX_PROTO || !!pageAgent?.has(t.id) || (DEMO && !(ranHere(t) || (linuxOver() && !t.entries.length)))) && !connectedHere && !otherTabLive;
/** Claude or Codex, if it runs in this browser for chat `t`, or did: as chosen for it, else as its messages say. The
 *  scripted demo never answers there, also while that agent can't be used. (An open model's chat isn't one: that model is
 *  there till the person stops using it.) */
export function ranHere(t: Thread): string | null {
  const chosen = agentChosen(t.id);
  if (chosen) return chosen;
  for (let i = t.entries.length - 1; i >= 0; i--) {
    const m = /^(Claude|Codex) in browser$/.exec(t.entries[i].agent ?? "");
    if (m) return m[1];
  }
  return null;
}
/** The agent in this browser that chat `t` waits for, by its short name: it can't be used here now (page/linux-may.ts), and
 *  nothing is sent. (Also from a click on Sign out on, before they go. A new chat too, where another account has signed in:
 *  nothing begins till the page is loaded again.) Null for any other chat. (The next UI) */
export const goneHere = (t: Thread): string | null => (!uiNext() || live() || marked(t) || hostAgents?.remote(t) || pageAgent?.has(t.id) ? null : LINUX_PROTO ? (linuxOpen() ? null : linuxOf(t.id)?.short ?? null) : ranHere(t) ?? (linuxOver() && !t.entries.length ? "Claude" : null));
export const inert = (t: Thread) => !hostAgents?.remote(t) && !live() && !mayDemo(t);

type ConnBar = { kind: keyof typeof CONN | "runner"; text?: string; /** a line to run there, with Copy */ cmd?: string; alert: boolean; action: "reconnect" | "connect" | "here" | null };
const connText = (b: ConnBar) => b.text ?? (b.kind === "runner" ? "" : CONN[b.kind]);
// (an agent on one of your computers: the words, word for word as reviewed)
export const NOT_SENT = {
  full: (agent: string) => `Too many messages are waiting to go to ${agent}. Send this one again in a moment.`,
  over: "This message is over this connection's limit of about 4 MB, so it wasn't sent.",
  // (an agent on this computer: MAX_FRAME_BYTES)
  overDirect: "This message is over this connection's limit of about 12 MB, so it wasn't sent.",
};
export const RUNNER = {
  connecting: (computer: string) => `Connecting to ${computer}…`,
  waiting: (computer: string) => `Waiting for ${computer} to connect…`,
  unreachable: (computer: string) => `Couldn't connect to ${computer}. If its runner is off, start it there with this, then choose Chat here again:`,
  lost: (computer: string, why: string) => `Not connected to ${computer}${why ? `: ${why}` : ""}. Choose Chat here to connect again.`,
  disconnected: (computer: string) => `Disconnected. The agent on ${computer} may keep running for up to 5 minutes.`,
};
/** The bar after a leg to `computer` ended: the person's Disconnect (only its own line, never the runner's "The agent
 * stopped" after it), the runner's own words (agent.ended, a refused hello), or the lost line with why. */
export function runnerBar(computer: string, e: LegEnd | { kind: string; why: string }): ConnBar {
  if (e.kind === "disconnected") return { kind: "runner", text: RUNNER.disconnected(computer), alert: false, action: "connect" };
  if ((e.kind === "ended" || e.kind === "refused") && e.why) return { kind: "runner", text: e.why, alert: true, action: "connect" };
  if (e.kind === "unreachable") return { kind: "runner", text: RUNNER.unreachable(computer), cmd: "sagebrush remote --serve-agents", alert: true, action: "connect" };
  return { kind: "runner", text: RUNNER.lost(computer, e.why), alert: true, action: "connect" };
}
// (another Agents tab of this browser has the agent: the agent serves one page at a time, so this one can't connect while
//  that one is; and it prints a new link only once that page goes: #1550)
const OTHER_TAB = "Claude is connected in another tab of this browser. Use that tab, or close it and Connect here with the new link sagebrush-agent prints.";
const CONN = {
  lost: "Claude disconnected. Your chats are kept; Claude keeps their context while sagebrush-agent runs.",
  restoring: "Reconnecting to Claude…",
  unreachable: "Couldn't connect to sagebrush-agent on this computer. It may have stopped, this browser may need permission to reach it, or another page may be connected to it.",
  refused: "sagebrush-agent didn't accept this page's last connection, so it needs a new code. If sagebrush-agent was restarted, Claude's earlier context for these chats is gone; your chats are still here.",
  expired: "Claude's access expired.",
  discarded: "Claude's earlier connection was for another page or workspace, so it needs a new code.",
  unusable: "This page's earlier connection to Claude couldn't be used, so it needs a new code.",
  kept: "Claude was connected to this page earlier.",
  elsewhere: "Claude is connected to another page. Use that page, or close it and Reconnect here.",
  otherTab: OTHER_TAB,
  // ("Use Claude here", #1550: the tab that let go says only that it was asked, never that another tab connected: the
  //  channel proves no such thing; and the tab that asked, when its attempt didn't connect)
  released: "This tab let go of Claude because another tab of this browser asked for it. Your chats here are kept.",
  notHere: "Claude couldn't be connected here with your remembered access. Your chats and draft are kept; try again, or Connect with a new link.",
};
export let connBar: ConnBar | null = null;
let connShown = false; // (the bar's ×: hidden until the next change)
let reconnecting = false; // (a [Reconnect] while its one attempt runs: "Reconnecting…", never disabled, C3)
let busyBtn: HTMLElement | null = null; // (which [Reconnect] started it: the bar's or the hint's)
let rememberBusy = false; // ("Use remembered access" while its attempt runs: its own "Connecting…", board's N-b)
// (a Connect dialog opened from the bar or the hint: on success, focus goes to the composer; if the grant is cancelled,
//  back to that button; board's B-A14-1)
let connectFrom: HTMLElement | null = null;
let rememberedGrant: Kept["grant"] | null = null;
export let agentUi: ReturnType<typeof mountAgentPairing> | null = null;

export function setConn(b: ConnBar | null) {
  if (over) return; // (its page left: its connection ended with it, and nothing of that is a loss to say)
  connBar = b;
  connShown = !!b;
  renderConn();
}

function grantScope(g: Kept["grant"]) {
  const where = g.folders.includes("/") ? "everywhere" : "in " + g.folders.join(", ");
  return `${g.write ? "read and write" : "read only"} ${where}${g.expires !== null ? ", until " + new Date(g.expires).toLocaleString() : ""}`;
}

export function renderConn() {
  const bar = $("#conn-bar"), hint = $("#send-hint"), b = connShown ? connBar : null;
  const was = document.activeElement instanceof HTMLElement && (bar.contains(document.activeElement) || hint.contains(document.activeElement)) ? document.activeElement : null;
  bar.classList.toggle("on", !!b);
  setText($("#conn-alert"), b?.alert ? connText(b) : "");
  setText($("#conn-status"), b && !b.alert ? connText(b) : "");
  const cmd = $("#conn-cmd");
  if ((cmd.dataset.line ?? "") !== (b?.cmd ?? "")) { cmd.dataset.line = b?.cmd ?? ""; cmd.replaceChildren(...(b?.cmd ? [commandLine(b.cmd)] : [])); cmd.hidden = !b?.cmd; }
  // (the action: the bar's, or Connect when there's no bar; on the bar's button, and on the hint's after ×, B-A14-3)
  const action = connBar?.action ?? "connect";
  const act = $("#conn-act"), hact = $("#send-hint-act");
  // (a chat whose agent in this browser can't be used now: said by Send, with a way to ask the site again)
  const gone = goneHere(current()), wait = !!gone && linuxAsked(), none = noAgent(current());
  setText($("#send-hint-text"), !gone ? (none ? "Nobody answers here yet." : "Not connected: Connect Claude to send") : wait ? `Checking whether ${gone} can be used here…` : linuxOver() ? "Another account is signed in here now. Reload the page." : `${gone} can't be used here now, so nothing is sent.`);
  hact.hidden = wait;
  const acts = b !== null && (b.action !== null || b.kind !== "restoring");
  ($(".acts", bar) as HTMLElement).hidden = !acts;
  act.hidden = !b?.action;
  for (const btn of [act, hact]) {
    const mine = reconnecting && busyBtn === btn;
    setText(btn, gone && btn === hact ? (linuxOver() ? "Reload" : "Try again") : none && btn === hact ? "Choose an agent" : mine ? (action === "here" ? "Connecting…" : "Reconnecting…") : action === "connect" ? "Connect" : action === "here" ? "Use Claude here" : "Reconnect");
    mine ? btn.setAttribute("aria-busy", "true") : btn.removeAttribute("aria-busy");
    reconnecting || rememberBusy ? btn.setAttribute("aria-disabled", "true") : btn.removeAttribute("aria-disabled");
  }
  const rem = !!b && !!rememberedGrant && b.kind !== "restoring" && b.kind !== "lost";
  ($(".remembered", bar) as HTMLElement).hidden = !rem;
  setText($("#conn-scope"), rem && rememberedGrant ? grantScope(rememberedGrant) : "");
  const rb = $("#conn-remembered");
  setText(rb, rememberBusy ? "Connecting…" : "Use remembered access");
  for (const k of ["aria-busy", "aria-disabled"]) rememberBusy ? rb.setAttribute(k, "true") : rb.removeAttribute(k);
  $("#conn-x").hidden = !b || b.kind === "restoring";
  // Send: inert while not connected in a chat the demo may not answer, never `disabled` (C1), described by what says why
  // (one with no agent yet, where there are some in this browser: Send opens their chooser, send.ts)
  const send = $("#send"), t = current(), pick = linuxFor(t.id) && !linuxOf(t.id) && !marked(t), off = !session.canSend(t) && !pick;
  // (nobody answers here yet: said by the empty chat itself, or, once something is in it (a note, say), by the hint)
  const empty = none && !t.entries.length;
  hint.hidden = !(off && !b) || empty;
  if (off) {
    send.setAttribute("aria-disabled", "true");
    send.setAttribute("aria-describedby", b ? (b.alert ? "conn-alert" : "conn-status") : empty ? "empty-start" : "send-hint-text");
  } else {
    send.removeAttribute("aria-disabled");
    send.removeAttribute("aria-describedby");
  }
  // (focus never falls to the body: from a button that went away, to its twin if it's there (the hint's and the bar's
  //  are the same action), else to the composer)
  if (was && !was.checkVisibility()) {
    const twin = was === hact ? act : was === act ? hact : null;
    if (!live() && twin && twin.checkVisibility()) twin.focus();
    else editor.focus();
  }
}

/** The action, from the bar's button or the hint's: the same handler and the same states (C3, B-A14-3). */
async function doAct(btn: HTMLElement) {
  if (btn.id === "send-hint-act" && noAgent(current())) return showWays();
  if (reconnecting || rememberBusy || !agentUi) return;
  if ((connBar?.action ?? "connect") === "connect") {
    connectFrom = btn;
    return agentUi.connect("", "", btn);
  }
  if (connBar?.action === "here") return useHere(btn);
  reconnecting = true;
  busyBtn = btn;
  renderConn();
  try {
    await agentUi.reconnectKept();
  } finally {
    reconnecting = false;
    busyBtn = null;
    renderConn();
  }
}
/** "Use Claude here" (#1550; SEC move-connection r1 option A): only on the person's click, both conditions asked
 * again first (another tab's connection is local and remembered; a remembered grant in force here); then the other tab
 * asked to let go, and this one connected with the remembered access as "Use remembered access" does: its grant
 * exactly, no new Allow, waiting a bounded while for the other tab's socket to close. Nothing is said connected
 * until it is; a failure leaves the chats and the draft as they are and says so. */
async function useHere(btn: HTMLElement) {
  if (!agentUi) return;
  reconnecting = true;
  busyBtn = btn;
  renderConn();
  let asked = false, g: Kept["grant"] | null = null;
  try {
    // (asked again at the click: either gone meanwhile, nothing is sent and the bar is drawn again from what is true now)
    if ((await agentUi.remembered()) && (await agentsTabRemembered())) {
      asked = true;
      releaseAgentsTab();
      g = await agentUi.useRemembered().catch(() => null);
    }
  } finally {
    reconnecting = false;
    busyBtn = null;
  }
  if (g) {
    setText($("#who-status"), `connected with remembered access: ${grantScope(g)}`);
    setConn(null);
  } else if (live()) setConn(null);
  else if (!asked) await checkOtherTab();
  else setConn({ kind: "notHere", alert: true, action: "connect" });
  renderHeader();
}
export function wireConnBar() {
$("#conn-act").onclick = () => void doAct($("#conn-act"));
$("#send-hint-act").onclick = () => {
  if (!goneHere(current())) return void doAct($("#send-hint-act"));
  if (linuxOver()) return location.reload();
  editor.focus();
  void followLinuxMay(true, true);
};
$("#conn-remembered").onclick = async () => {
  if (reconnecting || rememberBusy || !agentUi) return;
  rememberBusy = true;
  renderConn();
  const g = await agentUi.useRemembered().catch(() => null);
  rememberBusy = false;
  if (g) setConn(null);
  else setConn({ kind: "unreachable", alert: false, action: connBar?.action ?? "connect" });
};
$("#conn-x").onclick = () => {
  connShown = false;
  renderConn();
  editor.focus();
};
}

// (an earlier grant of this tab being tried again: whether it comes back isn't known yet)
let restoring = false;
type TabGrant = { id: string; expires: number | null };
const tabGrant = (g: { id?: string; expires: number | null } | null | undefined): TabGrant | null => (g?.id ? { id: g.id, expires: g.expires } : null);
// (this tab's last grant that isn't remembered: its reload record's, read before it is taken, then the one in force. The
//  one being tried, or kept for the bar's [Reconnect], while there is one: its record is no longer in storage then)
let lastGrant: TabGrant | null = null;
const recorded = () => tabGrant(parseReloadRecord(sessionStorage.getItem(RELOAD_KEY))?.grant);
/** The grants not remembered that a reload, a return or [Reconnect] may still restore in this tab, none past its own
 * end; null if that can't be told. */
function returning(): TabGrant[] | null {
  // (a document that is over: what this tab restores is the next one's to say)
  if (over) return null;
  try {
    const held = restoring || !!agentUi?.canReconnect;
    if (held && !lastGrant) return null;
    return [recorded(), held ? lastGrant : null].filter((g): g is TabGrant => !!g && (g.expires === null || Date.now() < g.expires));
  } catch { return null; }
}
function onRestore(s: RestoreState) {
  setConnectedHere(true);
  restoring = s.kind === "restoring";
  if (!restoring) void delegateTasks.sweep();
  if (s.kind === "restoring") {
    // (the bar's own [Reconnect] keeps its button, and focus on it, while it runs: C3)
    if (!reconnecting) setConn({ kind: "restoring", alert: false, action: null });
  } else if (s.kind === "restored") {
    setConn(null);
  } else {
    setConn({ kind: s.why === "not-a-reload" ? "kept" : s.why, alert: false, action: s.canReconnect ? "reconnect" : "connect" });
    // (after a record that wasn't restored, a remembered grant is offered, never tried silently)
    void agentUi?.remembered().then((g) => {
      rememberedGrant = g;
      renderConn();
    });
  }
  renderHeader();
}

// (the current pairing's listener for the agent's messages, removed when another pairing replaces it)
let offAgent: (() => void) | null = null;
export function mountPairing(ws: Workspace) {
  // (Delegate's last task list, kept in this browser for this workspace: shown while the agent isn't connected, #1622)
  let kept: Storage | null = null, tab: Storage | null = null;
  try { kept = localStorage; } catch { kept = null; }
  try { tab = sessionStorage; } catch { tab = null; }
  delegateTasks.keepIn(kept, `sb-delegate-tasks-v1:${ws.identity.workspace}`, { tab, remembered: () => ws.agentGrants(), returning });
  dropClaimedChoices(kept);
  hooks.preface = () => delegateTasks.takeNews();
  hooks.prefaceEnd = (key, ok) => delegateTasks.newsSettled(key, ok);
  agentUi = mountAgentPairing(ws, {
    program: "sagebrush-agent",
    grantExtra: grantField,
    // (the Connect dialog says so while another tab of this browser has the agent, #1550)
    otherTab: () => (otherTabLive ? OTHER_TAB : null),
    runVerbs: runVerbsFor(agentRuns(ws)),
    button: $("#connect"),
    notebookEdit: editNotebook,
    // (the chat's web cards offer "for this turn" here, where they're drawn: egress.turn)
    egressTurn: true,
    onCreated: (c, p) => { if (c.kind === "notebook" && c.ref) void agentMade(c, p, madeAt(c, p)); },
    // (an agent's own branch, chat plan PR 3: offered here, where agents work)
    branches: gitBranches,
    reload: {
      scope: { workspace: `${WS_DB}/${ws.identity.workspace}`, page: location.origin + location.pathname },
      onState: onRestore,
      onRemembered(g) {
        setText($("#who-status"), `connected with remembered access: ${grantScope(g)}`);
      },
    },
    quietLoss: true,
    // (Chat here: an agent on one of your computers, over the relay's agent leg, this page's own)
    extra: (close) => chatHereSection(close),
    // (the link a host shows, pasted here: paired with, as when it's opened)
    hostLink: pairPasted,
    onPairing(p) {
      setPairing(p);
      delegateTasks.attach(p);
      cards.clear();
      // (only while this pairing is the page's: a late message from one it replaced changes nothing; the replaced
      //  one's listener goes too)
      offAgent?.();
      offAgent = p.onNotification((m, params) => { if (pairing === p) session.onAgent(m, params, p); });
      let granted = false;
      p.onChange(() => {
        // (this document went into the back/forward cache: no loss is said or kept; its return loads afresh)
        if (p.closeReason === PAGE_LEFT) return renderHeader();
        cards.refresh(); // (a pairing that closed or changed child: Allows waiting for a digest for it go)
        if (p.link && p.state !== "connecting") setConnectingTo(null);
        if (p.link && p.state === "closed" && pairing === p && p.closeReason !== "not allowed") {
          // (over a runner: the person's own Disconnect says only its line; anything else, why the leg ended)
          setConn(p.closeReason === "revoked by the person" ? runnerBar(p.computer, { kind: "disconnected", why: "" })
            : p.closeReason === "the grant expired" ? { kind: "expired", alert: true, action: "connect" }
            : runnerBar(p.computer, p.linkEnd ?? { kind: "lost", why: "" }));
        }
        if (p.state === "paired" || p.state === "granted") setConnectedHere(true);
        if (p.state === "granted" && !granted) {
          granted = true;
          restoring = false; // (this grant is the page's now, whatever was being tried)
          lastGrant = p.remembers ? null : tabGrant(p.grant);
          // (what this page missed while it was away, from the agent's log; an agent without one: away turns end)
          session.resume();
          if (connBar) setConn(null);
          if (connectFrom) {
            connectFrom = null;
            editor.focus();
          }
        }
        // (its agent may have started again behind a runner's connection: its new run is asked, though nothing came yet)
        if (p.state === "granted" && pairing === p) session.follow();
        if (p.state === "closed" && !granted && p.closeReason === "not allowed" && connectFrom?.checkVisibility()) {
          connectFrom.focus();
          connectFrom = null;
        }
        if (p.state === "closed" && pairing === p && granted && !p.link) {
          // (a connection that was in force ended: the person's Revoke says nothing more; an expiry or a loss, the bar)
          const why = p.closeReason;
          if (why === RELEASED) {
            // (let go for another tab: said as asked, the remembered access offered again, nothing tried by itself)
            setConn({ kind: "released", alert: false, action: "connect" });
            void agentUi?.remembered().then((g) => { rememberedGrant = g; renderConn(); });
          } else if (why === "revoked by the person") setConn(null);
          else if (why === "the grant expired") setConn({ kind: "expired", alert: true, action: "connect" });
          else setConn({ kind: "lost", alert: true, action: agentUi?.canReconnect ? "reconnect" : "connect" });
        }
        if (p.state === "closed" && pairing === p) {
          // (with an agent that keeps a log, its running turns are away until the page is paired again; else they end
          //  here, as interrupted)
          session.endLive(!!p.hello?.features?.includes("chat.resume"));
        }
        renderHeader();
        renderComposer();
      });
      renderHeader();
    },
  });
  try { lastGrant = recorded(); } catch { /* (no storage: no record) */ }
  // (task updates left by grants that are over; after the reload record, if any, is taken and said, in onRestore)
  void delegateTasks.sweep();
}
// (and asks the same of the others: while another Agents tab has the agent and this one has none, the bar says so, and
//  goes once that tab no longer does; asked at load, each time this tab is shown again, and every few seconds while
//  the bar says so, #1550)
let otherTabTimer = 0;
/** Which agent this page has is known: whether another tab has it, and whether the one this browser remembers is back
 *  (RESTORE_MS at most: one that takes a connection and never answers isn't waited for). Till then none is named. */
export async function agentKnown() {
  await Promise.all([checkOtherTab(), Promise.race([agentUi?.tried, new Promise((r) => setTimeout(r, RESTORE_MS))])]).catch(() => {});
}
/** Whether the agent this browser remembers has been tried to its end, back or not: what's sent as the page starts waits for
 *  it, half a minute at most. */
export async function agentTried() {
  return Promise.race([Promise.resolve(agentUi?.tried).then(() => true, () => true), new Promise<boolean>((r) => setTimeout(r, 30_000, false))]);
}
export async function checkOtherTab() {
  const mine = !!pairing && pairing.state !== "closed";
  const was = otherTabLive;
  // (not while "Use Claude here" runs: its own end says what happened)
  if (reconnecting) return;
  otherTabLive = !mine && (await agentsTabLive());
  // (the header, the banner and Send follow: not the scripted demo while that tab has Claude, #1688)
  if (otherTabLive !== was) { renderHeader(); renderComposer(); }
  // ("Use Claude here" offered only while that tab's connection is local and remembered and a remembered grant is in
  //  force here: else Connect, as before)
  const here = otherTabLive && (await agentsTabRemembered()) && !!(await agentUi?.remembered().catch(() => null));
  if (otherTabLive && (!connBar || connBar.kind === "kept" || connBar.kind === "otherTab" || connBar.kind === "released")) {
    const action = here ? "here" : "connect";
    if (connBar?.kind !== "otherTab" || connBar.action !== action) setConn({ kind: "otherTab", alert: false, action });
  }
  else if (!otherTabLive && connBar?.kind === "otherTab") setConn(null);
  clearTimeout(otherTabTimer);
  if (connBar?.kind === "otherTab") otherTabTimer = window.setTimeout(() => void checkOtherTab(), 3000);
}
