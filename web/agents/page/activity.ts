// The Agents page (web/agents/page.ts): what runs now and what can start the person's agents by itself, on their computers
// (the next UI only). A button beside the sidebar's Agents heading, with how many proposals wait for the person; one by
// the message box of a chat that has any of its own; a line over that box while one of the chat's waits, so it can't
// scroll out of sight; a line there of what can start the chat's agent by itself, while it's idle; and the window they open (activity/view.ts), a file fetched when it's first opened.
import { hostRecords, HOSTS_CHANGED } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, HOSTS_KEY } from "../../workspace/hostlink/sign-out";
import { tokensOf } from "../../code/tokens";
import { locations } from "../../workspace/locations";
import { asleep, ended, inChat, openActivity, wakesLine, type Host } from "../activity/data";
import { blockLang } from "../code-color";
import { leaveBoard } from "./board";
import { $, toast } from "./dom";
import { FILES, fileMode, goHome, showChat } from "./home";
import { hooks } from "./hooks";
import { linkOf, onOurs, openLink, ourHosts } from "./host-live";
import { session, state } from "./session";
import { hostAgents, setOpenArtifact } from "./state";
import { openLocationFile } from "./location-file";
import { renderArtifacts, runningNotebooks } from "./pane";
import { uiNext } from "./ui-flag";

type Mod = typeof import("../activity/view");
type View = import("../activity/view").View;
type Where = import("../activity/view").Where;
let view: View | null = null, opening: Promise<View | null> | null = null;
let side: HTMLButtonElement, mine: HTMLButtonElement, strip: HTMLElement, wakes: HTMLButtonElement;
const activity = openActivity({ hosts: ourHosts, link: linkOf, open: (r) => openLink(r), changed: () => changed() });

