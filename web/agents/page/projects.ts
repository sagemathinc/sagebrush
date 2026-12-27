// The Agents page: projects (the next UI only; host/docs/global.md, Projects). A chat's window for the project it's in and
// what other agents call it there, a project's own menu in the chat list, and the names the list shows at once as the page
// starts. What's kept and who may write to whom is the hosts' (host/src/messages/messages.ts); a project's name is a record
// this browser signs (agents/global/projects.ts). Only what the person presses here comes to either.
import type { Thread } from "../../workspace/agent-chat/events";
import { PROJECTS_KEY } from "../../workspace/hostlink/sign-out";
import { calledTag, listedIn, projectNames, PROJECT_TAG } from "../project-names";
import { $, toast } from "./dom";
import { globalPart, onProjects } from "./global";
import { hooks } from "./hooks";
import { current, save, session, state } from "./session";
import { openProjectPage } from "./project-page";
import { nowIn } from "./project-who";
import { listPlace, renderSidebar, sidebarKey } from "./sidebar";
import { hostAgents } from "./state";
import { uiNext } from "./ui-flag";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
/** A chat's name as other agents could write it: "Relay tests" is relay-tests. */
function asName(title: string): string {
  let s = "";
  for (const w of title.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").split(/[^a-z0-9]+/).filter(Boolean)) { if (s && s.length + w.length > 23) break; s += (s ? "-" : "") + w.slice(0, 24); }
  return s.length < 3 ? "" : s;
}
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
const where = (tags: readonly string[]) => (hostAgents?.hosts() ?? []).filter((h) => h.chats.some((c) => c.tags?.some((t) => tags.includes(t)))).map((h) => h.name);

/** A chat's window: the project it's in, what the agents there call it, and whom else it may write to. `to`: another
 *  project than its own chosen already (dropped on it), and `why` that wasn't done at once. */
export function projectWindow(chat: string, to?: string, why?: string) {
  const on = hostAgents?.agentIn(chat), own = on ? undefined : session.chat(chat) as Thread | undefined;
  if (!on && !own) return;
  const tags = on?.tags ?? [], was = on ? tags.find((t) => PROJECT_TAG.test(t)) : own!.project, title = on?.title ?? own!.title;
  const pick = el("select"), fresh = el("input", { type: "text", maxLength: 60, placeholder: "Its name" }), name = el("input", { type: "text", maxLength: 41, spellcheck: false, autocapitalize: "off", value: on?.handle ?? "" }), says = el("p", { className: "pj-says" });
  const others = el("div", { className: "pj-others" }), more = el("details", {}, el("summary", { textContent: "Also writes to" }), others), also = new Set(tags.filter((t) => t !== was)), freshRow = row("New project", fresh);
  let typed = !!on?.handle;
  const options = (v: string) => {
    const there = projectNames().filter((p) => !p.gone || p.id === v);
    pick.replaceChildren(el("option", { value: "", textContent: "None" }), ...there.map((p) => el("option", { value: p.id, textContent: p.name })), ...(v && v !== "new" && !there.some((p) => p.id === v) ? [el("option", { value: v, textContent: "A project not known here yet" })] : []), el("option", { value: "new", textContent: "New project…" }));
    pick.value = v;
  };
  const inside = () => [...(pick.value && pick.value !== "new" ? [pick.value] : []), ...[...also].filter((t) => t !== pick.value && (!PROJECT_TAG.test(t) || !!pick.value))];
  function draw() {
    const p = pick.value, isNew = p === "new";
    freshRow.hidden = !isNew;
    name.disabled = !p && !name.value;
    // (a name of the chat's own title, the person's to change; once they typed one, or took it out, it's theirs)
    if (!typed) name.value = p && title !== "New chat" ? asName(title) : "";
    const l = [...projectNames().filter((x) => !x.gone && x.id !== p).map((x) => x.id), ...tags.filter((t) => t !== p && !projectNames().some((x) => x.id === t))];
    more.hidden = !on || !p || !l.length;
    others.replaceChildren(...[...new Set(l)].map((t) => { const c = el("input", { type: "checkbox", checked: also.has(t) }); c.onchange = () => { if (c.checked) also.add(t); else also.delete(t); say(); }; return el("label", {}, c, PROJECT_TAG.test(t) ? calledTag(t) : `group ${t}`); }));
    say();
  }
  function say() {
    const p = pick.value, its = inside(), names = [...(p === "new" ? [fresh.value.trim() || "the new project"] : []), ...its.map(calledTag)], hosts = [...new Set([...where(its), ...(on ? [on.host] : [])])].sort();
    says.textContent = !p ? "" : !on ? "A chat in this browser is only listed there: it gets no messages." : !name.value.trim() ? "Without a name it neither gets messages nor sends any."
      : `It and the agents in ${list(names)}${hosts.length > 1 ? `, on ${list(hosts)},` : ""} can write to each other.`;
  }
  options(to ?? was ?? "");
  more.open = [...also].length > 0;
  pick.onchange = () => { draw(); if (pick.value === "new") fresh.focus(); };
  name.oninput = () => { typed = true; say(); };
  fresh.oninput = say;
  const d = dialog(title, el("div", { className: "hcs" }, row("Project", pick), freshRow, ...(on ? [row("Agents call it", name)] : [])), says, more);
  draw();
  form(d, "Save", async () => {
    if (pick.value === "new") {
      const p = await globalPart(true);
      if (!p) return LOST;
      const r = await p.projects.create(fresh.value);
      if ("why" in r) return r.why;
      // (there from now on: a computer that refuses the rest is asked again with it chosen)
      options(r.id); draw();
    }
    const id = pick.value;
    if (!on) { listIn(chat, id); return null; }
    const no = await hostAgents!.putIn(chat, { handle: name.value.trim(), tags: inside() });
    if (no === null) void coordinatorAfter(chat).then((x) => { if (x.said) toast(x.said, 6000); });
    return no;
  }, why);
  if (why && on) { name.focus(); name.select(); }
}
/** Which agent coordinates a project, as the person says it: signed by this browser. null once it's so, or why not. */
export async function coordinate(project: string, c: { host: string; chat: string; name: string } | null): Promise<string | null> {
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
    const no = await coordinate(p.id, name ? { ...c, name } : null).catch(() => LOST);
    if (!name) said.push(`${p.name} has no coordinator now.`);
    else if (no) said.push(`${p.name}'s agents on other computers can't be told its coordinator's new name: ${no}`);
    if (!no) undo.push(() => coordinate(p.id, c));
  }
  return { said: said.join(" "), undo: async () => { for (const f of undo) await f(); } };
}
/** A chat dropped on a project, or (`to`: "") back on its own computer's part of the list: there at once, its name with it
 *  (one without a name gets its title's), and what that means said, with an Undo. Who may write to whom is its host's to
 *  say, as in the window, which is opened only where that host says no: then there's something for the person to decide. */
