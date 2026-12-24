// The Agents page (web/agents/page.ts): Claude and Codex in the browser, in Linux in a frame on the Linux origin
// (./linux-frame.ts draws them here; web/workspace/agent-frame-host.ts is the port and its grant; the frame itself is
// web/cloud/linux's /linux/frame). This module gives the frame what it may use: the GRANT, below.
import { runningTurn } from "../../workspace/agent-chat/events";
import { RUN_VERBS } from "../../workspace/agent-pair";
import { runVerbsFor } from "../../workspace/run-holder";
import type { Workspace } from "../../workspace/api";
import { handoffMarkdown } from "../../workspace/agent-chat/transcript";
import { authorOf } from "../../workspace/author";
import type { FrameCall, ToolResult } from "../../workspace/agent-frame-host";
import { linuxOrigin } from "../../workspace/linux-origin";
import { fileTools, FILE_TOOLS, FILES_INSTRUCTION, type FileToolsDeps } from "../om/file-tools";
import { messagePictures, type MessagePictures } from "../../workspace/message-pictures";
import { modelPicture } from "../../workspace/model-picture";
import { PAGE_READ_MAX } from "../om/read-format";
import { frameRunSide, linuxGrant, readablePlaces, RUN_NAMES, runArgs } from "./linux-grant";
import { locations } from "../../workspace/locations";
import { agentRuns } from "./agent-pane";
import { personName } from "./account";
import { toast } from "./dom";
import { renderHeader } from "./header";
import { globalCall, globalContext, globalForget, globalGiven, globalInstruction, globalTools, isGlobalTool } from "./global";
import { linuxAgents, readsWide } from "./linux-frame";
import { openLocationFile } from "./location-file";
import { renderComposer } from "./render";
import { submit } from "./send";
import { current, state } from "./session";
import { addMarker } from "./sidebar";
import { editor, linuxClaude, linuxOf, pageAgent, pendingFirst, setLinuxClaude, setPendingFirst, workspace } from "./state";
import { chooseOpenModel, hasOpenModel, runCellsHere, stopOpenModel } from "./open-models";
import { uiNext } from "./ui-flag";
import { PI_MARK, PI_TITLE } from "../../workspace/agent-chat/pi-mark";
import type { Thread } from "../../workspace/agent-chat/events";
import type { LocalTurn } from "../../workspace/agent-chat/session";
import type { OMThread } from "../om/label";

// ---------------------------------------------------------------------------
// THE GRANT: what Claude or Codex in this tab may touch of the person's files. The guest runs Claude Code with
// --dangerously-skip-permissions (and Codex with no approvals), so inside its Linux it does anything; this list, checked
// again for every call by agent-frame-host.ts (a running turn of that chat's agent, a tool named here), is its whole
// reach outside that Linux:
//   - the address-based file tools (om/file-tools.ts, as open models have them): volumes, ls, read, open and
//     notebook_check on this browser's files, and also the person's hosts and Cloud only where the person turned that
//     on for the chat (linux-grant.ts readablePlaces: "My files by default", William Dec 21); write and edit in
//     THIS BROWSER ONLY (writeHosts is off, with no switch for it yet), never in /Cloud/ (Cloud's), only where the
//     place keeps history, each change credited to the agent (S6) and made only on a revision it read;
//   - the run verbs run_notebook, run_file and latex_build, on this browser's files (a notebook run in the chat's pane,
//     its outputs saved there; a script in the page's sandbox; a LaTeX build, nothing written);
//   - the pictures of the person's message, sent with it (message-pictures.ts): this browser's attachments that message
//     names, and no others, drawn again by this page;
//   - the memory and the board all the person's agents share (page/global.ts), unless turned off for the chat: read, and
//     written as an agent's, never as the person's;
//   - nothing else: no workspace verbs (the prototype's workspace_*), no host terminal, no keys, no Cloud writes.
const NAMES: Record<string, string> = { "agent:claude-in-browser": "Claude in your browser", "agent:codex-in-browser": "Codex in your browser" };
// (each chat's revisions read, by its agent: a change only on a version it read, a read in one turn serving the next)
const seenBy = new Map<string, Set<string>>();
const seenOf = (key: string) => { let s = seenBy.get(key); if (!s) { s = new Set(); seenBy.set(key, s); } return s; };
const katex = () => (import(new URL("../sagebrush-math.js", import.meta.url).href) as Promise<{ renderToString?: (tex: string, o: Record<string, unknown>) => string }>)
  .then((m) => (typeof m.renderToString === "function" ? { renderToString: m.renderToString } : null), () => null);
