// The Agents page (web/agents/page.ts): what runs now and what can start the person's agents by itself, on their computers
// (the next UI only). A button beside the sidebar's Agents heading, with how many proposals wait for the person; one by
// the message box of a chat that has any of its own, with how many can start its agent by itself, which lists them, and what it left running; a line
// over that box while one of the chat's waits, so it can't scroll out of sight; and the window they open (activity/view.ts),
// a file fetched when it's first opened.
import { HOSTS_CHANGED } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, HOSTS_KEY } from "../../workspace/hostlink/sign-out";
import { tokensOf } from "../../code/tokens";
import { asleep, ended, inChat, openActivity, jobWords, wakesOf, type Host, type Job, type Wait } from "../activity/data";
import { blockLang } from "../code-color";
import { $, toast } from "./dom";
import { addUnsent } from "./drafts";
import { fileMode, leavePlaces, showChat } from "./home";
import { hooks } from "./hooks";
import { linkOf, onOurs, openLink, ourHosts } from "./host-live";
import { openThings } from "./open-things";
import { goesOn, stoppedHere, stopWords } from "./stopped";
import { session, state } from "./session";
import { hostAgents } from "./state";
import { uiNext } from "./ui-flag";

type Mod = typeof import("../activity/view");
type View = import("../activity/view").View;
type Where = import("../activity/view").Where;
let view: View | null = null, opening: Promise<View | null> | null = null;
let side: HTMLButtonElement, mine: HTMLButtonElement, strip: HTMLElement;
const activity = openActivity({ hosts: ourHosts, link: linkOf, open: (r) => openLink(r), changed: () => changed() });
/** the notebooks, terminals and whiteboards there are (page/open-things.ts) */
const things = openThings({ call: activity.call, changed: () => changed() });

