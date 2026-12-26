// The person's bookmarks as they see them (design/bookmarks.md; page/bookmarks.ts shows it): the newest first, searched
// and narrowed by kind and project, each with a few lines of the thing itself and where it is. One that is taken off stays
// in the list until they leave, so a slip is undone by a second press. Everything shown is text: nothing of a bookmark is
// ever markup or an address the browser follows.
import { fileIcon, icon, type IconName } from "../../workspace/icons";
import type { Mark } from "../global/marks";
import css from "./view.css" with { type: "text" };
export type { Mark };

/** What is known now of what one is of: its title and its host's name now; gone: why it can't be opened, in a few words
 *  for its line, and `why`, said as it's pressed. */
export type Now = { title?: string; where?: string; /** its host isn't connected: opened as this browser keeps it */ off?: string; gone?: string; why?: string };
export type ViewOptions = {
  /** null: this page has no copy of them (yet) */
  all: () => Mark[] | null;
  set: (m: Mark, on: boolean) => Promise<void>;
  now: (m: Mark) => Now;
  go: (m: Mark) => void;
  projects: () => { id: string; name: string }[];
  /** show the sidebar (a narrow window) */
  side: () => void;
};
export type View = { open(): void; changed(): void; gone(): void };

const KINDS: [string, string, IconName][] = [["message", "Messages", "message"], ["chat", "Chats", "chat"], ["file", "Files", "file"], ["cell", "Cells", "code"], ["board", "Whiteboards", "board"]];
/** So many are drawn at first, and with each press on "Show more". */
const SHOWN = 100;

/** the icon of the sidebar's own button (index.html) */
const SIDE = `<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M6 2.5v11M3 5h1.5M3 7h1.5M3 9h1.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>`;

type Kid = Node | string | null | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(props)) if (v === undefined || v === null) continue; else if (k.includes("-") || k === "role") e.setAttribute(k, String(v)); else (e as any)[k] = v;
  e.append(...kids.filter((x): x is Node | string => x !== null && x !== undefined && x !== false));
  return e;
}
/** "4 min", "yesterday", "Dec 18". */
export function ago(at: number, now = Date.now()): string {
  const m = Math.floor(Math.max(0, now - at) / 60_000), d = new Date(at), midnight = new Date(now).setHours(0, 0, 0, 0);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (at >= midnight) return `${Math.floor(m / 60)} h ago`;
  if (at >= new Date(midnight).setDate(new Date(midnight).getDate() - 1)) return "yesterday";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) });
}
const lower = (s: string) => s.normalize("NFKC").toLowerCase();
/** Whether all the words typed are somewhere in it. */
export const fits = (words: string, of: (string | undefined)[]): boolean => { const all = lower(of.filter(Boolean).join("\n")); return lower(words).split(/\s+/).every((w) => all.includes(w)); };

