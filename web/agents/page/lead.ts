// The Agents page (web/agents/page.ts) with the coordinator in front, where that's turned on (lead-flag.ts): a project is its
// coordinator's chat, large; its other agents are behind one button of the header. The side panel lists the projects alone. The
// chat itself, its message box, its files and its questions are the page's own, as everywhere.
//   - #lead-top: the header of a chat on the computers: a project's coordinator, or one agent. ⋯ shows the page's own beside it.
//   - #lead-page: a project's agents, and who coordinates one that has nobody: a place of its own (?agents=<project>, home.ts).
// What is said of the agents comes from their computers' lists (lead/model.ts). Choosing a coordinator gives that agent no right.
import { HOST_NEW, HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";
import { icon } from "../../workspace/icons";
import { calledTag, listedIn, projectNames } from "../project-names";
import { type Is, counts, countWords, firstPart, found, mayLead, type Row, rowsOf, type SeenHost, waitsIn } from "../lead/model";
import { LEAD_CSS } from "../lead/style";
import { $, toast } from "./dom";
import { boardPlace, fileMode, goHome, leadPlace, leavePlaces, onlyPlace, placeMoves, showChat, startHome, stateOfNew, syncPlaceUrl } from "./home";
import { hooks } from "./hooks";
import { newChatMenu } from "./host-agents";
import { leadOn } from "./lead-flag";
import { over } from "./left";
import { coordinatorOf, localActivity } from "./project-who";
import { coordinate } from "./projects";
import { agoNode } from "./questions";
import { renderThread } from "./render";
import { isRunning, state } from "./session";
import { newChatHere, renderSidebar } from "./sidebar";
import { hostAgents, openArtifact } from "./state";
import { stoppedHere } from "./stopped";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string | null | false | undefined)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k): k is Node | string => !!k)); return e; };
const btn = (label: string | Node, className: string, onclick: () => void, title = "") => { const b = el("button", { type: "button", className, onclick }, label); if (title) { b.title = title; b.setAttribute("aria-label", title); } return b; };
const KEY = "sb-lead-project";
/** The list of the agents in no project, in the address and in `shownFor`. */
const NONE = "-";

/** Every computer's chats, the empty ones too, and this browser's own. */
function seen(): SeenHost[] {
  const here = state.threads.filter((t) => t.entries.length).map((t) => { const a = localActivity(t, isRunning(t)); return { id: t.id, title: t.title, tags: t.project ? [t.project] : [], updated: a.updated, running: a.running, waiting: a.waiting, questions: a.questions.map((q) => ({ ...q, at: a.updated })), stopped: isRunning(t) ? null : stoppedHere(t) }; });
  return [...(hostAgents?.hosts(true) ?? []), { id: "", name: "this browser", state: "on" as const, chats: here }];
}
const projectIds = () => new Set(projectNames().map((p) => p.id));
const leadOf = (project: string) => { const c = coordinatorOf(project); return c?.here ? c : null; };
const rows = (project: string, hosts = seen()) => rowsOf(hosts, project === NONE ? null : project, projectIds(), project === NONE ? undefined : leadOf(project)?.chat);
const called = (project: string) => (project === NONE ? "Not in a project" : calledTag(project));

/** The project that is shown: the one of the chat in front, else the one last chosen. */
let last = "";
function projectNow(): string {
  if (leadPlace.on) return shownFor;
  const on = hostAgents?.agentIn(state.current), its = !fileMode && (on ? listedIn(on.tags) : listedIn([state.threads.find((t) => t.id === state.current)?.project ?? ""]));
  return its || last;
}
function remember(project: string) { last = project; try { localStorage.setItem(KEY, project); } catch {} }

// ---- drawn again only where something changed, never under a press, and the keyboard stays where it was
const drawn = new WeakMap<HTMLElement, string>();
let pressed = false, later = false;
function put(box: HTMLElement, key: unknown, kids: () => (Node | null | false)[]) {
  const k = JSON.stringify(key);
  if (drawn.get(box) === k) return;
  drawn.set(box, k);
  const on = box.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null, was = on?.dataset.k, top = box.scrollTop;
  box.replaceChildren(...kids().filter((x): x is Node => !!x));
  box.scrollTop = top;
  if (was !== undefined) [...box.querySelectorAll<HTMLElement>("[data-k]")].find((x) => x.dataset.k === was)?.focus({ preventScroll: true });
}
const keyed = <E extends HTMLElement>(e: E, k: string): E => { e.dataset.k = k; return e; };
export function drawLead() {
  if (!mounted) return;
  if (pressed) { later = true; return; }
  const hosts = seen();
  settle();
  drawList(hosts); drawTop(hosts);
  if (leadPlace.on) drawPage(hosts);
}

