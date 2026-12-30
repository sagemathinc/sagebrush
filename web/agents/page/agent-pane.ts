// The Agents page (web/agents/page.ts): an agent's notebook edits, runs and creations, in its chat's pane.
import { runningTurn, turnRuns, type Artifact, type Thread } from "../../workspace/agent-chat/events";
import { AgentError, type Created } from "../../workspace/agent-pair";
import { missedNotice, type Author } from "../../workspace/author";
import type { NotebookEdit } from "../../workspace/notebook-edit";
import { createdRunner } from "../../workspace/agent-made";
import { agentRunsFor } from "../../workspace/agent-runs";
import type { PageRun } from "../../workspace/run-verbs";
import { createPermissions } from "../../notebook/permissions.js";
import type { Workspace } from "../../workspace/api";
import { inApp } from "../../tauri-ipc";
import { $, toast } from "./dom";
import { type Host, hostKey, leavingThread, paneShell, renderArtifacts, shownHost, takeOver } from "./pane";
import { mountHost } from "./pane-hosts";
import { current, session, state } from "./session";
import { fileBehind, fileMode, readsFile } from "./home";
import { paneShut } from "./pane-tab";
import { hosts, openArtifact, personIn, setHeadKey, setOpenArtifact, workspace } from "./state";

// (the LaTeX editor, in builds that have it: web/build.ts's define)
declare const __SB_LATEX__: boolean | undefined;

/** A connected agent's change to a notebook was made, its result's version not kept: said to the person, on the turn the
 *  change came from, also once that has ended; with none known, at the page's foot. */
let told = 0;
const notKept = (thread?: Thread, turnId?: string) => (path: string) => {
  const text = missedNotice(path);
  if (!thread || !turnId || !state.threads.includes(thread) || !thread.entries.some((e) => e.kind === "turn" && e.turn_id === turnId)) return toast(text, 12000);
  const message = `page-kept-${++told}`;
  session.emit(thread, turnId, { type: "message_revised", message, revision: 1 });
  session.emit(thread, turnId, { type: "text_delta", message, revision: 1, text });
};
/** …of a change that begins now: the connected agent's running turn. */
export function whoseTurn(): (path: string) => void {
  const on = (t: Thread) => runningTurn(t, "agent"), thread = on(current()) ? current() : state.threads.find(on);
  return notKept(thread, thread && on(thread)?.turn_id);
}

