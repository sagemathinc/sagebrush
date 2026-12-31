// The Agents page: projects (the next UI only; host/docs/global.md, Projects). A chat's window for its name for messages and
// the project it's in, a project's own menu in the chat list, and the names the list shows at once as the page
// starts. What's kept and who may write to whom is the hosts' (host/src/messages/messages.ts); a project's name is a record
// this browser signs (agents/global/projects.ts). Only what the person presses here comes to either.
import type { Thread } from "../../workspace/agent-chat/events";
import { PROJECTS_KEY } from "../../workspace/hostlink/sign-out";
import { cacheProjectNames, calledTag, listedIn, projectNames, PROJECT_TAG } from "../project-names";
import { nameBeside, nameFrom, nameNews } from "../../workspace/agent-name";
import { headFor } from "../dialog-head";
import { aboutChat } from "./chat-about";
import { $, toast } from "./dom";
import { globalPart, onProjects } from "./global";
import { hooks } from "./hooks";
import { keepers, keepersNow, notKept, onKeeps, saidLater } from "./keeps";
import { current, save, session, state } from "./session";
import { openProjectPage } from "./project-page";
import { agentsIn, nowIn, worksWith } from "./project-who";
import { listPlace, menuKeys, renderSidebar, sidebarKey, sortItem } from "./sidebar";
import { hostAgents } from "./state";
import { uiNext } from "./ui-flag";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const LOST = "Your projects can't be opened in this browser now.";

export function dialog(title: string, ...kids: Node[]) {
  document.querySelector<HTMLDialogElement>("dialog.project-dlg")?.close();
  const d = el("dialog", { className: "arts-dlg host-chat-dlg project-dlg" }, el("h3", { textContent: title }), ...kids), back = listPlace();
  d.addEventListener("close", () => { d.remove(); back(); });
  d.addEventListener("click", (e) => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); } });
  document.body.append(d);
  return d;
}
/** Its buttons, its line for what went wrong (`why`: already, before it was opened), and `run` on Save or Enter: null once
 *  it's done, or why not. */
function form(d: HTMLDialogElement, label: string, run: () => Promise<string | null>, why = "") {
  const say = el("p", { className: "pj-no", textContent: why }), ok = el("button", { type: "button", className: "primary", textContent: label });
  say.setAttribute("role", "alert");
  const go = async () => {
    if (ok.disabled) return;
    ok.disabled = true; say.textContent = "";
    let no: string | null = LOST;
    try { no = await run(); } catch (e) { no = String((e as Error)?.message ?? e); }
    ok.disabled = false;
    if (no === null) d.close(); else say.textContent = no;
  };
  ok.onclick = () => void go();
  d.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); void go(); } });
  d.append(say, el("div", { className: "row" }, el("button", { type: "button", textContent: "Cancel", onclick: () => d.close() }), ok));
  d.showModal();
}
const row = (label: string, x: HTMLElement) => el("label", { className: "hcs-row" }, el("span", { textContent: label }), x);

/** The computers with a chat of any of these projects or groups, by name. */
const where = (tags: readonly string[], hosts = hostAgents?.hosts() ?? []) => hosts.filter((h) => h.chats.some((c) => c.tags?.some((t) => tags.includes(t)))).map((h) => h.name);