/** The file tools for one chat's agent: its changes by it (S6), shown in that chat, this browser only. */
function filesFor(c: FrameCall): FileToolsDeps {
  return {
    // (reads: this browser's files only, unless "also read my computers and Cloud" is on for this chat)
    locations: () => readablePlaces(locations(), readsWide(c.chat)),
    // (what "My files by default" leaves out, said, so the agent can tell the person instead of guessing)
    closed: () => ({ labels: readsWide(c.chat) ? [] : locations().filter((l) => l.kind !== "browser").map((l) => l.label), how: "The person can open them to this chat with \"Also read my computers and Cloud\" under the message box." }),
    open: (loc, e, _shown) => openLocationFile(loc, e, c.chat),
    person: personName,
    katex,
    writeHosts: () => false,
    author: () => authorOf({ kind: "agent", actor: c.actor, label: NAMES[c.actor] ?? "An agent in your browser", place: "this browser", person: personName() || null }),
    seen: seenOf(`${c.chat}\u0000${c.actor}`),
    // (Claude and Codex see pictures: read gives them one as an image)
    sees: true,
    // (notebook_check's code cells, run on a copy in a fresh interpreter, as an open model's are)
    runCells: runCellsHere,
  };
}
const text = (t: string, isError = false): ToolResult => ({ content: [{ type: "text", text: t }], ...(isError ? { isError: true } : {}) });
const RUN_OUT = 256 << 10;
/** A guest's tool call, checked by the frame host already (granted, during its chat's turn): answered here. */
export async function frameCall(c: FrameCall, signal: AbortSignal): Promise<ToolResult> {
  if (RUN_NAMES.has(c.name)) {
    let params;
    try { params = runArgs(c.name, c.args); } catch (e) { return text(String((e as Error).message), true); }
    const r = await linuxRun(c.actor, `workspace.${c.name}`, params, c.chat, signal) as { result?: Record<string, unknown>; error?: { code: string; message: string } };
    if (r?.error) return text(`${r.error.code}: ${r.error.message}`, true);
    if (c.name === "latex_build") {
      // (the report as text, the pages as images: what the agent made, seen)
      const { pages = [], ...rest } = (r?.result ?? {}) as { pages?: { n?: number; w?: number; h?: number; png?: string }[] };
      const imgs = (Array.isArray(pages) ? pages : []).filter((p) => p && typeof p.png === "string" && p.png.length < 1 << 20).slice(0, 4);
      const t = JSON.stringify({ ...rest, pages: imgs.map((p) => ({ n: p.n, w: p.w, h: p.h })) });
      return { content: [{ type: "text", text: t.length > RUN_OUT ? t.slice(0, RUN_OUT) : t }, ...imgs.map((p) => ({ type: "image" as const, data: p.png!.replace(/^data:image\/png;base64,/, ""), mimeType: "image/png" as const }))] };
    }
    const t = JSON.stringify(r?.result ?? null);
    return text(t.length > RUN_OUT ? JSON.stringify({ cut: true, result: t.slice(0, RUN_OUT) }) : t);
  }
  if (isGlobalTool(c.name)) return globalCall(c);
  if (!FILE_TOOLS.some((t) => t.name === c.name)) return text(`no tool ${c.name}`, true);
  const out = await fileTools(filesFor(c)).call(c.name, c.args, signal);
  const imgs = (out.images ?? []).flatMap((u) => { const m = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+=*)$/.exec(u); return m ? [{ type: "image" as const, data: m[2], mimeType: m[1] as "image/png" | "image/jpeg" }] : []; });
  return { content: [{ type: "text", text: out.text }, ...imgs], ...(out.isError ? { isError: true } : {}) };
}

/** The pictures the person's message shows, read from this browser's files; one that can't be sent is said to them too. */
function picturesOf(message: string): Promise<MessagePictures> | null {
  const got = messagePictures(message, async (path) => {
    const here = locations().find((l) => l.kind === "browser");
    if (!here) throw new Error("this browser's files aren't open");
    const { bytes } = await here.read(path);
    if (bytes.length > PAGE_READ_MAX) throw new Error("too large");
    return bytes;
  }, modelPicture);
  void got?.then(({ left }) => { if (left.length) toast(`${left.length === 1 ? "A picture" : `${left.length} pictures`} in your message couldn't be shown to the agent: ${left[0].why}.`, 8000); });
  return got;
}

/** Claude and Codex in this browser, made once: ready at once (nothing starts until a chat's turn or >_ needs it). */
export async function offerLinuxClaude(): Promise<void> {
  if (linuxClaude) return;
  const origin = linuxOrigin();
  if (!origin) return offerProto(); // (this preview: the prototype's client, served beside the page)
  try {
    setLinuxClaude(linuxAgents({ origin, grant: () => linuxGrant({ tools: globalTools(), instruction: globalInstruction() }), call: frameCall, pictures: picturesOf, more: globalContext, given: globalGiven, afresh: globalForget, say: (t) => toast(t, 8000) }));
    renderComposer();
    renderHeader(); // (after the composer: its placeholder names the agent, "Message Codex…")
  } catch (e) {
    toast(`Couldn't start the agent in browser: ${String((e as Error)?.message ?? e)}`, 8000);
  }
}