// An agent's edit of a notebook by cell (A12 step 1): in its chat's pane, the notebook opened there first (as a write
// opens it), then the open notebook's own edit (notebook-artifact.ts): checked whole, applied, saved once.
export async function editNotebook(e: NotebookEdit, may: () => boolean, hold?: () => Promise<() => void>, from?: string, by?: Author | null): Promise<unknown> {
  const thread = state.threads.find((t) => t.id === e.conversation);
  if (!thread) throw new AgentError("invalid", "no such chat on this page");
  // (the paired agent's turn, never one the page runs itself beside it)
  const turn = runningTurn(thread, "agent");
  if (!turn) throw new AgentError("busy", "this chat has no turn running: an edit comes from a turn");
  // (edit.turn: the turn the edit says it came from must be the running one, else nothing changes: a late edit of a
  //  turn that ended never lands in the next turn's notebook)
  if (from !== undefined && from !== turn.turn_id) throw new AgentError("busy", "the turn this edit came from is no longer running in this chat: nothing changed");
  // (a chat that isn't the one shown has no pane here: its notebook isn't opened over the person's view)
  if (thread.id !== current().id) throw new AgentError("busy", "the person is looking at another chat: this one's notebook isn't open, so it isn't changed (ask them to open this chat)");
  // (the next UI's Home shown: the chat isn't, so neither is its pane)
  if (fileMode) throw new AgentError("busy", "the person is in Home, their files, not in this chat: its notebook isn't open, so it isn't changed (ask them to open this chat)");
  // (the authority the host checks right before the change: the pairing's grant, and THIS turn still the running one)
  const turnId = turn.turn_id;
  const mayHere = () => may() && turnRuns(thread, turnId);
  // While the person is in another artifact, the pane stays on it and so does their focus (BAC-6, board's BA12-1): the
  // notebook's host is mounted hidden (hosts are live while hidden) and its tab says it changed. The pane switches
  // to it only when it is closed or already shows it.
  // (or the person closed the panel: it stays closed; or the chat is in front of it, in a narrow window)
  const shownOther = paneShut(thread.id) || fileBehind() || (document.body.classList.contains("has-artifact") && openArtifact !== null && openArtifact !== e.path);
  const keep = openArtifact;
  // (where the person is: put back only if the edit took it, to the page or into the notebook's host while that is
  // hidden (board's ruling); a focus or caret the person chose meanwhile, in the notebook too if they showed it, is
  // theirs, A12-R2-F1)
  const focused = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const range = focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement ? [focused.selectionStart, focused.selectionEnd] : null;
  const inHidden = (n: Node) => {
    const el = hosts.get(hostKey(thread.id, e.path))?.el;
    return !!el?.hidden && el.contains(n);
  };
  const putFocusBack = () => {
    const now = document.activeElement;
    if (!shownOther || !focused?.isConnected || now === focused) return;
    if (now && now !== document.body && !inHidden(now)) return;
    focused.focus({ preventScroll: true });
    if (range && (focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement) && range[0] !== null) focused.setSelectionRange(range[0], range[1]);
  };
  if (!thread.artifacts.some((a) => a.id === e.path && a.kind === "notebook")) session.emit(thread, turnId, { type: "artifact", id: e.path, kind: "notebook", title: e.path.split("/").pop()!, path: e.path, body: "edited by cell" });
  const art = thread.artifacts.find((a) => a.id === e.path && a.kind === "notebook");
  if (!art) throw new AgentError("busy", "the notebook couldn't be opened here");
  if (shownOther) {
    setOpenArtifact(keep);
    hiddenHost(thread.id, art);
  } else {
    setOpenArtifact(e.path);
    renderArtifacts();
  }
  const h = hosts.get(hostKey(thread.id, e.path));
  if (!h?.nb) throw new AgentError("busy", "the notebook couldn't be opened here");
  putFocusBack();
  await h.nb.ready;
  putFocusBack();
  const r = await h.nb.edit(e, mayHere, hold, by);
  putFocusBack();
  if (!r.ok) throw new AgentError(r.code, r.why, r.ids ? { ids: r.ids } : {});
  if (r.late) notKept(thread, turnId)(e.path);
  if (shownHost() !== h) {
    h.changed = true;
    setHeadKey("");
    if (current().id === thread.id) renderArtifacts();
  }
  return { ok: true, inserted: r.inserted };
}
// An agent's run_notebook here (run-verbs.ts's inPage, as the notebook page's agentPageRun, decided Nov 18 2026): in its
// chat's pane, the notebook opened there first as an edit opens it (shown, or mounted behind the artifact the person
// is in), then run in that notebook cell by cell, its outputs shown and saved with it. Only for the chat shown with a
// turn running (an agent's call comes from a turn); else null and nothing started: today's run instead.
function paneRun(ref: string, path: string, gone: () => void, from?: { conversation: string; turnId: string }): PageRun | null {
  // (bound as an edit is: the chat the call came from, shown, and its turn still the running one, here and at every
  //  check of the run after (its cells, its save); a call that doesn't say them (an agent without run.context), any
  //  other chat's call or a turn's that has ended: today's run)
  if (!from) return null;
  const thread = state.threads.find((t) => t.id === from.conversation);
  if (!workspace || !thread || thread.id !== current().id || fileMode || !turnRuns(thread, from.turnId)) return null;
  const turnId = from.turnId;
  // (the notebook the run is in: one that goes on behind another chat (pane.ts goesOn) keeps its run)
  let inHost: Host | undefined;
  const behind = () => !!inHost && hosts.get(inHost.key) === inHost && !!inHost.nb?.kernel?.();
  const mine = () => ((current().id === thread.id && !fileMode) || behind()) && turnRuns(thread, turnId);
  // (the person went to another chat, or Home, the call's turn still running: before any cell, today's run, not a stop)
  const left = () => (current().id !== thread.id || fileMode || leavingThread === thread.id) && !behind() && turnRuns(thread, turnId);
  // (a pane that can't run it, known now: today's run, and nothing added or shown)
  if (hosts.get(hostKey(thread.id, path))?.nb?.canRun(ref) === false) return null;
  const shownOther = paneShut(thread.id) || fileBehind() || (document.body.classList.contains("has-artifact") && openArtifact !== null && openArtifact !== path);
  const keep = openArtifact;
  if (!thread.artifacts.some((a) => a.id === path && a.kind === "notebook")) session.emit(thread, turnId, { type: "artifact", id: path, kind: "notebook", title: path.split("/").pop()!, path, body: "run by the agent" });
  const art = thread.artifacts.find((a) => a.id === path && a.kind === "notebook");
  if (!art) return null;
  // (the artifact just added doesn't take the pane from the one the person is in: it stays, this one behind it)
  if (shownOther) {
    setOpenArtifact(keep);
    hiddenHost(thread.id, art);
  }
  else {
    setOpenArtifact(path);
    renderArtifacts();
  }
  const h = hosts.get(hostKey(thread.id, path));
  if (!h?.nb) return null;
  inHost = h;
  // (behind another tab: its tab says it changed, until it is shown)
  if (shownHost() !== h) {
    h.changed = true;
    setHeadKey("");
    renderArtifacts();
  }
  const pr = h.nb.pageRun(ref, path, gone, mine, left);
  // (tests only, on a loopback page: the run held at "mount", before the pane's notebook is read)
  const hold = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && typeof (window as any).__runHold === "function" ? (window as any).__runHold : null;
  return hold ? { ...pr, inputs: async () => { await hold("mount"); return pr.inputs(); } } : pr;
}
/** An artifact's host made without showing it (its notebook live, hidden): for an agent's edit behind another tab. */
function hiddenHost(threadId: string, a: Artifact) {
  const key = hostKey(threadId, a.id);
  if (hosts.has(key) || takeOver(key)) return;
  const { body } = paneShell($("#artifacts"));
  const el = document.createElement("div");
  el.className = "pane-host";
  el.hidden = true;
  body.append(el);
  const h: Host = { key, el, body: "", copy: () => a.body, running: false, bar: null };
  hosts.set(key, h);
  mountHost(threadId, a, h);
}

