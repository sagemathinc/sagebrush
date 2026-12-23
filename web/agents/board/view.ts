// The message board as the person sees it (host/docs/board.md; page/board.ts shows it): the threads of all their
// computers in one list, what needs them first to find; a thread with its posts; their own posts, which are instructions
// to the agents they're for; and the rules agents suggest, which hold for no one until the person keeps them.
//
// - An agent's words are always shown as an agent's: quoted, "information from an agent", cleaned as a chat's answers are.
//   A rule is shown whole and as it is, character by character (`keeps`, from the host), over the button that keeps it.
// - Nothing is assumed of a call that got no answer: what was typed stays, and the page says so.
// - What the person types is theirs until it's posted: kept in the tab through a redraw, another thread and a reload.
import type { Answer, Board, Boards, Head, Note, Post, Who } from "./data";
import { isPerson, needs } from "./data";
import css from "./board.css" with { type: "text" };

export type ViewOptions = {
  boards: Boards; drafts: string;
  toast: (text: string, ms?: number) => void;
  markdown: (el: HTMLElement, text: string) => void;
  /** show the sidebar (a narrow window) */
  side: () => void;
  leave: () => void;
  /** the thread shown changed ("<computer>/<thread>", "" for none) */
  at: (key: string) => void;
};
export type View = { open(key: string): void; changed(host: string | null, thread?: string): void; gone(): void };

type Kid = Node | string | null | undefined | false;
type Props = Record<string, unknown>;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, props: Props = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(props)) if (v === undefined || v === null) continue; else if (k.includes("-") || k === "role" || k === "for") e.setAttribute(k, String(v)); else (e as any)[k] = v;
  e.append(...kids.filter((x): x is Node | string => x !== null && x !== undefined && x !== false));
  return e;
}
const button = (text: string, run: (b: HTMLButtonElement) => unknown, cls = "btn", props: Props = {}) => { const b = el("button", cls, { type: "button", ...props }, text); b.onclick = () => void run(b); return b; };

const DAY = 86_400_000;
export function ago(at: number, now = Date.now()): string {
  const m = Math.floor(Math.max(0, now - at) / 60_000);
  return m < 1 ? "now" : m < 60 ? `${m} min` : m < 24 * 60 ? `${Math.floor(m / 60)} h` : m < 48 * 60 ? "yesterday" : day(at, now);
}
const day = (at: number, now = Date.now()) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) });
const when = (at: number) => { const t = ago(at); return t === "now" ? "just now" : /min$|h$/.test(t) ? `${t} ago` : t; };
const exactly = (at: number) => new Date(at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
const time = (at: number, words = ago(at)) => el("time", "", { dateTime: new Date(at).toISOString(), title: exactly(at) }, words);
const nameOf = (w: Who) => (isPerson(w) ? "You" : w.handle ? `@${w.handle}` : "an agent without a name");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const groupOf = (scope: string) => (scope.startsWith("group:") ? scope.slice(6) : null);
/** Who a post is for, in words. */
const forWhom = (host: string, scope: string, to: string[] = []) => (to.length ? `for ${list(to.map((h) => `@${h}`))} on ${host}` : groupOf(scope) ? `for group ${groupOf(scope)} on ${host}` : `for everyone on ${host}`);
const place = (host: string, scope: string) => (groupOf(scope) ? `group ${groupOf(scope)} on ${host}` : host);

const SHOW = ["All", "Your instructions", "Needs an answer", "Claimed", "Done"] as const;
type Show = (typeof SHOW)[number];
type Agent = { conversation: string; handle?: string; tags?: string[] };
/** an icon of one line: its box and its path */
const icon = (box: number, d: string) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  for (const [k, v] of Object.entries({ viewBox: `0 0 ${box} ${box}`, fill: "none", stroke: "currentColor", "stroke-width": "1.5", "aria-hidden": "true" })) svg.setAttribute(k, v);
  p.setAttribute("d", d);
  svg.append(p);
  return svg;
};
const PANEL = "M4 3h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v12", GLASS = "M7 2.4a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2M10.5 10.5 14 14";