/** What was typed as tags: by commas or spaces, each once. */
export const tagsOf = (t: string) => [...new Set(t.toLowerCase().split(/[\s,]+/).map((x) => x.replace(/^[#@]+/, "")).filter(Boolean))];
/** What was typed in a chat's window as its link to the host's own was followed, and what it had then: there when it's
 *  opened again. */
const typedIn = new Map<string, { its: string[]; called: string; name: string; tags: string; pick: string; fresh: string; also: string[] }>();
/** A chat's window: its name for messages, the project it's in and with whom it can write there; under More, whom else it may
 *  write to (other projects, tags). `to`: another project than its own chosen already (dropped on it), and `why` that
 *  wasn't done at once. */
export function projectWindow(chat: string, to?: string, why?: string) {
  const on = hostAgents?.agentIn(chat), own = on ? undefined : session.chat(chat) as Thread | undefined;
  if (!on && !own) return;
  const kept = on ? typedIn.get(chat) : undefined, first = (tags: readonly string[]) => tags.find((t) => PROJECT_TAG.test(t));
  typedIn.delete(chat);
  // (what it had as it was shown here: what the person changes is told from that)
  let its = kept?.its ?? on?.tags ?? [], was = on ? first(its) : own!.project, called = kept?.called ?? on?.handle ?? "";
  const plain = () => its.filter((t) => !PROJECT_TAG.test(t)).join(", "), besides = () => its.filter((t) => t !== was && PROJECT_TAG.test(t));
  const pick = el("select"), fresh = el("input", { type: "text", maxLength: 60, placeholder: "Its name" }), says = el("p", { className: "pj-says" });
  // (none: a new chat its host hasn't made yet, or a host from before every agent had one)
  const name = el("input", { type: "text", maxLength: 41, spellcheck: false, autocapitalize: "off", value: kept?.name ?? called, placeholder: "from its first message" });
  // (a host that gives a name once: others may have written it down)
  const forGood = (handle?: string) => { if (handle && !hostAgents?.can(chat, "rename")) { name.value = called = handle; name.disabled = true; name.title = "This name never changes"; name.style.opacity = ".55"; } };
  forGood(on?.handle);
  const tags = el("input", { type: "text", maxLength: 450, spellcheck: false, autocapitalize: "off", value: kept?.tags ?? plain(), placeholder: "none" });
  const others = el("div", { className: "pj-others" }), othersRow = el("div", { className: "pj-also" }, el("span", { textContent: "Also writes to" }), others), also = new Set(kept?.also ?? besides()), freshRow = row("New project", fresh);
  const all = el("p", { className: "muted pj-all" }, `What all agents on ${on?.host ?? ""} may do (read each other's chats, write to each other) is set in `, el("button", { type: "button", className: "linkish", textContent: `${on?.host ?? ""}'s own window`, onclick: () => { if (changed()) typedIn.set(chat, { its, called, name: name.value, tags: tags.value, pick: pick.value, fresh: fresh.value, also: [...also] }); d.close(); const h = hostAgents?.hosts().find((x) => x.name === on?.host); if (h) hostAgents!.panel(h.id, "agents"); } }), ".");
  const more = el("details", {}, el("summary", { textContent: "More" }), othersRow, row("Tags", tags), el("p", { className: "muted", textContent: "Agents that have a tag in common can write to each other too, without a project." }), all);
  const changed = () => name.value !== called || tags.value !== plain() || pick.value !== (was ?? "") || !!fresh.value || [...also].sort().join() !== besides().sort().join();
  const options = (v: string) => {
    const there = projectNames().filter((p) => !p.gone || p.id === v);
    pick.replaceChildren(el("option", { value: "", textContent: "None" }), ...there.map((p) => el("option", { value: p.id, textContent: p.name })), ...(v && v !== "new" && !there.some((p) => p.id === v) ? [el("option", { value: v, textContent: "A project not known here yet" })] : []), el("option", { value: "new", textContent: "New project…" }));
    pick.value = v;
  };
  const inside = () => [...new Set([...(pick.value && pick.value !== "new" ? [pick.value] : []), ...[...also].filter((t) => t !== pick.value && !!pick.value), ...tagsOf(tags.value)])];
  function draw() {
    const p = pick.value;
    freshRow.hidden = p !== "new";
    const l = [...new Set([...projectNames().filter((x) => !x.gone && x.id !== p).map((x) => x.id), ...also])].filter((t) => t !== p);
    othersRow.hidden = !p || !l.length;
    others.replaceChildren(...l.map((t) => { const c = el("input", { type: "checkbox", checked: also.has(t) }); c.onchange = () => { if (c.checked) also.add(t); else also.delete(t); say(); }; return el("label", {}, c, calledTag(t)); }));
    say();
  }
  let works: Set<string> | null = null;
  function say() {
    const p = pick.value, called = p === "new" ? fresh.value.trim() || "the new project" : p && calledTag(p), with_ = (tag: string) => agentsIn(tag).filter((a) => a.chat !== chat);
    if (!on) { says.textContent = p ? "A chat in this browser is only listed there: it has no name for messages, and gets none." : ""; return; }
    const more = inside().filter((t) => t !== p), all = p && p !== "new" ? with_(p) : [], n = all.length, names = (l: typeof all) => list([...new Set(l.map((a) => a.host.name))].sort());
    // (across two computers only where they work together: until that's known, nothing is said of those)
    const far = all.filter((a) => a.host.name !== on.host), can = all.filter((a) => a.handle && (a.host.name === on.host || works?.has(a.host.id))), apart = works ? far.filter((a) => !works!.has(a.host.id)) : [], there = far.filter((a) => can.includes(a));
    const also1 = more.length ? ` ${p ? "Also with" : "It and"} those in ${list(more.map((t) => (PROJECT_TAG.test(t) ? calledTag(t) : `tag ${t}`)))}${p ? "" : " can write to each other"}.` : "";
    says.textContent = (!p ? (more.length ? "In no project." : "In no project: no other agent can write to it, nor it to them.")
      : !n ? `In project ${called}: no other agent is there yet.`
      : !can.length ? `In project ${called}, with ${n > 1 ? `${n} other agents` : all[0].handle ? `@${all[0].handle}` : "one other agent"}.`
      : `In project ${called}: it and ${can.length < n ? `${can.length} of the other ${n}` : n > 1 ? `the other ${n}` : `@${all[0].handle}`} can write to each other${there.length ? `, also on ${names(there)}` : ""}.`)
      + (apart.length ? ` ${on.host} doesn't work with ${names(apart)} now, so it and the agents there can't write to each other yet.` : "") + also1;
  }
  // (what the person changed here, and only that, put into what it is now: its name may have come from its first message
  //  meanwhile, and another browser may have moved it)
  const typed = () => name.value.trim().replace(/^@/, "").toLowerCase();
  async function save(): Promise<string | null> {
    const unread = await hostAgents?.fresh(chat), now = hostAgents?.agentIn(chat);
    if (unread) return unread;
    if (!now) return "That chat is no longer here.";
    const is = now.tags.find((t) => PROJECT_TAG.test(t)), home = pick.value !== (was ?? "") ? pick.value : is ?? "";
    const had = its.filter((t) => t !== was), want = inside().filter((t) => t !== pick.value), gone = had.filter((t) => !want.includes(t));
    const rest = [...now.tags.filter((t) => t !== is && !gone.includes(t)), ...want.filter((t) => !had.includes(t))].filter((t) => t !== home && (home || !PROJECT_TAG.test(t)));
    const next = [...new Set([...(home ? [home] : []), ...rest])], a = { ...(typed() !== called ? { handle: typed() } : {}), ...(next.join() !== now.tags.join() ? { tags: next } : {}) };
    return Object.keys(a).length ? hostAgents!.putIn(chat, a) : null;
  }
  fresh.value = kept?.fresh ?? "";
  options(to ?? kept?.pick ?? was ?? "");
  /** Moved elsewhere meanwhile, and the person chose no other project here: the window shows the one it's in, and what else
   *  was typed stays. */
  const follow = (now: readonly string[]) => {
    const is = first(now);
    if (pick.value !== (was ?? "") || is === was) return;
    its = [...(is ? [is] : []), ...its.filter((t) => t !== was && t !== is)]; was = is;
    if (is) also.delete(is);
    options(is ?? ""); draw();
  };
  if (kept && on) follow(on.tags);
  more.open = also.size + tags.value.length > 0;
  pick.onchange = () => { draw(); if (pick.value === "new") fresh.focus(); };
  fresh.oninput = tags.oninput = say;
  const line = keptLine(), d = dialog("", el("div", { className: "hcs" }, ...(on ? [row("Name for messages", name)] : []), row("Project", pick), freshRow), says, line.el, ...(on ? [more] : []));
  headFor(d.querySelector("h3")!, on ? "Name and project" : "Project", aboutChat(chat));
  draw();
  form(d, "Save", async () => {
    if (pick.value === "new") {
      const ready = line.pressed("Save", () => JSON.stringify([pick.value, fresh.value, name.value, tags.value, [...also]])), p = await globalPart(true);
      if (!p) return LOST;
      const wait = await ready();
      if (wait !== null) return wait;
      const quiet = line.later(), r = await p.projects.create(fresh.value);
      if ("why" in r) { quiet(); return r.why; }
      // (there from now on: a computer that refuses the rest is asked again with it chosen)
      options(r.id); draw();
    }
    const id = pick.value;
    if (!on) { listIn(chat, id); return null; }
    const no = await save();
    if (no === null) void coordinatorAfter(chat).then((x) => { if (x.said) toast(x.said, 6000); });
    return no;
  }, why ?? (kept ? "What you typed here before isn't saved yet." : ""));
  if (why && on) { name.focus(); name.select(); }
  const host = on && hostAgents!.hosts().find((h) => h.name === on.host);
  if (!host || host.state !== "on") return;
  void worksWith(host.id).then((w) => { works = w; if (d.isConnected) say(); });
  // (what another browser put there meanwhile, which not every host tells of by itself: shown, unless the person was quicker)
  void hostAgents!.fresh(chat).then(() => {
    const now = hostAgents!.agentIn(chat);
    if (!d.isConnected || !now) return;
    if (changed()) return follow(now.tags);
    if (now.tags.join() === its.join() && (now.handle ?? "") === called) return;
    its = now.tags; was = first(its); name.value = called = now.handle ?? ""; tags.value = plain();
    forGood(now.handle);
    also.clear(); for (const t of besides()) also.add(t);
    if (also.size + tags.value.length) more.open = true;
    options(was ?? ""); draw();
  });
}
/** An agent's name for messages changed, and nothing else of it. null once it's so, or why not. */
export async function nameAgent(chat: string, name: string): Promise<string | null> {
  const on = hostAgents?.agentIn(chat);
  if (!on) return "That chat is no longer here.";
  const no = await hostAgents!.putIn(chat, { handle: name.trim().replace(/^@/, "").toLowerCase() });
  if (no === null) void coordinatorAfter(chat).then((x) => { if (x.said) toast(x.said, 6000); });
  return no;
}
/** A chat's title was changed by the person: its name for messages stays (others write to it, and have it in what they
 *  wrote), so that's said where it now reads otherwise, with the way to change it. */
export function retitled(chat: string, was: string) {
  const on = hostAgents?.agentIn(chat);
  if (!on?.handle || !on.tags.length || !nameBeside(on.title, on.handle) || nameBeside(was, on.handle)) return;
  toast(`Other agents still write to it as @${on.handle}.`, 8000, hostAgents!.can(chat, "rename") ? { label: "Change…", run: () => projectWindow(chat) } : undefined);
}
/** how often that was said here, of each project */
const chosen = new Map<string, number>();
/** Which agent coordinates a project, as the person says it: signed by this browser. null once it's so, or why not. */
export async function coordinate(project: string, c: { host: string; chat: string; name: string } | null): Promise<string | null> {
  chosen.set(project, (chosen.get(project) ?? 0) + 1);
  const p = await globalPart(true), r = p && (await p.projects.coordinate(project, c));
  return !r ? LOST : "why" in r ? r.why : null;
}
/** The person moved, renamed or deleted a chat here: where it was the coordinator, its project's record says its new name, or
 *  that there's none now; what to tell the person of that, and the project's coordinator back as it was. `now`: its name and
 *  what it's in from then on; null: it's gone. */
export async function coordinatorAfter(chat: string, now: { handle?: string; tags: readonly string[] } | null = hostAgents?.agentIn(chat) ?? null): Promise<{ said: string; undo: () => Promise<void> }> {
  const said: string[] = [], undo: (() => Promise<unknown>)[] = [];
  for (const p of projectNames()) {
    const c = p.coordinator;
    if (c?.chat !== chat) continue;
    const name = (now?.tags.includes(p.id) && now.handle) || undefined;
    if (name === c.name) continue;
    const next = name ? { ...c, name } : null, no = await coordinate(p.id, next).catch(() => LOST), n = chosen.get(p.id);
    if (!name) said.push(`${p.name} has no coordinator now.`);
    else if (no) said.push(`${p.name}'s agents on other computers can't be told its coordinator's new name: ${no}`);
    // (another chosen since, here or in another browser: that stays)
    const same = () => { const is = projectNames().find((x) => x.id === p.id)?.coordinator ?? null; return chosen.get(p.id) === n && is?.chat === next?.chat && is?.host === next?.host && is?.name === next?.name; };
    if (!no) undo.push(async () => { if (same()) await coordinate(p.id, c); });
  }
  return { said: said.join(" "), undo: async () => { for (const f of undo) await f(); } };
}
/** A chat dropped on a project, or (`to`: "") back on its own computer's part of the list: there at once, its name with it,
 *  and what that means said, with an Undo. Who may write to whom is its host's to
 *  say, as in the window, which is opened only where that host says no: then there's something for the person to decide.
 *  `back`: takes back the place it was given there, where it isn't moved after all. */
export async function moveTo(chat: string, to: string, back?: () => void) {
  let on = hostAgents?.agentIn(chat);
  const own = on ? undefined : session.chat(chat) as Thread | undefined;
  if (!on && !own) return;
  const title = on?.title ?? own!.title, project = () => (on ? on.tags.find((t) => PROJECT_TAG.test(t)) : own!.project), SAY = 9000;
  let was = project();
  if ((was ?? "") === to) return;
  const out = () => `${title} is out of ${was ? calledTag(was) : "its project"} now.`, since = () => toast("Not undone: its project or its name was changed since.", 5000);
  if (!on) {
    const put = (id?: string) => listIn(chat, id);
    put(to || undefined);
    toast(to ? `${title} is listed in ${calledTag(to)} now. A chat in this browser gets no messages from agents.` : out(), SAY, { label: "Undo", run: () => {
      // (put elsewhere since: that stays)
      const is = session.chat(chat) as Thread | undefined;
      if (!is || (is.project ?? "") !== to) return since();
      put(was); back?.();
    } });
    return;
  }
  const slow = setTimeout(() => toast(`Moving ${title}…`, 30_000), 700), before = { handle: "", tags: [] as string[] }, now = { handle: "", tags: [] as string[] };
  let no: string | null;
  try {
    // (its tags as its host has them now: another browser may have added one)
    no = await hostAgents!.fresh(chat);
    if (no === null && !(on = hostAgents!.agentIn(chat))) no = "that chat is no longer here.";
    if (no === null && on) {
      was = project();
      Object.assign(before, { handle: on.handle ?? "", tags: on.tags });
      Object.assign(now, { handle: on.handle ?? (to ? nameFrom(title) : ""), tags: to ? [to, ...on.tags.filter((t) => t !== to && t !== was)] : on.tags.filter((t) => !PROJECT_TAG.test(t)) });
      no = await hostAgents!.putIn(chat, { tags: now.tags, ...(now.handle !== before.handle ? { handle: now.handle } : {}) });
    }
  } catch (e) { no = String((e as Error)?.message ?? e); } finally { clearTimeout(slow); }
  const reached = hostAgents!.hosts().find((h) => h.chats.some((c) => c.id === chat))?.state === "on";
  if (no !== null) { back?.(); if (to && reached) projectWindow(chat, to, `Not moved yet: ${no}`); else toast(`Not moved: ${no}`, 6000); return; }
  // (the name it has now: where its title gives none, its host's or the page's own choice)
  now.handle = hostAgents?.agentIn(chat)?.handle ?? now.handle;
  const led = await coordinatorAfter(chat);
  const undo = async () => {
    const unread = await hostAgents?.fresh(chat), is = hostAgents?.agentIn(chat);
    if (unread) return toast(`Not undone: ${unread}`, 5000);
    // (changed again since, here or in another tab: that stays)
    if (!is || (is.handle ?? "") !== now.handle || is.tags.join() !== now.tags.join()) return since();
    // (a name it was given there stays, on a host that gives one once)
    const e = await hostAgents!.putIn(chat, { tags: before.tags, ...(now.handle !== before.handle && hostAgents!.can(chat, "rename") ? { handle: before.handle } : {}) }).catch((x) => String((x as Error)?.message ?? x));
    if (e === null) { back?.(); await led.undo(); }
    toast(e === null ? `${title} is ${was ? `in ${calledTag(was)}` : "in no project"} again.` : `Not undone: ${e}`, 5000);
  };
  const text = to ? `${title} is in ${calledTag(to)} now${now.handle && !before.handle ? `, as @${now.handle}` : ""}. ${await nowIn(chat, to)}` : out();
  toast(led.said ? `${text} ${led.said}` : text, SAY, { label: "Undo", run: undo });
}
/** Said in a window that makes a project or puts a chat in one: which computers can't keep it, and where it is then. */
function keptLine() {
  const p = el("p", { className: "muted small prj-kept", hidden: true });
  p.setAttribute("role", "status");
  const draw = () => { const t = notKept(keepers("project"), "projects"); if (p.textContent !== t) p.textContent = t; p.hidden = !t; };
  draw(); onKeeps.add(draw);
  queueMicrotask(() => p.closest("dialog")?.addEventListener("close", () => onKeeps.delete(draw)));
  return {
    el: p,
    /** Make it or Save was pressed: what to await right before one is made. The computers that haven't answered are waited
     *  for, a few seconds at most. null: go on. Not if the window was closed or changed meanwhile, nor if there's more to
     *  say then than there was at the press: the next one makes it. */
    pressed(label: string, read: () => string): () => Promise<string | null> {
      const had = keepers("project").no, was = read();
      return async () => {
        const { no } = await keepersNow("project"), again = `press ${label} again`;
        draw();
        if (!p.closest<HTMLDialogElement>("dialog")?.open) return "";
        if (no.some((x) => !had.includes(x))) return `Not made yet: read the line above, and ${again} to make it all the same.`;
        return read() === was ? null : `Not made yet: something here was changed meanwhile. To make it as it is now, ${again}.`;
      };
    },
    /** One is being made: an answer that comes only now is said. */
    later: () => saidLater("project", "projects", (words) => toast(words, 12_000)),
  };
}
/** A project's name, for a new one or another one. */
function nameWindow(title: string, value: string, label: string, run: (name: () => string, line: ReturnType<typeof keptLine>) => Promise<string | null>) {
  const name = el("input", { type: "text", maxLength: 60, value, placeholder: "Its name" });
  name.setAttribute("aria-label", "The project's name");
  const fields = el("div", { className: "hcs" }, row("Name", name));
  if (!value) fields.prepend(el("p", { textContent: "A project groups chats. Claude and Codex can message other agents by name on the same computer or on computers that work together. Open models there can receive agent messages but can't send them. Browser-only chats are listed here and receive no messages from agents." }));
  const line = keptLine();
  form(dialog(title, fields, line.el), label, () => run(() => name.value, line));
  name.select();
}
export const newProject = () => nameWindow("New project", "", "Make it", async (n, line) => {
  const ready = line.pressed("Make it", n), p = await globalPart(true);
  if (!p) return LOST;
  const wait = n().trim() ? await ready() : null;
  if (wait !== null) return wait;
  const quiet = line.later(), r = await p.projects.create(n());
  if ("why" in r) { quiet(); return r.why; }
  return null;
});
export const rename = (id: string) => nameWindow("Rename project", calledTag(id), "Rename", async (n) => { const p = await globalPart(true), r = p && (await p.projects.rename(id, n())); return !r ? LOST : "why" in r ? r.why : null; });

/** The sidebar lists a chat only once. Its other projects still have it in their windows. */
export const emptyProject = (id: string, hosts?: ReturnType<NonNullable<typeof hostAgents>["hosts"]>) => !state.threads.some((t) => t.project === id) && !where([id], hosts).length;

/** A project's ⋯ in the chat list. */
export function projectMenu(id: string, at: HTMLElement) {
  sectionMenu(`project:${id}`, at, (item) => {
    item("About…", () => openProjectPage(id));
    item("Rename", () => rename(id));
    sortItem(`project:${id}`, item);
    // (an agent whose chat is empty isn't listed, and is in it all the same: its page shows it)
    const still = () => !emptyProject(id) ? "This project now has agents. Move them before removing it." : agentsIn(id).length ? "This project still has an agent whose chat is empty: About… shows it. Move or remove it first." : "";
    if (emptyProject(id)) item("Remove", async () => {
      const p = await globalPart(true);
      if (!p) return toast(LOST, 5000);
      // Another tab or computer may have added an agent while the menu was open. Not every host tells of that by itself.
      const unread = still() ? null : await hostAgents?.freshAll();
      if (unread) return toast(`Not removed: ${unread}`, 6000);
      if (still()) return toast(still(), 6000);
      const r = await p.projects.remove(id);
      if ("why" in r) toast(r.why, 5000);
    }, true);
  });
}
/** The menu of a heading's ⋯ there: a project's, or a computer's (sidebar.ts). */
export function sectionMenu(key: string, at: HTMLElement, items: (item: (label: string, f: () => void, danger?: boolean, on?: boolean) => void) => void) {
  document.querySelector(".tmenu")?.remove();
  // (a computer's ⋯ goes with what it was for: then its heading)
  const back = () => { const h = document.querySelector(`#threads .thost[data-key="${key}"]`); (h?.querySelector<HTMLElement>(".thread-more") ?? h?.querySelector<HTMLElement>(".thost-name"))?.focus({ preventScroll: true }); };
  const menu = el("div", { className: "tmenu" });
  menu.setAttribute("role", "menu");
  items((label, f, danger = false, on) => {
    // Give the dialog a return point even if the sidebar has been redrawn.
    const b = el("button", { type: "button", textContent: label, className: danger ? "danger" : "", onclick: () => { menu.remove(); back(); f(); } });
    b.setAttribute("role", on === undefined ? "menuitem" : "menuitemcheckbox");
    if (on !== undefined) b.setAttribute("aria-checked", String(on));
    menu.append(b);
  });
  document.body.append(menu);
  const r = at.getBoundingClientRect();
  Object.assign(menu.style, { left: `${Math.round(Math.max(4, Math.min(r.left, innerWidth - menu.offsetWidth - 6)))}px`, top: `${Math.round(Math.max(4, Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 6)))}px` });
  menuKeys(menu, back);
}
/** A chat of this browser's own listed in a project, or in none: in the list and in its header. */
function listIn(chat: string, project?: string) {
  const t = session.chat(chat) as Thread | undefined;
  if (!t) return;
  if (project) t.project = project; else delete t.project;
  save(); renderSidebar(); drawPlace(current());
}
/** The new chat of this browser's own that is shown now, begun from a project's +: it's listed there. */
export function startsIn(project: string) {
  const t = session.chat(state.current) as Thread | undefined;
  if (t && !t.entries.length) listIn(t.id, project);
}

if (typeof window !== "undefined" && uiNext()) {
  // (heard before the list was drawn for the first time, the page's parts not all there yet: that drawing has the names)
  const redraw = () => { if (sidebarKey) { renderSidebar(); drawPlace(current()); } };
  // (the page's copy says what they're called: kept for the next start, so the list is as it will be at once)
  onProjects.add((p) => {
    cacheProjectNames(p ? [...p.projects.all().values()].sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)) : null);
    redraw();
  });
  window.addEventListener("storage", (e) => { if (e.key === PROJECTS_KEY || e.key === null) redraw(); });
  hooks.headerRender.push((t) => drawPlace(t));
}
/** In the chat's header: the project it's in, and its name for messages. (In no project, only a name its title doesn't say.) */
function drawPlace(t: Thread) {
  const on = hostAgents?.agentIn(t.id), id = listedIn(on ? on.tags : t.project ? [t.project] : []);
  let b = document.getElementById("in-project") as HTMLButtonElement | null;
  if (!b) { b = el("button", { id: "in-project", type: "button", title: "Its project, and its name for messages" }); $("#who-info").after(b); b.onclick = () => projectWindow(state.current); }
  const name = on?.handle && (id || nameNews(on.title, on.handle, on.tags.length > 0)) ? `@${on.handle}` : "", text = [id && calledTag(id), name].filter(Boolean).join(" · ");
  b.hidden = !text;
  if (b.textContent !== text) b.replaceChildren(...(id ? [el("span", { textContent: calledTag(id) })] : []), ...(id && name ? [el("span", { textContent: " · " })] : []), ...(name ? [el("span", { className: "ip-as", textContent: name })] : []));
}
