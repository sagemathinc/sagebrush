// The Agents page (web/agents/page.ts): the /linux/ prototype's agents in the browser.
import { runningTurn } from "../../workspace/agent-chat/events";
import { RUN_VERBS, type PairState, type RunSide } from "../../workspace/agent-pair";
import type { Grant } from "../../workspace/agent-grant";
import { runVerbsFor } from "../../workspace/run-holder";
import type { Workspace } from "../../workspace/api";
import { handoffMarkdown } from "../../workspace/agent-chat/transcript";
import { agentRuns } from "./agent-pane";
import { toast } from "./dom";
import { renderHeader } from "./header";
import { renderComposer } from "./render";
import { submit } from "./send";
import { current } from "./session";
import { addMarker } from "./sidebar";
import { editor, linuxClaude, linuxOf, pageAgent, pendingFirst, setLinuxClaude, setPendingFirst, workspace } from "./state";
import { chooseOpenModel, hasOpenModel, stopOpenModel } from "./open-models";
import { uiNext } from "./ui-flag";
import { PI_MARK, PI_TITLE } from "../../workspace/agent-chat/pi-mark";
import type { Thread } from "../../workspace/agent-chat/events";
import type { OMThread } from "../om/label";

// ---------------------------------------------------------------------------
// The /linux/ prototype (localhost:41959 only, served by the prototype's own server): with no agent connected, the
// first message offers "Claude in browser", Claude Code in Linux in this tab (/linux-proto/client.mjs, not part of the
// site's build). Once it is running, chats go to it (the session's local turn, `demo` above).
let linuxProtoOpen = false;
export async function offerLinuxClaude(): Promise<void> {
  if (linuxProtoOpen || linuxClaude) return;
  linuxProtoOpen = true;
  try {
    const m = await import(/* @vite-ignore */ new URL("/linux-proto/client.mjs", location.href).href);
    m.offer({
      ready: (c: typeof linuxClaude) => {
        setLinuxClaude(c);
        renderComposer();
        renderHeader(); // (after the composer: its placeholder names the agent, "Message Codex…")
      },
      // (Sagebrush's tools for the agent in browser: the workspace as that agent sees it (forAgent: its changes credited to
      //  its own actor, agent:claude-in-browser or agent:codex-in-browser), served to the guest as an MCP server; null
      //  until the page has a workspace)
      workspace: (actor: string) => (workspace && /^agent:(claude|codex)-in-browser$/.test(actor) ? workspace.forAgent(actor) : null),
      // (the run verbs for the agent in browser, as the pairing agent has them (run-verbs.ts through runVerbsFor): a
      //  notebook run in the chat's pane, its outputs shown and saved; a file run in the page's sandbox. The call is
      //  bound to the chat shown and its running turn, as a pairing's run.context binds it. The prototype has no grant
      //  dialog yet (#15053 c): the grant here is the whole workspace with "May run code", for this page only)
      run: (actor: string, method: string, params: unknown) => linuxRun(actor, method, params),
    });
  } catch (e) {
    linuxProtoOpen = false;
    toast(`Couldn't load the agent in browser: ${String((e as Error)?.message ?? e)}`, 8000);
  }
}