const running = () => [
  ...state.threads.filter((t) => session.isRunning(t)).map((t) => ({ id: t.id, title: t.title, agent: "The agent" })),
  ...(hostAgents?.running() ?? []),
];
/** The agents whose last turn didn't end well, the latest first. */
const stopped = () => [
  ...state.threads.filter((t) => !session.isRunning(t)).flatMap((t) => { const s = stoppedHere(t); return s ? [{ id: t.id, title: t.title, where: "in this browser", words: stopWords(s), says: s.says, at: s.at }] : []; }),
  ...(hostAgents?.hosts() ?? []).flatMap((h) => h.chats.flatMap((c) => (c.stopped ? [{ id: c.id, title: c.title, where: `on ${h.name}`, words: stopWords({ kind: c.stopped.kind }), says: c.stopped.says, at: c.stopped.at, ...(c.stopped.again ? { then: goesOn(c.stopped.again) } : {}) }] : []))),
].sort((a, b) => b.at - a.at);
async function load(): Promise<View | null> {
  if (view) return view;
  opening ??= (import(new URL("./activity.js", import.meta.url).href) as Promise<Mod>).then((m) => (view = m.mountActivity({
    activity, running, stopped, limit, things: things.list, look: () => void things.look(), openThing: things.open, stopThing: things.stop,
    async stop(r) {
      const l = hostAgents?.about(r.id);
      if (!l) { const t = state.threads.find((x) => x.id === r.id); if (t) session.interrupt(t); return null; }
      const a = await activity.call(l.host, "chat.interrupt", { conversation: r.id, ...(r.turn ? { turn: r.turn } : {}) });
      return "no" in a ? a.no : null;
    },
    openChat(id) { leavePlaces(id === state.current && !fileMode); if (hostAgents?.about(id)) hostAgents.open(id); else void showChat(id); },
    // (a chat is its own computer's: one that names another's has no name here)
    chat: (host, id) => { const l = hostAgents?.about(id); return l?.host === host ? l : null; },
    chats: (host) => hostAgents?.hosts().find((h) => h.id === host)?.chats.map(({ id, title }) => ({ id, title })) ?? [],
    write: (host, chat, prompt, name, text) => void write(host, chat, prompt, name, text),
    tokens: (code, language) => tokensOf(code, blockLang(code, language)).map(([c, t]) => [c ?? "", t]),
  })), () => { opening = null; return null; });
  return opening;
}
/** A chat opened (""; a new one there) with a message in its box and a file with it. The person sends it, or doesn't. */
async function write(host: string, chat: string, prompt: string, name: string, text: string) {
  const agents = hostAgents;
  if (!agents) return;
  leavePlaces(chat === state.current && !fileMode);
  if (chat) await agents.open(chat);
  // (the person stayed where they were, or the computer is gone: nothing is written there, nor into the chat they see)
  const id = chat ? agents.nowId(chat) : await agents.create(host), put = id && !fileMode && agents.nowId(id) === agents.nowId(state.current) ? agents.attach(id) : null;
  if (!id || !put) { toast("The chat didn't open, so nothing was written.", 5000); return; }
  agents.attaching(id, true);
  try { const path = await put(name, new TextEncoder().encode(text)); addUnsent(agents.nowId(id), `${prompt}\n\nFile: \`${path}\``); }
  catch (e) { toast(`Not written: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 6000); }
  finally { agents.attaching(id, false); }
}
/** How many wakes a day a computer allows, to be changed: in its own window, the one place for it. */
const limit = (host: string, paid: boolean) => hostAgents?.panel(host, paid ? "paid-wakes" : "wakes");
async function resume(host: string) {
  const a = await activity.call(host, "sensor.pause", { paused: false });
  if ("no" in a) toast(a.no, 5000); else void activity.load(host);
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
/** One chat's wakes, on its computer. */
const wakes = (h: Host, chat: string) => wakesOf(h, chat, "the agent", h.on ? !!hostAgents?.running().some((r) => r.id === chat) : undefined);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const set = (b: HTMLElement, title: string) => { if (b.title !== title) { b.title = title; b.setAttribute("aria-label", title); } };
function draw() {
  const hosts = activity.all(), wait = activity.waiting(), now = running().length + things.running() + hosts.reduce((n, h) => n + h.jobs.length, 0), cut = stopped().length, live = hosts.reduce((n, h) => n + h.items.filter((i) => !ended(i) && !i.state.startsWith("waiting") && !asleep(h, i)).length, 0);
  side.hidden = !hosts.length && !now && !cut && !things.any();
  side.classList.toggle("on", now > 0);
  const badge = $(".bcount", side);
  badge.hidden = !wait;
  if (wait && badge.textContent !== String(wait)) badge.textContent = String(wait);
  set(side, `Activity: ${[wait ? count(wait, "waits for you", "wait for you") : "", now ? `${now} running now` : "", cut ? `${cut} stopped` : "", live ? count(live, "can wake an agent", "can wake an agent") : ""].filter(Boolean).join(", ") || "nothing runs, and nothing can wake an agent"}`);
  const l = here(), w = l && wakes(l.host, state.current), rest = w ? w.rows.length - w.n : 0, asks = l?.proposals ?? [], n = w?.n ?? 0, jobs = l?.jobs ?? [];
  mine.hidden = !w?.rows.length && !w?.wait && !asks.length && !jobs.length;
  const num = $("span", mine);
  if (num.textContent !== String(n + jobs.length)) num.textContent = String(n + jobs.length);
  set(mine, `${count(n, "wake-up", "wake-ups")}${rest ? `, ${rest} paused` : ""}${asks.length ? `, ${count(asks.length, "waits for you", "wait for you")}` : ""}${jobs.length ? `, ${count(jobs.length, "job runs", "jobs run")}` : ""}: what can start this agent by itself${jobs.length ? ", and what it left running" : ""}${w?.wait ? `. ${w.wait.words}` : ""}`);
  // (held, by what a person may end: another picture, not only another colour. Those that wait for a turn's end aren't)
  const held = !!w?.wait?.holds;
  if (mine.classList.toggle("held", held) !== (mine.dataset.icon === "held")) { mine.dataset.icon = held ? "held" : ""; $("svg", mine).replaceWith(icon(held ? HELD : CLOCK)); }
  drawList();
  strip.hidden = !asks.length;
  const words = asks.length === 1 ? `The agent wants “${asks[0].spec.title}” to run by itself.` : asks.length ? `The agent wants ${asks.length} things to run by themselves.` : "";
  const text = $("span", strip);
  if (text.textContent !== words) text.textContent = words;
}
/** The list over the clock, open: what can start this chat's agent, one line each; over the page, so nothing moves. */
let list: { box: HTMLElement; head: HTMLElement; jobs: HTMLElement; /** each job's row, by its id */ rows: Map<string, HTMLElement>; chat: string; said: string; rest: string; shut: (back?: boolean) => void } | null = null;
function drawList() {
  if (!list) return;
  const l = here(), w = l && wakes(l.host, state.current);
  if (!l || !w || mine.hidden || list.chat !== state.current || (!w.rows.length && !w.wait && !l.jobs.length)) { list.shut(); return; }
  const top: Wait[] = [...(l.host.on ? [] : [{ words: `${l.host.name} isn't connected: this is what it last said.`, holds: false }]), ...(w.wait ? [l.host.on ? w.wait : { ...w.wait, act: undefined }] : [])], said = JSON.stringify([top, w.rows, l.host.on, l.jobs.map((j) => [j.id, jobWords(j), ending.has(j.id)])]);
  if (said === list.said) return;
  list.said = said;
  const el = (tag: string, cls: string, text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
  const ul = el("ul", "wl-rows"), at = list.box.querySelector(".wl-rows")?.scrollTop ?? 0;
  ul.tabIndex = 0; ul.setAttribute("aria-label", "What can start this agent by itself");
  for (const r of w.rows) { const li = el("li", r.paused ? "off" : "", r.words); li.title = r.title; if (r.paused && !l.host.paused) li.append(el("small", "", "paused")); ul.append(li); }
  const host = l.host.id, act = (words: string, title: string, onclick: () => void) => Object.assign(el("button", "wl-act", words), { type: "button", title, onclick });
  const note = (t: Wait) => { const p = el("p", t.holds ? "wl-note holds" : "wl-note", t.words); if (t.act) p.append(" ", t.act === "resume" ? act("Resume", `Wake-ups on ${l.host.name} go on`, () => void resume(host)) : act("Raise…", `Allow more a day, in the window of ${l.host.name}`, () => { list?.shut(); limit(host, t.act === "raise-chat"); })); return p; };
  const more = Object.assign(el("button", "wl-more", "Change them…"), { type: "button", title: "Pause, run or delete them, in Activity", onclick: () => { list?.shut(); show({ host: l.host.id, conversation: state.current }).catch(() => {}); } });
  const on = document.activeElement as HTMLElement | null, inside = !!on && list.box.contains(on), focused = inside && !list.jobs.contains(on) && on !== list.box ? on!.className : "";
  // (what it started that goes on after its turns: each can be ended here. A job's row stays the same one as its words
  //  change, so the focus, and a press under way, stay with that job)
  const { jobs, rows } = list;
  for (const [id, li] of rows) if (!l.jobs.some((j) => j.id === id)) { li.remove(); rows.delete(id); }
  l.jobs.forEach((j, i) => {
    let li = rows.get(j.id);
    if (!li) {
      const end = Object.assign(el("button", "wl-end", "End"), { type: "button", title: `End it: ${j.command.slice(0, 300)}`, onclick: () => void endJobs(host, [j]) });
      end.setAttribute("aria-label", `End ${j.title}`);
      li = el("li", ""); li.dataset.job = j.id; li.append(Object.assign(el("span", "", j.title), { title: j.command.slice(0, 1000) }), el("small", ""), end); rows.set(j.id, li);
    }
    const small = li.querySelector("small")!, words = jobWords(j);
    if (small.textContent !== words) small.textContent = words;
    li.querySelector("button")!.disabled = !l.host.on || ending.has(j.id);
    if (jobs.children[i] !== li) jobs.insertBefore(li, jobs.children[i] ?? null);
  });
  const head = list.head; head.hidden = jobs.hidden = !l.jobs.length;
  // (the rest is made anew only when it says something else)
  const rest = JSON.stringify([top, w.rows, l.host.on, !l.jobs.length]);
  if (rest !== list.rest) {
    list.rest = rest;
    for (const x of [...list.box.children]) if (x !== head && x !== jobs) x.remove();
    list.box.append(...(w.rows.length || w.wait || !l.jobs.length ? [el("div", "wl-h", "Can start this agent by itself")] : []), ...top.map(note), ...(w.rows.length ? [ul] : []), ...(w.rows.length || w.wait ? [more] : []));
    ul.scrollTop = at;
  }
  // (what had it is gone, or its job is ending: the list itself has it, never another job's End)
  if (inside && (!on!.isConnected || (on as HTMLButtonElement).disabled)) ((focused && list.box.querySelector<HTMLElement>(`.${CSS.escape(focused)}`)) || list.box).focus({ preventScroll: true });
  const b = mine.getBoundingClientRect(), wide = list.box.offsetWidth;
  Object.assign(list.box.style, { left: `${Math.round(Math.max(8, Math.min(b.left, innerWidth - wide - 8)))}px`, bottom: `${Math.round(innerHeight - b.top + 6)}px`, maxHeight: `${Math.round(b.top - 14)}px` });
}
function toggleList(open: () => void) {
  if (list) { list.shut(); return; }
  const l = here(), w = l && wakes(l.host, state.current);
  // (only what waits for the person: that's read in the window)
  if (!w || (!w.rows.length && !w.wait && !l!.jobs.length)) { open(); return; }
  const box = Object.assign(document.createElement("div"), { id: "wakes-list", tabIndex: -1 }), head = Object.assign(document.createElement("div"), { className: "wl-h", textContent: "Goes on after its turns" }), jobs = Object.assign(document.createElement("ul"), { className: "wl-jobs" });
  jobs.setAttribute("aria-label", "What this agent left running"); box.append(head, jobs);
  box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "What can start this agent by itself");
  const away = (e: Event) => { if (!box.contains(e.target as Node) && !mine.contains(e.target as Node)) list?.shut(); }, resized = () => list?.shut();
  document.body.append(box);
  addEventListener("pointerdown", away, true); addEventListener("resize", resized);
  box.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); list?.shut(true); } };
  list = { box, head, jobs, rows: new Map(), chat: state.current, said: "", rest: "", shut(back) { list = null; clearInterval(look); box.remove(); mine.setAttribute("aria-expanded", "false"); removeEventListener("pointerdown", away, true); removeEventListener("resize", resized); if (back) mine.focus(); } };
  mine.setAttribute("aria-expanded", "true");
  // (what a job prints isn't said by its computer: asked again while the list is open)
  const look = setInterval(() => { const h = here(); if (h?.jobs.length) void activity.load(h.host.id); }, 5000);
  drawList();
  box.querySelector<HTMLElement>(".wl-end, .wl-rows, .wl-more")?.focus({ preventScroll: true });
}
/** the jobs asked to end */
const ending = new Set<string>();
/** Ends these jobs, those the person was shown: what the agent started since goes on. */
async function endJobs(host: string, jobs: Job[]) {
  for (const j of jobs) ending.add(j.id);
  drawList();
  const no = (await Promise.all(jobs.map((j) => activity.call<{ ended: boolean }>(host, "job.end", { id: j.id })))).find((r) => "no" in r);
  if (no && "no" in no) toast(no.no, 5000);
  await activity.load(host);
  for (const j of jobs) ending.delete(j.id);
  drawList();
}
let due = false;
/** Drawn once for all that changed together. */
function changed() {
  if (due || !side) return;
  due = true;
  queueMicrotask(() => { due = false; draw(); view?.changed(); for (const f of hooks.wakes) f(); });
}

const icon = (d: string) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  for (const [k, v] of Object.entries({ viewBox: "0 0 16 16", width: "16", height: "16", fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) s.setAttribute(k, v);
  p.setAttribute("d", d);
  s.append(p);
  return s;
};
const PULSE = "M1.8 8.4h2.7l1.9-5 3.1 9.2 1.8-4.2h2.9", CLOCK = "M8 2.2a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 8 2.2M8 5v3.2l2.1 1.3", HELD = "M8 2.2a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 8 2.2M6.4 5.8v4.4M9.6 5.8v4.4";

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
  mine.setAttribute("aria-expanded", "false");
  mine.onclick = () => toggleList(chat);
  review.onclick = () => chat(true);
  hooks.composerExtras.push((composer) => { $("#row-gap", composer).before(mine); composer.before(strip); });
  hooks.start.push(() => { $("#side-agents .sec-h").after(side); sync(); });
  hooks.wakesWait = (id) => { const a = hostAgents?.about(id), h = a && activity.get(a.host); return h?.on && !h.stale ? wakes(h, id).wait : null; };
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