// ---- the projects
let side: HTMLElement, bar: HTMLElement, page: HTMLElement, mounted = false;
function drawList(hosts: SeenHost[]) {
  const names = projectNames(), now = projectNow(), loose = rowsOf(hosts, null, projectIds()).length;
  const l = names.map((p) => ({ id: p.id, name: p.name, n: waitsIn(hosts, p.id) }));
  put(side, [l, now, loose > 0, fileMode, leadPlace.on], () => [
    el("h2", { textContent: "Projects" }),
    ...[...l, ...(loose ? [{ id: NONE, name: called(NONE), n: 0 }] : [])].map((p) => {
      const on = p.id === now && !fileMode && !boardPlace.on, b = keyed(btn("", `lead-row${on ? " on" : ""}${p.id === NONE ? " quiet" : ""}`, () => openProject(p.id)), p.id);
      b.append(el("span", { textContent: p.name }));
      if (on) b.setAttribute("aria-current", "page");
      if (p.n) { const n = el("span", { className: "lead-n", textContent: String(p.n) }); b.append(n); b.setAttribute("aria-label", `${p.name}: ${p.n} ${p.n === 1 ? "waits" : "wait"} for you`); }
      return b;
    }),
  ]);
}
/** A project: its coordinator's chat; nobody coordinates it: who should. */
export function openProject(project: string) {
  starting = false;
  remember(project);
  document.body.classList.remove("nav-open");
  const c = project === NONE ? null : leadOf(project);
  if (c) openChat(c.chat);
  // (chosen, and not known to be there now: its computer isn't connected, say. Nobody else is offered in its place)
  else showPage(project, project !== NONE && !(coordinatorOf(project) && !coordinatorOf(project)!.gone) ? "choose" : "agents");
}
function openChat(id: string) {
  leavePlaces(id === state.current && !fileMode);
  if (hostAgents?.has(id)) void hostAgents.open(id); else void showChat(id);
}

// ---- the header
const dot = (is: Is) => el("i", { className: `lead-dot ${is}` });
/** The one button for all its agents. */
function agentsButton(project: string, its: Row[]) {
  const n = counts(its), b = keyed(btn("", "lead-agents", () => showPage(project, "agents")), "agents"), part = (is: Is, word: string, far = false) => (n[is] ? el("span", { className: far ? "far" : "" }, dot(is), String(n[is]), el("span", { className: "w", textContent: ` ${word}` })) : null);
  const kids = [part("work", "working"), part("stuck", "stuck"), part("away", "not connected"), part("done", "finished", n.work + n.stuck > 0)].filter((x): x is HTMLSpanElement => !!x);
  b.append(...(kids.length ? kids : [el("span", { textContent: "No other agents" })]), "›");
  b.setAttribute("aria-label", countWords(n));
  return b;
}
const menuButton = () => { const b = btn(icon("menu"), "lead-menu", () => $("#menu").click(), "Projects"); b.setAttribute("aria-controls", "chats"); return keyed(b, "menu"); };
const back = (to: string, go: () => void) => keyed(btn(`‹ ${to}`, "lead-back", go), "back");
function drawTop(hosts: SeenHost[]) {
  const id = state.current, on = hostAgents?.agentIn(id), project = on ? listedIn(on.tags) : undefined, lead = !!project && (leadOf(project)?.chat === id || wanted?.project === project && (wanted.chat === id || wanted.made === id));
  const mine = !!on || !!state.threads.find((t) => t.id === id)?.entries.length;
  document.body.classList.toggle("lead-chat", mine && !fileMode);
  if (!mine) return;
  const its = lead ? rows(project!, hosts) : [], n = counts(its), name = lead ? calledTag(project!) : on ? on.handle ?? on.title : state.threads.find((t) => t.id === id)!.title;
  const host = on && hosts.find((h) => h.chats.some((c) => c.id === id)), off = host && host.state === "off" ? "not connected" : "", files = $("#arts-top"), had = files.hidden ? "" : files.textContent ?? "", more = document.body.classList.contains("lead-more");
  put(bar, [id, project, lead, n, name, off, had, more], () => [
    lead ? menuButton() : back("Agents", () => showPage(project ?? NONE, "agents")),
    el("h1", { title: name }, lead && icon("flag"), name), off && el("small", { textContent: off }),
    el("span", { className: "sp" }),
    lead && agentsButton(project!, its),
    !!had && keyed(btn(had.replace(/\s*Artifacts\s*/, " "), "lead-files", () => files.click(), "Files of this chat"), "files"),
    (() => { const b = keyed(btn("⋯", "lead-dots", () => { document.body.classList.toggle("lead-more"); drawLead(); }, "More"), "more"); b.setAttribute("aria-expanded", String(more)); return b; })(),
  ]);
}