// (the run verbs for the workspace they were made for: made again when the page's workspace is another)
let linuxRunVerbs: { ws: Workspace; verbs: ReturnType<typeof runVerbsFor> } | null = null;
/** The run verbs the in-browser agent's tools offer (its MCP server's run_notebook and run_file), and no others. */
const LINUX_RUN_VERBS = new Set(["workspace.run_notebook", "workspace.run_file", "workspace.latex_build"]);
/** An in-browser agent's run verb call: its result, or { error: { code, message } }. */
function linuxRun(actor: string, method: string, params: unknown): Promise<unknown> {
  return new Promise((resolve) => {
    if (!workspace || !/^agent:(claude|codex)-in-browser$/.test(actor)) return resolve({ error: { code: "missing", message: "The Sagebrush workspace isn't open on the page." } });
    if (!LINUX_RUN_VERBS.has(method) || !(RUN_VERBS as readonly string[]).includes(method)) return resolve({ error: { code: "invalid", message: `no run verb ${method}` } });
    if (linuxRunVerbs?.ws !== workspace) linuxRunVerbs = { ws: workspace, verbs: runVerbsFor(agentRuns(workspace)) };
    const verbs = linuxRunVerbs.verbs;
    const thread = current(), turn = runningTurn(thread, "page");
    const now = Date.now();
    const mine = linuxOf(thread.id);
    const grant: Grant = { id: "linux-proto", agent: mine?.name ?? "agent in browser", client: mine?.short === "Codex" ? "codex" : "claude-code", folders: ["/"], write: true, run: true, expires: null, created: now, lastUsed: now };
    let done = false;
    const end = (v: unknown) => { if (!done) { done = true; resolve(v); } };
    const side: RunSide = {
      grant, agent: grant.agent, actor, now: () => Date.now(),
      current: (g) => g === grant && !!linuxClaude,
      live: { state: () => (linuxClaude ? "granted" : "closed") as PairState, grant: () => grant, closeReason: () => "" },
      onChange: () => () => {},
      reply: (result) => end({ result }),
      fail: (code, message) => end({ error: { code, message } }),
      ...(turn ? { context: { conversation: thread.id, turnId: turn.turn_id } } : {}),
    };
    verbs.serve(method, params, side).catch((e) => end({ error: { code: "internal", message: String((e as Error)?.message ?? e) } }));
  });
}

/** The prototype's agent chooser for the chat shown (the header's status opens it; a first message with no agent too):
 *  its agent set, the header and the composer drawn for it, and the message that opened it sent. False when no chooser
 *  could be shown (the in-browser agents' code didn't load, and the chat has no open model). */
export async function chooseLinuxAgent(sendAfter = false): Promise<boolean> {
  if (!linuxClaude) await offerLinuxClaude();
  // (a chat whose agent is an open model, where Claude and Codex can't be offered in this browser: its picker)
  if (!linuxClaude) { if (hasOpenModel(current().id)) { await chooseOpenModelIn(current(), sendAfter); return true; } return false; }
  const thread = current(), chat = thread.id;
  const before = linuxOf(chat)?.short ?? null;
  // (C7: a chat that has turns, switched to the other agent: a line says so, and (ticked by default) the new agent is
  //  given the conversation so far, as the transcript Copy chat makes, at its next turn)
  const history = thread.entries.some((e) => e.kind === "turn");
  let carry: boolean | null = null;
  const asked = linuxClaude.choose(chat, { history, carry: (on) => { carry = on; } });
  // (the next UI: "Open model" beside Claude and Codex in the chooser: it closes it, and the open models' picker opens)
  const open = uiNext() ? offerOpenModelIn() : { wanted: false };
  const got = await asked;
  if (open.wanted) { await chooseOpenModelIn(thread, sendAfter); return true; }
  // (from an open model back to Claude or Codex (William, Dec 20: "no way to switch back"): the open model goes, and a
  //  line says so)
  if (got && hasOpenModel(chat)) {
    const was = pageAgent?.label(chat) ?? "the open model";
    stopOpenModel(thread);
    const now = linuxOf(chat)?.short ?? null;
    if (now && thread.entries.some((e) => e.kind === "turn")) addMarker(thread, "agent-switched", `Switched from ${was} to ${now}`);
  }
  const after = linuxOf(chat)?.short ?? null;
  if (got && carry !== null && before && after && before !== after) {
    if (carry) linuxClaude.setPreamble?.(chat, handoffMarkdown(thread, { agent: before }));
    addMarker(thread, "agent-switched", carry ? `Switched to ${after}, which was given the conversation so far` : `Switched to ${after}, starting fresh`);
  }
  renderComposer();
  renderHeader();
  if (got && sendAfter && current().id === chat && pendingFirst && editor.value.trim() === pendingFirst) submit("sent");
  setPendingFirst(null);
  return true;
}

