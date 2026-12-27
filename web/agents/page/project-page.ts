// The Agents page: a project's own window, from its name in the chat list (host/docs/global.md, Projects): what a project is,
// who is in it, what it gives them and what it doesn't. What it says of who writes to whom and who is given what is what the
// hosts do (host/src/messages/messages.ts; memory/read.ts and board/store.ts scopesFor; verbs.ts AND_HOSTS): a change there
// is a change of these words. Its agents are drawn in place as they work, come and go; nothing else in it moves.
import type { Thread } from "../../workspace/agent-chat/events";
import { calledTag, projectNames } from "../project-names";
import { showChat } from "./home";
import { hooks } from "./hooks";
import { openMemoryWindow } from "./memory";
import { onOutside, openOutside, theirs } from "./outside";
import { activity, localActivity, type Agent, agentsIn, coordinatorOf, worksWith } from "./project-who";
import { coordinate, dialog, nameAgent, rename } from "./projects";
import { isRunning, state } from "./session";
import { leadSign } from "./sidebar";
import { hostAgents } from "./state";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
const HERE = "this browser";

export function openProjectPage(id: string) {
  const d = dialog(calledTag(id)), head = d.querySelector("h3")!, button = (textContent: string, onclick: () => void, className = "") => el("button", { type: "button", textContent, onclick, className });
  d.classList.add("host-page-dlg", "project-page");
  const list = el("div", { className: "pp-list" }), none = el("p", { className: "muted", textContent: "No agents yet. Drag one here in the chat list, or start a new chat." }), count = el("span", { className: "hp-v" });
  const rows = new Map<string, { box: HTMLElement; el: HTMLElement; now: HTMLElement; line: HTMLElement; wake: HTMLElement; name: HTMLElement; as: HTMLElement; at: HTMLElement; said: string; called: string }>();
  /** One agent's line: its chat's name, what others call it, its computer, and how it is. A press shows its chat. */
  function row(a: Agent, lead?: string) {
    const off = a.host.state !== "on", info = activity(a, off, a.chat);
    let r = rows.get(a.chat);
    if (!r) {
      const name = el("span", { className: "pp-name" }), as = el("span", { className: "pp-as" }), at = el("span", { className: "pp-at" }), now = el("span", { className: "pp-now" });
      const line = el("span", { className: "pp-line" }), wake = el("span", { className: "pp-wake" });
      const b = button("", () => {
        d.close();
        if (!a.host.id) void showChat(a.chat);
        else if (b.dataset.question) hostAgents?.answer(a.chat, b.dataset.question);
        else hostAgents?.open(a.chat);
      }, "pp-row");
      b.dataset.agent = a.chat;
      b.append(name, as, at, now, line, wake);
      const box = el("div", { className: "pp-item" }, b, ...(a.host.id ? [Object.assign(button("Name…", () => naming(a.chat), "pp-edit"), { title: "Change its name for messages" })] : []));
      rows.set(a.chat, (r = { box, el: b, now, line, wake, name, as, at, said: "", called: "" }));
      list.append(box);
    }
    // (the space: its words are read out one after another)
    const put = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; };
    put(r.name, a.title);
    const as = a.handle ? ` @${a.handle}` : a.host.id && a.updated !== Infinity ? " no name yet" : "", leads = a.chat === lead;
    if (r.called !== as + leads) { r.called = as + leads; r.as.title = as || (a.host.id ? "Its first message names it" : "A chat in this browser gets no messages"); r.as.replaceChildren(as, ...(leads ? [", ", leadSign(calledTag(id)), " coordinator"] : [])); }
    put(r.at, ` ${a.host.id ? "on" : "in"} ${a.host.name}`);
    const stopped = !off && !a.waiting && !a.running && !!a.stopped && !a.stopped.again, kind = JSON.stringify([info, a.running, a.waiting, stopped]);
    if (r.said === kind) return;
    r.said = kind;
    r.el.title = info.tip;
    r.el.dataset.question = info.question ?? "";
    const dot = !off && (a.waiting || a.running || stopped) ? el("span", { className: a.waiting ? "pp-ask" : a.running ? "dot" : "pp-stop" }) : null;
    r.now.replaceChildren(" ", ...(dot ? [dot] : []), info.status);
    put(r.line, info.line && " " + info.line);
    r.line.classList.toggle("holds", info.holds);
    put(r.wake, info.wake && " " + info.wake);
  }
  /** Its name for messages, changed in its own row, which is as high as it was. */
  function naming(chat: string) {
    const r = rows.get(chat), a = agentsIn(id).find((x) => x.chat === chat);
    if (!r || !a || r.box.querySelector(".pp-naming")) return;
    const name = el("input", { type: "text", maxLength: 41, value: a.handle ?? "", spellcheck: false, autocapitalize: "off", placeholder: "from its title" }), say = el("small", { textContent: `Name for messages of ${a.title}` });
    name.setAttribute("aria-label", `Name for messages of ${a.title}`); say.setAttribute("role", "status");
    const ok = button("Save", () => void save(), "primary"), shut = () => { f.remove(); r.el.inert = false; (r.box.querySelector(".pp-edit") as HTMLElement | null)?.focus(); }, f = el("div", { className: "pp-naming" }, el("div", {}, el("span", { textContent: "@" }), name, ok, button("Cancel", shut)), say);
    async function save() {
      if (ok.disabled) return;
      ok.disabled = true;
      const e = name.value.trim() === (a!.handle ?? "") ? null : await nameAgent(chat, name.value).catch((x) => String((x as Error)?.message ?? x));
      ok.disabled = false;
      if (e === null) { shut(); draw(); return; }
      say.textContent = say.title = e; say.classList.add("pj-no"); name.focus();
    }
    f.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); } else if (e.key === "Enter" && e.target === name && !e.isComposing) { e.preventDefault(); void save(); } });
    r.el.inert = true;
    r.box.append(f);
    name.focus(); name.select();
  }
  function its(): Agent[] {
    const here = (state.threads as Thread[]).filter((t) => t.project === id).map((t): Agent => ({ chat: t.id, title: t.title, host: { id: "", name: HERE, state: "on" }, ...localActivity(t, isRunning(t)) }));
    return [...agentsIn(id), ...here];
  }
  // ---- its coordinator: chosen here, by the person alone (signed by this page; global/projects.ts coordinate)
  const pick = el("select"), leads = el("p", { className: "pp-lead-says" });
  pick.setAttribute("aria-label", "Coordinator"); leads.setAttribute("role", "status");
  let busy = false, no = "", offered = "";
  function drawLead(l: Agent[]) {
    const c = coordinatorOf(id), may = l.filter((a) => a.host.id && a.handle && a.updated !== Infinity && (hostAgents?.about(a.chat)?.agent !== "Open model" || a.chat === c?.chat)), v = c && !c.gone ? c.chat : "";
    const options = [["", "None"], ...may.map((a) => [a.chat, `@${a.handle} on ${a.host.name}`]), ...(v && !may.some((a) => a.chat === v) ? [[v, `@${c!.name} on a computer not connected now`]] : [])], sig = JSON.stringify([options, v]);
    if (sig !== offered && !busy) { offered = sig; pick.replaceChildren(...options.map(([value, textContent]) => el("option", { value, textContent }))); pick.value = v; }
    pick.disabled = busy || options.length < 2;
    const t = no || (busy ? "Saving…" : c?.gone ? `@${c.name} was its coordinator and is out of the project now, so there's none.` : options.length < 2 ? "Once it has an agent on one of your computers, that can be the coordinator." : "Hands out the work and keeps the overview: the others report to it, and ask it before they ask you. It gets no right over them.");
    if (leads.textContent !== t) leads.textContent = t;
    leads.classList.toggle("pj-no", !!no);
  }
  pick.onchange = async () => {
    const a = agentsIn(id).find((x) => x.chat === pick.value);
    busy = true; no = ""; draw();
    try { no = (await coordinate(id, a?.handle ? { host: a.host.id, chat: a.chat, name: a.handle } : null)) ?? ""; } catch (e) { no = String((e as Error)?.message ?? e); }
    busy = false; offered = ""; draw();
  };
  // ---- those of its agents that are outside (host/docs/outside.md): a press shows one
  const outs = el("div", { className: "pp-list pp-outs" }), outCount = el("span", { className: "hp-v" });
  let outWas = "";
  function drawOutside() {
    const l = theirs().filter((x) => x.projects.includes(id)).map((x) => ({ key: x.key, name: x.called, at: x.computer, on: x.hosts.some((h) => h.connected), gone: !!x.ended }));
    const now = JSON.stringify(l);
    if (now === outWas) return;
    outWas = now;
    const had = (document.activeElement as HTMLElement | null)?.dataset.agent, n = l.length ? String(l.length) : "";
    outs.replaceChildren(...l.map((x) => {
      const b = button("", () => { d.close(); void openOutside({ key: x.key }); }, "pp-row");
      b.dataset.agent = x.key;
      b.append(el("span", { className: "pp-name", textContent: x.name }), el("span", { className: "pp-as", textContent: ` @${x.name}@outside` }), el("span", { className: "pp-at", textContent: ` on ${x.at}` }), el("span", { className: "pp-now", textContent: x.gone ? " its last day has passed" : x.on ? " connected" : " not connected" }));
      return b;
    }));
    outs.hidden = !l.length; outCount.textContent = n;
    if (had) outs.querySelector<HTMLElement>(`[data-agent="${CSS.escape(had)}"]`)?.focus();
  }
  const together = el("dd"), key = el("dd", { textContent: id });
  together.style.minHeight = "2lh";
  /** Which of the computers that have its agents work together, as they say (asked while Details is open). */
  let asked = 0, computers = "";
  async function drawTogether(l: Agent[]) {
    const hosts = [...new Map(l.filter((a) => a.host.id).map((a) => [a.host.id, a.host])).values()];
    // A turn can redraw the window many times without changing its computers.
    const sig = JSON.stringify(hosts);
    if (sig === computers) return;
    computers = sig;
    const mine = ++asked;
    if (hosts.length < 2) { together.textContent = hosts.length ? `Its agents are all on ${hosts[0].name}.` : "It has no agents on a computer."; return; }
    together.textContent = "Checking…";
    const says = await Promise.all(hosts.map(async (h) => [h, await worksWith(h.id)] as const));
    if (mine !== asked) return;
    const known = says.filter(([, s]) => s), apart = known.flatMap(([h, s]) => hosts.filter((x) => x.id > h.id && !s!.has(x.id)).map((x) => `${h.name} and ${x.name} don't work together now, so their agents can't write to each other.`)), quiet = says.filter(([, s]) => !s).map(([h]) => h.name);
    together.textContent = [...apart, ...(!apart.length && !quiet.length ? [`${and(hosts.map((h) => h.name))} work together.`] : []), ...(quiet.length ? [`Not connected now: ${and(quiet)}.`] : [])].join(" ");
  }
  const lines = (title: string, ...l: string[]) => el("section", { className: "pp-says" }, el("h4", { textContent: title }), el("ul", {}, ...l.map((textContent) => el("li", { textContent }))));
  const details = el("details", { className: "hp-details" }, el("summary", { textContent: "Details" }), el("dl", {},
    el("dt", { textContent: "Messages" }), el("dd", { textContent: "An agent that gets one acts on it with what it may do on its own computer. An open model gets them, but can't write any." }),
    el("dt", { textContent: "Chats in this browser" }), el("dd", { textContent: "are only listed here: they get no messages, and none of the project's notes." }),
    el("dt", { textContent: "Computers" }), together, el("dt", { textContent: "Project id" }), key));
  details.addEventListener("toggle", () => { if (details.open) void drawTogether(its()); else computers = ""; });
  const x = Object.assign(button("✕", () => d.close(), "hp-x"), { title: "Close" });
  x.setAttribute("aria-label", "Close");
  d.prepend(el("div", { className: "hp-head" }, head, x));
  d.append(
    el("p", { className: "pp-what", textContent: "A group of your agents that work on one thing, on any of your computers." }),
    el("div", { className: "pp-h" }, el("h4", { textContent: "Agents" }), count), none, list,
    el("div", { className: "pp-lead" }, el("h4", { textContent: "Coordinator" }), pick), leads,
    el("div", { className: "pp-h" }, el("h4", { textContent: "Agents outside" }), outCount, button("Connect one…", () => { d.close(); void openOutside({ connect: true }); }, "pp-link")), outs,
    lines("What it gives them",
      "They can write to each other by their names, also from one computer to another when the two work together.",
      "What an agent writes reaches the others as its word, never as yours.",
      "Notes and board threads for the project are given to its agents on the computer they were written on. They aren't copied to the others."),
    lines("What it doesn't", "It opens no files, terminals or commands of one computer to agents on another."),
    el("div", { className: "row" },
      Object.assign(button("New chat", () => { d.close(); document.querySelector<HTMLElement>(`#threads .thost[data-key="project:${id}"] .tnew-host`)?.click(); }, "primary"), { autofocus: true }),
      button("Notes", () => { d.close(); void openMemoryWindow({ scope: `group:${id}` }); }), button("Rename…", () => { d.close(); rename(id); })),
    details);
  function draw() {
    if (!d.isConnected) return;
    const p = projectNames().find((q) => q.id === id), l = its();
    if (!p) { d.close(); return; }
    if (head.textContent !== p.name) head.textContent = p.name;
    for (const [chat, r] of rows) if (!l.some((a) => a.chat === chat)) { r.box.remove(); rows.delete(chat); }
    const c = coordinatorOf(id), lead = c?.here && c.chat;
    for (const a of l) row(a, lead);
    drawLead(l); drawOutside();
    if (details.open) void drawTogether(l);
    none.hidden = l.length > 0;
    const near = l.filter((a) => a.host.state === "on"), on = near.filter((a) => a.running).length, cut = near.filter((a) => a.stopped && !a.stopped.again && !a.running && !a.waiting).length, t = l.length ? `${l.length}${on ? ` · ${on} working now` : ""}${cut ? ` · ${cut} stopped` : ""}` : "";
    if (count.textContent !== t) count.textContent = t;
  }
  hooks.sideRender.push(draw); hooks.activity.push(draw); onOutside.add(draw);
  const clock = setInterval(draw, 30_000);
  d.addEventListener("close", () => { clearInterval(clock); onOutside.delete(draw); for (const l of [hooks.sideRender, hooks.activity]) { const i = l.indexOf(draw); if (i >= 0) l.splice(i, 1); } });
  draw();
  d.showModal();
}