export async function moveTo(chat: string, to: string) {
  const on = hostAgents?.agentIn(chat), own = on ? undefined : session.chat(chat) as Thread | undefined;
  if (!on && !own) return;
  const title = on?.title ?? own!.title, was = on ? on.tags.find((t) => PROJECT_TAG.test(t)) : own!.project, SAY = 9000;
  if ((was ?? "") === to) return;
  const out = `${title} is out of ${was ? calledTag(was) : "its project"} now.`;
  if (!on) {
    const put = (id?: string) => listIn(chat, id);
    put(to || undefined);
    toast(to ? `${title} is listed in ${calledTag(to)} now. A chat in this browser gets no messages from agents.` : out, SAY, { label: "Undo", run: () => put(was) });
    return;
  }
  const before = { handle: on.handle ?? "", tags: on.tags }, now = { handle: on.handle ?? (to && title !== "New chat" ? asName(title) : ""), tags: to ? [to, ...on.tags.filter((t) => t !== to && t !== was)] : on.tags.filter((t) => !PROJECT_TAG.test(t)) };
  const slow = setTimeout(() => toast(`Moving ${title}…`, 30_000), 700);
  let no: string | null;
  try { no = await hostAgents!.putIn(chat, now); } catch (e) { no = String((e as Error)?.message ?? e); } finally { clearTimeout(slow); }
  const reached = hostAgents!.hosts().find((h) => h.chats.some((c) => c.id === chat))?.state === "on";
  if (no !== null) { if (to && reached) projectWindow(chat, to, `Not moved yet: ${no}`); else toast(`Not moved: ${no}`, 6000); return; }
  const led = await coordinatorAfter(chat);
  const undo = async () => {
    const is = hostAgents?.agentIn(chat);
    // (changed again since, here or in another tab: that stays)
    if (!is || (is.handle ?? "") !== now.handle || is.tags.join() !== now.tags.join()) return toast("Not undone: its project or its name was changed since.", 5000);
    const e = await hostAgents!.putIn(chat, before).catch((x) => String((x as Error)?.message ?? x));
    if (e === null) await led.undo();
    toast(e === null ? `${title} is ${was ? `in ${calledTag(was)}` : "in no project"} again.` : `Not undone: ${e}`, 5000);
  };
  const text = to ? `${title} is in ${calledTag(to)} now${now.handle && !before.handle ? `, as @${now.handle}` : ""}. ${await nowIn(chat, to)}` : out;
  toast(led.said ? `${text} ${led.said}` : text, SAY, { label: "Undo", run: undo });
}
/** A project's name, for a new one or another one. */
function nameWindow(title: string, value: string, label: string, run: (name: string) => Promise<string | null>) {
  const name = el("input", { type: "text", maxLength: 60, value, placeholder: "Its name" });
  name.setAttribute("aria-label", "The project's name");
  form(dialog(title, el("div", { className: "hcs" }, row("Name", name))), label, () => run(name.value));
  name.select();
}
export const newProject = () => nameWindow("New project", "", "Make it", async (n) => { const p = await globalPart(true), r = p && (await p.projects.create(n)); return !r ? LOST : "why" in r ? r.why : null; });
export const rename = (id: string) => nameWindow("Rename project", calledTag(id), "Rename", async (n) => { const p = await globalPart(true), r = p && (await p.projects.rename(id, n)); return !r ? LOST : "why" in r ? r.why : null; });

