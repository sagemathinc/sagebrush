// The Agents page (web/agents/page.ts): open models as a chat's agent, in this browser (the next UI, ?ui=next; in the
// classic UI nothing here runs). A chat may be answered by a model on OpenRouter or the person's own OpenAI-compatible
// endpoint (om/open-model.ts, Pi's loop in this tab); the person chooses it in the header's popover ("Use an open model
// in this browser…") and changes its settings from the quiet line under the composer (om/settings.ts). Such a chat's
// messages go to its model whatever else is connected (page/state.ts pageAgent, read by the chat session).
//
// The loop, the picker and the OpenAI SDK are a chunk of their own (om/chunk.ts, dist/agents/open-models.js), fetched
// the first time a chat needs them; the page's bundle carries only the chat's model's name (om/label.ts).
import { GIVEN_SO_FAR, type Draft } from "../../workspace/agent-chat/events";
import type { LocalTurn } from "../../workspace/agent-chat/session";
import { leftOut, openedAgain } from "../om/folder";
import { allowedAlways, sender, type Sender } from "../om/kept-for";
import { labelOf, normalizeSaved, seesOf, usedAt, type OMThread, type OpenModel } from "../om/label";
import type { ToHost } from "../om/picker";
import { $, toast } from "./dom";
import { hooks } from "./hooks";
import { watchModelKeys } from "./model-keys";
import { renderHeader } from "./header";
import { renderAll } from "./render";
import { current, interrupt, isRunning, save, session, state } from "./session";
import { addMarker } from "./sidebar";
import { editor, hostAgents, linuxClaude, linuxOf, openArtifact, pageAgent, setPageAgent } from "./state";
import { attachmentsNamed, leftNote, messagePictures, readNamed } from "../../workspace/message-pictures";
import { uiNext } from "./ui-flag";
import { openLocationFile } from "./location-file";
import { personName } from "./account";
import { knowOwner } from "../../workspace/account";
import { locations, type FileLocation, type LocationEntry } from "../../workspace/locations";
import { addressOf, resolve } from "../../workspace/address";
import { mayUse, pinPlaces, placesFor } from "./may-use";
import { myFilesView } from "./my-files";
import { zoneHere } from "../../workspace/person-time";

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
/** Whether a chat is answered by an open model in this browser (the next UI only): its composer takes any file. */
export const hasOpenModel = (chat: string) => uiNext() && !!modelOf(chat);
/** The files open beside a chat (its tabs of files: this browser's, or another location's; not one whose tab the person
 *  closed, unless it's shown again; nor one of a working folder from before the last "Context cleared" line, until the
 *  person opens it again), by address, the one shown marked when the chat is the one shown: its open model's
 *  context note (om/context-note.ts). */
function openFiles(chat: string): { address: string; shown?: boolean }[] {
  const t = thread(chat);
  if (!t) return [];
  const locs = locations(), shownHere = current().id === chat, closed = new Set(Array.isArray(t.closed) ? t.closed : []);
  const out: { address: string; shown?: boolean }[] = [];
  for (const a of t.artifacts ?? []) {
    if (!a.path || (closed.has(a.id) && !(shownHere && openArtifact === a.id))) continue;
    const loc = locs.find((l) => l.id === (a.location ?? "browser"));
    const address = loc ? addressOf(loc, a.path) : null;
    if (loc && address && !leftOut(t, address) && mayUse(chat, loc, a.path) !== "off") out.push({ address, ...(shownHere && openArtifact === a.id ? { shown: true } : {}) });
  }
  return out;
}
/** Those of them whose place is still open to the chat as its turn starts. */
const stillOpen = (chat: string, files: { address: string; shown?: boolean }[]) => files.filter((f) => { try { const r = resolve(f.address); return mayUse(chat, r.loc, r.path) !== "off"; } catch { return false; } });
/** notebook_check's code cells for Claude or Codex in the browser (page/linux.ts): run on a copy by the chunk's runner,
 *  in the notebook's language (`mode`), as an open model's are (the chunk fetched if it isn't here yet; null if it can't be: they aren't run). */