// ---- a project's agents, and who coordinates it
type Part = "agents" | "choose";
let shownFor = "", part: Part = "agents", filter: Is | null = null, typed = "", under: string | null = null;
/** What the list has of it: its computers haven't said yet, or can't. */
const unheard = () => hostAgents?.unheard() ?? null;
function drawPage(hosts: SeenHost[]) {
  const P = shownFor, its = rows(P, hosts), n = counts(its), has = P !== NONE && !!leadOf(P);
  if (part === "choose" && has) { openProject(P); return; }
  const is = filter ?? firstPart(n), l = typed.trim() ? found(its, typed) : its.filter((r) => r.is === is), wait = unheard(), board = !$("#side-board").hidden;
  const head = page.children[0] as HTMLElement, tools = page.children[1] as HTMLElement, list = page.children[2] as HTMLElement;
  put(head, [P, part, called(P), its.length, has, board, part === "choose" && n], () => [
    part === "agents" && P !== NONE ? back(has ? "Coordinator" : called(P), () => openProject(P)) : menuButton(),
    el("h1", { title: called(P) }, part === "choose" || P === NONE ? called(P) : `${its.length} ${its.length === 1 ? "agent" : "agents"}`), el("span", { className: "sp" }),
    part === "choose" && agentsButton(P, its),
    part === "agents" && keyed(btn("＋", "lead-dots", () => newAgent(P), "New agent"), "new"),
    part === "agents" && board && keyed(btn("Board", "lead-btn", () => $("#side-board").click()), "board"),
  ]);
  tools.hidden = part === "choose";
  if (part === "choose") {
    const may = mayLead(hostAgents?.hosts(true) ?? [], P), named = coordinatorOf(P);
    put(list, ["choose", P, may, !!named, busy], () => [el("div", { className: "lead-choose" }, icon("flag"), el("h2", { textContent: `Who coordinates ${called(P)}?` }),
      may.length > 0 && el("div", { className: "lead-set" }, ...may.map((c) => { const b = keyed(btn("", "lead-row", () => void choose(P, c)), c.chat); b.disabled = busy; b.append(el("span", {}, el("b", { textContent: `@${c.name}` }), el("small", { textContent: [c.title !== c.name ? c.title : "", c.on].filter(Boolean).join(" · ") })), el("span", { className: "link", textContent: "Choose" })); return b; })),
      keyed(btn("A new agent", "lead-btn", () => newLead(P)), "new"))]);
    return;
  }
  const seg = tools.firstElementChild as HTMLElement, parts: [Is, string][] = [["stuck", "Stuck"], ["work", "Working"], ["done", "Finished"], ...(n.away ? [["away", "Not connected"] as [Is, string]] : [])];
  put(seg, [n, is, !typed.trim()], () => parts.map(([k, w]) => { const b = keyed(btn(`${w} ${n[k]}`, "", () => { filter = k; typed = find().value = ""; drawLead(); }), k); b.setAttribute("aria-pressed", String(!typed.trim() && is === k)); return b; }));
  const none = wait === null && !its.length || wait?.asked.length ? "Looking up your agents…" : typed.trim() ? "No agent matches." : "None.";
  put(list, ["agents", P, l, l.length ? "" : none], () => (l.length ? l.map((r) => { const b = keyed(btn("", "lead-row", () => openChat(r.chat)), r.chat); b.append(el("b", {}, dot(r.is), r.name), el("span", { textContent: r.what }), el("small", {}, Number.isFinite(r.at) && r.at > 0 && agoNode(r.at))); return b; }) : [el("p", { className: "lead-none", textContent: none })]));
}
const find = () => page.querySelector<HTMLInputElement>("input")!;
function address(push: boolean) {
  if (over) return; // (as home.ts's: a document that is over no longer moves the address)
  const q = new URLSearchParams(location.search);
  for (const k of ["home", "chat", "msg", "file", "task", "new", "board", "bookmarks", "agents"]) q.delete(k);
  const extra = q.toString(), url = `${location.pathname}?agents=${shownFor}${extra ? `&${extra}` : ""}${location.hash}`;
  if (url === location.pathname + location.search + location.hash) return;
  if (push) history.pushState(stateOfNew(), "", url); else history.replaceState(history.state, "", url);
}
function showPage(project: string, as: Part, push = true) {
  const other = shownFor !== project || part !== as;
  onlyPlace(leadPlace);
  leadPlace.on = true; shownFor = project; part = as; under = openArtifact;
  if (other) { filter = null; typed = find().value = ""; }
  placeMoves();
  document.body.classList.add("lead-on");
  document.body.classList.remove("nav-open");
  if (push) address(true);
  syncPlaceUrl();
  drawLead();
}
function hide(say = true) {
  if (!leadPlace.on) return;
  leadPlace.on = false;
  document.body.classList.remove("lead-on");
  if (say) syncPlaceUrl();
  // (as the board's: the chat behind it is seen again)
  const chat = state.current;
  setTimeout(() => { if (!leadPlace.on && !fileMode && state.current === chat) renderThread(); renderSidebar(); drawLead(); });
}

