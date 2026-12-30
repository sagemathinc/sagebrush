// The Agents page: a project's own window (host/docs/global.md, Projects): what a project is, who is in it, what it gives
// them and what it doesn't. A file of its own (agents/project-window.js), fetched as a window is first opened: what it shows
// and does of the page's it's given (page/project-page.ts). What it says of who writes to whom and who is given what is what
// the hosts do (host/src/messages/messages.ts; memory/read.ts and board/store.ts scopesFor; verbs.ts AND_HOSTS): a change
// there is a change of these words. Its agents are drawn in place as they work, come and go; nothing else in it moves.
import type { Thread } from "../../workspace/agent-chat/events";
import type { Agent } from "../page/project-who";

export type Parts = Pick<typeof import("../page/project-who"), "activity" | "localActivity" | "agentsIn" | "coordinatorOf" | "openModel" | "worksWith">
  & Pick<typeof import("../page/projects"), "coordinate" | "dialog" | "nameAgent" | "rename"> & Pick<typeof import("../project-names"), "calledTag" | "projectNames">
  & Pick<typeof import("../page/sidebar"), "leadSign"> & Pick<typeof import("../page/memory"), "openMemoryWindow"> & Pick<typeof import("../page/home"), "showChat"> & {
  hosts: () => typeof import("../page/state")["hostAgents"];
  /** this browser's own chats, and whether one works */
  threads: () => Thread[]; isRunning: (t: Thread) => boolean;
  /** told as the chat list is drawn, and as what can wake an agent changes, till what it gives is called */
  onList: (f: () => void) => () => void;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
const HERE = "this browser";

export function openWindow(id: string, P: Parts) {
  const { activity, localActivity, agentsIn, coordinatorOf, openModel, worksWith, coordinate, dialog, nameAgent, rename, calledTag, projectNames, leadSign, openMemoryWindow, showChat, isRunning } = P;
  const d = dialog(calledTag(id)), head = d.querySelector("h3")!, button = (textContent: string, onclick: () => void, className = "") => el("button", { type: "button", textContent, onclick, className });
  d.classList.add("host-page-dlg", "project-page");
  const list = el("div", { className: "pp-list" }), none = el("p", { className: "muted", textContent: `No agents yet. ${matchMedia("(hover: none), (pointer: coarse)").matches ? "Put one here from its ⋯ menu in the chat list" : "Drag one here in the chat list"}, or start a new chat.` }), count = el("span", { className: "hp-v" });
  const rows = new Map<string, { box: HTMLElement; el: HTMLElement; now: HTMLElement; line: HTMLElement; name: HTMLElement; as: HTMLElement; at: HTMLElement; said: string; called: string }>();
  /** One agent's line: its chat's name, what others call it, its computer, and how it is. A press shows its chat. */
  function row(a: Agent, lead?: string) {
    const off = a.host.state !== "on", info = activity(a, off, a.chat);
    let r = rows.get(a.chat);
    if (!r) {
      const name = el("span", { className: "pp-name" }), as = el("span", { className: "pp-as" }), at = el("span", { className: "pp-at" }), now = el("span", { className: "pp-now" });
      const line = el("span", { className: "pp-line" });
      const b = button("", () => {
        d.close();
        if (!a.host.id) void showChat(a.chat);
        else if (b.dataset.question) P.hosts()?.answer(a.chat, b.dataset.question);
        else P.hosts()?.open(a.chat);
      }, "pp-row");
      b.dataset.agent = a.chat;
      b.append(name, as, at, now, line);
      const box = el("div", { className: "pp-item" }, b, ...(a.host.id && (!a.handle || P.hosts()?.can(a.chat, "rename")) ? [Object.assign(button("Name…", () => naming(a.chat), "pp-edit"), { title: "Change its name for messages" })] : []));
      rows.set(a.chat, (r = { box, el: b, now, line, name, as, at, said: "", called: "" }));
      list.append(box);
    }
    // (the space: its words are read out one after another)
    const put = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; };
    put(r.name, a.title);
    const as = a.handle ? ` @${a.handle}` : a.host.id && a.updated !== Infinity ? " no name yet" : "", leads = a.chat === lead;
    if (r.called !== as + leads) { r.called = as + leads; r.as.title = as || (a.host.id ? "Its first message names it" : "A chat in this browser gets no messages"); r.as.replaceChildren(as, ...(leads ? [", ", leadSign(calledTag(id)), " coordinator"] : [])); }
    put(r.at, ` ${a.host.id ? "on" : "in"} ${a.host.name}`);
    const kind = JSON.stringify([info, a.running, a.waiting]);
    if (r.said === kind) return;
    r.said = kind;
    r.el.title = info.tip;
    r.el.dataset.question = info.question ?? "";
    const dot = info.stopped ? el("span", { className: "pp-stop" }) : !off && (a.waiting || a.running) ? el("span", { className: a.waiting ? "pp-ask" : "dot" }) : null;
    r.now.replaceChildren(" ", ...(dot ? [dot] : []), info.status);
    put(r.line, info.line && " " + info.line);
    r.line.classList.toggle("holds", info.holds);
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
    const here = P.threads().filter((t) => t.project === id).map((t): Agent => ({ chat: t.id, title: t.title, host: { id: "", name: HERE, state: "on" }, ...localActivity(t, isRunning(t)) }));
    return [...agentsIn(id), ...here];
  }
  // ---- its coordinator: chosen here, by the person alone (signed by this page; global/projects.ts coordinate)
  const pick = el("select"), leads = el("p", { className: "pp-lead-says" });
  pick.setAttribute("aria-label", "Coordinator"); leads.setAttribute("role", "status");
  let busy = false, no = "", offered = "";
  function drawLead(l: Agent[]) {
    const c = coordinatorOf(id), may = l.filter((a) => a.host.id && a.handle && a.updated !== Infinity && !!P.hosts()?.can(a.chat, "lead") && (!openModel(a.chat) || a.chat === c?.chat)), v = c && !c.gone ? c.chat : "";
    const options = [["", "None"], ...may.map((a) => [a.chat, `@${a.handle} on ${a.host.name}`]), ...(v && !may.some((a) => a.chat === v) ? [[v, `@${c!.name} on a host that is offline`]] : [])], sig = JSON.stringify([options, v]);
    if (sig !== offered && !busy) { offered = sig; pick.replaceChildren(...options.map(([value, textContent]) => el("option", { value, textContent }))); pick.value = v; }
    pick.disabled = busy || options.length < 2;
    // (there is none to choose till one of its agents has a name, on a host that tells the others)
    lead.hidden = leads.hidden = options.length < 2 && !c && !no;
    const t = no || (busy ? "Saving…" : c?.gone ? `@${c.name} was its coordinator and is out of the project now, so there's none.` : "Hands out the work and keeps the overview: the others report to it, and ask it before they ask you. It gets no right over them.");
    if (leads.textContent !== t) leads.textContent = t;
    leads.classList.toggle("pj-no", !!no);
  }
  pick.onchange = async () => {
    const a = agentsIn(id).find((x) => x.chat === pick.value);
    busy = true; no = ""; draw();
    try { no = (await coordinate(id, a?.handle ? { host: a.host.id, chat: a.chat, name: a.handle } : null)) ?? ""; } catch (e) { no = String((e as Error)?.message ?? e); }
    busy = false; offered = ""; draw();
  };
  const together = el("dd"), key = el("dd", { textContent: id });
  together.style.minHeight = "2lh";
  /** Which of the computers that have its agents work together, as they say (asked while Details is open). */
  let asked = 0, computers = "";
  async function drawTogether(l: Agent[]) {
    const hosts = [...new Map(l.filter((a) => a.host.id).map((a) => [a.host.id, a.host])).values()];
    // A turn can redraw the window many times without changing its hosts.
    const sig = JSON.stringify(hosts);
    if (sig === computers) return;
    computers = sig;
    const mine = ++asked;
    if (hosts.length < 2) { together.textContent = hosts.length ? `Its agents are all on ${hosts[0].name}.` : "It has no agents on a host."; return; }
    together.textContent = "Checking…";
    const says = await Promise.all(hosts.map(async (h) => [h, await worksWith(h.id)] as const));
    if (mine !== asked) return;
    const known = says.filter(([, s]) => s), apart = known.flatMap(([h, s]) => hosts.filter((x) => x.id > h.id && !s!.has(x.id)).map((x) => `${h.name} and ${x.name} don't work together now, so their agents can't write to each other.`)), quiet = says.filter(([, s]) => !s).map(([h]) => h.name);
    together.textContent = [...apart, ...(!apart.length && !quiet.length ? [`${and(hosts.map((h) => h.name))} work together.`] : []), ...(quiet.length ? [`Offline: ${and(quiet)}.`] : [])].join(" ");
  }
  const lead = el("div", { className: "pp-lead" }, el("h4", { textContent: "Coordinator" }), pick);
  const lines = (title: string, ...l: string[]) => el("section", { className: "pp-says" }, el("h4", { textContent: title }), el("ul", {}, ...l.map((textContent) => el("li", { textContent }))));
  const details = el("details", { className: "hp-details" }, el("summary", { textContent: "Details" }), el("dl", {},
    el("dt", { textContent: "Messages" }), el("dd", { textContent: "An agent that gets one acts on it with what it may do on its own host. An open model gets them, but can't write any." }),
    el("dt", { textContent: "Chats in this browser" }), el("dd", { textContent: "are only listed here: they get no messages, and none of the project's notes." }),
    el("dt", { textContent: "Hosts" }), together, el("dt", { textContent: "Project id" }), key),
    lines("What it gives them",
      "They can write to each other by their names, also from one host to another when the two work together.",
      "What an agent writes reaches the others as its word, never as yours.",
      "Notes and board threads for the project are given to its agents on the host they were written on. They aren't copied to the others."),
    lines("What it doesn't", "It opens no files, terminals or commands of one host to agents on another."));
  details.addEventListener("toggle", () => { if (details.open) void drawTogether(its()); else computers = ""; });
  const x = Object.assign(button("✕", () => d.close(), "hp-x"), { title: "Close" });
  x.setAttribute("aria-label", "Close");
  d.prepend(el("div", { className: "hp-head" }, head, x));
  d.append(
    el("p", { className: "pp-what", textContent: "Agents that work on one thing." }),
    el("div", { className: "pp-h" }, el("h4", { textContent: "Agents" }), count), none, list,
    lead, leads,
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
    const c = coordinatorOf(id), first = c?.here && c.chat;
    for (const a of l) row(a, first);
    drawLead(l);
    if (details.open) void drawTogether(l);
    none.hidden = l.length > 0;
    const near = l.filter((a) => a.host.state === "on"), on = near.filter((a) => a.running).length, t = l.length ? `${l.length}${on ? ` · ${on} working now` : ""}` : "";
    if (count.textContent !== t) count.textContent = t;
  }
  const off = P.onList(draw);
  const clock = setInterval(draw, 30_000);
  d.addEventListener("close", () => { clearInterval(clock); off(); });
  draw();
  d.showModal();
}