export function mountBookmarks(root: HTMLElement, o: ViewOptions): View {
  if (!document.getElementById("marks-css")) document.head.append(el("style", "", { id: "marks-css" }, css));
  /** those in the list since it was opened, also the ones taken off since */
  let kept = new Map<string, Mark>(), on = new Set<string>(), most = SHOWN, drawn = "";
  const search = el("input", "", { type: "search", placeholder: "Search", "aria-label": "Search your bookmarks", spellcheck: false });
  const kind = el("select", "", { "aria-label": "Kind" }), project = el("select", "", { "aria-label": "Project" });
  const list = el("div", "k-list"), says = el("p", "vh", { role: "status" });
  const toggle = el("button", "k-side", { type: "button", "aria-label": "Chats", "aria-controls": "chats" });
  toggle.innerHTML = SIDE;
  toggle.onclick = () => o.side();
  root.replaceChildren(el("div", "k-in", {}, el("div", "k-top", {}, toggle, el("h1", "", {}, "Bookmarks")), el("div", "k-find", {}, search, kind, project), says, list));

  const choose = (s: HTMLSelectElement, all: string, l: [string, string][]) => {
    const v = s.value, next = JSON.stringify(l);
    if (s.dataset.l === next) return;
    s.dataset.l = next;
    s.replaceChildren(el("option", "", { value: "" }, all), ...l.map(([value, name]) => el("option", "", { value }, name)));
    s.value = l.some(([x]) => x === v) ? v : "";
  };
  function entry(m: Mark, n: Now, names: Map<string, string>): HTMLElement {
    const k = KINDS.find(([x]) => x === m.kind), title = n.title || m.title, where = n.where ?? m.where, said = m.kind === "message" || m.kind === "cell";
    const words = said ? m.lines || (m.kind === "cell" ? "(an empty cell)" : "(no words)") : title || m.lines || m.to, under: Kid[] = [];
    const add = (...x: Kid[]) => { if (under.length) under.push(" · "); under.push(...x); };
    if (m.kind === "message") add(el("b", "", {}, m.who ?? "Message"), title ? ` in ${title}` : ""); else if (m.kind === "chat") add(`Chat with ${m.who ?? "an agent"}`); else if (said && title) add(el("b", "", {}, title));
    if (where) add(where);
    if (m.project && names.has(m.project)) add(names.get(m.project)!);
    if (n.gone ?? n.off) add(n.gone ?? n.off);
    add(el("time", "", { dateTime: new Date(m.at).toISOString(), title: new Date(m.at).toLocaleString() }, ago(m.at)));
    const go = el("button", "k-go", { type: "button", "data-to": m.to }, icon(m.kind === "file" ? fileIcon(title ?? "") : k?.[2] ?? "bookmark"), el("span", "k-x", {}, el("span", m.kind === "cell" ? "k-w k-code" : "k-w", { dir: "auto" }, words), !said && !!title && !!m.lines && el("span", "k-l", { dir: "auto" }, m.lines.replace(/\s+/g, " ")), el("span", "k-s", { dir: "auto" }, ...under)), !!m.pic && el("img", "k-pic", { src: m.pic, alt: "" }));
    go.onclick = () => o.go(m);
    const b = el("button", "mark-b", { type: "button", "aria-label": "Bookmark", "data-mark": m.to }, icon("bookmark"));
    const say = () => { const is = on.has(m.to); b.setAttribute("aria-pressed", String(is)); b.title = is ? "Remove the bookmark" : "Bookmark"; };
    say();
    b.onclick = () => { const is = !on.has(m.to); if (is) on.add(m.to); else on.delete(m.to); say(); void o.set(m, is).then(changed); };
    return el("div", n.gone ? "k-e k-gone" : "k-e", {}, go, b);
  }
  function draw(fresh = false) {
    const projects = o.projects(), names = new Map(projects.map((p) => [p.id, p.name])), all = [...kept.values()].sort((a, b) => b.at - a.at || (a.to < b.to ? -1 : 1));
    // (only what there is something of can be chosen)
    choose(kind, "Everything", KINDS.filter(([k]) => all.some((m) => m.kind === k) || kind.value === k).map(([k, name]) => [k, name]));
    choose(project, "All projects", projects.filter((p) => all.some((m) => m.project === p.id) || project.value === p.id).map((p) => [p.id, p.name]));
    project.hidden = project.options.length < 2; kind.hidden = kind.options.length < 3;
    const q = search.value.trim(), its = all.map((m) => ({ m, n: o.now(m) })).filter(({ m, n }) => (!kind.value || m.kind === kind.value) && (!project.value || m.project === project.value) && (!q || fits(q, [m.lines, n.title, m.title, m.who, n.where ?? m.where, m.project && names.get(m.project)])));
    // (drawn anew only where something of it changed: a list that is read or pressed stays as it is)
    const sig = JSON.stringify([its.slice(0, most).map(({ m, n }) => [m.to, m.at, n, m.project && names.get(m.project), on.has(m.to), ago(m.at)]), its.length, q]);
    if (!fresh && sig === drawn) return;
    drawn = sig;
    const at = document.activeElement as HTMLElement | null, had = at && list.contains(at) ? (["to", "mark"] as const).map((k) => [k, at.dataset[k]] as const).find(([, v]) => v) : undefined;
    const narrowed = q || kind.value || project.value;
    list.replaceChildren(...its.slice(0, most).map(({ m, n }) => entry(m, n, names)));
    if (!its.length) list.append(el("p", "k-none", {}, narrowed ? "No bookmark fits that." : "Nothing yet. Press the bookmark icon at a message or a notebook's cell, or at the top of a chat, a file or a whiteboard, and it's here."));
    if (its.length > most) { const b = el("button", "k-more", { type: "button" }, `Show more (${its.length - most})`); b.onclick = () => { most += SHOWN; draw(); }; list.append(b); }
    says.textContent = narrowed ? `${its.length} ${its.length === 1 ? "bookmark" : "bookmarks"}` : "";
    if (had) [...list.querySelectorAll<HTMLElement>(`[data-${had[0]}]`)].find((e) => e.dataset[had[0]] === had[1])?.focus({ preventScroll: true });
  }
  function changed() {
    const l = o.all();
    if (!l) return;
    on = new Set(l.map((m) => m.to));
    for (const m of l) kept.set(m.to, m);
    draw();
  }
  search.oninput = kind.onchange = project.onchange = () => { most = SHOWN; root.scrollTop = 0; draw(); };
  // (down from the search into the list, and along it)
  root.addEventListener("keydown", (e) => {
    if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.altKey || e.ctrlKey || e.metaKey || (e.target as Element).tagName === "SELECT") return;
    const l = [...list.querySelectorAll<HTMLElement>(".k-go")], at = l.findIndex((x) => x.parentElement!.contains(document.activeElement)), to = at + (e.key === "ArrowDown" ? 1 : -1);
    if (at < 0 && document.activeElement !== search) return;
    e.preventDefault();
    if (to < 0) search.focus(); else l[to]?.focus();
  });
  return {
    open() { kept = new Map(); most = SHOWN; root.scrollTop = 0; const l = o.all() ?? []; on = new Set(l.map((m) => m.to)); for (const m of l) kept.set(m.to, m); draw(true); if (!matchMedia("(pointer: coarse)").matches) search.focus({ preventScroll: true }); },
    changed,
    gone() { kept = new Map(); on = new Set(); search.value = kind.value = project.value = ""; draw(true); },
  };
}