// ---- who coordinates: an agent that is there, or a new one
let busy = false;
/** A new agent that is to coordinate a project: chosen once its computer has its first message and a name for it. Kept in this
 *  browser till then, so that a reload, or a first message that wasn't sent, loses nothing. `made`: its chat there. */
const WANTED = "sb-lead-wanted";
type Wanted = { project: string; chat: string; made?: string };
let wanted: Wanted | null = null, told = false;
function want(w: Wanted | null) { wanted = w; told = false; try { if (w) localStorage.setItem(WANTED, JSON.stringify(w)); else localStorage.removeItem(WANTED); } catch {} }
function kept<T>(key: string): T | null { try { return JSON.parse(localStorage.getItem(key) ?? "null") as T | null; } catch { return null; } }
/** Its chat there, as the page knows it, or as it was kept with the new chat that isn't sent yet (gone from there once it is). */
function follow(w: Wanted) {
  const now = hostAgents?.nowId(w.chat) ?? w.chat, l = now === w.chat ? kept<{ id?: string; made?: string }[]>(HOST_NEW) : null, made = now !== w.chat ? now : Array.isArray(l) ? l.find((x) => x?.id === w.chat)?.made : undefined;
  if (typeof made === "string" && made !== w.made) want({ ...w, made });
}
async function choose(project: string, c: { host: string; chat: string; name: string }) {
  if (busy) return;
  busy = true; drawLead();
  const no = await coordinate(project, { host: c.host, chat: c.chat, name: c.name }).catch((e) => String((e as Error)?.message ?? e));
  busy = false;
  if (no) toast(no, 8000);
  else if (leadPlace.on && shownFor === project && part === "choose") openChat(c.chat);
  drawLead();
}
function newAgent(project: string) { if (!newChatMenu(page, () => void here(), project === NONE ? undefined : project)) void here(); }
const here = async () => { if (await newChatHere()) leavePlaces(true); };
function newLead(project: string) {
  const ours = hostAgents?.ours() ?? [], on = hostAgents?.hosts().filter((h) => h.state === "on") ?? [], make = async (host: string) => { leavePlaces(); const chat = await hostAgents!.create(host, project); if (chat) { want({ project, chat }); drawLead(); } };
  if (!ours.length) { toast("Connect a computer first: a coordinator works on one of yours.", 6000); return; }
  if (on.length === 1 || ours.length === 1) { void make((on[0] ?? ours[0]!).id); return; }
  newChatMenu(page, () => toast("A coordinator works on one of your computers.", 6000), project);
}
let settling = false;
function settle() {
  if (!wanted || settling) return;
  if (leadOf(wanted.project)) { want(null); return; } // (chosen meanwhile, here or elsewhere: that stays)
  follow(wanted);
  const w = wanted, h = w.made ? hostAgents?.hosts().find((x) => x.state === "on" && x.chats.some((c) => c.id === w.made)) : undefined, c = h?.chats.find((x) => x.id === w.made);
  // (written in, named, and still in the project)
  if (!h || !c?.handle || !c.tags?.includes(w.project)) return;
  settling = true;
  void coordinate(w.project, { host: h.id, chat: c.id, name: c.handle }).catch((e) => String((e as Error)?.message ?? e)).then((no) => {
    if (wanted?.project === w.project && wanted.chat === w.chat) {
      if (no === null) want(null);
      // (not taken: said once, and tried again)
      else { if (!told) toast(`${calledTag(w.project)} has no coordinator yet: ${no}`, 8000); told = true; setTimeout(() => { settling = false; drawLead(); }, 30_000); return; }
    }
    settling = false; drawLead();
  });
}