const running = () => [
  ...state.threads.filter((t) => session.isRunning(t)).map((t) => ({ id: t.id, title: t.title, agent: "The agent" })),
  ...(hostAgents?.running() ?? []),
];
// ---- notebooks: those of this page, and those each host runs that no page has open here (their browser was closed, or
// it's another browser of the person's)
type There = { id: string; path: string; running: boolean };
const there = new Map<string, There[]>();
let looks = 0;
async function look() {
  const n = ++looks;
  await Promise.all(hostRecords().map(async (r) => {
    const a = await activity.call<{ kernels?: unknown }>(r.id, "kernel.list");
    // (one that can't be asked now, or is too old to say: nothing of it is listed)
    const l = "ok" in a && Array.isArray(a.ok.kernels) ? (a.ok.kernels as There[]).filter((k) => typeof k?.id === "string" && typeof k.path === "string").slice(0, 100) : [];
    if (n === looks) there.set(r.id, l);
  }));
  if (n === looks) changed();
}
const chatTitle = (id: string) => (id === FILES.id ? undefined : hostAgents?.about(id)?.title ?? session.chat(id)?.title);
function notebooks(): import("../activity/view").Notebook[] {
  const mine = runningNotebooks(), known = new Set(mine.map((m) => m.kernel));
  return [
    ...mine.map((m) => ({ key: m.key, title: m.title, running: m.running, where: m.host ?? "this browser", chat: chatTitle(m.thread) })),
    ...hostRecords().flatMap((r) => (there.get(r.id) ?? []).filter((k) => !known.has(k.id)).map((k) => ({ key: `${r.id}/${k.id}`, title: k.path.split("/").pop()!, running: k.running, where: r.name, apart: true as const }))),
  ];
}
async function openNotebook(key: string) {
  const m = runningNotebooks().find((x) => x.key === key);
  if (m) {
    // (the board gone from over it, as for a chat)
    leaveBoard(m.thread === FILES.id ? fileMode : m.thread === state.current && !fileMode);
    if (m.thread === FILES.id) return void goHome(true, m.id);
    if (hostAgents?.about(m.thread)) hostAgents.open(m.thread); else await showChat(m.thread);
    // (shown once its chat is: one that was left asks first)
    for (let i = 0; i < 100 && (state.current !== m.thread || fileMode); i++) await new Promise((r) => setTimeout(r, 50));
    if (state.current === m.thread && !fileMode) { setOpenArtifact(m.id); renderArtifacts(); }
    return;
  }
  const [host, id] = key.split("/"), k = there.get(host)?.find((x) => x.id === id), loc = locations().find((l) => l.id === `machine:${host}`);
  const h = k && loc ? await activity.call<{ home?: string }>(host, "fs.home") : null, home = h && "ok" in h ? String(h.ok.home ?? "").replace(/\/+$/, "") : "";
  if (!k || !loc || !home || !k.path.startsWith(`${home}/`)) return void toast("That notebook can't be opened now: its host isn't connected.", 5000);
  const path = k.path.slice(home.length);
  await goHome();
  openLocationFile(loc, { path } as Parameters<typeof openLocationFile>[1]);
}
async function stopNotebook(key: string, end: boolean): Promise<string | null> {
  const m = runningNotebooks().find((x) => x.key === key);
  if (m) { if (end) m.h.nb!.stopKernel(); else m.h.nb!.interrupt(); return null; }
  // (one this page doesn't have: its kernel ends, whichever browser started it)
  const [host, id] = key.split("/"), a = await activity.call(host, "kernel.stop", { id, any: true });
  void look();
  return "no" in a ? a.no : null;
}
async function load(): Promise<View | null> {
  if (view) return view;
  opening ??= (import(new URL("./activity.js", import.meta.url).href) as Promise<Mod>).then((m) => (view = m.mountActivity({
    activity, running, notebooks, look: () => void look(),
    openNotebook: (n) => void openNotebook(n.key), stopNotebook: (n, end) => stopNotebook(n.key, end),
    async stop(r) {
      const l = hostAgents?.about(r.id);
      if (!l) { const t = state.threads.find((x) => x.id === r.id); if (t) session.interrupt(t); return null; }
      const a = await activity.call(l.host, "chat.interrupt", { conversation: r.id, ...(r.turn ? { turn: r.turn } : {}) });
      return "no" in a ? a.no : null;
    },
    openChat(id) { leaveBoard(id === state.current && !fileMode); if (hostAgents?.about(id)) hostAgents.open(id); else void showChat(id); },
    // (a chat is its own computer's: one that names another's has no name here)
    chat: (host, id) => { const l = hostAgents?.about(id); return l?.host === host ? l : null; },
    tokens: (code, language) => tokensOf(code, blockLang(code, language)).map(([c, t]) => [c ?? "", t]),
  })), () => { opening = null; return null; });
  return opening;
}
async function show(where?: Where, sensor?: string) {
  const v = await load();
  if (v) v.open(where, sensor); else toast("This couldn't be loaded. Check your connection, then try again.", 5000);
}