/** That client's agents, given the person's memory with their messages: it takes a prompt only, so the message waits for it. */
function withMemory(c: NonNullable<typeof linuxClaude>): NonNullable<typeof linuxClaude> {
  return {
    ...c,
    clear(chat) { globalForget(chat); c.clear(chat); },
    turn(prompt, emit, chat) {
      let inner: LocalTurn | null = null, over = false, end!: () => void;
      const done = new Promise<void>((r) => (end = r));
      void globalContext(chat, prompt).then((more) => {
        if (over) return;
        inner = c.turn(prompt + more, emit, chat);
        globalGiven(chat, true);
        void inner.done.then(end, end);
      });
      return {
        interrupt() { if (inner) return inner.interrupt(); if (over) return; over = true; globalGiven(chat, false); emit({ type: "turn_started" }); emit({ type: "turn_finished", outcome: "interrupted" }); end(); },
        answer: (...a: Parameters<LocalTurn["answer"]>) => inner?.answer(...a),
        steer: (text: string) => (inner as { steer?: (t: string) => boolean } | null)?.steer?.(text) ?? false,
        done,
      } as LocalTurn;
    },
  };
}
let protoAsked = false;
async function offerProto(): Promise<void> {
  if (protoAsked) return;
  protoAsked = true;
  try {
    const m = await import(/* @vite-ignore */ new URL("/linux-proto/client.mjs", location.href).href);
    m.offer({
      ready: (c: typeof linuxClaude) => { setLinuxClaude(c && withMemory(c)); renderComposer(); renderHeader(); },
      workspace: (actor: string) => (workspace && /^agent:(claude|codex)-in-browser$/.test(actor) ? workspace.forAgent(actor) : null),
      run: (actor: string, method: string, params: unknown) => linuxRun(actor, method, params, current().id, new AbortController().signal),
      // (the page's file tools by address, and the lines about them, as the frame's grant gives them)
      tools: (actor: string) => (NAMES[actor] ? {
        list: linuxGrant().tools.filter((t) => FILE_TOOLS.some((f) => f.name === t.name) || isGlobalTool(t.name)),
        call: (name: string, args: Record<string, unknown>) => frameCall({ actor, chat: current().id, name, args } as FrameCall, new AbortController().signal),
      } : null),
      instructions: () => `${FILES_INSTRUCTION}${globalInstruction()}`,
    });
  } catch (e) {
    protoAsked = false;
    toast(`Couldn't load the agent in browser: ${String((e as Error)?.message ?? e)}`, 8000);
  }
}

// (the run verbs for the workspace they were made for: made again when the page's workspace is another)
let linuxRunVerbs: { ws: Workspace; verbs: ReturnType<typeof runVerbsFor> } | null = null;
/** The run verbs the in-browser agent's tools offer, and no others. */
const LINUX_RUN_VERBS = new Set(["workspace.run_notebook", "workspace.run_file", "workspace.latex_build"]);
/** An in-browser agent's run verb call, bound to the chat that called it and that chat's running turn (as a pairing's
 *  run.context binds it): its result, or { error: { code, message } }. The grant is this browser's whole workspace
 *  with "May run code", for this page only (no grant dialog yet, #15053 c), and only while that turn runs: `signal`,
 *  aborted when it ends, ends the run at its next step (linux-grant.ts frameRunSide). */
function linuxRun(actor: string, method: string, params: unknown, chat: string, signal: AbortSignal): Promise<unknown> {
  return new Promise((resolve) => {
    if (!workspace || !/^agent:(claude|codex)-in-browser$/.test(actor)) return resolve({ error: { code: "missing", message: "The Sagebrush workspace isn't open on the page." } });
    if (!LINUX_RUN_VERBS.has(method) || !(RUN_VERBS as readonly string[]).includes(method)) return resolve({ error: { code: "invalid", message: `no run verb ${method}` } });
    const thread = state.threads.find((t) => t.id === chat);
    const turn = thread ? runningTurn(thread, "page") : null;
    if (!thread || !turn || signal.aborted) return resolve({ error: { code: "invalid", message: "no running turn in that chat" } });
    if (linuxRunVerbs?.ws !== workspace) linuxRunVerbs = { ws: workspace, verbs: runVerbsFor(agentRuns(workspace)) };
    const verbs = linuxRunVerbs.verbs;
    let done = false;
    const end = (v: unknown) => { if (!done) { done = true; resolve(v); } };
    const side = frameRunSide({ actor, agent: linuxOf(thread.id)?.name ?? "agent in browser", signal, open: () => !!linuxClaude, context: { conversation: thread.id, turnId: turn.turn_id }, done: end });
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