// ---- the page's start: the address names nothing, so it opens at the project last chosen, once its coordinator is known
let starting = false;
function begin() {
  if (!starting || !fileMode) { starting = false; return; }
  const p = projectNames().find((x) => x.id === last) ?? projectNames()[0], c = p && leadOf(p.id);
  if (c) { starting = false; remember(p.id); openChat(c.chat); }
  else if (p && !unheard()?.asked.length && unheard() && !coordinatorOf(p.id)) { starting = false; openProject(p.id); }
}

export function mountLead() {
  if (!leadOn()) return;
  document.body.classList.add("lead");
  document.head.append(el("style", { textContent: LEAD_CSS }));
  try { last = localStorage.getItem(KEY) ?? ""; } catch {}
  { const w = kept<Wanted>(WANTED); if (typeof w?.project === "string" && typeof w.chat === "string") wanted = w; }
  // (signed out, here or in another tab: nothing of an account's projects stays)
  addEventListener(HOSTS_FORGOTTEN, () => { last = ""; want(null); try { localStorage.removeItem(KEY); } catch {} drawLead(); });
  side = el("section", { id: "lead-projects" }); side.setAttribute("aria-label", "Projects");
  const files = btn("", "lead-row quiet", () => { leavePlaces(); void goHome(); });
  files.id = "lead-files"; files.append(icon("folder"), el("span", { textContent: "Files" }));
  $("nav.side .brand").after(side); $("nav.side .side-tools").before(files);
  bar = el("div", { id: "lead-top" }); $("main > .top").prepend(bar);
  const search = el("input", { type: "search", placeholder: "Find an agent", oninput: () => { typed = search.value; drawLead(); } }); search.setAttribute("aria-label", "Find an agent");
  page = el("section", { id: "lead-page" }, el("div", { className: "lead-head" }), el("div", { className: "lead-tools" }, el("div", { className: "lead-seg" }), search), el("div", { className: "lead-list" }));
  page.setAttribute("aria-label", "Agents");
  $("#home").after(page);
  leadPlace.hide = hide;
  leadPlace.pop = (q) => {
    if (!q.has("agents")) { hide(false); return false; }
    const p = q.get("agents")!;
    showPage(p, p === NONE || coordinatorOf(p) ? "agents" : part === "choose" && shownFor === p ? "choose" : "agents", false);
    return true;
  };
  leadPlace.moved = () => { if (openArtifact !== under) hide(false); };
  leadPlace.begun = () => { under = openArtifact; };
  mounted = true;
  // (a press keeps its button: what comes meanwhile is drawn after its click)
  const mine = (t: EventTarget | null) => t instanceof Node && [side, bar, page].some((x) => x.contains(t)), up = () => { if (!pressed) return; pressed = false; if (later) { later = false; setTimeout(drawLead); } };
  addEventListener("pointerdown", (e) => { up(); if (e.button === 0 && mine(e.target)) pressed = true; }, true);
  for (const t of ["pointerup", "pointercancel"]) addEventListener(t, up, true);
  addEventListener("blur", up);
  hooks.sideRender.push(() => { begin(); drawLead(); });
  hooks.headerRender.push(drawLead);
  const q = new URLSearchParams(location.search), p = q.get("agents");
  if (p !== null) showPage(p, "agents", false);
  else starting = startHome === "" && !["home", "tex", "code", "board", "bookmarks"].some((k) => q.has(k));
  drawLead();
}