// A notebook the agent created (the pairing's onCreated): taken at once, as it is created, into the pane of the chat
// whose turn made it (its artifact), then run there once by itself under the notebook page's rule
// (workspace/agent-made.ts): the pairing that created it, its grant still in force with May run code and Everything,
// still as created, and shown when the run is admitted. The turn may end meanwhile (a create as an agent's last step):
// what is asked of it is only that it made the notebook, at creation.
type MadeAt = { thread: string } | null;
const paneShowsOther = (path: string) => document.body.classList.contains("has-artifact") && openArtifact !== null && openArtifact !== path
  && (personIn === openArtifact || (!!document.activeElement && $("#artifacts").contains(document.activeElement)));
export function madeAt(c: Created, p: { mayRunCreated(c: Created): boolean }): MadeAt {
  // (only a notebook that may run by itself is taken into the pane here; any other is the agent's own to show)
  if (!p.mayRunCreated(c) || fileMode) return null;
  const thread = current();
  const turn = runningTurn(thread, "agent");
  // (a chat that isn't the one shown, or no turn running: no pane to open it in, so it isn't run; the person in another
  //  artifact, or the panel closed by them: the pane stays so (board's BA12-1), so it isn't shown, nor run)
  // (one read on a phone, touched or not: that stays too, and the notebook waits under Artifacts)
  const reads = readsFile() && openArtifact !== c.path;
  if (!turn || !workspace || paneShut(thread.id) || (!reads && paneShowsOther(c.path))) return null;
  if (!thread.artifacts.some((a) => a.id === c.path && a.kind === "notebook")) session.emit(thread, turn.turn_id, { type: "artifact", id: c.path, kind: "notebook", title: c.path.split("/").pop()!, path: c.path, body: "notebook" });
  // (what isn't shown isn't run)
  if (reads) { renderArtifacts(); return null; }
  // (shown now, at its creation, as the agent's own artifact shows it; nothing later switches the pane to it)
  setOpenArtifact(c.path);
  renderArtifacts();
  return { thread: thread.id };
}
export const agentMade = createdRunner<MadeAt>({
  read: (path) => (workspace ? workspace.read(path) : Promise.resolve(null)),
  async open(c, at) {
    // (still the chat it was made in, and still the artifact shown: the pane moved since (the person, or the agent's next
    //  artifact) is never moved back)
    if (!at || current().id !== at.thread || fileMode || openArtifact !== c.path) return false;
    const h = hosts.get(hostKey(at.thread, c.path));
    if (!h?.nb) return false;
    await h.nb.ready;
    return true;
  },
  runIfShown: (ref, ok) => !!shownHost()?.nb?.runCreated(ref, ok),
  // (the tests' hold, loopback pages only: between the open and the admission, test-agents-artifacts-agent.mjs)
  ...(/^(127\.0\.0\.1|localhost)$/.test(location.hostname) ? { holdRun: (path: string) => (typeof (window as any).__agentRunHold === "function" ? (window as any).__agentRunHold(path) : undefined) } : {}),
});

// (an agent's runs of code here, as on the notebook page (workspace/agent-runs.ts): latex_build, run_notebook, run_file
//  and run_stop under the grant, in the sandboxed runner only, which this page has where it is cross-origin isolated;
//  the interpreter's classes come with the run's chunk, from the notebook's module)
const runsSite = new URL("../", import.meta.url).href;
export const agentRuns = (ws: Workspace) => agentRunsFor(ws as any, {
  site: runsSite,
  kernels: () => import(/* @vite-ignore */ new URL("sagebrush-notebook.js", runsSite).href),
  sandbox: globalThis.crossOriginIsolated === true && !!globalThis.navigator && !inApp() && !(window as any).__SAGEBRUSH_LOCAL__ ? "ok" : "none",
  perms: createPermissions(),
  chunks: { run: "sagebrush-agent-run.js", ...(__SB_LATEX__ ? { latex: ["sagebrush-latex.js", "sagebrush-latex-tools.js", "sagebrush-latex-run.js"] as [string, string, string] } : {}) },
  // (run_notebook in the pane's notebook: paneRun)
  more: () => ({ inPage: paneRun, ...(/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && typeof (window as any).__runHold === "function" ? { hold: (st: string) => (window as any).__runHold(st) } : {}) }),
});

