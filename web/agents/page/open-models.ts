// The Agents page (web/agents/page.ts): open models as a chat's agent, in this browser (the next UI, ?ui=next; in the
// classic UI nothing here runs). A chat may be answered by a model on OpenRouter or the person's own OpenAI-compatible
// endpoint (om/open-model.ts, Pi's loop in this tab); the person chooses it in the header's popover ("Use an open model
// in this browser…") and changes its settings from the quiet line under the composer (om/settings.ts). Such a chat's
// messages go to its model whatever else is connected (page/state.ts pageAgent, read by the chat session).
//
// The loop, the picker and the OpenAI SDK are a chunk of their own (om/chunk.ts, dist/agents/open-models.js), fetched
// the first time a chat needs them; the page's bundle carries only the chat's model's name (om/label.ts).
import { headFor } from "../dialog-head";
import { aboutChat } from "./chat-about";
import type { Draft, Thread } from "../../workspace/agent-chat/events";
import type { LocalTurn } from "../../workspace/agent-chat/session";
import { leftOut, openedAgain } from "../om/folder";
import type { OpenItem } from "../om/context-note";
import { labelOf, normalizeSaved, type OMThread, type OpenModel } from "../om/label";
import { $, toast } from "./dom";
import { hooks } from "./hooks";
import { renderHeader } from "./header";
import { renderAll } from "./render";
import { current, interrupt, isRunning, save, session, state } from "./session";
import { fileMode } from "./home";
import { hostAgents, openArtifact, setPageAgent } from "./state";
import { uiNext } from "./ui-flag";
import { openLocationFile } from "./location-file";
import { personName } from "./account";
import { locations, type FileLocation, type LocationEntry } from "../../workspace/locations";
import { addressOf, resolve } from "../../workspace/address";
import { ask, mayUse, pinPlaces, placesFor } from "./may-use";
import { myFilesView } from "./my-files";
import { chatMemory, globalCall, globalContext, globalForget, globalGiven, globalInstruction, globalTools } from "./global";

type Chunk = typeof import("../om/chunk");
const thread = (id: string) => state.threads.find((t) => t.id === id) as OMThread | undefined;
/** The chat's open model, if it has one (a saved ":batch" choice made its base model, and kept so). */
function modelOf(chat: string): OpenModel | null {
  const m = thread(chat)?.openModel ?? null;
  if (m && normalizeSaved(m)) save();
  return m;
}
/** The file tools' page side: a file the agent opens is shown beside the chat (S4's location pane); the person the
 *  agent works for (the signed-in account's name: its changes' history says so); KaTeX, for notebook_check's math,
 *  from the page's math bundle when it has it (a LaTeX build's), else none. */
const fileDeps = {
  // (into the chat whose agent asked: another may be shown by the time the call answers)
  open: (loc: FileLocation, e: LocationEntry, _shown: string, chat?: string) => openLocationFile(loc, e, chat),
  person: personName,
  cloud: () => { const v = myFilesView(); return !!v && v.state !== "other-account"; },
  katex: () => (import(new URL("../sagebrush-math.js", import.meta.url).href) as Promise<{ renderToString?: (tex: string, o: Record<string, unknown>) => string }>)
    .then((m) => (typeof m.renderToString === "function" ? { renderToString: m.renderToString } : null), () => null),
};
/** The person's memory and the message board, for the open models: Claude's and Codex's here (page/linux.ts), by the same
 *  calls. (memory_index and the like only read; the others change what every agent of theirs sees.) */