/** The sidebar lists a chat only once. Its other projects still have it in their windows. */
const emptyProject = (id: string) => !state.threads.some((t) => t.project === id) && !where([id]).length;

/** A project's ⋯ in the chat list. */
export function projectMenu(id: string, at: HTMLElement) {
  document.querySelector(".tmenu")?.remove();
  const back = () => document.querySelector<HTMLElement>(`#threads .thost[data-key="project:${id}"] .thread-more`)?.focus({ preventScroll: true });
  const menu = el("div", { className: "tmenu" });
  const item = (label: string, f: () => void, danger = false) => {
    // Give the dialog a return point even if the sidebar has been redrawn.
    const b = el("button", { type: "button", textContent: label, className: danger ? "danger" : "", onclick: () => { menu.remove(); back(); f(); } });
    b.setAttribute("role", "menuitem");
    menu.append(b);
  };
  menu.setAttribute("role", "menu");
  item("About…", () => openProjectPage(id));
  item("Rename", () => rename(id));
  if (emptyProject(id)) item("Remove", async () => {
    const p = await globalPart(true);
    if (!p) return toast(LOST, 5000);
    // Another tab or computer may have added an agent while the menu was open.
    if (!emptyProject(id)) return toast("This project now has agents. Move them before removing it.", 5000);
    const r = await p.projects.remove(id);
    if ("why" in r) toast(r.why, 5000);
  }, true);
  document.body.append(menu);
  const r = at.getBoundingClientRect();
  Object.assign(menu.style, { left: `${Math.round(Math.max(4, Math.min(r.left, innerWidth - menu.offsetWidth - 6)))}px`, top: `${Math.round(Math.max(4, Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 6)))}px` });
  menu.querySelector("button")?.focus({ preventScroll: true });
  const off = (e: Event) => { if (!menu.contains(e.target as Node)) { menu.remove(); removeEventListener("pointerdown", off, true); } };
  addEventListener("pointerdown", off, true);
  menu.addEventListener("keydown", (e) => {
    const bs = [...menu.querySelectorAll("button")], i = bs.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length].focus(); }
    else if (e.key === "Escape") { e.preventDefault(); menu.remove(); back(); }
  });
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
    if (p) {
      const l = [...p.projects.all().values()].sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
      try { if (l.length) localStorage.setItem(PROJECTS_KEY, JSON.stringify(l)); else localStorage.removeItem(PROJECTS_KEY); } catch {}
    }
    redraw();
  });
  window.addEventListener("storage", (e) => { if (e.key === PROJECTS_KEY || e.key === null) redraw(); });
  hooks.headerRender.push((t) => drawPlace(t));
}
/** In the chat's header: the project it's in, and its name there. */
function drawPlace(t: Thread) {
  const on = hostAgents?.agentIn(t.id), id = listedIn(on ? on.tags : t.project ? [t.project] : []);
  let b = document.getElementById("in-project") as HTMLButtonElement | null;
  if (!b) { b = el("button", { id: "in-project", type: "button", title: "Its project, and what other agents call it" }); $("#who-info").after(b); b.onclick = () => projectWindow(state.current); }
  const text = [id && calledTag(id), on?.handle && `@${on.handle}`].filter(Boolean).join(" · ");
  b.hidden = !text;
  if (b.textContent !== text) b.textContent = text;
}