export const runCellsHere = (cells: string[], signal?: AbortSignal, mode?: string) =>
  (import(new URL("./open-models.js", import.meta.url).href) as Promise<Chunk>).then((c) => c.runCells(cells, signal, mode), () => null);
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
    (c) => (c.unused.say = (words) => toast(words, 12_000), { c, om: c.openModels({ thread, save: () => { save(); drawBlind(); }, files: fileDeps, pictures: { attachmentsNamed, leftNote, messagePictures, readNamed }, places: (chat) => placesFor(chat), context: openFiles, who: () => knowOwner(true) }) }),
    (e) => { chunk = null; throw e; },
  );
  return chunk;
}

/** A turn answered by the chunk's loop, started at once (the session needs its handle now): what the person does
 *  before the chunk is here (Stop; a steer, with the files open as they sent it) is kept and given to it. `opened`: the
 *  files open beside the chat as the person sent the message (openFiles, taken by the session then), whatever they open while it waits or loads;
 *  `by`: who sent it; `zone`: the time zone they were in. */
function turn(prompt: string, emit: (d: Draft) => void, chat: string, opened = openFiles(chat), by: Sender = sender(), zone = zoneHere()): LocalTurn {
  pinPlaces(chat);
  let inner: ReturnType<ReturnType<Chunk["openModels"]>["turn"]> | null = null, stopped = false;
  const end = (outcome: "interrupted" | "error") => { emit({ type: "turn_finished", outcome }); doneR(); };
  const steers: { text: string; opened: ReturnType<typeof openFiles>; zone: string | null }[] = [];
  let doneR!: () => void;
  const done = new Promise<void>((r) => (doneR = r));
  load().then(({ om }) => {
    if (stopped) return;
    inner = om.turn(prompt, emit, chat, stillOpen(chat, opened), by, zone);
    for (const s of steers.splice(0)) inner.steer(s.text, stillOpen(chat, s.opened), s.zone);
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
    steer(text) { if (inner) return inner.steer(text, openFiles(chat)); if (stopped) return false; steers.push({ text, opened: openFiles(chat), zone: zoneHere() }); return true; },
  };
}

/** The open model that last answered the person in another of this browser's chats, as a new chat would have it: how it
 *  thinks and its stricter privacy with it, but not that chat's own leave to train on what's said (only one given for that
 *  model always). */
export function lastModel(t: { id: string } = current()): OpenModel | null {
  let at = -1, last: OpenModel | null = null;
  for (const x of state.threads as OMThread[]) {
    if (x.id !== t.id) for (const m of [x.openModel, x.omUsed]) { const when = m ? usedAt(x, m) : -1; if (when > at) { at = when; last = m!; } }
  }
  if (!last) return null;
  const { allowCollection: may, allowBy: _b, chatName: _c, preamble: _p, ...m } = last;
  normalizeSaved(m);
  return { ...structuredClone(m), ...(may && allowedAlways().includes(m.model) ? { allowCollection: true } : {}) };
}
/** A chat's model is about to be another, or none: the one that answered there is still the one used last. */
function keepUsed(t: OMThread) { const m = t.openModel; if (!m || usedAt(t, m) < 0) return; const { preamble: _p, ...used } = m; t.omUsed = used; }
/** The chat whose picker is open. */
let picking: { chat: string; gone: AbortController } | null = null;
/** Choose (or change) the open model of a chat: the picker, then the chat's agent set and the page drawn for it. What
 *  the chat had right before (another tab may have changed it while the picker was open), if the person chose one, else null
 *  (the chat's model being another object says nothing: a merge with another tab's copy makes one). `last`: that one, the
 *  picker only if it can't answer as it is. */
export async function chooseOpenModel(t = current(), last: OpenModel | null = null): Promise<{ was: OpenModel | null; label: string | null } | null> {
  let got: Awaited<ReturnType<typeof load>>;
  try { got = await load(); } catch (e) { toast(`Couldn't load the open models: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 8000); return null; }
  // (another chat shown meanwhile, by Back say: the picker goes, nothing chosen)
  if (current().id !== t.id) return null;
  picking?.gone.abort();
  const mine = picking = { chat: t.id, gone: new AbortController() };
  const m = last && got.c.canAnswer(last) ? last : await got.c.pickOpenModel(last ?? modelOf(t.id), undefined, mine.gone.signal, false, () => isRunning(t));
  if (picking === mine) picking = null;
  if (!m) return null;
  const had = modelOf(t.id), before = { was: had && { ...had }, label: pageAgent?.label(t.id) ?? linuxOf(t.id)?.short ?? null };
  // (the same one, with another key say: the answer it's writing goes on)
  const same = !!had && had.provider === m.provider && had.model === m.model && had.base === m.base && isRunning(t);
  if (isRunning(t) && !same) interrupt(t);
  keepUsed(t as OMThread);
  got.om.set(t as OMThread, m, last);
  if (!same) session.agentChanged(t);
  renderAll();
  renderHeader();
  return before;
}

/** Another key for the open model of a chat, once its provider refused the one it has: the model stays. */
export async function otherKey(t = current()): Promise<void> {
  const now = modelOf(t.id);
  if (!now || now.provider === "webllm") return;
  let got: Awaited<ReturnType<typeof load>>;
  try { got = await load(); } catch (e) { toast(`Couldn't load the open models: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 8000); return; }
  if (current().id !== t.id) return;
  picking?.gone.abort();
  const mine = picking = { chat: t.id, gone: new AbortController() };
  const m = await got.c.pickOpenModel(now, undefined, mine.gone.signal, true);
  if (picking === mine) picking = null;
  if (m) { renderAll(); renderHeader(); }
}

/** The same, and a line in the chat says which model it goes on with, if it has turns: whether one was picked. */
export async function changeOpenModel(t = current(), last: OpenModel | null = null): Promise<boolean> {
  const had = await chooseOpenModel(t, last);
  if (!had) return false;
  const { was, label: before } = had;
  const m = modelOf(t.id)!;
  // (from the agent in the browser: that agent's settings for this chat go, so it's never two agents at once)
  if (linuxClaude?.agentOf(t.id)) { try { localStorage.removeItem(`lp-chat-${t.id}`); } catch {} }
  const now = pageAgent?.label(t.id) ?? null;
  // (another model, whatever it is called: two of an endpoint's can have one name (a/small, b/small), told apart by
  //  their ids, or by the endpoint's address)
  const other = !was || was.provider !== m.provider || was.model !== m.model || was.base !== m.base;
  const which = before !== now ? "" : ` (${was && was.model !== m.model ? m.model : m.base ?? m.model})`;
  if (before && now && other && t.entries.some((e) => e.kind === "turn")) addMarker(t, "agent-switched", `Switched to ${now}${which}, ${GIVEN_SO_FAR}`);
  return true;
}

/** An open model for one of the person's hosts: chosen in the same picker, with its key (`_key`: given to the host
 *  once, kept nowhere here). `gone`: the host was forgotten, so the picker closes. */
export async function pickForHost(to: ToHost, now: OpenModel | null = null): Promise<(OpenModel & { _key?: string; _keyOf?: string }) | null> {
  let got: Awaited<ReturnType<typeof load>>;
  try { got = await load(); } catch (e) { toast(`Couldn't load the open models: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 8000); return null; }
  return to.gone.aborted ? null : got.c.pickOpenModel(now, to);
}

/** The chat back to the page's usual agent: its open model forgotten (its key stays in this browser). */
export function stopOpenModel(t = current()) {
  const tt = t as OMThread;
  // (a turn still running on the model is stopped first: it spends from the key, and must not save its transcript back)
  if (isRunning(t)) interrupt(t);
  keepUsed(tt);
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
    void load().then(({ om }) => { if (current().id === t.id && modelOf(t.id) === m) { opts.hidden = false; om.drawOptions(opts, t.id, () => void changeOpenModel()); } }, () => {});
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
    box.append(b("om-who-change", "Change the model…", () => void changeOpenModel()), " ", b("om-who-stop", "Stop using it", () => stopOpenModel()));
  } else {
    const last = lastModel(t);
    if (last) box.append(b("om-who-last", `Use ${labelOf(last)}`, () => void changeOpenModel(current(), last)), " ");
    box.append(b("om-who-use", last ? "Another open model…" : "Use an open model in this browser…", () => void changeOpenModel()));
  }
  info.append(box);
}

const lookedUp = new Set<string>();
let blindSoon: ReturnType<typeof setTimeout> | undefined;
let blindAt = "";
/** …as it's typed: at once when a file comes into it or goes, else a moment after the last key (a long message takes a while
 *  to read). */
function blindTyped() {
  const at = editor?.value.match(/\/Attachments\/[^\n`">)]*/g)?.join("\n") ?? "";
  if (at !== blindAt) { blindAt = at; return drawBlind(); }
  if (!at) return;
  clearTimeout(blindSoon);
  blindSoon = setTimeout(drawBlind, 200);
}
/** Above the model's settings line, while the message being written shows a picture its model can't see: said before it's sent. */
function drawBlind() {
  clearTimeout(blindSoon);
  const m = modelOf(current().id), sees = m && seesOf(m), text = m && sees !== true ? editor?.value ?? "" : "";
  const shows = !!text && attachmentsNamed(text).some((x) => x.sure), blind = shows && sees === false;
  // (one chosen before it was kept whether it does: asked of the catalogue once a chat, and drawn then (its save))
  if (shows && sees === null && !lookedUp.has(`${current().id} ${m!.model}`)) {
    const chat = current().id;
    lookedUp.add(`${chat} ${m!.model}`);
    void load().then(({ om }) => om.looksUp(chat)).catch(() => {});
  }
  let p = document.getElementById("om-blind");
  if (!blind) return void p?.remove();
  if (!p) {
    p = document.createElement("p"); p.id = "om-blind"; p.setAttribute("role", "status");
    p.style.cssText = "max-width:760px;margin:6px auto 0;font-size:13px;color:var(--muted)";
    $("#agent-opts").before(p);
  }
  // (an endpoint's: as the person said, in its settings)
  const own = m!.provider === "endpoint", words = `${m!.name} ${own ? "isn't set to see" : "can't see"} pictures: it will be told only that one is there. `;
  if (p.firstChild?.textContent === words) return;
  const b = Object.assign(document.createElement("button"), { type: "button", className: "linkish", textContent: own ? "If it sees them, say so in its settings…" : "Change the model…", onclick: () => { if (own) document.querySelector<HTMLElement>("#agent-opts .om-line")?.click(); else void changeOpenModel(); } });
  b.style.cssText = "all:unset;cursor:pointer;text-decoration:underline";
  p.replaceChildren(words, b);
}
if (uiNext()) {
  hooks.draftChange.push(blindTyped); hooks.headerRender.push(drawBlind); hooks.sent.push(() => queueMicrotask(drawBlind));
  setPageAgent({
    has: (chat) => !!modelOf(chat),
    name: (chat) => { const m = modelOf(chat); return m ? `${labelOf(m)} in browser` : null; },
    label: (chat) => { const m = modelOf(chat); return m ? labelOf(m) : null; },
    turn,
    opened: openFiles,
    sender,
  });
  // (who is here can be told while the page still loads, before there is a chat to draw it for)
  let drawn = false;
  hooks.headerRender.push((t) => { drawn = true; drawForChat(t); }, (t) => { if (picking && picking.chat !== t.id) picking.gone.abort(); });
  watchModelKeys(() => { if (drawn) drawForChat(current()); });
}