const CHANGES = new Set(["memory_write", "memory_archive", "board_post", "board_reply", "board_claim", "board_done"]);
const memory = {
  on: (chat: string) => chatMemory(chat) && globalTools().length > 0,
  tools: () => globalTools().map((t) => { const s = t.inputSchema as { properties?: Record<string, object>; required?: string[] }; return { name: t.name, args: s.properties ?? {}, required: s.required ?? [], doc: t.description, ...(CHANGES.has(t.name) ? { changes: true } : {}) }; }),
  instruction: globalInstruction,
  call: async (chat: string, name: string, args: Record<string, unknown>) => { const r = await globalCall({ chat, name, args, who: modelOf(chat)?.name.replace(/\s*\(free\)\s*$/i, "") }); return { text: r.content.map((c) => (c.type === "text" ? c.text : "")).join("\n"), ...(r.isError ? { isError: true } : {}) }; },
  context: globalContext, given: globalGiven, forget: globalForget,
};
/** Whether a chat's open model takes them: one that calls tools, and not on this browser's GPU (its context is too small). */
export const openModelMemory = (chat: string) => { const m = uiNext() ? modelOf(chat) : null; return !!m && m.tools !== false && m.provider !== "webllm"; };
/** Whether a chat is answered by an open model in this browser (the next UI only): its composer takes any file. */
export const hasOpenModel = (chat: string) => uiNext() && !!modelOf(chat);
/** The files open beside a chat (its tabs of files: this browser's, or another location's; not one whose tab the person
 *  closed, unless it's shown again; nor one of a working folder from before the last "Context cleared" line, until the
 *  person opens it again), by address, the one shown marked when the chat is the one shown: its open model's
 *  context note (om/context-note.ts). */
export function openFiles(chat: string): OpenItem[] {
  const t = thread(chat);
  if (!t) return [];
  const locs = locations(), shownHere = current().id === chat, closed = new Set(Array.isArray(t.closed) ? t.closed : []);
  const out: OpenItem[] = [];
  for (const a of t.artifacts ?? []) {
    if (!a.path || (closed.has(a.id) && !(shownHere && openArtifact === a.id))) continue;
    const loc = locs.find((l) => l.id === (a.location ?? "browser"));
    const address = loc ? addressOf(loc, a.path) : null;
    const shown = shownHere && !fileMode && openArtifact === a.id;
    if (loc && address && !leftOut(t, address) && mayUse(chat, loc, a.path) !== "off") out.push({ address, ...(shown ? { shown: true } : {}) });
    else if (shown) out.push({ address: null, shown: true, why: loc && mayUse(chat, loc, a.path) === "off" ? `its place is off for this chat. ${ask()}` : address && leftOut(t, address) ? "it is from before the context was cleared" : "it can't be reached by an address" });
  }
  return out;
}
/** Those of them whose place is still open to the chat as its turn starts. */
export const stillOpen = (chat: string, files: OpenItem[]) => files.filter((f) => { if (f.address === null) return true; try { const r = resolve(f.address); return mayUse(chat, r.loc, r.path) !== "off"; } catch { return false; } });
/** The whiteboards' tools and their versions (om/whiteboard-tools.ts), in the open models' chunk. */
export const whiteboardsHere = () => (import(new URL("./open-models.js", import.meta.url).href) as Promise<Chunk>).then((c) => c.whiteboards);
/** notebook_check's code cells for Claude or Codex in the browser (page/linux.ts): run on a copy by the chunk's runner,
 *  in the notebook's language (`mode`), as an open model's are (the chunk fetched if it isn't here yet; null if it can't be: they aren't run). */
export const runCellsHere = (cells: string[], signal?: AbortSignal, mode?: string) =>
  (import(new URL("./open-models.js", import.meta.url).href) as Promise<Chunk>).then((c) => c.runCells(cells, signal, mode), () => null);
/** search for Claude or Codex in the browser (page/linux.ts): the open models' own, from the same chunk. */
export const searchHere = (query: unknown, memory: boolean) =>
  (import(new URL("./open-models.js", import.meta.url).href) as Promise<Chunk>).then((c) => c.search(query, { memory }), () => ({ text: "search isn't available now", isError: true }));
/** OpenRouter's public list read (no key), its prices kept in this browser (agent-chat/prices.ts). */
export const openPricesSoon = () => (import(new URL("./open-models.js", import.meta.url).href) as Promise<Chunk>).then((c) => c.knownCatalogue()).then(() => {});
/** My files as Claude's or Codex's Linux has them (page/linux.ts), in the same chunk. */
export const linuxCloudHere = (...a: ConstructorParameters<Chunk["LinuxCloud"]>) =>
  (import(new URL("./open-models.js", import.meta.url).href) as Promise<Chunk>).then((c) => new c.LinuxCloud(...a));