/** The open models' picker for chat `t` (the chooser's Open model): its model set (or changed), the header and composer
 *  drawn for it, and the message that opened the chooser sent. A chat that had another agent says so with a line. */
async function chooseOpenModelIn(t: Thread, sendAfter = false) {
  const was = (t as OMThread).openModel ?? null;
  const before = pageAgent?.label(t.id) ?? linuxOf(t.id)?.short ?? null;
  await chooseOpenModel(t);
  const m = (t as OMThread).openModel ?? null;
  const picked = !!m && m !== was;
  if (picked) {
    // (from the agent in the browser: that agent's settings for this chat go, so it's never two agents at once)
    if (linuxClaude?.agentOf(t.id)) { try { localStorage.removeItem(`lp-chat-${t.id}`); } catch {} }
    const now = pageAgent?.label(t.id) ?? null;
    // (another model, whatever it is called: two of an endpoint's can have one name (a/small, b/small), told apart by
    //  their ids, or by the endpoint's address)
    const other = !was || was.provider !== m.provider || was.model !== m.model || was.base !== m.base;
    const which = before !== now ? "" : ` (${was && was.model !== m.model ? m.model : m.base ?? m.model})`;
    if (before && now && other && t.entries.some((e) => e.kind === "turn")) addMarker(t, "agent-switched", `Switched to ${now}${which}, which was given the conversation so far`);
  }
  renderComposer(); renderHeader();
  if (picked && sendAfter && current().id === t.id && pendingFirst && editor.value.trim() === pendingFirst) submit("sent");
  setPendingFirst(null);
}
/** "Open model" beside Claude and Codex in the agent in browser's chooser (client.mjs's, open now): an option of its own
 *  in its first step (put back if that step is drawn again), with Pi's mark; chosen, the chooser closes as Cancel closes
 *  it, and `wanted` says so. */
function offerOpenModelIn(): { wanted: boolean } {
  const r = { wanted: false };
  const dlg = [...document.querySelectorAll<HTMLElement>(".lp-dlg")].at(-1);
  if (!dlg) return r;
  const close = () => ([...dlg.querySelectorAll<HTMLButtonElement>("button")].find((x) => x.textContent === "Cancel") ?? null)?.click() ?? dlg.remove();
  const put = () => {
    const two = dlg.querySelector<HTMLElement>(".lp-two");
    if (!two || two.querySelector(".om-open-opt") || !two.querySelector(".lp-agent")) return;
    const b = Object.assign(document.createElement("button"), { className: "lp-opt lp-agent om-open-opt", type: "button" });
    const logo = Object.assign(document.createElement("span"), { className: "lp-logo", innerHTML: PI_MARK, title: PI_TITLE });
    b.append(logo, Object.assign(document.createElement("b"), { textContent: "Open model" }), Object.assign(document.createElement("span"), { textContent: "OpenRouter, your own endpoint, or WebLLM" }), Object.assign(document.createElement("span"), { className: "om-on-pi", textContent: "on Pi" }));
    b.onclick = () => { r.wanted = true; close(); };
    two.append(b);
    // (one line under the three cards, true of all of them)
    if (!dlg.querySelector(".om-where-note")) {
      const note = Object.assign(document.createElement("p"), { className: "om-where-note" });
      const pi = Object.assign(document.createElement("a"), { href: "https://pi.dev/", target: "_blank", rel: "noopener", textContent: "Pi" });
      note.append("These all run in this browser, only while this tab is open. Open models run on ", pi, ", an open-source agent harness.");
      two.after(note);
    }
  };
  put();
  const mo = new MutationObserver(() => { if (!dlg.isConnected) mo.disconnect(); else put(); });
  mo.observe(dlg, { childList: true, subtree: true });
  return r;
}