/** The computer of the chat shown, and what's its own there. */
function here() {
  const l = hostAgents?.about(state.current), h: Host | undefined = l && activity.get(l.host);
  return h ? { host: h, ...inChat(h, state.current) } : null;
}
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const set = (b: HTMLElement, title: string) => { if (b.title !== title) { b.title = title; b.setAttribute("aria-label", title); } };
function draw() {
  const hosts = activity.all(), wait = activity.waiting(), now = running().length + notebooks().filter((b) => b.running).length, live = hosts.reduce((n, h) => n + h.items.filter((i) => !ended(i) && !i.state.startsWith("waiting") && !asleep(h, i)).length, 0);
  side.hidden = !hosts.length && !now && !runningNotebooks().length;
  side.classList.toggle("on", now > 0);
  const badge = $(".bcount", side);
  badge.hidden = !wait;
  if (wait && badge.textContent !== String(wait)) badge.textContent = String(wait);
  set(side, `Activity: ${[wait ? count(wait, "waits for you", "wait for you") : "", now ? `${now} running now` : "", live ? count(live, "can wake an agent", "can wake an agent") : ""].filter(Boolean).join(", ") || "nothing runs, and nothing can wake an agent"}`);
  const l = here(), items = l?.items.filter((i) => !i.state.startsWith("waiting")) ?? [], rest = items.filter((i) => asleep(l!.host, i)).length, asks = l?.proposals ?? [], n = items.length - rest;
  mine.hidden = !items.length && !asks.length;
  const num = $("span", mine);
  if (num.textContent !== String(n)) num.textContent = String(n);
  set(mine, `What can wake this chat's agent: ${n}${rest ? `, ${rest} paused` : ""}${asks.length ? `, ${count(asks.length, "waits for you", "wait for you")}` : ""}`);
  strip.hidden = !asks.length;
  const words = asks.length === 1 ? `The agent wants “${asks[0].spec.title}” to run by itself.` : asks.length ? `The agent wants ${asks.length} things to run by themselves.` : "";
  const text = $("span", strip);
  if (text.textContent !== words) text.textContent = words;
  // (while it works, what could start it says nothing)
  const line = l && !hostAgents?.running().some((r) => r.id === state.current) ? wakesLine(l.host, state.current) : "";
  wakes.hidden = !line;
  if (wakes.textContent !== line) wakes.textContent = wakes.title = line;
}
let due = false;
/** Drawn once for all that changed together. */
function changed() {
  if (due || !side) return;
  due = true;
  queueMicrotask(() => { due = false; draw(); view?.changed(); });
}

const icon = (d: string) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  for (const [k, v] of Object.entries({ viewBox: "0 0 16 16", width: "16", height: "16", fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) s.setAttribute(k, v);
  p.setAttribute("d", d);
  s.append(p);
  return s;
};
const PULSE = "M1.8 8.4h2.7l1.9-5 3.1 9.2 1.8-4.2h2.9", CLOCK = "M8 2.2a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 8 2.2M8 5v3.2l2.1 1.3";

if (typeof window !== "undefined" && uiNext()) {
  const button = (id: string, cls: string, d: string, count: string) => { const b = Object.assign(document.createElement("button"), { id, type: "button", className: cls, hidden: true }); b.append(icon(d), Object.assign(document.createElement("span"), { className: count })); b.setAttribute("aria-haspopup", "dialog"); return b; };
  side = button("activity-btn", "", PULSE, "bcount");
  mine = button("chat-activity", "icon", CLOCK, "");
  strip = Object.assign(document.createElement("div"), { id: "activity-strip", hidden: true });
  strip.setAttribute("role", "status");
  const review = Object.assign(document.createElement("button"), { type: "button", textContent: "Review" });
  strip.append(document.createElement("span"), review);
  side.onclick = () => void show();
  const chat = (first = false) => { const l = here(); if (l) void show({ host: l.host.id, conversation: state.current }, first ? l.proposals[0]?.id : undefined); };
  wakes = Object.assign(document.createElement("button"), { id: "activity-wakes", type: "button", hidden: true });
  wakes.setAttribute("aria-haspopup", "dialog");
  mine.onclick = wakes.onclick = () => chat();
  review.onclick = () => chat(true);
  hooks.composerExtras.push((composer) => { $("#row-gap", composer).before(mine); composer.before(strip, wakes); });
  hooks.start.push(() => { $("#side-agents .sec-hrow").append(side); sync(); });
  hooks.sideRender.push(changed);
  hooks.threadRender.push(changed);
  hooks.notebooks.push(changed);
  const sync = () => activity.sync();
  onOurs.add(sync);
  window.addEventListener(HOSTS_CHANGED, sync);
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) sync(); });
  // (signed out, here or in another tab: nothing of it stays on the page)
  window.addEventListener(HOSTS_FORGOTTEN, () => { view?.gone(); sync(); });
}