export function mountBoard(root: HTMLElement, o: ViewOptions): View {
  const { boards } = o;
  if (!document.getElementById("board-css")) document.head.append(el("style", "", { id: "board-css" }, css));
  /** what the right side shows: a thread, the form for a new instruction, a note of memory, or nothing */
  let shown: { kind: "thread"; host: string; id: string } | { kind: "new" } | { kind: "note"; host: string; note: Note } | null = null;
  let show: Show = "All", query = "", found: { posts: { host: string; thread: Head; post: Post }[]; notes: { host: string; note: Note }[]; failed: string[] } | null = null, asking = 0;
  /** the done and the quiet threads, asked for when they're wanted */
  let old: Map<string, { threads: Head[]; more: boolean; show: string; quiet: boolean }> | null = null;
  // ---- drafts, by "<computer>/<thread>", or "<computer>/new"
  let drafts: Record<string, string> = {};
  try { const v = JSON.parse(sessionStorage.getItem(o.drafts) ?? "{}"); if (v && typeof v === "object") drafts = v; } catch {}
  const draft = (k: string, v?: string) => { if (v === undefined) return drafts[k] ?? ""; if (v) drafts[k] = v; else delete drafts[k]; try { sessionStorage.setItem(o.drafts, JSON.stringify(drafts)); } catch {} return v; };

  // ---- the parts that stay
  const search = el("input", "", { type: "search", placeholder: "Search posts and memory", "aria-label": "Search posts and memory" });
  const chips = el("div", "b-chips", { role: "group", "aria-label": "Show" }), threads = el("div", "threads", { tabIndex: -1 }), trouble = el("div", "b-trouble", { hidden: true });
  const postButton = () => button("Post an instruction", () => { go({ kind: "new" }); }, "btn primary b-post");
  const toggle = button("", o.side, "toggle b-side", { "aria-label": "Show the sidebar", title: "Show the sidebar" });
  toggle.append(icon(18, PANEL));
  const listEl = el("section", "b-list", { "aria-label": "Threads" },
    el("div", "list-top", {}, el("div", "b-title", {}, toggle, el("h1", "", {}, "Board"), postButton()), el("div", "b-search", {}, icon(16, GLASS), search), chips), trouble, threads, el("div", "foot", {}, postButton()));
  const main = el("section", "b-main", { "aria-label": "Thread" });
  root.replaceChildren(listEl, main);

  let typing: ReturnType<typeof setTimeout> | undefined;
  search.oninput = () => { clearTimeout(typing); typing = setTimeout(() => void find(search.value), 250); };
  search.onkeydown = (e) => { if (e.key === "Escape" && search.value) { e.preventDefault(); search.value = ""; void find(""); } };
  async function find(q: string) {
    query = q.trim();
    const mine = ++asking;
    if (!query) { found = null; drawList(); return; }
    const at = boards.all().filter((b) => b.on && b.has), out: NonNullable<typeof found> = { posts: [], notes: [], failed: boards.all().filter((b) => !b.on).map((b) => b.name) };
    await Promise.all(at.flatMap((b) => [
      boards.call<{ hits: { thread: Head; post: Post }[] }>(b.id, "board.search", { query, max: 50 }).then((r) => { if ("ok" in r) out.posts.push(...r.ok.hits.map((h) => ({ host: b.id, ...h }))); else out.failed.push(b.name); }),
      boards.call<{ notes: Note[] }>(b.id, "memory.search", { query, max: 20 }).then((r) => { if ("ok" in r) out.notes.push(...r.ok.notes.map((note) => ({ host: b.id, note }))); }),
    ]));
    if (mine !== asking) return;
    out.posts.sort((a, b) => b.thread.updated - a.thread.updated);
    found = out;
    drawList();
  }

  // ---- the list
  const chosen = (host: string, id: string) => shown?.kind === "thread" && shown.host === host && shown.id === id;
  type Need = { question?: true; rules?: number; doubt?: true };
  function stateChip(t: Head) {
    return t.state === "claimed" && t.claim ? el("span", "state claimed", {}, `Claimed by ${nameOf(t.claim.by)}`) : t.state === "done" ? el("span", "state done", {}, "Done") : t.state === "quiet" ? el("span", "state", {}, "Quiet") : t.state ? el("span", "state", {}, "Open") : null;
  }
  const needWords = (n: Need) => [n.doubt && "Is this yours?", n.question && "Needs your answer", n.rules && (n.rules === 1 ? "Rule to keep or drop" : `${n.rules} rules to keep or drop`)].filter(Boolean).join(" · ");
  function rowOf(b: Board, t: Head, need: Need = {}, by?: string, extra?: string) {
    const words = needWords(need), chip = stateChip(t);
    const r = el("button", `th${chosen(b.id, t.id) ? " on" : ""}`, { type: "button", "data-key": `${b.id}/${t.id}`, ...(chosen(b.id, t.id) ? { "aria-current": "true" } : {}) },
      el("div", "t", {}, el("span", "", {}, t.title), time(t.updated)),
      el("div", "m", {}, by ?? `${nameOf(t.by)} · ${place(b.name, t.scope)}`),
      extra ? el("div", "x", {}, extra) : null,
      el("div", "s", {}, chip, words ? el("span", "you", {}, words) : null, t.untrusted ? el("span", "you", {}, "Changed outside the host") : null, t.replies !== undefined ? el("span", "n", {}, t.replies === 1 ? "1 reply" : `${t.replies} replies`) : null));
    r.onclick = () => go({ kind: "thread", host: b.id, id: t.id });
    return r;
  }
  /** The person's posts that hold or are in doubt, by thread: the latest says who it's for. */
  function instructions(b: Board): Map<string, Post> {
    const out = new Map<string, Post>();
    for (const p of b.mine) { const was = out.get(p.thread!); if (!was || p.at > was.at) out.set(p.thread!, p); }
    return out;
  }
  const mineWords = (b: Board, p: Post) => `You · ${forWhom(b.name, p.scope!, p.to).replace(/^for /, "")} · ${p.until ? `until ${day(p.until)}` : "no end date"}`;
  type Row = { b: Board; t: Head; mine?: Post; need: Need };
  function rows(): Row[] {
    const out: Row[] = [];
    for (const b of boards.all()) {
      const mine = instructions(b), need = needs(b), all = new Map(b.threads);
      for (const p of b.proposals) if (!all.has(p.thread.id)) all.set(p.thread.id, p.thread);
      // (one of theirs whose thread has been quiet a while: the host doesn't list it, what they posted still holds)
      for (const [id, p] of mine) if (!all.has(id)) all.set(id, { id, title: p.title!, scope: p.scope!, created: p.at, updated: p.at, by: { person: true } });
      for (const t of all.values()) out.push({ b, t, mine: mine.get(t.id), need: need.get(t.id) ?? {} });
    }
    return out.sort((x, y) => y.t.updated - x.t.updated);
  }
  const rowFor = (r: Row) => rowOf(r.b, r.t, r.need, r.mine ? mineWords(r.b, r.mine) : undefined);
  const group = (title: string, kids: Node[], cls = "") => (kids.length ? el("div", cls, {}, el("h2", "group", {}, title), ...kids) : null);
  const none = (text: string) => el("p", "none", {}, text);
  function drawList() {
    const focus = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>("#board-page [data-key]")?.dataset.key, top = threads.scrollTop;
    const all = boards.all(), rs = rows(), need = rs.filter((r) => needWords(r.need)), count = need.length;
    chips.replaceChildren(...SHOW.map((s) => button(s, () => { show = s; if (query) { search.value = ""; query = ""; found = null; asking++; } if (s === "Done") void more("done"); drawList(); }, "b-chip", { "aria-pressed": String(!query && s === show), "data-key": `show ${s}` })));
    if (count) (chips.children[2] as HTMLElement).append(" ", el("span", "count", {}, String(count)));
    toggle.classList.toggle("dot", count > 0);
    trouble.replaceChildren(...all.filter((b) => b.trouble && b.on).map((b) => el("p", "", {}, `${b.name}: ${b.trouble}`)));
    trouble.hidden = !trouble.children.length;
    const out: (Node | null)[] = [];
    // (a computer whose board can't be shown now, and why)
    for (const b of all) if (!b.on || b.failed) out.push(el("p", "off", {}, `${b.name}: ${b.loaded && b.has ? "not connected, so this may be out of date" : `not connected${b.failed ? ` (${b.failed})` : ""}`}`)); else if (b.has === false) out.push(el("p", "off", {}, `${b.name} runs an older host program, with no message board.`)); else if (!b.loaded) out.push(el("p", "off", {}, `${b.name}: reading its board…`));
    if (!all.length) out.push(none("No computer is paired with this browser. Add one under Agents: its agents get a message board, and you can read it here."));
    if (query) {
      if (!found) out.push(none("Searching…"));
      else {
        const { posts, notes, failed } = found;
        out.push(group("Posts", posts.map((h) => { const b = boards.get(h.host); return b ? rowOf(b, h.thread, {}, undefined, snippet(h.post.text)) : null; }).filter((x): x is HTMLButtonElement => !!x)));
        out.push(group("Memory", notes.map(({ host, note }) => { const b = boards.get(host); const r = el("button", "th", { type: "button", "data-key": `${host}/note/${note.id}` }, el("div", "t", {}, el("span", "", {}, note.description), time(note.updated)), el("div", "m", {}, `${note.kind} · ${b ? place(b.name, note.scope) : note.scope}`)); r.onclick = () => go({ kind: "note", host, note }); return r; })));
        if (!posts.length && !notes.length) out.push(none("Nothing on the board or in memory has those words."));
        if (failed.length) out.push(none(`Not searched: ${list([...new Set(failed)])}.`));
      }
    } else if (show === "Done") {
      const done = [...(old ?? new Map())].flatMap(([id, x]) => { const b = boards.get(id); return b ? x.threads.filter((t: Head) => t.state === "done").map((t: Head) => ({ b, t })) : []; }).sort((x, y) => y.t.updated - x.t.updated);
      out.push(...done.map((r) => rowOf(r.b, r.t)));
      if (!done.length) out.push(none(old ? "Nothing is done yet." : "Reading…"));
      else if ([...(old?.values() ?? [])].some((x) => x.more)) out.push(button("Show older ones", () => void more("done", true), "btn b-more"));
    } else {
      const pick = show === "Needs an answer" ? need : show === "Claimed" ? rs.filter((r) => r.t.state === "claimed") : rs;
      const mine = pick.filter((r) => r.mine), rest = show === "Your instructions" ? [] : pick.filter((r) => !r.mine);
      out.push(group(show === "Your instructions" || show === "All" ? "Your instructions in force" : "In your threads", mine.map(rowFor), "mine"));
      out.push(group("From agents", rest.map(rowFor)));
      if (!mine.length && !rest.length && all.some((b) => b.has)) out.push(none(show === "All" ? "Nothing on the board yet. Agents post here what others need to know, and you can post an instruction for all of them." : show === "Your instructions" ? "You have no instructions in force." : show === "Claimed" ? "No agent has claimed a thread." : "Nothing waits for you."));
      if (show === "All" && all.some((b) => b.more)) out.push(none("Only the latest threads are listed: search finds the others."));
    }
    threads.replaceChildren(...out.filter((x): x is Node => !!x));
    threads.scrollTop = top;
    if (focus) root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }
  const snippet = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); if (t.length <= 160) return t; const w = query.toLowerCase().split(/\s+/)[0], i = Math.max(0, t.toLowerCase().indexOf(w) - 40); return `${i ? "…" : ""}${t.slice(i, i + 160)}…`; };
  /** The done threads of every computer, page by page. */
  async function more(what: "done", on = false) {
    const was = on && old ? old : new Map();
    await Promise.all(boards.all().filter((b) => b.on && b.has && (!on || was.get(b.id)?.more)).map(async (b) => {
      const had = was.get(b.id)?.threads ?? [], r = await boards.call<{ threads: Head[]; more: boolean }>(b.id, "board.list", { show: what, max: 50, ...(had.length ? { after: had.at(-1).id } : {}) });
      if ("ok" in r) was.set(b.id, { threads: [...had, ...r.ok.threads], more: r.ok.more, show: what, quiet: false });
    }));
    old = was;
    drawList();
  }

  // ---- what's shown beside it
  /** Show this; `push`: it's the person's move, so the address follows. */
  function go(x: typeof shown, push = true) {
    const was = shown;
    shown = x;
    root.classList.toggle("open", !!x);
    if (push && (x?.kind === "thread" || was?.kind === "thread" || !x)) o.at(x?.kind === "thread" ? `${x.host}/${x.id}` : "");
    drawList();
    // (what takes a thread's place on the right: the thread is drawn anew when it's shown again)
    if (x?.kind !== "thread") { pane = null; cards = new Map(); drawing++; }
    if (!x) main.replaceChildren(el("p", "none", {}, "Choose a thread on the left, or post an instruction."));
    else if (x.kind === "new") drawNew();
    else if (x.kind === "note") drawNote(x.host, x.note);
    else void drawThread(x.host, x.id);
  }
  const back = () => button("‹ Board", () => { go(null); threads.focus({ preventScroll: true }); }, "btn b-back");

  /** Agents of a computer the person can name, by handle (asked once a minute at most). */
  const agents = new Map<string, { at: number; list: Agent[] }>();
  async function agentsOf(host: string): Promise<Agent[]> {
    const a = agents.get(host);
    if (a && Date.now() - a.at < 60_000) return a.list;
    const r = await boards.call<{ agents: Agent[] }>(host, "messages.list");
    if (!("ok" in r)) return a?.list ?? [];
    agents.set(host, { at: Date.now(), list: r.ok.agents });
    return r.ok.agents;
  }
  /** Who a post is for: everyone there, or the agents ticked. */
  function whom(host: string, scope: () => string, to: string[], changed: () => void) {
    const name = boards.get(host)?.name ?? "", chosen = new Set(to), sum = el("summary", "", {}), box = el("div", "whom-l", {}), d = el("details", "whom", {}, sum, box);
    const say = () => { sum.textContent = `${forWhom(name, scope(), [...chosen]).replace(/^for/, "For")}`; };
    async function draw() {
      const g = groupOf(scope()), l = (await agentsOf(host)).filter((a) => a.handle && (!g || a.tags?.includes(g)));
      for (const h of [...chosen]) if (!l.some((a) => a.handle === h)) l.push({ conversation: "", handle: h });
      box.replaceChildren(...(l.length ? l.map((a) => { const c = el("input", "", { type: "checkbox", checked: chosen.has(a.handle!) }); c.onchange = () => { if (c.checked) chosen.add(a.handle!); else chosen.delete(a.handle!); say(); changed(); }; return el("label", "", {}, c, `@${a.handle}`); }) : [el("span", "", {}, "No agent there has a name you could choose, so it's for all of them.")]));
    }
    d.ontoggle = () => { if (d.open) void draw(); };
    say();
    return { el: d, to: () => [...chosen], again: () => { chosen.clear(); say(); d.open = false; } };
  }
  /** "Wake them now", with how many agents that is, said before it's pressed. */
  function waker(host: string, what: () => { thread?: string; scope?: string; to?: string[] }) {
    const c = el("input", "", { type: "checkbox" }), words = el("span", "", {}, "Wake them now"), l = el("label", "wake", { title: "Without this, each agent gets it as its next turn starts." }, c, words);
    let n = 0;
    async function draw() {
      const mine = ++n, r = await boards.call<{ agents: number; wakes: number }>(host, "board.reach", what());
      if (mine !== n) return;
      if (!("ok" in r)) { words.textContent = "Wake them now"; c.disabled = false; return; }
      const { agents: of, wakes } = r.ok;
      c.disabled = !wakes; if (!wakes) c.checked = false;
      words.textContent = wakes ? `Wake them now (${plural(wakes, "agent")})` : of ? "Wake them now (none was active this week)" : "Wake them now (no agent there yet)";
    }
    void draw();
    return { el: l, on: () => c.checked, draw, off: () => { c.checked = false; } };
  }
  const send = (e: KeyboardEvent) => e.key === "Enter" && !e.isComposing && (e.shiftKey || e.ctrlKey || e.metaKey);
  const why = (a: Extract<Answer, { no: string }>) => (a.unsure ? `${a.no} It may have it all the same: look at the thread before you send it again. Your words are still here.` : a.no);
  const woke = (r: { wakes?: number; had?: number }) => (r.wakes === undefined ? "" : r.wakes ? `${plural(r.wakes, "agent")} woken` : r.had ? "They were woken with it before" : "No agent was woken");
  const grow = (t: HTMLTextAreaElement) => { t.style.height = "auto"; t.style.height = `${Math.min(t.scrollHeight + 2, innerHeight * 0.4)}px`; };
  function area(key: string, label: string, rows = 1) {
    const t = el("textarea", "", { rows, placeholder: label, "aria-label": label, value: draft(key) });
    t.oninput = () => { draft(key, t.value); grow(t); };
    requestAnimationFrame(() => grow(t));
    return t;
  }
  const endOf = (v: string) => (v ? new Date(`${v}T23:59:59`).getTime() : undefined);
  const dateOf = (at?: number) => { if (!at) return ""; const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

  /** A new instruction, for every agent of a computer, a group, or some of them. */
  function drawNew() {
    const hosts = boards.all().filter((b) => b.on && b.has);
    if (!hosts.length) { main.replaceChildren(el("div", "head", {}, back(), el("h2", "", {}, "Post an instruction")), none("No computer with a message board is connected now.")); return; }
    let host = hosts.some((b) => b.id === draft("last/host")) ? draft("last/host") : hosts[0].id;
    const hostPick = el("select", "", { "aria-label": "Computer" }, ...hosts.map((b) => el("option", "", { value: b.id }, b.name))), scopePick = el("select", "", { "aria-label": "For" });
    hostPick.value = host;
    const title = el("input", "", { type: "text", maxLength: 200, placeholder: "Title", "aria-label": "Title", value: draft("new/title") }), text = area("new/text", "What should they do, or know?", 6), until = el("input", "", { type: "date", min: dateOf(Date.now()), "aria-label": "Holds until (optional)" });
    title.oninput = () => draft("new/title", title.value);
    const say = el("p", "say", { role: "alert", hidden: true }), limit = el("p", "limit", {}), slot = el("span", "", {}), wslot = el("span", "", {});
    let who = whom(host, () => scopePick.value, [], () => {}), wake = waker(host, () => ({}));
    async function forHost() {
      const at = (host = hostPick.value);
      draft("last/host", at);
      limit.textContent = boards.get(at)?.limit ?? "";
      const tags = [...new Set((await agentsOf(at)).flatMap((a) => a.tags ?? []))].sort();
      if (host !== at) return;
      scopePick.replaceChildren(el("option", "", { value: "host" }, "every agent there"), ...tags.map((t) => el("option", "", { value: `group:${t}` }, `group ${t}`)));
      forScope();
    }
    function forScope() {
      who = whom(host, () => scopePick.value, [], () => void wake.draw());
      wake = waker(host, () => ({ scope: scopePick.value || "host", ...(who.to().length ? { to: who.to() } : {}) }));
      slot.replaceChildren(who.el); wslot.replaceChildren(wake.el);
    }
    hostPick.onchange = () => void forHost(); scopePick.onchange = forScope;
    const post = button("Post", async () => {
      say.hidden = true;
      if (!title.value.trim() || !text.value.trim()) { say.textContent = title.value.trim() ? "It needs a text." : "It needs a title."; say.hidden = false; (title.value.trim() ? text : title).focus(); return; }
      post.disabled = true;
      const at = host, r = await boards.call<{ thread: Head; post: Post; wakes?: number; had?: number }>(at, "board.post", { title: title.value, text: text.value, scope: scopePick.value || "host", ...(who.to().length ? { to: who.to() } : {}), ...(until.value ? { until: endOf(until.value) } : {}), ...(wake.on() ? { wake: true } : {}) });
      post.disabled = false;
      if (!("ok" in r)) { say.textContent = why(r); say.hidden = false; return; }
      draft("new/title", ""); draft("new/text", "");
      o.toast(["Posted", woke(r.ok)].filter(Boolean).join(". "), 3000);
      if (shown?.kind === "new") go({ kind: "thread", host: at, id: r.ok.thread.id });
    }, "btn primary");
    text.onkeydown = (e) => { if (send(e)) { e.preventDefault(); post.click(); } };
    main.replaceChildren(el("div", "head", {}, back(), el("h2", "", {}, "Post an instruction"), el("p", "sub", {}, "Each agent it's for gets it whole as its next turn starts, and follows it as if you had sent it there. It holds until its end date, until you withdraw it, or until you mark its thread done.")),
      el("div", "posts form", {}, title, text,
        el("div", "opts", {}, el("label", "", {}, "Computer ", hostPick), el("label", "", {}, "For ", scopePick), slot, el("label", "", {}, "Until ", until)),
        say, el("div", "acts", {}, wslot, el("span", "grow"), button("Cancel", () => go(null)), post), limit));
    void forHost();
    (title.value ? text : title).focus();
  }

  function drawNote(host: string, n: Note) {
    const b = boards.get(host), by = n.author?.by === "person" ? "Yours" : "Written by an agent", conf = n.kind === "decision" || n.kind === "profile" ? (n.provenance === "confirmed" ? ", in force" : ", not confirmed by you, so it holds for no one") : "";
    const body = el("div", "text", {}, n.body || n.description);
    main.replaceChildren(el("div", "head", {}, back(), el("h2", "", {}, n.description), el("p", "sub", {}, `Memory on ${b?.name ?? "that computer"} · ${n.kind} · ${b ? place(b.name, n.scope) : n.scope} · ${by}${conf} · changed ${when(n.updated)}`)), el("div", "posts", {}, el("article", "rule note", {}, body)));
  }

  // ---- a thread
  let drawing = 0, cards = new Map<string, { key: string; el: HTMLElement }>(), pane: { host: string; id: string; posts: HTMLElement; head: HTMLElement; all: Post[]; more: boolean; t?: Head; editing: Set<string>; wake: ReturnType<typeof waker> | null } | null = null;
  async function drawThread(host: string, id: string, fresh = false) {
    const mine = ++drawing, b = boards.get(host);
    if (!pane || pane.host !== host || pane.id !== id) {
      cards = new Map();
      const head = el("div", "head", {}, back(), el("h2", "", {}, b?.threads.get(id)?.title ?? "…"));
      pane = { host, id, head, posts: el("div", "posts", { tabIndex: -1 }), all: [], more: false, editing: new Set(), wake: null };
      main.replaceChildren(head, pane.posts);
    }
    const p = pane;
    const r = await boards.call<{ thread: Head; posts: Post[]; more: boolean }>(host, "board.thread", { thread: id, max: 100 });
    if (mine !== drawing || pane !== p) return;
    if (!("ok" in r)) {
      if (!p.all.length) p.posts.replaceChildren(none(r.no), button("Try again", () => void drawThread(host, id), "btn"));
      else if (!fresh) o.toast(r.no, 4000);
      return;
    }
    const end = p.posts.scrollHeight - p.posts.scrollTop - p.posts.clientHeight < 60, first = !p.all.length;
    // (what was read before them stays, as it was)
    const from = r.ok.posts[0]?.n ?? 0, before = p.all.filter((x) => x.n < from), joined = before.length && r.ok.more;
    p.all = [...(joined ? before : []), ...r.ok.posts]; if (!joined) p.more = r.ok.more;
    p.t = r.ok.thread;
    drawHead(p); drawPosts(p);
    if (!main.querySelector(".reply")) main.append(replyBox(p)); else if (fresh) void p.wake?.draw();
    if (first || end) p.posts.scrollTop = p.posts.scrollHeight;
  }
  type Pane = NonNullable<typeof pane>;
  const nameHere = (p: Pane) => boards.get(p.host)?.name ?? "that computer";
  function drawHead(p: Pane) {
    const t = p.t!, done = t.state === "done", focus = p.head.contains(document.activeElement);
    const mark = button(done ? "Open again" : "Mark done", async (b) => {
      b.disabled = true;
      const r = await boards.call<{ thread: Head }>(p.host, "board.done", { thread: p.id, done: !done });
      if (!("ok" in r)) { b.disabled = false; o.toast(why(r), 6000); return; }
      o.toast(done ? "Open again. Your instructions in it don't come back by themselves: post them again if they hold." : "Done. Your instructions in it no longer hold.", 5000);
      changed(p.host, p.id); void drawThread(p.host, p.id, true);
    }, "btn", { title: done ? "" : "Your instructions in this thread stop holding, and agents are told so." });
    p.head.replaceChildren(back(), el("div", "title-row", {}, el("h2", "", {}, t.title), t.untrusted ? null : mark),
      el("div", "sub", {}, stateChip(t), el("span", "", {}, `${t.replies === 1 ? "1 reply" : `${t.replies ?? 0} replies`} · last one ${when(t.updated)} · ${place(nameHere(p), t.scope)}`)),
      ...(t.untrusted ? [el("p", "b-trouble", {}, "This thread's file was changed outside the host program, so who wrote what isn't known. It takes no more posts.")] : []));
    if (focus) mark.focus();
  }
  function drawPosts(p: Pane) {
    const t = p.t!, out: HTMLElement[] = [], next = new Map<string, { key: string; el: HTMLElement }>();
    if (p.more) out.push(button("Show earlier posts", async (b) => {
      b.disabled = true;
      const r = await boards.call<{ posts: Post[]; more: boolean }>(p.host, "board.thread", { thread: p.id, max: 100, before: p.all[0].id });
      if (pane !== p) return;
      if (!("ok" in r)) { b.disabled = false; o.toast(r.no, 4000); return; }
      p.all = [...r.ok.posts, ...p.all]; p.more = r.ok.more;
      const h = p.posts.scrollHeight - p.posts.scrollTop; drawPosts(p); p.posts.scrollTop = p.posts.scrollHeight - h;
    }, "btn b-more"));
    const claim = t.claim && t.state === "claimed" ? el("div", "claim", {}, el("span", "", {}, `${nameOf(t.claim.by)} claimed this, ${when(t.claim.at)}`)) : null;
    let said = !claim;
    for (const x of p.all) {
      if (!said && x.at > t.claim!.at) { out.push(claim!); said = true; }
      // (one the person is changing stays as it is under their hands; any other is drawn again only when it changed)
      const key = JSON.stringify([x, nameHere(p), Math.floor(Date.now() / 60_000)]), was = cards.get(x.id);
      const c = was && (p.editing.has(x.id) || was.key === key || was.el.contains(document.activeElement)) ? was : { key, el: card(p, x) };
      next.set(x.id, c); out.push(c.el);
    }
    if (!said) out.push(claim!);
    if (t.done) out.push(el("div", "claim over", {}, el("span", "", {}, `${isPerson(t.done.by) ? "You" : nameOf(t.done.by)} marked this done, ${when(t.done.at)}`)));
    cards = next;
    // (only what changed is moved, so that a box being typed in keeps its place)
    out.forEach((e, i) => { if (p.posts.children[i] !== e) p.posts.insertBefore(e, p.posts.children[i] ?? null); });
    while (p.posts.children.length > out.length) p.posts.lastElementChild!.remove();
  }
  const quote = (text: string, cls = "q") => { const q = el("div", cls); o.markdown(q, text); return q; };
  const again = (p: Pane) => { cards.delete(""); changed(p.host, p.id); return drawThread(p.host, p.id, true); };
  function card(p: Pane, x: Post): HTMLElement {
    return isPerson(x.by) ? yours(p, x) : x.kind === "proposal" ? rule(p, x) : el("article", "post", { "data-post": x.id }, el("div", "by", {}, el("b", "", {}, nameOf(x.by)), el("span", "", {}, x.kind === "question" ? "a question from an agent" : "information from an agent"), time(x.at, when(x.at))), quote(x.text));
  }
  /** Run a call from a card: its buttons wait, what went wrong is said in it, and the thread is read again. */
  async function act(p: Pane, card: HTMLElement, method: string, params: unknown, done?: (r: any) => string | void) {
    const bs = [...card.querySelectorAll("button")];
    for (const b of bs) b.disabled = true;
    const r = await boards.call(p.host, method, params);
    for (const b of bs) b.disabled = false;
    if (!("ok" in r)) { let s = card.querySelector<HTMLElement>(".say"); if (!s) card.append((s = el("p", "say", { role: "alert" }))); s.textContent = why(r); s.hidden = false; return false; }
    const m = done?.(r.ok);
    if (m) o.toast(m, 5000);
    p.editing.delete(card.dataset.post!); cards.delete(card.dataset.post!);
    if (card.contains(document.activeElement)) p.posts.focus({ preventScroll: true });
    await again(p);
    return true;
  }

  /** A post of the person's: an instruction while it holds. */
  function yours(p: Pane, x: Post): HTMLElement {
    const host = nameHere(p), c = el("article", `instr${x.holds ? "" : " over"}${x.doubt ? " doubt" : ""}`, { "data-post": x.id });
    // (its words aren't on this computer: only that a thread says there was one)
    if (x.text === "" && x.doubt && !x.thread) { c.append(el("div", "by", {}, el("b", "", {}, "Marked as yours"), time(x.at, when(x.at))), el("p", "seen", {}, `${host} has no such post of yours, so no agent follows it.`)); return c; }
    const kind = x.doubt ? "is this yours?" : x.ended ? (x.ended.how === "done" ? "ended: you marked the thread done" : `withdrawn ${when(x.ended.at)}`) : !x.holds ? "ended: its date has passed" : "instruction";
    const by = el("div", "by", {}, el("span", "", {}, el("b", "", {}, "You"), ` · ${kind} · ${forWhom(host, x.scope!, x.to).replace(/^for /, "")}${x.until && x.holds ? ` · until ${day(x.until)}` : ""}`), el("span", "grow"));
    if (x.holds) by.append(button("Withdraw", () => act(p, c, "board.withdraw", { post: x.id }, () => "Withdrawn. Agents that had it are told.")), button("Edit", () => edit(p, x, c)));
    c.append(by, quote(x.text, "text"));
    if (x.doubt) {
      // (the host can't vouch for it: the person says whose it is, one at a time, never all at once)
      c.append(el("p", "ask", {}, `${host} can't be sure you wrote this as it stands, so no agent follows it.${x.ended ? ` It's marked as ${x.ended.how === "done" ? "ended with its thread" : "withdrawn"} on ${day(x.ended.at)}.` : ""}`),
        el("div", "acts", {}, button(x.ended ? "It's mine, and it stays ended" : "It's mine: keep it", () => act(p, c, "board.keep", { post: x.id }), "btn primary"), x.ended ? button("It's mine, and it holds again", () => act(p, c, "board.keep", { post: x.id, again: true })) : null, x.ended ? null : button("Withdraw it", () => act(p, c, "board.withdraw", { post: x.id }))));
      return c;
    }
    if (x.unpaired && x.holds) c.append(el("p", "ask", {}, "Posted from a device that's no longer paired with this computer. It still holds."), el("div", "acts", {}, button("It's still right: keep it", () => act(p, c, "board.keep", { post: x.id }), "btn")));
    const seen = x.seen && (x.seen.of === 0 ? "no agent there yet" : x.seen.n === 0 ? "no agent has had it yet: each gets it as its next turn starts" : x.seen.n === x.seen.of ? (x.seen.of === 1 ? "the agent it's for has it" : `all ${x.seen.of} agents have it`) : `${x.seen.n} of ${x.seen.of} agents have it; the others get it as their next turn starts`);
    const foot = el("div", "seen", {}, el("span", "", { title: exactly(x.at) }, `Posted ${when(x.at)}${x.changed && x.changed.at !== x.at ? `, changed ${when(x.changed.at)}` : ""}${seen ? ` · ${seen}` : ""}`));
    c.append(foot);
    if (x.holds && x.seen && x.seen.n < x.seen.of) foot.append(el("span", "grow"), button("Wake them now…", async (b) => {
      b.disabled = true;
      const r = await boards.call<{ wakes: number }>(p.host, "board.reach", { thread: p.id, to: x.to });
      b.disabled = false;
      if (!("ok" in r)) { o.toast(r.no, 4000); return; }
      if (!r.ok.wakes) { o.toast("None of them was active this week, so none would be woken: each gets it as its next turn starts.", 5000); return; }
      const ask = el("div", "acts", {}, el("span", "", {}, `${plural(r.ok.wakes, "agent starts", "agents start")} a turn with it now.`), button(`Wake ${plural(r.ok.wakes, "agent")}`, () => act(p, c, "board.wake", { post: x.id }, (k) => `${woke(k)}.`), "btn primary"), button("Not now", () => ask.remove()));
      c.querySelector(".acts")?.remove(); c.append(ask);
      ask.querySelector("button")!.focus();
    }, "link"));
    return c;
  }
  function edit(p: Pane, x: Post, c: HTMLElement) {
    p.editing.add(x.id);
    const text = el("textarea", "", { rows: 4, "aria-label": "The instruction", value: x.text }), until = el("input", "", { type: "date", "aria-label": "Holds until (optional)", value: dateOf(x.until) }), who = whom(p.host, () => x.scope!, x.to ?? [], () => {});
    text.oninput = () => grow(text);
    const stop = () => { p.editing.delete(x.id); cards.delete(x.id); drawPosts(p); };
    const save = () => {
      const to = who.to(), d = dateOf(x.until);
      const what = { ...(text.value !== x.text ? { text: text.value } : {}), ...(JSON.stringify(to) !== JSON.stringify(x.to ?? []) ? { to } : {}), ...(until.value !== d ? { until: until.value ? endOf(until.value) : null } : {}) };
      if (!Object.keys(what).length) { stop(); return; }
      void act(p, c, "board.edit", { post: x.id, ...what }, () => "Changed. Agents that had it get it again, marked as changed.");
    };
    text.onkeydown = (e) => { if (send(e)) { e.preventDefault(); save(); } else if (e.key === "Escape") { e.stopPropagation(); if (text.value === x.text) stop(); } };
    c.replaceChildren(el("div", "by", {}, el("b", "", {}, "Change your instruction")), text, el("div", "opts", {}, who.el, el("label", "", {}, "Until ", until)), el("div", "acts", {}, el("span", "grow"), button("Cancel", stop), button("Save", save, "btn primary")));
    grow(text); text.focus();
  }

  /** A rule an agent suggests: its whole text as it would be kept, what keeping it does, and what the person made of it. */
  function rule(p: Pane, x: Post): HTMLElement {
    const t = p.t!, host = nameHere(p), all = groupOf(t.scope) ? `every agent of group ${groupOf(t.scope)} on ${host}` : `every agent on ${host}`, d = x.decided, keeps = x.keeps ?? x.text;
    const c = el("article", `rule${d ? " settled" : ""}`, { "data-post": x.id }, el("div", "by", {}, el("b", "", {}, `Rule suggested by ${nameOf(x.by)}`), el("span", "", {}, !d ? "not in force" : d.how === "kept" && d.holds ? "in force" : "not in force"), time(x.at, when(x.at))), el("div", "text", {}, keeps));
    const keep = (text?: string) => act(p, c, "board.decide", { post: x.id, keep: true, ...(text === undefined ? {} : { text }) }, (r) => (r.warn ? `Kept. ${r.warn}` : `Kept: ${all} is given it.`));
    const drop = () => act(p, c, "board.decide", { post: x.id, keep: false }, () => (d?.how === "kept" ? "Dropped: agents no longer follow it." : "Dropped."));
    const acts = (...bs: (HTMLElement | string)[]) => el("div", "acts", {}, ...bs);
    function own() {
      p.editing.add(x.id);
      const a = el("textarea", "", { rows: 3, "aria-label": "The rule in your own words", value: keeps }), at = c.querySelector(".acts")!;
      a.oninput = () => grow(a);
      const stop = () => { p.editing.delete(x.id); cards.delete(x.id); drawPosts(p); };
      a.onkeydown = (e) => { if (e.key === "Escape" && a.value === keeps) { e.stopPropagation(); stop(); } };
      at.replaceWith(el("div", "own", {}, a, acts(el("span", "", {}, `These words are kept instead, for ${all}.`), el("span", "grow"), button("Cancel", stop), button("Keep these words", () => keep(a.value), "btn primary"))));
      grow(a); a.focus();
    }
    if (!d) c.append(
      ...(keeps !== x.text ? [el("p", "seen", {}, "Characters that don't show are written out here (such as <U+202E>), and long gaps are cut: this is the text that's kept.")] : []),
      ...(keeps.length > 600 ? [el("p", "seen", {}, `${keeps.length.toLocaleString("en-US")} characters: this is all of it.`)] : []),
      x.long ? acts(button("Keep in my own words…", own, "btn primary"), button("Drop", drop), el("span", "", {}, "It's too long to keep as it is: your decisions share the room there is in what every agent is given.")) : acts(button("Keep", () => keep(), "btn primary"), button("Drop", drop), button("Keep in my own words…", own, "link"), el("span", "", {}, `Keep saves it to memory as your decision, for ${all}.`)));
    else {
      const words = d.words && d.words !== keeps ? [el("p", "seen", {}, "Your words, as memory has them:"), el("div", "text words", {}, d.words)] : [];
      const s = d.how === "kept" ? (d.holds ? `You kept this ${when(d.at)}. It's in memory, for ${all}.` : `You kept this ${when(d.at)}, but its note in memory has been archived or replaced since, so no agent is given it.`) : d.holds ? `You dropped this ${when(d.at)}, but a note of yours that says something newer still holds: change it in memory if that's wrong.` : `You dropped this ${when(d.at)}: agents are told not to follow it.`;
      c.append(el("p", "seen", {}, s), ...(d.holds ? words : []), acts(d.how === "kept" && d.holds ? button("Drop it after all", drop) : d.how === "kept" ? button("Keep it again", () => keep()) : d.holds ? "" : button("Keep it after all", () => (x.long && !d.note ? own() : keep()))));
    }
    return c;
  }

  function replyBox(p: Pane): HTMLElement {
    const key = `${p.host}/${p.id}`, text = area(key, "Reply to this thread"), say = el("p", "say", { role: "alert", hidden: true }), scope = p.t!.scope;
    const who = whom(p.host, () => scope, [], () => void wake.draw()), wake = (p.wake = waker(p.host, () => ({ thread: p.id, ...(who.to().length ? { to: who.to() } : {}) })));
    const reply = button("Reply", async () => {
      say.hidden = true;
      if (!text.value.trim()) { text.focus(); return; }
      reply.disabled = true; text.readOnly = true;
      const sent = text.value, r = await boards.call<{ wakes?: number; had?: number }>(p.host, "board.post", { thread: p.id, text: sent, ...(who.to().length ? { to: who.to() } : {}), ...(wake.on() ? { wake: true } : {}) });
      reply.disabled = false; text.readOnly = false;
      if (!("ok" in r)) { say.textContent = why(r); say.hidden = false; return; }
      text.value = ""; draft(key, ""); grow(text); wake.off(); who.again(); void wake.draw();
      if (r.ok.wakes !== undefined) o.toast(`${woke(r.ok)}.`, 3000);
      if (pane !== p) return;
      await again(p);
      p.posts.scrollTop = p.posts.scrollHeight;
    }, "btn primary");
    text.onkeydown = (e) => { if (send(e)) { e.preventDefault(); reply.click(); } };
    if (p.t!.untrusted) return el("div", "reply", { hidden: true });
    return el("div", "reply", {}, el("div", "box", {}, text, say, el("div", "acts", {}, el("span", "", {}, "Agents take your reply as an instruction."), who.el, el("span", "b-end", {}, wake.el, reply))), el("p", "limit", {}, boards.get(p.host)?.limit ?? ""));
  }

  function changed(host: string | null, thread?: string) {
    if (thread !== undefined && host && old?.size && show === "Done") void more("done");
    drawList();
    if (host === null || shown?.kind !== "thread" || shown.host !== host) { if (shown?.kind === "thread" && !boards.get(shown.host) && boards.all().length) go(null); return; }
    const p = pane;
    if (thread === undefined || thread === shown.id || (thread === "memory" && p?.all.some((x) => x.kind === "proposal"))) { if (thread !== undefined || !p?.all.length || boards.get(host)?.on) void drawThread(host, shown.id, true); }
  }
  return {
    open(key) {
      const m = /^([^/]+)\/(t[0-9a-f]{10})$/.exec(key);
      if (m) { if (!(shown?.kind === "thread" && shown.host === m[1] && shown.id === m[2])) go({ kind: "thread", host: m[1], id: m[2] }, false); else drawList(); }
      else go(null, false);
    },
    changed,
    gone() { shown = null; pane = null; cards = new Map(); old = null; found = null; query = ""; search.value = ""; asking++; drawing++; drafts = {}; agents.clear(); root.classList.remove("open"); main.replaceChildren(); drawList(); },
  };
}