/** The person opened a file beside a chat (its tab, its card, the Files tree). */
hooks.fileOpened.push((t, id) => { if (openedAgain(t as OMThread, t.artifacts.find((a) => a.id === id)?.path)) save(); });
let chunk: Promise<{ c: Chunk; om: ReturnType<Chunk["openModels"]> }> | null = null;
/** The chunk, fetched once (a failed fetch tried again next time). */
function load() {
  chunk ??= (import(new URL("./open-models.js", import.meta.url).href) as Promise<Chunk>).then(
    (c) => ({ c, om: c.openModels({ thread, save: () => save(), files: fileDeps, places: (chat) => placesFor(chat), context: openFiles, memory,
      used: () => (state.threads as OMThread[]).flatMap((t) => (t.openModel ? [t.openModel] : [])).slice(0, 20), use: (chat, m) => { const t = thread(chat); if (t) void load().then(({ om }) => give(om, t, m)); }, busy: (chat) => { const t = thread(chat); return !!t && isRunning(t); } }) }),
    (e) => { chunk = null; throw e; },
  );
  return chunk;
}

/** A turn answered by the chunk's loop, started at once (the session needs its handle now): what the person does
 *  before the chunk is here (Stop, a steer) is kept and given to it. `opened`: the files open beside the chat as the
 *  person sent the message (openFiles, taken by the session then), whatever they open while it waits or loads. */
function turn(prompt: string, emit: (d: Draft) => void, chat: string, opened = openFiles(chat)): LocalTurn {
  pinPlaces(chat);
  let inner: LocalTurn | null = null, stopped = false;
  const end = (outcome: "interrupted" | "error") => { emit({ type: "turn_finished", outcome }); doneR(); };
  const steers: string[] = [];
  let doneR!: () => void;
  const done = new Promise<void>((r) => (doneR = r));
  load().then(({ om }) => {
    if (stopped) return;
    inner = om.turn(prompt, emit, chat, stillOpen(chat, opened));
    for (const s of steers.splice(0)) inner.steer?.(s);
    void inner.done.then(doneR);
  }, (e) => {
    if (stopped) return;
    emit({ type: "turn_started" });
    emit({ type: "turn_error", code: "load", message: `The open model's code couldn't be loaded (${String((e as Error)?.message ?? e).slice(0, 200)}). Check your connection and try again.` });
    end("error");
  });
  return {
    // (at once, also while the chunk is still on its way: nothing of it is waited for)
    interrupt() { if (inner) return inner.interrupt(); if (stopped) return; stopped = true; emit({ type: "turn_started" }); end("interrupted"); },
    answer(id, approve) { inner?.answer(id, approve); },
    done,
    steer(text) { if (inner) return inner.steer?.(text) ?? false; if (stopped) return false; steers.push(text); return true; },
  };
}

