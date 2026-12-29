// The Agents page (web/agents/page.ts): what runs now and what can start the person's agents by itself, on their computers
// (the next UI only). A button beside the sidebar's Agents heading, with how many proposals wait for the person; one by
// the message box of a chat that has any of its own, with what its agent left running counted too; a line over that box while one of the chat's waits, so it can't
// scroll out of sight; a line there of what can start the chat's agent by itself, while it's idle; and the window they open (activity/view.ts), a file fetched when it's first opened.
import { HOSTS_CHANGED } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, HOSTS_KEY } from "../../workspace/hostlink/sign-out";
import { tokensOf } from "../../code/tokens";
import { asleep, ended, inChat, openActivity, wakesLine, type Host, type Job } from "../activity/data";
import { blockLang } from "../code-color";
import { leaveBoard } from "./board";
import { $, toast } from "./dom";
import { fileMode, showChat } from "./home";
import { hooks } from "./hooks";
import { linkOf, onOurs, openLink, ourHosts } from "./host-live";
import { openThings } from "./open-things";
import { session, state } from "./session";
import { hostAgents } from "./state";
import { uiNext } from "./ui-flag";

type Mod = typeof import("../activity/view");
type View = import("../activity/view").View;
type Where = import("../activity/view").Where;
let view: View | null = null, opening: Promise<View | null> | null = null;
let side: HTMLButtonElement, mine: HTMLButtonElement, strip: HTMLElement, wakes: HTMLButtonElement;
const activity = openActivity({ hosts: ourHosts, link: linkOf, open: (r) => openLink(r), changed: () => changed() });
/** the notebooks, terminals and whiteboards there are (page/open-things.ts) */
const things = openThings({ call: activity.call, changed: () => changed() });

const running = () => [
  ...state.threads.filter((t) => session.isRunning(t)).map((t) => ({ id: t.id, title: t.title, agent: "The agent" })),
  ...(hostAgents?.running() ?? []),
];
async function load(): Promise<View | null> {
  if (view) return view;
  opening ??= (import(new URL("./activity.js", import.meta.url).href) as Promise<Mod>).then((m) => (view = m.mountActivity({
    activity, running, things: things.list, look: () => void things.look(), openThing: things.open, stopThing: things.stop,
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
  const hosts = activity.all(), wait = activity.waiting(), now = running().length + things.running() + hosts.reduce((n, h) => n + h.jobs.length, 0), live = hosts.reduce((n, h) => n + h.items.filter((i) => !ended(i) && !i.state.startsWith("waiting") && !asleep(h, i)).length, 0);
  side.hidden = !hosts.length && !now && !things.any();
  side.classList.toggle("on", now > 0);
  const badge = $(".bcount", side);
  badge.hidden = !wait;
  if (wait && badge.textContent !== String(wait)) badge.textContent = String(wait);
  set(side, `Activity: ${[wait ? count(wait, "waits for you", "wait for you") : "", now ? `${now} running now` : "", live ? count(live, "can wake an agent", "can wake an agent") : ""].filter(Boolean).join(", ") || "nothing runs, and nothing can wake an agent"}`);
  const l = here(), items = l?.items.filter((i) => !i.state.startsWith("waiting")) ?? [], rest = items.filter((i) => asleep(l!.host, i)).length, asks = l?.proposals ?? [], n = items.length - rest, jobs = l?.jobs ?? [];
  mine.hidden = !items.length && !asks.length && !jobs.length;
  const num = $("span", mine);
  if (num.textContent !== String(n + jobs.length)) num.textContent = String(n + jobs.length);
  set(mine, `What can wake this chat's agent: ${n}${rest ? `, ${rest} paused` : ""}${asks.length ? `, ${count(asks.length, "waits for you", "wait for you")}` : ""}${jobs.length ? `; ${count(jobs.length, "job it left running", "jobs it left running")}` : ""}`);
  strip.hidden = !asks.length;
  const words = asks.length === 1 ? `The agent wants “${asks[0].spec.title}” to run by itself.` : asks.length ? `The agent wants ${asks.length} things to run by themselves.` : "";
  const text = $("span", strip);
  if (text.textContent !== words) text.textContent = words;
  // (while it works, what could start it says nothing)
  const line = l && !hostAgents?.running().some((r) => r.id === state.current) ? wakesLine(l.host, state.current) : "";
  wakes.hidden = !line;
  if (wakes.textContent !== line) wakes.textContent = wakes.title = line;
}
/** Ends these jobs, those the person was shown: what the agent started since goes on. */
async function endJobs(host: string, jobs: Job[]) {
  const no = (await Promise.all(jobs.map((j) => activity.call<{ ended: boolean }>(host, "job.end", { id: j.id })))).find((r) => "no" in r);
  if (no && "no" in no) toast(no.no, 5000);
  await activity.load(host);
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
  hooks.start.push(() => { $("#side-agents .sec-h").after(side); sync(); });
  hooks.sideRender.push(changed);
  hooks.threadRender.push(changed);
  // (Stop ends the turn, not what it left running: said, with a way to end that too)
  hooks.stopped.push(async (id) => {
    const at = hostAgents?.about(id)?.host;
    if (!at || !activity.get(at)?.has) return;
    await activity.load(at);
    const jobs = inChat(activity.get(at), id).jobs;
    if (jobs.length && state.current === id) toast(jobs.length === 1 ? `1 job goes on: ${jobs[0].title.slice(0, 60)}` : `${jobs.length} jobs go on`, 10_000, { label: jobs.length === 1 ? "End it too" : "End them too", run: () => void endJobs(at, jobs) });
  });
  hooks.notebooks.push(changed);
  const sync = () => activity.sync();
  onOurs.add(sync);
  window.addEventListener(HOSTS_CHANGED, sync);
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) sync(); });
  // (signed out, here or in another tab: nothing of it stays on the page)
  window.addEventListener(HOSTS_FORGOTTEN, () => { view?.gone(); sync(); });
}
