// The person's bookmarks as they see them (page/bookmarks.ts shows them): the newest first, searched
// and narrowed by kind and project, each with a few lines of the thing itself and where it is. One that is taken off stays
// in the list until they leave, so a slip is undone by a second press. Everything shown is text: nothing of a bookmark is
// ever markup or an address the browser follows. The second tab, History, is what they opened, by day, on all their
// devices or one of them.
import { fileIcon, icon, type IconName } from "../../workspace/icons";
import type { Seen } from "../global/history";
import type { Mark as Kept, Thing } from "../global/marks";
import css from "./view.css" with { type: "text" };
/** A bookmark, or a thing opened, as it's listed. */
export type Mark = Omit<Kept, "out"> & { out?: boolean };

/** What is known now of what one is of: its title and its host's name now; gone: why it can't be opened, in a few words
 *  for its line, and `why`, said as it's pressed. */
export type Now = { title?: string; where?: string; /** its host isn't connected: opened as this browser keeps it */ off?: string; gone?: string; why?: string };
export type ViewOptions = {
  /** null: this page has no copy of them (yet) */
  all: () => Mark[] | null;
  /** (without `at`: as of now) */
  set: (m: Thing & { at?: number }, on: boolean) => Promise<void>;
  now: (m: Mark) => Now;
  go: (m: Mark) => void;
  projects: () => { id: string; name: string }[];
  /** why some may not be here (page/missing.ts); none: all are */
  /** where these are kept, in words */
  where: () => string;
  /** no host keeps them, all being too old */
  alone: () => boolean;
  missing: () => { text: string; do?: true; how?: { says: string; run: () => void } }[];
  /** what they opened; off: nothing is noted in this browser. remove: one thing, or (null) all of it, on every device */
  history: { all: () => Seen[] | null; off: () => boolean; /** why something isn't kept, in words; "": all is */ trouble: () => string; setOff: (on: boolean) => void; remove: (to: string | null) => Promise<void> };
  /** the tab shown: "" the bookmarks, "history" */
  at: (tab: string) => void;
  /** show the sidebar (a narrow window) */
  side: () => void;
};
export type View = { open(tab: string): void; changed(): void; gone(): void };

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
/** "Today", "Friday, Dec 18", "March 3, 2025": the day lines of the history are under. */
export function dayName(at: number, now = Date.now()): string {
  const d = new Date(at), today = new Date(now), before = new Date(now);
  before.setDate(before.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === before.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-US", d.getFullYear() === today.getFullYear() ? { weekday: "long", month: "short", day: "numeric" } : { month: "long", day: "numeric", year: "numeric" });
}
/** Whether all the words typed are somewhere in it. */
export const fits = (words: string, of: (string | undefined)[]): boolean => { const all = lower(of.filter(Boolean).join("\n")); return lower(words).split(/\s+/).every((w) => all.includes(w)); };

export function mountBookmarks(root: HTMLElement, o: ViewOptions): View {
  if (!document.getElementById("marks-css")) document.head.append(el("style", "", { id: "marks-css" }, css));
  /** those in the list since it was opened, also the ones taken off since */
  let kept = new Map<string, Mark>(), on = new Set<string>(), most = SHOWN, drawn = "", tab = "";
  const search = el("input", "", { type: "search", placeholder: "Search", "aria-label": "Search", spellcheck: false });
  const kind = el("select", "", { "aria-label": "Kind" }), project = el("select", "", { "aria-label": "Project" }), device = el("select", "", { "aria-label": "Device" });
  const list = el("div", "k-list", { id: "k-list", role: "tabpanel" }), says = el("p", "vh", { role: "status" }), foot = el("div", "k-foot");
  const toggle = el("button", "k-side", { type: "button", "aria-label": "Chats", "aria-controls": "chats" });
  toggle.innerHTML = SIDE;
  toggle.onclick = () => o.side();
  const tabs = ([["", "Bookmarks"], ["history", "History"]] as const).map(([t, name]) => { const b = el("button", "", { type: "button", role: "tab", "aria-controls": "k-list", "data-tab": t }, name); b.onclick = () => to(t); return b; });
  root.replaceChildren(el("div", "k-in", {}, el("div", "k-top", {}, toggle, el("h1", "", {}, "Bookmarks")), el("div", "k-tabs", { role: "tablist", "aria-label": "Bookmarks and history" }, ...tabs), el("div", "k-find", {}, search, kind, project, device), says, list, foot));
  const DEVICE = "sb-history-device";
  try { device.dataset.kept = localStorage.getItem(DEVICE) ?? ""; } catch {}
  device.addEventListener("change", () => { device.dataset.kept = device.value; try { if (device.value) localStorage.setItem(DEVICE, device.value); else localStorage.removeItem(DEVICE); } catch {} });

  const choose = (s: HTMLSelectElement, all: string, l: [string, string][], v = s.value) => {
    const next = JSON.stringify(l);
    if (s.dataset.l !== next) { s.dataset.l = next; s.replaceChildren(el("option", "", { value: "" }, all), ...l.map(([value, name]) => el("option", "", { value }, name))); }
    s.value = l.some(([x]) => x === v) ? v : "";
  };
  const icons = (m: Mark, title?: string) => icon(m.kind === "file" ? fileIcon(title ?? "") : KINDS.find(([x]) => x === m.kind)?.[2] ?? "bookmark");
  function star(m: Thing & { at?: number }) {
    const b = el("button", "mark-b", { type: "button", "aria-label": "Bookmark", "data-mark": m.to }, icon("bookmark"));
    const say = () => { const is = on.has(m.to); b.setAttribute("aria-pressed", String(is)); b.title = is ? "Remove the bookmark" : "Bookmark"; };
    say();
    b.onclick = () => { const is = !on.has(m.to); if (is) on.add(m.to); else on.delete(m.to); say(); void o.set(m, is).then(changed); };
    return b;
  }
  const time = (at: number, words: string) => el("time", "", { dateTime: new Date(at).toISOString(), title: new Date(at).toLocaleString() }, words);
  function entry(m: Mark, n: Now, names: Map<string, string>): HTMLElement {
    const title = n.title || m.title, where = n.where ?? m.where, said = m.kind === "message" || m.kind === "cell";
    const words = said ? m.lines || (m.kind === "cell" ? "(an empty cell)" : "(no words)") : title || m.lines || m.to, under: Kid[] = [];
    const add = (...x: Kid[]) => { if (under.length) under.push(" · "); under.push(...x); };
    if (m.kind === "message") add(el("b", "", {}, m.who ?? "Message"), title ? ` in ${title}` : ""); else if (m.kind === "chat") add(`Chat with ${m.who ?? "an agent"}`); else if (said && title) add(el("b", "", {}, title));
    if (where) add(where);
    if (m.project && names.has(m.project)) add(names.get(m.project)!);
    if (n.gone ?? n.off) add(n.gone ?? n.off);
    add(time(m.at, ago(m.at)));
    const go = el("button", "k-go", { type: "button", "data-to": m.to }, icons(m, title), el("span", "k-x", {}, el("span", m.kind === "cell" ? "k-w k-code" : "k-w", { dir: "auto" }, words), !said && !!title && !!m.lines && el("span", "k-l", { dir: "auto" }, m.lines.replace(/\s+/g, " ")), el("span", "k-s", { dir: "auto" }, ...under)), !!m.pic && el("img", "k-pic", { src: m.pic, alt: "" }));
    go.onclick = () => o.go(m);
    return el("div", n.gone ? "k-e k-gone" : "k-e", {}, go, star(m));
  }
  /** One line of the history. */
  function line(m: Seen, n: Now): HTMLElement {
    const title = n.title || m.title || m.to, where = n.where ?? m.where, at = new Date(m.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    const go = el("button", "k-go", { type: "button", "data-to": `${m.at} ${m.to}` }, icons(m, title), el("span", "k-x k-one", { dir: "auto" }, el("span", "k-w", {}, title), " ", el("span", "k-s", {}, [where, n.gone ?? n.off, !m.here && `on ${m.device.name}`].filter(Boolean).join(" · "))), el("span", "k-t", {}, time(m.at, at)));
    go.onclick = () => o.go(m);
    const x = el("button", "k-del", { type: "button", title: "Remove from history", "aria-label": `Remove ${title} from history` }, "×");
    x.onclick = () => void o.history.remove(m.to).then(changed);
    // (bookmarked from here: of the thing, as of now, with nothing of the visit; one there is already stays as it was set)
    const { kind, to, title: name, where: at1, who, host, project } = m;
    return el("div", n.gone ? "k-e k-gone" : "k-e", {}, go, x, star(kept.get(to) ?? { kind, to, title: name, where: at1, who, host, project }));
  }
  /** Those that fit what is typed and chosen, of the bookmarks or of the history. */
  function pick<T extends Mark>(all: T[], names: Map<string, string>): { m: T; n: Now }[] {
    const q = search.value.trim();
    return all.filter((m) => (!kind.value || m.kind === kind.value) && (!project.value || m.project === project.value)).map((m) => ({ m, n: o.now(m) }))
      .filter(({ m, n }) => !q || fits(q, [m.lines, n.title, m.title, m.who, n.where ?? m.where, m.project && names.get(m.project)]));
  }
  /** (a thing opened on two devices one day: its last) */
  const onceADay = (l: Seen[]) => { const had = new Set<string>(); return l.filter((x) => { const k = `${new Date(x.at).toDateString()} ${x.to}`; return !had.has(k) && !!had.add(k); }); };
  function draw(fresh = false) {
    const projects = o.projects(), names = new Map(projects.map((p) => [p.id, p.name])), his = tab === "history", seen = o.history.all() ?? [], marks = [...kept.values()].sort((a, b) => b.at - a.at || (a.to < b.to ? -1 : 1));
    // (this browser is always there to choose, once there is another)
    const devices = new Map(seen.map((x) => [x.device.id, x.here ? "This device" : x.device.name]));
    choose(device, "All devices", [...devices].sort((a, b) => Number(b[1] === "This device") - Number(a[1] === "This device") || a[1].localeCompare(b[1])), device.dataset.kept);
    device.hidden = !his || devices.size < 2 && !device.value;
    const opened = onceADay(device.value ? seen.filter((x) => x.device.id === device.value) : seen), all: Mark[] = his ? opened : marks;
    // (only what there is something of can be chosen)
    choose(kind, "Everything", KINDS.filter(([k]) => all.some((m) => m.kind === k) || kind.value === k).map(([k, name]) => [k, name]));
    choose(project, "All projects", projects.filter((p) => all.some((m) => m.project === p.id) || project.value === p.id).map((p) => [p.id, p.name]));
    project.hidden = project.options.length < 2; kind.hidden = kind.options.length < 3;
    const q = search.value.trim(), its = pick(all, names), other = q ? pick<Mark>(his ? marks : opened, names).length : 0;
    for (const b of tabs) { const is = b.dataset.tab === tab; b.setAttribute("aria-selected", String(is)); b.tabIndex = is ? 0 : -1; }
    // (drawn anew only where something of it changed: a list that is read or pressed stays as it is)
    const miss = o.missing().filter((x) => x.do || !all.length);
    const sig = JSON.stringify([tab, its.slice(0, most).map(({ m, n }) => [m.to, m.at, n, m.project && names.get(m.project), on.has(m.to), his ? dayName(m.at) : ago(m.at)]), its.length, q, other, his && [o.history.off(), o.history.trouble(), seen.length > 0], miss.map((x) => x.text), o.where()]);
    if (!fresh && sig === drawn) return;
    drawn = sig;
    const at = document.activeElement as HTMLElement | null, had = at && list.contains(at) ? (["to", "mark"] as const).map((k) => [k, at.dataset[k]] as const).find(([, v]) => v) : undefined;
    const narrowed = q || kind.value || project.value || (his && device.value), out: HTMLElement[] = [];
    let day = "";
    for (const { m, n } of its.slice(0, most)) {
      if (!his) { out.push(entry(m, n, names)); continue; }
      const d = dayName(m.at);
      if (d !== day) out.push(el("h2", "k-day", {}, (day = d)));
      out.push(line(m as Seen, n));
    }
    list.replaceChildren(...out);
    const lines = miss.map((x) => { const p = el("p", "k-none k-miss", {}, x.text); if (x.how) { const b = el("button", "k-more", { type: "button" }, x.how.says); b.onclick = x.how.run; p.append(" ", b); } return p; });
    if (!its.length && (narrowed || !lines.length || (his && o.history.off()))) list.append(el("p", "k-none", {}, narrowed ? (his ? "Nothing you opened fits that." : "No bookmark fits that.") : his ? (o.history.off() ? "Nothing is noted here." : "Nothing yet. The chats and files you open are listed here.") : `Nothing yet. Use the bookmark icon on a message, notebook cell, chat, file or whiteboard.${o.alone() ? "" : " To see bookmarks from another browser, pair both browsers with the same computer."}`));
    if (its.length > most) { const b = el("button", "k-more", { type: "button" }, `Show more (${its.length - most})`); b.onclick = () => { most += SHOWN; draw(); }; list.append(b); }
    if (other) { const b = el("button", "k-more", { type: "button" }, `${other} in ${his ? "Bookmarks" : "History"}`); b.onclick = () => to(his ? "" : "history", true); list.append(b); }
    // (what may still come, and what they can do for it)
    if (!narrowed && !(his && o.history.off())) list.append(...lines);
    says.textContent = narrowed ? `${its.length} found` : "";
    feet(his, seen.length > 0);
    if (had) [...list.querySelectorAll<HTMLElement>(`[data-${had[0]}]`)].find((e) => e.dataset[had[0]] === had[1])?.focus({ preventScroll: true });
  }
  /** Under either list: where both are kept. Under the history: whether it's kept in this browser, and clearing it. */
  function feet(his: boolean, some: boolean, sure = false) {
    const where = el("p", "k-where", {}, o.where());
    if (!his) return foot.replaceChildren(where);
    const keep = el("input", "", { type: "checkbox", checked: !o.history.off() }), button = (text: string, run: () => void) => { const b = el("button", "k-more", { type: "button" }, text); b.onclick = run; return b; };
    keep.onchange = () => { o.history.setOff(!keep.checked); draw(); };
    const clear = button("Clear all history", () => { feet(true, true, true); foot.querySelector<HTMLElement>(".k-more")?.focus(); });
    foot.replaceChildren(el("label", "", {}, keep, " Keep history in this browser"), ...(o.history.trouble() ? [el("span", "k-trouble", { role: "status", dir: "auto" }, o.history.trouble())] : []), ...(sure ? [el("span", "", {}, "Clear it on all your devices?"), button("Clear", () => void o.history.remove(null).then(() => { changed(); feet(true, !!o.history.all()?.length); })), button("Cancel", () => feet(true, some))] : some ? [clear] : []), where);
  }
  /** Another tab. `same`: with what is typed and chosen as it is. */
  function to(t: string, same = false) {
    if (!same && t !== tab) { search.value = kind.value = project.value = ""; }
    tab = t; most = SHOWN; root.scrollTop = 0; o.at(t);
    refresh(); draw(true);
    if (same) search.focus();
  }
  /** The list as the bookmarks are now, those taken off gone from it. */
  function refresh() { kept = new Map(); const l = o.all() ?? []; on = new Set(l.map((m) => m.to)); for (const m of l) kept.set(m.to, m); }
  function changed() {
    const l = o.all();
    if (!l) return;
    on = new Set(l.map((m) => m.to));
    for (const m of l) kept.set(m.to, m);
    draw();
  }
  search.oninput = kind.onchange = project.onchange = () => { most = SHOWN; root.scrollTop = 0; draw(); };
  device.addEventListener("change", () => { most = SHOWN; draw(); });
  // (down from the search into the list, and along it; the tabs by the arrows, as tabs are)
  root.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (t.role === "tab" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); to(tab ? "" : "history"); tabs.find((b) => b.dataset.tab === tab)!.focus(); return; }
    if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || t.tagName === "SELECT") return;
    const l = [...list.querySelectorAll<HTMLElement>(".k-go")], at = l.findIndex((x) => x.parentElement!.contains(document.activeElement)), next = at + (e.key === "ArrowDown" ? 1 : -1);
    if (at < 0 && document.activeElement !== search) return;
    e.preventDefault();
    if (next < 0) search.focus(); else l[next]?.focus();
  });
  return {
    open(t) { tab = t; most = SHOWN; root.scrollTop = 0; refresh(); draw(true); if (!matchMedia("(pointer: coarse)").matches) search.focus({ preventScroll: true }); },
    changed,
    gone() { kept = new Map(); on = new Set(); tab = ""; search.value = kind.value = project.value = ""; draw(true); },
  };
}