/** Choose (or change) the open model of a chat: the picker, then the chat's agent set and the page drawn for it. */
export async function chooseOpenModel(t = current()) {
  let got: Awaited<ReturnType<typeof load>>;
  try { got = await load(); } catch (e) { toast(`Couldn't load the open models: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 8000); return; }
  const m = await got.c.pickOpenModel(modelOf(t.id));
  if (m) give(got.om, t, m);
}
function give(om: ReturnType<Chunk["openModels"]>, t: Thread, m: OpenModel) {
  if (isRunning(t)) interrupt(t);
  om.set(t as OMThread, m);
  session.agentChanged(t);
  renderAll();
  renderHeader();
}
/** The settings of a chat's open model in this browser, in their window (`at`: at that row). */
export async function openModelSettings(t: Thread, at?: "steps") {
  try { (await load()).om.settings($("#agent-opts"), t.id, () => void chooseOpenModel(t), at); const h = document.getElementById("om-set-title"); if (h) headFor(h, "Agent and model", aboutChat(t.id)); } catch (e) { toast(`Couldn't load the open models: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 8000); }
}
/** "Model settings" in what a turn says when it ended at its limit of steps (workspace/message-link.ts stoppedAt): a click
 *  or Enter opens those of the chat shown, wherever its model runs. */
const settingsLink = (e: Event) => {
  const l = e.target instanceof Element ? e.target.closest(".settings-link") : null;
  if (!l || (e instanceof KeyboardEvent && (e.key !== "Enter" || e.repeat))) return;
  e.preventDefault();
  const t = current();
  if (hostAgents?.has(t.id)) hostAgents.settings(t.id, "steps"); else if (hasOpenModel(t.id)) void openModelSettings(t, "steps"); else toast("This chat isn't on an open model now.", 5000);
};

/** An open model for one of the person's hosts: chosen in the same picker, with its key (`_key`: given to the host
 *  once, kept nowhere here). `gone`: the host was forgotten, so the picker closes. */
export async function pickForHost(host: string, gone: AbortSignal): Promise<(OpenModel & { _key?: string }) | null> {
  let got: Awaited<ReturnType<typeof load>>;
  try { got = await load(); } catch (e) { toast(`Couldn't load the open models: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 8000); return null; }
  return gone.aborted ? null : got.c.pickOpenModel(null, { host, gone });
}

/** The chat back to the page's usual agent: its open model forgotten (its key stays in this browser). */
export function stopOpenModel(t = current()) {
  const tt = t as OMThread;
  // (a turn still running on the model is stopped first: it spends from the key, and must not save its transcript back)
  if (isRunning(t)) interrupt(t);
  delete tt.openModel; delete tt.omSession;
  save();
  session.agentChanged(t);
  renderAll();
  renderHeader();
}

/** The header for a chat whose agent is an open model: its name, "in your browser"; the popover's buttons to choose
 *  one or change it; and the line under the composer (its settings). */
function drawForChat(t: { id: string }) {
  const m = modelOf(t.id);
  const opts = $("#agent-opts");
  if (m) {
    const who = $("#who");
    const dot = document.createElement("span");
    dot.className = "conn on";
    const small = document.createElement("small");
    small.textContent = "in your browser";
    who.replaceChildren(dot, document.createTextNode(labelOf(m) + " "), small);
    void load().then(({ om }) => { if (current().id === t.id && modelOf(t.id) === m) { opts.hidden = false; om.drawOptions(opts, t.id, () => void chooseOpenModel()); } }, () => {});
  // (a chat on a host draws its own: page/host-agents.ts)
  } else if (opts.querySelector(":scope > .om-line") && !hostAgents?.has(t.id)) {
    opts.replaceChildren();
    opts.hidden = true;
  }
  const info = $("#who-info");
  info.querySelector(".om-who")?.remove();
  const box = document.createElement("p");
  box.className = "om-who";
  const b = (cls: string, text: string, run: () => void) => { const x = document.createElement("button"); x.type = "button"; x.className = cls; x.textContent = text; x.onclick = () => { info.hidden = true; $("#who").setAttribute("aria-expanded", "false"); $("#who").focus(); run(); }; return x; };
  if (m) {
    info.textContent = `This chat's agent is ${labelOf(m)}, running in this tab (only while it's open). Your key stays in this browser.`;
    box.append(b("om-who-change", "Change the model…", () => void chooseOpenModel()), " ", b("om-who-stop", "Stop using it", () => stopOpenModel()));
  } else {
    box.append(b("om-who-use", "Use an open model in this browser…", () => void chooseOpenModel()));
  }
  info.append(box);
}

if (uiNext()) {
  setPageAgent({
    has: (chat) => !!modelOf(chat),
    name: (chat) => { const m = modelOf(chat); return m ? `${labelOf(m)} in browser` : null; },
    label: (chat) => { const m = modelOf(chat); return m ? labelOf(m) : null; },
    turn,
    opened: openFiles,
  });
  hooks.headerRender.push(drawForChat);
  hooks.start.push(() => { document.addEventListener("click", settingsLink); document.addEventListener("keydown", settingsLink); });
}
