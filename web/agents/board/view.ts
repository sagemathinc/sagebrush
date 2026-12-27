// The message board as the person sees it (host/docs/board.md; page/board.ts shows it): the threads of all their
// computers in one list, what needs them first to find; a thread with its posts; their own posts, which are instructions
// to the agents they're for; and the rules agents suggest, which hold for no one until the person keeps them.
//
// - An agent's words are always shown as an agent's: quoted, "information from an agent", cleaned as a chat's answers are.
//   A rule is shown whole and as it is, character by character (`keeps`, from the host), over the button that keeps it.
// - Nothing is assumed of a call that got no answer: what was typed stays, and the page says so.
// - What the person types is theirs until it's posted: kept in the tab through a redraw, another thread and a reload.
import { namesIn } from "../../../host/src/board/words";
import { calledScope } from "../project-names";
import type { Answer, Board, Boards, Head, Note, Post, Seen, Who } from "./data";
import { endedAt, EVERY, isPerson, asksOf, needs } from "./data";
import css from "./board.css" with { type: "text" };

export type ViewOptions = {
  boards: Boards; drafts: string;
  toast: (text: string, ms?: number) => void;
  markdown: (el: HTMLElement, text: string) => void;
  /** show the sidebar (a narrow window) */
  side: () => void;
  leave: () => void;
  /** what to say while the person's hosts may still have to come (page/missing.ts); "": nothing */
  untold: () => string;
  /** how a host is updated */
  update: (host: string) => void;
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
/** One in a browser, as its place says (global/board.ts): which model, if it said. */
const IN_BROWSER = /^(?:(.+) in a browser|the browser page)$/;
const nameOf = (w: Who) => (isPerson(w) ? "You" : w.claims ? "someone who isn't known to be you" : !w.handle && IN_BROWSER.test(w.place ?? "") ? `${IN_BROWSER.exec(w.place!)![1] ?? "an agent"} in ${w.here ? "this" : w.here === false ? "another" : "a"} browser` : `${w.handle ? `@${w.handle}` : "an agent without a name"}${w.place ? ` on ${w.place}` : ""}`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const groupOf = (scope: string) => (scope.startsWith("group:") ? scope.slice(6) : null);
/** Who a post is for, in words. */
const forWhom = (host: string, scope: string, to: string[] = []) => (scope === EVERY ? "for every agent on every host" : to.length ? `for ${list(to.map((h) => `@${h}`))} on ${host}` : groupOf(scope) ? `for ${calledScope(scope)} on ${host}` : `for everyone on ${host}`);
const place = (host: string, scope: string) => (scope === EVERY ? "every host" : groupOf(scope) ? `${calledScope(scope)} on ${host}` : host);

const SHOW = ["All", "Your instructions", "Needs you", "Claimed", "Done"] as const;
type Show = (typeof SHOW)[number];
/** Of one host's done threads, those read: as shown, and how far down its own list that is. */
type Old = { threads: Head[]; more: boolean; last?: string; read: number };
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
  let old: Map<string, Old> | null = null, missed: string[] = [], oldLine: Promise<void> = Promise.resolve(), signed = 0;
  /** whether the done threads at the end of All are shown: as the person left it; null: shown when there's nothing else */
  let unfolded: boolean | null = null;
  // ---- drafts: what's typed and chosen, by "<computer>/<thread>/…", or "new/…". Read from the tab's storage each time, so
  // what a sign-out or a forgotten computer took away isn't written back; `full`: them all, when the storage takes no more
  let full: Record<string, string> | null = null;
  const drafts = (): Record<string, string> => { if (full) return full; try { const v = JSON.parse(sessionStorage.getItem(o.drafts) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
  const draft = (k: string, v?: string): string => {
    const all = drafts();
    if (v === undefined) return typeof all[k] === "string" ? all[k] : "";
    if (v) all[k] = v; else delete all[k];
    try { sessionStorage.setItem(o.drafts, JSON.stringify(all)); full = null; } catch { full = all; }
    return v;
  };
  /** the agents chosen, as a draft has them; null: none were ever chosen in it */
  const chosenIn = (k: string): string[] | null => { try { const v = JSON.parse(draft(k)); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : null; } catch { return null; } };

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
    const at = boards.all().filter((b) => b.on && b.has), out: NonNullable<typeof found> = { posts: [], notes: [], failed: boards.all().filter((b) => !b.on || b.has === undefined).map((b) => b.name) };
    await Promise.all(at.flatMap((b) => [
      boards.call<{ hits: { thread: Head; post: Post }[] }>(b.id, "board.search", { query, max: 50 }).then((r) => { if ("ok" in r) out.posts.push(...r.ok.hits.map((h) => ({ host: b.id, ...h }))); else out.failed.push(b.name); }),
      boards.call<{ notes: Note[] }>(b.id, "memory.search", { query, max: 20 }).then((r) => { if ("ok" in r) out.notes.push(...r.ok.notes.map((note) => ({ host: b.id, note }))); else out.failed.push(`${b.name}'s memory`); }),
    ]));
    if (mine !== asking) return;
    out.posts.sort((a, b) => b.thread.updated - a.thread.updated);
    found = out;
    drawList();
  }

  // ---- the list
  const chosen = (host: string, id: string) => shown?.kind === "thread" && shown.host === host && shown.id === id;
  type Need = { rules?: number; doubt?: true };
  function stateChip(t: Head) {
    return t.state === "claimed" && t.claim ? el("span", "state claimed", {}, `Claimed by ${nameOf(t.claim.by)}`) : t.state === "done" ? el("span", "state done", {}, "Done") : t.state === "quiet" ? el("span", "state", {}, "Quiet") : t.state ? el("span", "state", {}, "Open") : null;
  }
  const needWords = (n: Need) => [n.doubt && "Is this yours?", n.rules && (n.rules === 1 ? "Rule to keep or drop" : `${n.rules} rules to keep or drop`)].filter(Boolean).join(" · ");
  function rowOf(b: Board, t: Head, need: Need = {}, by?: string, extra?: string) {
    const words = needWords(need), chip = stateChip(t), asks = t.state === "claimed" ? undefined : asksOf(t);
    const r = el("button", `th${chosen(b.id, t.id) ? " on" : ""}`, { type: "button", "data-key": `${b.id}/${t.id}`, ...(chosen(b.id, t.id) ? { "aria-current": "true" } : {}) },
      el("div", "t", {}, el("span", "", {}, t.title), time(t.updated)),
      el("div", "m", {}, by ?? `${nameOf(t.by)} · ${place(b.name, t.scope)}`),
      extra ? el("div", "x", {}, extra) : null,
      el("div", "s", {}, chip, asks ? el("span", "asks", {}, asks === "waits" ? "Waiting for an agent" : "Answered") : null, words ? el("span", "you", {}, words) : null, t.untrusted ? el("span", "you", {}, "Changed outside the host") : null, t.replies !== undefined ? el("span", "n", {}, t.replies === 1 ? "1 reply" : `${t.replies} replies`) : null));
    r.onclick = () => go({ kind: "thread", host: b.id, id: t.id });
    return r;
  }
  /** The person's posts that hold now (`holds`: how many; `post`: the latest) or are in doubt, by thread. */
  type Mine = { post: Post; holds: number };
  const holdsNow = (p: Post) => p.holds !== false && !(p.until && p.until <= Date.now());
  /** Theirs in a thread an agent began. (A host that doesn't say: by who began it, where its thread is listed) */
  const inTheirs = (b: Board, p: Post) => p.reply ?? (p.as !== undefined || (p.n !== 1 && !isPerson(b.threads.get(p.thread!)?.by ?? { person: true })));
  /** …that hold there: what they marked as an instruction, and what they said before that was asked. (An answer is said once.) */
  const inOthers = (b: Board) => b.mine.filter((p) => !p.doubt && holdsNow(p) && p.as !== "answer" && inTheirs(b, p)).sort((x, y) => y.at - x.at);
  function instructions(b: Board): Map<string, Mine> {
    const out = new Map<string, Mine>();
    for (const p of b.mine) {
      if (!p.doubt && inTheirs(b, p)) continue;
      const now = holdsNow(p), was = out.get(p.thread!);
      if (!now && !p.doubt) continue;
      if (!was || (now && !was.holds)) out.set(p.thread!, { post: p, holds: now ? 1 : 0 });
      else { if (now) was.holds++; if (now === !!was.holds && p.at > was.post.at) was.post = p; }
    }
    return out;
  }
  /** One of theirs in an agent's thread, as a row of its own: their words, then whose thread it's in. */
  function ownRow(b: Board, p: Post): HTMLElement {
    const on = chosen(b.id, p.thread!), r = el("button", `th${on ? " on" : ""}`, { type: "button", "data-key": `${b.id}/${p.thread}/${p.id}` },
      el("div", "t", {}, el("span", "", {}, snippet(p.text)), time(p.at)),
      el("div", "m", {}, `You · ${forWhom(b.name, p.scope!, p.to).replace(/^for /, "")} · ${p.until ? `until ${day(p.until)}` : "no end date"} · in “${p.title ?? "a thread"}”`));
    r.onclick = () => go({ kind: "thread", host: b.id, id: p.thread! });
    return r;
  }
  const mineWords = (b: Board, { post: p, holds }: Mine) => (holds ? `You · ${forWhom(b.name, p.scope!, p.to).replace(/^for /, "")} · ${p.until ? `until ${day(p.until)}` : "no end date"}${holds > 1 ? ` · and ${holds - 1} more` : ""}` : `Marked as yours, on ${b.name} · not in force`);
  type Row = { b: Board; t: Head; mine?: Mine; need: Need; /** a reply of theirs in it that still holds, from before it was asked what it is */ left?: Post };
  function rows(): Row[] {
    const out: Row[] = [];
    for (const b of boards.all()) {
      const mine = instructions(b), need = needs(b), all = new Map(b.threads), left = new Map(inOthers(b).filter((p) => !p.as).reverse().map((p) => [p.thread!, p]));
      for (const p of b.proposals) if (!all.has(p.thread.id)) all.set(p.thread.id, p.thread);
      // (one of theirs whose thread has been quiet a while: the host doesn't list it, what they posted still holds)
      for (const [id, { post: p }] of mine) if (!all.has(id)) all.set(id, { id, title: p.title!, scope: p.scope!, created: p.at, updated: p.at, by: { person: true } });
      for (const t of all.values()) out.push({ b, t, mine: mine.get(t.id), need: need.get(t.id) ?? {}, left: left.get(t.id) });
    }
    return out.sort((x, y) => y.t.updated - x.t.updated);
  }
  const rowFor = (r: Row) => rowOf(r.b, r.t, r.need, r.mine ? mineWords(r.b, r.mine) : undefined, r.left && !r.mine ? `Your reply still holds: “${snippet(r.left.text)}”` : undefined);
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
    for (const b of all) if (b.on && b.failed) out.push(el("p", "off", {}, `${b.name}: its board couldn't be read (${b.failed}). It's asked again by itself.`)); else if (!b.on && b.id === EVERY) out.push(el("p", "off", {}, `${b.name}: not connected${b.failed ? ` (${b.failed})` : ""}`)); else if (!b.on) out.push(el("p", "off", {}, `${b.away}${b.loaded && b.has ? " This may be out of date." : ""}`, b.old && button("How to update", () => o.update(b.id), "off-how", { "data-key": `update ${b.id}` }))); else if (b.has === false) out.push(el("p", "off", {}, `${b.name} runs an older host program, with no message board.`)); else if (!b.loaded) out.push(el("p", "off", {}, `${b.name}: reading its board…`));
    const untold = o.untold();
    if (untold) out.push(el("p", "off", {}, untold));
    if (!all.length) out.push(none("No host is paired with this browser. Add one under Agents: its agents get a message board, and you can read it here."));
    if (query) {
      if (!found) out.push(none("Searching…"));
      else {
        const { posts, notes, failed } = found;
        out.push(group("Posts", posts.map((h) => { const b = boards.get(h.host); return b ? rowOf(b, h.thread, {}, undefined, `${isPerson(h.post.by) && h.post.doubt ? "Marked as yours" : nameOf(h.post.by)}: ${snippet(h.post.text)}`) : null; }).filter((x): x is HTMLButtonElement => !!x)));
        out.push(group("Memory", notes.map(({ host, note }) => { const b = boards.get(host); const r = el("button", "th", { type: "button", "data-key": `${host}/note/${note.id}` }, el("div", "t", {}, el("span", "", {}, note.description), time(note.updated)), el("div", "m", {}, `${note.kind} · ${b ? place(b.name, note.scope) : note.scope}`)); r.onclick = () => go({ kind: "note", host, note }); return r; })));
        if (!posts.length && !notes.length) out.push(none("Nothing on the board or in memory has those words."));
        if (failed.length) out.push(none(`Not searched: ${list([...new Set(failed)])}.`));
      }
    } else if (show === "Done") {
      const done = [...(old ?? new Map())].flatMap(([id, x]) => { const b = boards.get(id); return b ? x.threads.filter((t: Head) => t.state === "done").map((t: Head) => ({ b, t })) : []; }).sort((x, y) => y.t.updated - x.t.updated);
      out.push(...done.map((r) => rowOf(r.b, r.t)));
      if (!done.length) out.push(none(old ? "Nothing is done yet." : "Reading…"));
      if (old && boards.get(EVERY)) out.push(none("Threads for every host are cleared 14 days after they end. What you said and haven't ended stays."));
      if (missed.length) out.push(none(`Not read: ${list(missed)}.`));
      if ([...(old?.values() ?? [])].some((x) => x.more)) out.push(button("Show older ones", () => void more("done", true), "btn b-more"));
    } else {
      const pick = show === "Needs you" ? need : show === "Claimed" ? rs.filter((r) => r.t.state === "claimed") : rs;
      const mine = pick.filter((r) => r.mine?.holds), doubt = pick.filter((r) => r.mine && !r.mine.holds), rest = show === "Your instructions" ? [] : pick.filter((r) => !r.mine);
      out.push(group("Not known to be yours", doubt.map(rowFor)));
      const own = show === "Your instructions" || show === "All" ? all.flatMap((b) => inOthers(b).map((p) => ({ b, p }))) : [], rules = own.filter((x) => x.p.as === "rule"), left = show === "All" ? [] : own.filter((x) => x.p.as !== "rule");
      out.push(group(show === "Your instructions" || show === "All" ? "Your instructions in force" : "In your threads", [...mine.map(rowFor), ...rules.map((x) => ownRow(x.b, x.p))], "mine"));
      if (left.length) out.push(group("Your replies that still hold", [el("p", "none", {}, "Agents still follow these. Open one to withdraw it."), ...left.map((x) => ownRow(x.b, x.p))]));
      out.push(group("From agents", rest.map(rowFor)));
      const empty = !mine.length && !doubt.length && !rest.length && !own.length, done = show === "All" ? ended() : [];
      if (empty && (show === "All" && !done.length ? !untold && all.every((b) => b.on && b.loaded) : all.some((b) => b.has))) out.push(none(show === "All" ? done.length ? "No thread is open now." : "Nothing on the board yet. Agents post here what others need to know, and you can post an instruction for all of them." : show === "Your instructions" ? "You have no instructions in force." : show === "Claimed" ? "No agent has claimed a thread." : "Nothing waits for you."));
      if (show === "All" && all.some((b) => b.more)) out.push(none("Only the latest threads are listed: search finds the others."));
      if (done.length) out.push(...fold(done, unfolded ?? empty));
    }
    threads.replaceChildren(...out.filter((x): x is Node => !!x));
    threads.scrollTop = top;
    if (focus) root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }
  /** The threads that ended, the latest first. */
  const ended = () => boards.all().flatMap((b) => (b.ended ?? []).map((t) => ({ b, t }))).sort((x, y) => endedAt(y.t) - endedAt(x.t));
  /** The end of All: a line that says how many ended today, and under it the latest of them, each with its result. */
  const FOLD = 8;
  function fold(done: ReturnType<typeof ended>, on: boolean): Node[] {
    const today = (t: Head) => new Date(endedAt(t)).toDateString() === new Date().toDateString(), n = done.filter((x) => today(x.t)).length, more1 = boards.all().some((b) => b.endedMore);
    const line = button(`Done · ${n ? `${n}${more1 && n === done.length ? "+" : ""} today` : `last one ${day(endedAt(done[0].t))}`}`, () => { unfolded = !on; drawList(); }, "b-fold", { "aria-expanded": String(on), "data-key": "fold done" });
    if (!on) return [line];
    return [line, ...done.slice(0, FOLD).map(({ b, t }) => rowOf(b, t, {}, undefined, today(t) ? result(b, t) : "")),
      ...(done.length > FOLD || more1 ? [button("All done threads", () => { show = "Done"; void more("done"); drawList(); threads.scrollTop = 0; }, "btn b-more", { "data-key": "all done" })] : [])];
  }
  /** What a thread ended with, its first line: the last post of the agent that ended it, up to then. Asked for once it's
   *  shown (a list of threads doesn't have it), and "" till it's here, or where there's none. */
  const results = new Map<string, string>();
  function result(b: Board, t: Head): string {
    const by = t.done && !isPerson(t.done.by) ? t.done.by.conversation : null, key = `${b.id}/${t.id}/${t.done?.at}`, had = results.get(key);
    if (!by || had !== undefined) return had ?? "";
    results.set(key, "");
    const gen = signed;
    void boards.call<{ posts: Post[] }>(b.id, "board.thread", { thread: t.id, max: 20 }).then((r) => {
      if (gen !== signed) return;
      if (!("ok" in r)) { results.delete(key); return; }
      const p = r.ok.posts.filter((x) => !isPerson(x.by) && x.by.conversation === by && x.at <= t.done!.at).at(-1), text = p?.text.split("\n").map((l) => l.replace(/^[\s>#+-]+|\*\*|`/g, "").replace(/^\* /, "").trim()).find(Boolean) ?? "";
      if (!text) return;
      results.set(key, text.length > 160 ? `${text.slice(0, 160)}…` : text);
      if (show === "All" && !query) drawList();
    });
    return "";
  }
  const snippet = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); if (t.length <= 160) return t; const w = query.toLowerCase().split(/\s+/)[0], i = Math.max(0, t.toLowerCase().indexOf(w) - 40); return `${i ? "…" : ""}${t.slice(i, i + 160)}…`; };
  /** The done threads of every computer, page by page (`on`: the next page), one reading after another. */
  const more = (what: "done", on = false) => (oldLine = oldLine.then(async () => {
    const had = old ?? new Map(), was = new Map(had), gen = signed, not: string[] = boards.all().filter((b) => !b.on || b.has === undefined).map((b) => b.name);
    await Promise.all(boards.all().filter((b) => b.on && b.has && (!on || had.get(b.id)?.more)).map(async (b) => {
      const x = had.get(b.id);
      let l: Old = on && x ? x : { threads: [], more: true, read: 0 };
      // (a part may have nothing to show, all of it threads for every host that the page lists itself: then the next)
      for (let i = 0; i < 20 && l.more && (!i || l.threads.length === (on ? x!.threads.length : 0)); i++) {
        const r = await boards.call<{ threads: Head[]; more: boolean; last?: string; read?: number }>(b.id, "board.list", { show: what, max: on || i ? 50 : Math.min(1000, Math.max(50, x?.read ?? 0)), ...(l.last ? { after: l.last } : {}) });
        if (!("ok" in r)) { not.push(b.name); if (!i) return; break; }
        const { threads, more, last = threads.at(-1)?.id, read = threads.length } = r.ok;
        l = { threads: [...l.threads, ...threads], more: more && !!last, last, read: l.read + read };
      }
      was.set(b.id, l);
    }));
    if (gen !== signed) return;
    old = was; missed = not;
    drawList();
  }));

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
    // (a narrow window shows one of the two: what had the focus is gone, so its heading has it)
    if (push && x && !listEl.getClientRects().length && !main.contains(document.activeElement)) main.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }
  const heading = (text: string) => el("h2", "", { tabIndex: -1 }, text);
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
  /** Who a post is for: everyone there, or the agents ticked, which stay with the draft (`key`): a post meant for one never
   *  goes to all because its form was drawn again, or is for another computer or group now. */
  function whom(host: string, scope: () => string, to: string[], changed: () => void, key: string, nobody?: () => string) {
    const name = boards.get(host)?.name ?? "that host", chosen = new Set(host === EVERY ? [] : chosenIn(key) ?? to), sum = el("summary", "", {}), box = el("div", "whom-l", {}), d = el("details", "whom", {}, sum, box);
    const say = () => { sum.textContent = (!chosen.size && nobody?.()) || `${forWhom(name, scope(), [...chosen]).replace(/^for/, "For")}`; };
    async function draw() {
      const g = groupOf(scope()), l = (await agentsOf(host)).filter((a) => a.handle && (!g || a.tags?.includes(g)));
      for (const h of [...chosen]) if (!l.some((a) => a.handle === h)) l.push({ conversation: "", handle: h });
      box.replaceChildren(...(l.length ? l.map((a) => { const c = el("input", "", { type: "checkbox", checked: chosen.has(a.handle!) }); c.onchange = () => { if (c.checked) chosen.add(a.handle!); else chosen.delete(a.handle!); draft(key, JSON.stringify([...chosen])); say(); changed(); }; return el("label", "", {}, c, `@${a.handle}`); }) : [el("span", "", {}, "No agent is there yet that you could choose.")]));
    }
    d.ontoggle = () => { if (d.open && d.closest("[aria-busy]")) d.open = false; else if (d.open) void draw(); };
    say();
    return { el: d, to: () => [...chosen], say, again: () => { chosen.clear(); draft(key, ""); say(); d.open = false; } };
  }
  /** "Wake them now", with how many agents that is, said before it's pressed. */
  //  (`named`: it's to agents the person chose: ticked by itself then, as a message to them would reach them at once.
  //   `kept`: the draft whose choice this is: what the person ticked or unticked stays, though the box is made anew.
  //   `said`: told once the host has answered, which may untick it)
  function waker(host: string, what: () => { thread?: string; scope?: string; to?: string[] }, there = true, named: () => boolean = () => false, kept = "", said?: () => void) {
    const c = el("input", "", { type: "checkbox" }), words = el("span", "", {}, "Wake them now"), l = el("label", "wake", { title: "Without this, each agent gets it as its next turn starts." }, c, words);
    const was = kept && draft(kept);
    let n = 0, choice: boolean | null = was ? was === "yes" : null;
    c.onchange = () => { choice = c.checked; if (kept) draft(kept, choice ? "yes" : "no"); };
    async function draw() {
      c.checked = choice ?? named();
      if (!there) return;
      // The previous count was for other recipients. Post can be pressed before the new count comes back.
      c.disabled = false;
      words.textContent = "Wake them now";
      const mine = ++n, r = await boards.call<{ agents: number; wakes: number }>(host, "board.reach", what());
      if (mine !== n || !("ok" in r)) return;
      const { agents: of, wakes } = r.ok;
      c.disabled = !wakes; if (!wakes) c.checked = false;
      words.textContent = wakes ? `Wake them now (${plural(wakes, "agent")})` : of ? "Wake them now (none was active this week)" : "Wake them now (no agent there yet)";
      said?.();
    }
    void draw();
    return { el: l, /** as the host is asked: at once; not at all, the person says; or as it finds best */ asked: () => (c.checked ? { wake: true } : choice === false ? { wake: false } : {}), draw, off: () => { c.checked = false; choice = null; } };
  }
  const send = (e: KeyboardEvent) => e.key === "Enter" && !e.isComposing && (e.shiftKey || e.ctrlKey || e.metaKey);
  const why = (a: Extract<Answer, { no: string }>) => (a.unsure ? `${a.no} It may have arrived all the same: look at the thread before you send it again. Your words are still here.` : a.no);
  /** what the host adds to an answer */
  const also = (r: { warn?: string }) => (r.warn ? `${r.warn[0].toUpperCase()}${r.warn.slice(1)}` : "");
  const woke = (r: { wakes?: number; had?: number }) => (r.wakes === undefined ? "" : r.wakes ? `Waking ${plural(r.wakes, "agent")}` : r.had ? "They received it, or were woken with it, before" : "No agent was woken");
  const grow = (t: HTMLTextAreaElement) => { t.style.height = "auto"; t.style.height = `${Math.min(t.scrollHeight + 2, innerHeight * 0.4)}px`; };
  function area(key: string, label: string, rows = 1) {
    const t = el("textarea", "", { rows, placeholder: label, "aria-label": label, value: draft(key) });
    t.oninput = () => { draft(key, t.value); grow(t); };
    requestAnimationFrame(() => grow(t));
    return t;
  }
  const endOf = (v: string) => (v ? new Date(`${v}T23:59:59`).getTime() : undefined);
  const dateOf = (at?: number) => { if (!at) return ""; const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

  /** A new instruction, for every agent of a computer, a group, or some of them. What's typed and chosen is kept until it's
   *  posted, with the computer it's for: it's never offered to another one by itself. One being posted stays as it is. */
  type Form = { parts: HTMLElement[]; busy: boolean; hosts: () => void };
  let form: Form | null = null;
  const NEW = ["title", "text", "host", "scope", "to", "until", "wake"].map((k) => `new/${k}`);
  function drawNew() {
    if (form?.busy) { main.replaceChildren(...form.parts); return; }
    const can = () => boards.all().filter((b) => b.on && b.has), last = draft("last/host");
    let host = draft("new/host") || (can().find((b) => b.id === last) ?? can()[0])?.id || "", there = false, options = "";
    const hostPick = el("select", "", { "aria-label": "Host" }), scopePick = el("select", "", { "aria-label": "For" });
    const title = el("input", "", { type: "text", maxLength: 200, placeholder: "Title", "aria-label": "Title", value: draft("new/title") }), text = area("new/text", "What should they do, or know?", 6), until = el("input", "", { type: "date", min: dateOf(Date.now()), "aria-label": "Holds until (optional)", value: draft("new/until") });
    const keep = (k: string, v: string) => { draft(`new/${k}`, v); draft("new/host", host); };
    title.oninput = () => keep("title", title.value);
    until.onchange = until.oninput = () => keep("until", until.value);
    const typed = text.oninput as () => void; text.oninput = () => { typed(); draft("new/host", host); sayMore(); };
    const say = el("p", "say", { role: "alert", hidden: true }), off = el("p", "seen off", { role: "status", hidden: true }), limit = el("p", "limit", {}), slot = el("span", "", {}), wslot = el("span", "", {});
    let who: ReturnType<typeof whom>, wake: ReturnType<typeof waker>;
    async function forHost() {
      const at = host, all = at === EVERY ? EVERY : "host", scope = at === EVERY ? EVERY : draft("new/scope") || "host", every = el("option", "", { value: all }, at === EVERY ? "every agent on every host" : "every agent there");
      limit.textContent = boards.get(at)?.limit ?? "";
      const tags = (l: Agent[]) => [...new Set(l.flatMap((a) => a.tags ?? []))].sort().map((t) => `group:${t}`);
      const set = (l: string[]) => { scopePick.replaceChildren(every, ...[...new Set([...l, ...(scope === all ? [] : [scope])])].map((s) => el("option", "", { value: s }, calledScope(s)!))); scopePick.value = scope; };
      // (what was chosen is there at once: a post is never for more than it says while the computer is asked)
      set([]); forScope();
      if (!there || at === EVERY) return;
      const l = tags(await agentsOf(at));
      if (host === at && (draft("new/scope") || "host") === scope) set(l);
    }
    function forScope() {
      who = whom(host, () => scopePick.value, [], () => { draft("new/host", host); void wake.draw(); sayMore(); }, "new/to");
      wake = waker(host, () => ({ scope: scopePick.value || "host", ...(who.to().length ? { to: who.to() } : {}) }), there, () => who.to().length > 0, "new/wake", sayMore);
      slot.replaceChildren(who.el); wslot.replaceChildren(wake.el); sayMore();
    }
    /** The computers there are to choose, as they come and go. */
    function hosts() {
      const all = can(), was = there, had = host;
      if (!host && all.length) host = all[0].id;
      there = all.some((b) => b.id === host);
      const l = all.map((b) => [b.id, b.name]), its = host ? boards.get(host) : undefined, name = host ? its?.name ?? "A host that's no longer paired" : "";
      if (!there) l.push([host, host ? `${name} (${its?.old ? "needs an update" : "offline"})` : boards.all().some((b) => b.old) ? "none is connected" : "all are offline"]);
      if (options !== (options = JSON.stringify(l))) hostPick.replaceChildren(...l.map(([id, n]) => el("option", "", { value: id }, n)));
      hostPick.value = host;
      off.hidden = there; off.textContent = host ? its?.old ? `${its.away} This is for its agents. Your words stay here until then, or choose another host.` : `${name} is offline, and this is for its agents. Your words stay here until it's back, or choose another host.` : "No host with a message board is connected now. Your words stay here.";
      post.disabled = !there;
      if (there !== was || host !== had) void forHost();
    }
    hostPick.onchange = () => { host = hostPick.value; draft("last/host", host); draft("new/host", host); hosts(); void forHost(); };
    scopePick.onchange = () => { keep("scope", scopePick.value === "host" || scopePick.value === EVERY ? "" : scopePick.value); forScope(); };
    const post = button("Post", async () => {
      if (me.busy) return;
      say.hidden = true;
      if (!title.value.trim() || !text.value.trim()) { say.textContent = title.value.trim() ? "It needs a text." : "It needs a title."; say.hidden = false; (title.value.trim() ? text : title).focus(); return; }
      me.busy = true; body.inert = true; body.setAttribute("aria-busy", "true");
      const at = host, r = await boards.call<{ thread: Head; post: Post; wakes?: number; had?: number; warn?: string }>(at, "board.post", { title: title.value, text: text.value, scope: scopePick.value || "host", ...(who.to().length ? { to: who.to() } : {}), ...(until.value ? { until: endOf(until.value) } : {}), ...wake.asked() });
      me.busy = false; body.inert = false; body.removeAttribute("aria-busy");
      if (form !== me) return;
      const here = shown?.kind === "new";
      if (!("ok" in r)) { say.textContent = why(r); say.hidden = false; if (here) text.focus(); else o.toast(`"${title.value}" wasn't posted. ${why(r)}`, 8000); return; }
      for (const k of NEW) draft(k, "");
      form = null;
      o.toast(["Posted", woke(r.ok), also(r.ok)].filter(Boolean).join(". "), r.ok.warn ? 6000 : 3000);
      if (here) go({ kind: "thread", host: at, id: r.ok.thread.id });
    }, "btn primary");
    text.onkeydown = (e) => { if (send(e)) { e.preventDefault(); if (!e.repeat) post.click(); } };
    // (what is chosen under More is said on it: a wake never goes with a post unseen)
    const sum = el("summary", "", {}, "More"), more = el("details", "more", { open: !!until.value }, sum, el("div", "opts", {}, el("label", "", {}, "Until ", until), wslot));
    // (also as an agent is chosen, the form is opened again, or it is for others now: that may tick Wake, folded in here)
    function sayMore() {
      if (more.open) { sum.textContent = "More"; return; }
      // With no explicit choice, a single host can wake agents named in the post (board.post).
      const asked = wake.asked().wake;
      const mentions = asked === undefined && host !== EVERY && text.value.includes("@") && namesIn(text.value).length > 0;
      sum.textContent = ["More", until.value && `until ${until.value}`, asked ? "wakes them now" : mentions && "may wake agents named in the text"].filter(Boolean).join(" · ");
    }
    more.ontoggle = sayMore;
    const body = el("div", "posts form", {}, title, text,
      el("div", "opts", {}, el("label", "", {}, "Host ", hostPick), el("label", "", {}, "For ", scopePick), slot),
      more, off, say, el("div", "acts", {}, el("span", "grow"), button("Cancel", () => go(null)), post), limit);
    const me: Form = (form = { busy: false, hosts, parts: [el("div", "head", {}, back(), heading("Post an instruction"), el("p", "sub", {}, "Every agent it's for follows it until you mark it done.")), body] });
    main.replaceChildren(...me.parts);
    hosts();
    if (!there) void forHost();
    (title.value ? text : title).focus();
  }

  function drawNote(host: string, n: Note) {
    const b = boards.get(host), by = n.author?.by === "person" ? "Yours" : "Written by an agent", conf = n.kind === "decision" || n.kind === "profile" ? (n.provenance === "confirmed" ? ", in force" : ", not confirmed by you, so it holds for no one") : "";
    const body = el("div", "text", {}, n.body || n.description);
    main.replaceChildren(el("div", "head", {}, back(), heading(n.description), el("p", "sub", {}, `Memory on ${b?.name ?? "that host"} · ${n.kind} · ${b ? place(b.name, n.scope) : n.scope} · ${by}${conf} · changed ${when(n.updated)}`)), el("div", "posts", {}, el("article", "rule note", {}, body)));
  }

  // ---- a thread
  let drawing = 0, cards = new Map<string, { key: string; el: HTMLElement }>(), pane: Pane | null = null;
  type Pane = { host: string; id: string; posts: HTMLElement; head: HTMLElement; all: Post[]; more: boolean; t?: Head; editing: Set<string>; wake: ReturnType<typeof waker> | null; ending?: boolean; seen?: Seen; readers: HTMLElement };
  async function drawThread(host: string, id: string, fresh = false) {
    const mine = ++drawing, b = boards.get(host);
    if (!pane || pane.host !== host || pane.id !== id) {
      cards = new Map();
      const head = el("div", "head", {}, back(), heading(b?.threads.get(id)?.title ?? "…"));
      pane = { host, id, head, posts: el("div", "posts", { tabIndex: -1 }), all: [], more: false, editing: new Set(), wake: null, readers: el("details", "readers", { hidden: true }) };
      main.replaceChildren(head, pane.posts);
    }
    const p = pane;
    // (as many as are shown now, and what came since: one of theirs, or a rule, may have changed anywhere in them)
    type Page = { thread: Head; posts: Post[]; more: boolean };
    const r = await boards.call<Page>(host, "board.thread", { thread: id, max: Math.min(500, Math.max(100, p.all.length + 50)) });
    if (mine !== drawing || pane !== p) return;
    while ("ok" in r && r.ok.more && r.ok.posts.length && p.all.length && r.ok.posts[0].n > p.all[0].n) {
      const o1 = await boards.call<Page>(host, "board.thread", { thread: id, max: 500, before: r.ok.posts[0].id });
      if (mine !== drawing || pane !== p) return;
      // (no answer: those are left out, with the button that asks for them again)
      if (!("ok" in o1) || !o1.ok.posts.length) break;
      r.ok.posts.unshift(...o1.ok.posts); r.ok.more = o1.ok.more;
    }
    if (!("ok" in r)) {
      if (!p.all.length) p.posts.replaceChildren(none(r.no), button("Try again", () => void drawThread(host, id), "btn"));
      else if (!fresh) o.toast(r.no, 4000);
      return;
    }
    const end = p.posts.scrollHeight - p.posts.scrollTop - p.posts.clientHeight < 60, first = !p.all.length;
    p.all = r.ok.posts; p.more = r.ok.more;
    p.t = r.ok.thread;
    drawHead(p); drawPosts(p);
    void readers(p);
    if (!main.querySelector(".reply")) main.append(replyBox(p)); else if (fresh) void p.wake?.draw();
    if (first || end) p.posts.scrollTop = p.posts.scrollHeight;
  }
  /** Which agents have read the thread, for the person: a line under its title, all of them named when it's opened. Its host
   *  says it, or for a thread of every host each of them for its own. (An older one doesn't: then there's no line) */
  async function readers(p: Pane) {
    const from = p.host === EVERY ? boards.all().filter((b) => b.id !== EVERY && b.on && b.answers) : boards.all().filter((b) => b.id === p.host && b.answers);
    if (!from.length || p.t?.untrusted) return;
    const got = (await Promise.all(from.map(async (b) => { const r = await boards.call<Seen>(b.id, "board.seen", { thread: p.id }); return "ok" in r && Array.isArray(r.ok.agents) ? { b, s: r.ok } : null; }))).filter((x) => !!x);
    if (pane !== p || !got.length) return;
    const was = JSON.stringify(p.seen?.posts), many = p.host === EVERY && got.length > 1;
    p.seen = { agents: got.flatMap(({ b, s }) => s.agents.map((a) => ({ ...a, handle: `${a.handle ? `@${a.handle}` : "an agent without a name"}${many ? ` on ${b.name}` : ""}` }))), posts: Object.assign({}, ...got.map(({ s }) => s.posts)) };
    const l = p.seen.agents, of = (...is: string[]) => l.filter((a) => is.includes(a.is)).map((a) => a.handle!), read = of("read"), told = of("told"), part = of("part"), not = of("not");
    p.readers.hidden = !l.length;
    p.readers.replaceChildren(el("summary", "", {}, `Read by ${read.length === l.length ? (l.length === 1 ? l[0].handle : `all ${l.length} agents`) : `${read.length} of ${plural(l.length, "agent")}`}`),
      ...[[read, "Read it"], [part, "Read some of it"], [told, "Told of it, not read yet"], [not, "Not told yet: each is as its next turn starts"]].flatMap(([names, words]) => (names.length ? [el("p", "", {}, `${words}: ${list(names as string[])}`)] : [])));
    if (JSON.stringify(p.seen.posts) !== was) drawPosts(p);
  }
  /** Whom an agent's post went to as a message. */
  function wentTo(p: Pane, x: Post) {
    const l = p.seen?.posts[x.id] ?? [], of = (is: string) => l.filter((y) => y.is === is).map((y) => `@${y.name}`), sent = of("sent"), held = [...of("held"), ...of("going")];
    const t = [sent.length ? `Sent to ${list(sent)} as a message` : "", held.length ? `Waits to be sent to ${list(held)}` : "", ...l.filter((y) => y.is === "no").map((y) => `Not sent to @${y.name}${y.why ? `. The agent was told why: “${y.why.replace(/\.$/, "")}”` : ""}`)].filter(Boolean).join(". ");
    return t ? el("p", "seen", {}, `${t}.`) : null;
  }
  const nameHere = (p: Pane) => p.host === EVERY ? "This browser" : boards.get(p.host)?.name ?? "that host";
  function drawHead(p: Pane) {
    const t = p.t!, done = t.state === "done", at = document.activeElement, focus = p.head.contains(at) && (at!.tagName === "BUTTON" ? at!.textContent! : ""), n = boards.get(p.host)?.mine.filter((x) => x.thread === p.id && holdsNow(x) && x.as !== "answer").length ?? 0;
    if (done || !n) p.ending = false;
    // (what it ends is said before it does: opening the thread again doesn't bring it back)
    const mark = button(done ? "Open again" : "Mark done", async (b) => {
      if (!done && n && !p.ending) { p.ending = true; drawHead(p); p.head.querySelector<HTMLElement>(".ending button")?.focus(); return; }
      b.disabled = true;
      const r = await boards.call<{ thread: Head }>(p.host, "board.done", { thread: p.id, done: !done });
      if (!("ok" in r)) { b.disabled = false; o.toast(why(r), 6000); return; }
      o.toast(done ? "Open again. Your instructions in it don't come back by themselves: post them again if they hold." : "Done. Your instructions in it no longer hold.", 5000);
      p.ending = false; void again(p);
    });
    p.head.replaceChildren(back(), el("div", "title-row", {}, heading(t.title), t.untrusted || p.ending ? null : mark),
      el("div", "sub", {}, stateChip(t), el("span", "", {}, `${t.replies === 1 ? "1 reply" : `${t.replies ?? 0} replies`} · last one ${when(t.updated)} · ${place(nameHere(p), t.scope)}`)), p.readers,
      ...(t.untrusted ? [el("p", "b-trouble", {}, "This thread's file was changed outside the host program, so who wrote what isn't known. It takes no more posts.")] : []),
      ...(p.ending ? [el("div", "acts ending", {}, el("span", "", {}, `This ends your ${n === 1 ? "instruction" : `${n} instructions`} in it, and agents are told so.`), mark, button("Not now", () => { p.ending = false; drawHead(p); }))] : []));
    if (focus !== false) ([...p.head.querySelectorAll("button")].find((b) => focus && b.textContent === focus) ?? p.head.querySelector("h2"))?.focus({ preventScroll: true });
  }
  function drawPosts(p: Pane) {
    const t = p.t!, out: HTMLElement[] = [], next = new Map<string, { key: string; el: HTMLElement }>(), at = document.activeElement as HTMLElement | null, card0 = at?.closest<HTMLElement>("[data-post]");
    if (p.more) out.push(button("Show earlier posts", async (b) => {
      b.disabled = true;
      const first = p.all[0].id, r = await boards.call<{ posts: Post[]; more: boolean }>(p.host, "board.thread", { thread: p.id, max: 100, before: first });
      if (pane !== p) return;
      if (!("ok" in r)) { b.disabled = false; o.toast(r.no, 4000); return; }
      // (they were read again meanwhile, from further back)
      if (p.all[0].id !== first) return;
      p.all = [...r.ok.posts, ...p.all]; p.more = r.ok.more;
      const h = p.posts.scrollHeight - p.posts.scrollTop; drawPosts(p); p.posts.scrollTop = p.posts.scrollHeight - h;
    }, "btn b-more"));
    const claim = t.claim && t.state === "claimed" ? el("div", "claim", {}, el("span", "", {}, `${nameOf(t.claim.by)} claimed this, ${when(t.claim.at)}`)) : null;
    let said = !claim;
    for (const x of p.all) {
      // (a post in the claim's own millisecond: its agent's own came after it, as it posts once it has the thread, but
      //  for the one that began the thread; anyone else's came before)
      const own = !("person" in x.by) && x.by.conversation === (t.claim?.by as { conversation?: string } | undefined)?.conversation, began = !p.more && x === p.all[0];
      if (!said && (x.at > t.claim!.at || (x.at === t.claim!.at && own && !began))) { out.push(claim!); said = true; }
      // (one the person is changing stays as it is under their hands; any other is drawn again only when it changed)
      const key = JSON.stringify([x, nameHere(p), Math.floor(Date.now() / 60_000), busy(p, x), p.seen?.posts[x.id]]), was = cards.get(x.id);
      const c = was && (p.editing.has(x.id) || was.key === key) ? was : { key, el: card(p, x) };
      next.set(x.id, c); out.push(c.el);
    }
    if (!said) out.push(claim!);
    if (t.done) out.push(el("div", "claim over", {}, el("span", "", {}, `${isPerson(t.done.by) ? "You" : nameOf(t.done.by)} marked this done, ${when(t.done.at)}`)));
    cards = next;
    // (only what changed is moved, so that a box being typed in keeps its place)
    out.forEach((e, i) => { if (p.posts.children[i] !== e) p.posts.insertBefore(e, p.posts.children[i] ?? null); });
    while (p.posts.children.length > out.length) p.posts.lastElementChild!.remove();
    // (a card with the focus was drawn again: the same button of it has it, or the posts)
    if (card0 && at && !at.isConnected && main.isConnected) { const c = cards.get(card0.dataset.post!)?.el; ([...(c?.querySelectorAll("button") ?? [])].find((b) => b.textContent === at.textContent) ?? p.posts).focus({ preventScroll: true }); }
  }
  const quote = (text: string, cls = "q") => { const q = el("div", cls); o.markdown(q, text); return q; };
  /** The thread again, where it's still the one shown: never over what the person went on to. */
  const again = async (p: Pane) => { if (pane !== p) { changed(p.host, p.id); return; } if (old?.size && show === "Done") void more("done"); drawList(); await drawThread(p.host, p.id, true); };
  const acting = new WeakSet<HTMLElement>();
  /** The posts whose change is on its way: drawn again meanwhile (the thread left and opened again), such a one can't be
   *  changed, as its words would go with the draft of those being saved. */
  /** Which post a call is about: for every host's board with its thread, as posts from elsewhere may share an id. */
  const one = (p: Pane, x: Post) => ({ post: x.id, ...(p.host === EVERY ? { thread: p.id } : {}) });
  const saving = new Set<string>(), busy = (p: Pane, x: Post) => saving.has(`${p.host}/${p.id}/${x.id}`);
  const waiting = () => el("p", "seen", { role: "status" }, "What you did here is being saved…");
  function card(p: Pane, x: Post): HTMLElement {
    return isPerson(x.by) ? yours(p, x) : x.kind === "proposal" ? rule(p, x) : el("article", "post", { "data-post": x.id }, el("div", "by", {}, el("b", "", {}, nameOf(x.by)), el("span", "", {}, x.kind === "question" ? "a question from an agent" : "information from an agent"), time(x.at, when(x.at))), quote(x.text), wentTo(p, x));
  }
  /** Run a call from a card: its buttons wait, what went wrong is said in it (and `refused` done, at once: true if it put a
   *  question there), and the thread is read again. */
  const tries = new WeakMap<HTMLElement, number>();
  async function act(p: Pane, card: HTMLElement, method: string | (() => Promise<Answer>), params: unknown, done?: (r: any) => string | void, refused?: () => boolean) {
    if (acting.has(card)) return false;
    const nth = (tries.get(card) ?? 0) + 1;
    tries.set(card, nth);
    // (its boxes stay as they were sent: words typed while it's saved would go with the draft)
    const bs = [...card.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input")], ts = [...card.querySelectorAll("textarea")];
    const k = `${p.host}/${p.id}/${card.dataset.post}`;
    acting.add(card); saving.add(k); card.setAttribute("aria-busy", "true"); for (const d of card.querySelectorAll("details")) d.open = false;
    for (const b of bs) b.disabled = true; for (const t of ts) t.readOnly = true;
    const r = await (typeof method === "string" ? boards.call(p.host, method, params) : method());
    // (another card of it, drawn since: as it is once this is known)
    if (pane !== p && pane?.host === p.host && pane.id === p.id) { const q = pane; setTimeout(() => { if (pane === q && q.t) drawPosts(q); }, 0); }
    acting.delete(card); saving.delete(k); card.removeAttribute("aria-busy"); for (const b of bs) b.disabled = false; for (const t of ts) t.readOnly = false;
    // (who called goes on at once: what it shows with these words doesn't wait for the thread to be read again)
    if (!("ok" in r)) { let s = card.querySelector<HTMLElement>(".say"); if (!s) card.append((s = el("p", "say", { role: "alert" }))); s.textContent = why(r); s.hidden = false; const asked = !!refused?.(); if (pane !== p) o.toast(why(r), 6000); else if (!r.unsure) void drawThread(p.host, p.id, true).then(() => {
      // (its card gone with that: said below. Not where the person has answered since, there or by another try: it's settled)
      if (pane === p && !card.isConnected && tries.get(card) === nth && !(asked && p.all.some((y) => y.id === card.dataset.post))) o.toast(r.no, 6000); }); return false; }
    const m = done?.(r.ok);
    if (m) o.toast(m, 5000);
    p.editing.delete(card.dataset.post!); cards.delete(card.dataset.post!);
    if (card.contains(document.activeElement)) p.posts.focus({ preventScroll: true });
    await again(p);
    return true;
  }

  /** Who has it already, who is being woken with it, and when the others get it. */
  function seenWords({ n, of, waking = 0 }: NonNullable<Post["seen"]>): string {
    if (!of) return "no agent there yet";
    if (n === of) return of === 1 ? "the agent it's for has received it" : `all ${of} agents have received it`;
    if (!waking) return n ? `${n} of ${of} agents have received it; the others get it as their next turn starts` : "no agent has received it yet: each gets it as its next turn starts";
    if (waking === of) return of === 1 ? "the agent it's for is being woken" : `all ${of} agents are being woken`;
    return `${n ? `${n} of ${of} agents have received it, ${waking} ${waking === 1 ? "is" : "are"} being woken` : `${waking} of ${of} agents ${waking === 1 ? "is" : "are"} being woken`}${n + waking < of ? "; the others get it as their next turn starts" : ""}`;
  }
  /** A post of the person's: an instruction while it holds. */
  function yours(p: Pane, x: Post): HTMLElement {
    const host = nameHere(p), c = el("article", `instr${x.holds ? "" : " over"}${x.doubt ? " doubt" : ""}${x.as === "answer" ? " answer" : ""}`, { "data-post": x.id });
    // (its words aren't on this computer: only that a thread says there was one)
    if (x.text === "" && x.doubt && !x.thread) { c.append(el("div", "by", {}, el("b", "", {}, "Marked as yours"), time(x.at, when(x.at))), el("p", "seen", {}, `${host} has no such post of yours, so no agent follows it.`)); return c; }
    const kind = x.doubt ? "is this yours?" : x.ended ? (x.ended.how === "done" ? "ended: you marked the thread done" : `withdrawn ${when(x.ended.at)}`) : !x.holds ? "ended: its date has passed" : x.as === "answer" ? "your answer, said once" : "instruction";
    const by = el("div", "by", {}, el("span", "", {}, el("b", "", {}, "You"), ` · ${kind} · ${forWhom(host, x.scope!, x.to).replace(/^for /, "")}${x.until && x.holds ? ` · until ${day(x.until)}` : ""}`), el("span", "grow"));
    // (an answer that was received is said: there's nothing to take back)
    if (x.holds && !busy(p, x) && x.as !== "answer") by.append(button("Withdraw", () => act(p, c, "board.withdraw", { ...one(p, x) }, () => "Withdrawn. Agents that received it are told.")), button("Edit", () => edit(p, x, c)));
    else if (x.holds && !busy(p, x) && x.seen && !x.seen.n) by.append(button("Withdraw", () => act(p, c, "board.withdraw", { ...one(p, x) }, () => "Withdrawn.")));
    // (one to say yes or no to: its words as they are, whole, never as Markdown, which can leave some out)
    const asks = !!x.doubt || (!!x.unpaired && !!x.holds), reads = x.reads ?? x.text;
    c.append(by, asks ? el("div", "text words", {}, reads) : quote(x.text, "text"));
    if (busy(p, x)) { c.append(waiting()); return c; }
    if (asks && reads !== x.text) c.append(el("p", "seen", {}, "Characters that don't show are written out here (such as <U+202E>), and long gaps are cut."));
    if (x.doubt) {
      // (the host can't vouch for it: the person says whose it is, one at a time, never all at once)
      c.append(el("p", "ask", {}, `${host} can't be sure you wrote this as it stands, so no agent follows it.${x.ended ? ` It's marked as ${x.ended.how === "done" ? "ended with its thread" : "withdrawn"} on ${day(x.ended.at)}.` : ""}`),
        el("div", "acts", {}, button(x.ended ? "It's mine, and it stays ended" : "It's mine: keep it", () => act(p, c, "board.keep", { ...one(p, x), seen: x.text }), "btn primary"), x.ended ? button("It's mine, and it holds again", () => act(p, c, "board.keep", { ...one(p, x), again: true, seen: x.text })) : null, x.ended ? null : button("Withdraw it", () => act(p, c, "board.withdraw", { ...one(p, x) }))));
      return c;
    }
    if (x.unpaired && x.holds) c.append(el("p", "ask", {}, "Posted from a device that's no longer paired with this host. It still holds."), el("div", "acts", {}, button("It's still right: keep it", () => act(p, c, "board.keep", { ...one(p, x), seen: x.text }), "btn")));
    const seen = x.seen && seenWords(x.seen);
    const foot = el("div", "seen", {}, el("span", "", { title: exactly(x.at) }, `Posted ${when(x.at)}${x.changed && x.changed.at !== x.at ? `, changed ${when(x.changed.at)}` : ""}${seen ? ` · ${seen}` : ""}`));
    c.append(foot);
    if (x.holds && x.seen && x.seen.n + (x.seen.waking ?? 0) < x.seen.of) foot.append(el("span", "grow"), button("Wake them now…", async (b) => {
      b.disabled = true;
      const r = await boards.call<{ wakes: number }>(p.host, "board.reach", { ...one(p, x) });
      b.disabled = false;
      if (!("ok" in r)) { o.toast(r.no, 4000); return; }
      if (!r.ok.wakes) { o.toast("The others were woken with it already, or weren't active this week: each gets it as its next turn starts.", 5000); return; }
      const ask = el("div", "acts", {}, el("span", "", {}, `${plural(r.ok.wakes, "agent starts", "agents start")} a turn with it now.`), button(`Wake ${plural(r.ok.wakes, "agent")}`, () => act(p, c, "board.wake", { ...one(p, x) }, (k) => `${woke(k)}.`), "btn primary"), button("Not now", () => { p.editing.delete(x.id); ask.remove(); }));
      c.querySelector(".acts")?.remove(); c.append(ask); p.editing.add(x.id);
      ask.querySelector("button")!.focus();
    }, "link"));
    if (x.holds && draft(`${p.host}/${p.id}/${x.id}/text`)) edit(p, x, c, false);
    return c;
  }
  /** A post as its host has it now, wherever in its thread it is and whether or not it still holds. */
  async function postNow(p: Pane, id: string): Promise<Post | undefined> {
    for (let q: { before?: string; max: number } = { max: 100 }; ; ) {
      const r = await boards.call<{ posts: Post[]; more: boolean }>(p.host, "board.thread", { thread: p.id, ...q });
      if (!("ok" in r)) return undefined;
      const x = r.ok.posts.find((y) => y.id === id);
      if (x || !r.ok.more || !r.ok.posts.length) return x;
      q = { before: r.ok.posts[0].id, max: 500 };
    }
  }
  function edit(p: Pane, x: Post, c: HTMLElement, focus = true) {
    p.editing.add(x.id);
    const key = `${p.host}/${p.id}/${x.id}/`, clear = () => { for (const k of ["text", "until", "to", "was"]) draft(key + k, ""); };
    // (begun before it was changed elsewhere: what it says now is shown, as saving replaces that)
    const was = draft(key + "was"), ends = draft(key + "until"), since = el("div", "since", { hidden: true });
    const text = el("textarea", "", { rows: 4, "aria-label": "The instruction", value: draft(key + "text") || x.text }), until = el("input", "", { type: "date", "aria-label": "Holds until (optional)", value: ends === "none" ? "" : ends || dateOf(x.until) }), whose = () => whom(p.host, () => x.scope!, x.to ?? [], () => keep(), key + "to");
    let who = whose(), from = 0;
    const same = (a: string[] = [], b: string[] = []) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    // (its box has each line's end as \n: a text that differs in those alone isn't changed)
    const typed = () => text.value !== x.text.replace(/\r\n?/g, "\n");
    // (only what differs is a change: whom it's for or its date put back is as nobody touched it. "none": the date taken out)
    const keep = () => { draft(key + "text", text.value); draft(key + "until", until.value === dateOf(x.until) ? "" : until.value || "none"); if (same(who.to(), x.to)) draft(key + "to", ""); if (!draft(key + "was")) draft(key + "was", String(x.version)); };
    text.oninput = () => { keep(); grow(text); }; until.onchange = until.oninput = keep;
    const stop = () => { clear(); p.editing.delete(x.id); cards.delete(x.id); drawPosts(p); };
    const no = button("Cancel", () => { if (performance.now() >= from) stop(); }), yes = button("Save", () => save(), "btn primary");
    /** Both texts, and whose stays: the person's choice. */
    const ask = () => { since.replaceChildren(el("p", "seen", {}, "It was changed since you began this. It says now:"), el("div", "text words", {}, x.reads ?? x.text)); since.hidden = false; no.textContent = "Keep theirs"; yes.textContent = "Keep mine (replace theirs)"; };
    const save = async () => {
      // (the second click of a double click on Save is no answer to the question that came up there)
      if (performance.now() < from) return;
      const to = who.to(), d = dateOf(x.until);
      const what = { ...(typed() ? { text: text.value } : {}), ...(!same(to, x.to) ? { to } : {}), ...(until.value !== d ? { until: until.value ? endOf(until.value) : null } : {}) };
      if (!Object.keys(what).length) { stop(); return; }
      let now = undefined as Post | undefined;
      await act(p, c, async () => {
        const call = (w: object) => boards.call(p.host, "board.edit", { ...one(p, x), ...w }), { text: mine, ...rest } = what;
        if (mine === undefined) return call(rest);
        const r = await call({ ...what, seen: x.text });
        if ("ok" in r || r.unsure) return r;
        // (refused: it may read differently now; or an older host, which doesn't take `seen`: the page compares, just before.
        //  Never with what the page has: that may be as old as what the change was begun from)
        const older = r.no === "there's no field seen", m = await postNow(p, x.id);
        if (!m) return { no: "Not saved: what it says now couldn't be read, so whether it was changed elsewhere isn't known. What you typed is kept." };
        now = m;
        if (now.text === x.text) return older ? call(what) : r;
        // (these very words are there: saved by a call whose answer was lost)
        if (now.text === mine) return Object.keys(rest).length ? call(rest) : { ok: {} };
        return { no: "Not saved: it was changed elsewhere since you began this. What you typed is kept." };
      }, null, (r) => { clear(); return `Changed. Agents that received it get it again, marked as changed.${r.warn ? ` ${also(r)}.` : ""}`; }, () => {
        // (left, or cancelled, meanwhile: its draft is as that made it)
        if (pane !== p || !c.isConnected || !now || now.text === x.text || now.text === what.text) return false;
        // (what the person typed and chose stays in its boxes; what they left alone is as it is now)
        const kept = same(who.to(), x.to);
        if (until.value === dateOf(x.until)) until.value = dateOf(now.until);
        const it = x = now;
        // (the thread too, which may be read again only later: Keep theirs shows it)
        p.all = p.all.map((y) => (y.id === it.id ? it : y));
        if (kept) { draft(key + "to", ""); const w = whose(); who.el.replaceWith(w.el); who = w; }
        keep(); ask(); from = performance.now() + 600;
        return true;
      });
    };
    text.onkeydown = (e) => { if (send(e)) { e.preventDefault(); if (!e.repeat) void save(); } else if (e.key === "Escape") { e.stopPropagation(); if (!typed()) stop(); } };
    c.replaceChildren(el("div", "by", {}, el("b", "", {}, "Change your instruction")), since, text, el("div", "opts", {}, who.el, el("label", "", {}, "Until ", until)), el("div", "acts", {}, el("span", "grow"), no, yes));
    if (was && was !== String(x.version)) ask();
    if (focus) { grow(text); text.focus(); } else requestAnimationFrame(() => grow(text));
  }

  /** A rule an agent suggests: its whole text as it would be kept, what keeping it does, and what the person made of it. */
  function rule(p: Pane, x: Post): HTMLElement {
    const t = p.t!, host = nameHere(p), all = t.scope === EVERY ? "every agent on every host" : groupOf(t.scope) ? `every agent of ${calledScope(t.scope)} on ${host}` : `every agent on ${host}`, d = x.decided, keeps = x.keeps ?? x.text, key = `${p.host}/${p.id}/${x.id}/own`;
    // (kept in other words: those are the rule, over what the agent suggested)
    //  (also once it's dropped, or its note archived: they are what keeping it again brings back)
    const words = d?.words && d.words !== keeps && ((d.how === "kept" && d.holds) || (!!d.note && d.now === d.note)) ? d.words : null;
    const c = el("article", `rule${d ? " settled" : ""}`, { "data-post": x.id }, el("div", "by", {}, el("b", "", {}, words ? `Rule in your words, after one suggested by ${nameOf(x.by)}` : `Rule suggested by ${nameOf(x.by)}`), el("span", "", {}, !d ? "not in force" : d.how === "kept" && d.holds ? (d.noRoom ? "in force, but not given" : "in force") : "not in force"), time(x.at, when(x.at))), el("div", "text", {}, words ?? keeps));
    const keep = (text?: string) => act(p, c, "board.decide", { ...one(p, x), keep: true, ...(text === undefined ? { seen: words ?? keeps } : { text }) }, (r) => (draft(key, ""), r.post?.decided?.noRoom ? "Kept, but there's no room left for it in what agents are given: they only find it by searching memory." : r.warn ? `Kept. ${also(r)}.` : `Kept: ${all} is given it.`));
    const drop = () => act(p, c, "board.decide", { ...one(p, x), keep: false }, () => (d?.how === "kept" ? "Dropped: agents no longer follow it." : "Dropped."));
    const acts = (...bs: (HTMLElement | string)[]) => el("div", "acts", {}, ...bs);
    function own(focus = true) {
      p.editing.add(x.id);
      const a = el("textarea", "", { rows: 3, "aria-label": "The rule in your own words", value: draft(key) || keeps }), at = c.querySelector(".acts")!;
      a.oninput = () => { draft(key, a.value); grow(a); };
      const stop = () => { draft(key, ""); p.editing.delete(x.id); cards.delete(x.id); drawPosts(p); };
      a.onkeydown = (e) => { if (e.key === "Escape" && a.value === keeps) { e.stopPropagation(); stop(); } };
      at.replaceWith(el("div", "own", {}, a, acts(el("span", "", {}, `These words are kept instead, for ${all}.`), el("span", "grow"), button("Cancel", stop), button("Keep these words", () => keep(a.value), "btn primary"))));
      if (focus) { grow(a); a.focus(); } else requestAnimationFrame(() => grow(a));
    }
    if (busy(p, x)) { c.append(waiting()); return c; }
    if (!d) c.append(
      ...(keeps !== x.text ? [el("p", "seen", {}, "Characters that don't show are written out here (such as <U+202E>), and long gaps are cut: this is the text that's kept.")] : []),
      ...(keeps.length > 600 ? [el("p", "seen", {}, `${keeps.length.toLocaleString("en-US")} characters: this is all of it.`)] : []),
      x.long ? acts(button("Keep in my own words…", () => own(), "btn primary"), button("Drop", drop), el("span", "", {}, "It's too long to keep as it is: your decisions share the room there is in what every agent is given.")) : acts(button("Keep", () => keep(), "btn primary"), button("Drop", drop), button("Keep in my own words…", () => own(), "link"), el("span", "", {}, `Keep saves it to memory as your decision, for ${all}.`)));
    else {
      const other = words ? [el("p", "seen", {}, `${nameOf(x.by)} suggested:`), el("div", "text words", {}, keeps)] : d.holds && d.words && d.words !== keeps ? [el("p", "seen", {}, "Your words, as memory has them:"), el("div", "text words", {}, d.words)] : [];
      const s = d.how === "kept" ? (d.holds && d.noRoom ? `You kept this ${when(d.at)}, but your decisions take up all the room there is in what agents are given, so they only find this one by searching memory. Shorten or archive some in memory, and it's given.` : d.holds ? `You kept this ${when(d.at)}. ${all[0].toUpperCase()}${all.slice(1)} is given it.` : `You kept this ${when(d.at)}, but its note in memory has been archived or replaced since, so no agent is given it.`) : d.holds ? `You dropped this ${when(d.at)}, but a note of yours that says something newer still holds: change it in memory if that's wrong.` : `You dropped this ${when(d.at)}: agents are told not to follow it.`;
      c.append(el("p", "seen", {}, s), ...other, acts(d.how === "kept" && d.holds ? button("Drop it after all", drop) : d.how === "kept" ? button("Keep it again", () => keep()) : d.holds ? "" : button("Keep it after all", () => (x.long && !d.note ? own() : keep()))));
    }
    if (!d && draft(key)) own(false);
    return c;
  }

  /** the replies on their way, by thread */
  const sending = new Set<string>();
  function replyBox(p: Pane): HTMLElement {
    const key = `${p.host}/${p.id}`, text = area(key, "Reply to this thread"), say = el("p", "say", { role: "alert", hidden: true }), scope = p.t!.scope;
    // (in a thread an agent began, what the person writes answers it: said once, to the agents in it. Ticked, it's an
    //  instruction like those of their own threads. A host from before that takes any as an instruction)
    const asks = !isPerson(p.t!.by) && !!boards.get(p.host)?.answers, rule = el("input", "", { type: "checkbox", checked: draft(`${key}/rule`) === "1" }), answers = () => asks && !rule.checked;
    const inIt = () => { const h = new Set(p.all.flatMap((x) => (!isPerson(x.by) && !x.by.place && x.by.handle ? [x.by.handle] : []))); return [...h]; };
    const words = el("span", "", {}, ""), sayWhat = () => { words.textContent = answers() ? "They get your answer once." : "Agents take your reply as an instruction."; };
    const who = whom(p.host, () => scope, [], () => void wake.draw(), `${key}/to`, () => (answers() ? "For the agents in this thread" : "")), to = () => (who.to().length ? who.to() : answers() ? inIt() : []), wake = (p.wake = waker(p.host, () => ({ thread: p.id, ...(to().length ? { to: to() } : {}) }), true, () => who.to().length > 0));
    rule.onchange = () => { draft(`${key}/rule`, rule.checked ? "1" : ""); sayWhat(); who.say(); void wake.draw(); };
    sayWhat();
    const reply = button("Reply", async () => {
      say.hidden = true;
      if (sending.has(key)) return;
      if (!text.value.trim()) { text.focus(); return; }
      sending.add(key); wait(true);
      const sent = text.value, r = await boards.call<{ wakes?: number; had?: number; warn?: string }>(p.host, "board.post", { thread: p.id, text: sent, ...(who.to().length ? { to: who.to() } : {}), ...(asks ? { answer: answers() } : {}), ...wake.asked() });
      sending.delete(key); wait(false);
      if (!("ok" in r)) { say.textContent = why(r); say.hidden = false; if (pane !== p) { o.toast(`Your reply wasn't posted. ${why(r)}`, 8000); fresh(); } return; }
      text.value = ""; draft(key, ""); grow(text); wake.off(); rule.checked = false; draft(`${key}/rule`, ""); sayWhat(); who.again();
      if (r.ok.wakes !== undefined || r.ok.warn) o.toast(`${[woke(r.ok), also(r.ok)].filter(Boolean).join(". ")}.`, r.ok.warn ? 6000 : 3000);
      if (pane !== p) { fresh(); return; }
      void wake.draw();
      await again(p);
      if (pane === p) p.posts.scrollTop = p.posts.scrollHeight;
    }, "btn primary");
    const box = el("div", "box", {}, text, say, asks ? el("label", "wake b-rule", {}, rule, el("span", "", {}, "An instruction: it holds until you withdraw it")) : null, el("div", "acts", {}, words, who.el, el("span", "b-end", {}, wake.el, reply)));
    const wait = (on: boolean) => { reply.disabled = on; text.readOnly = on; who.el.inert = wake.el.inert = on; rule.disabled = on; };
    // (the thread was left and opened again meanwhile: its box there as it is now)
    const fresh = () => { if (pane?.host === p.host && pane.id === p.id) main.querySelector(".reply")?.replaceWith(replyBox(pane)); };
    wait(sending.has(key));
    text.onkeydown = (e) => { if (send(e)) { e.preventDefault(); if (!e.repeat) reply.click(); } };
    if (p.t!.untrusted) return el("div", "reply", { hidden: true });
    return el("div", "reply", {}, box, el("p", "limit", {}, boards.get(p.host)?.limit ?? ""));
  }

  function changed(host: string | null, thread?: string) {
    if (show === "Done" && old && host && (thread !== undefined || (!old.has(host) && boards.get(host)?.has))) void more("done");
    drawList();
    if (shown?.kind === "new") form?.hosts();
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
    gone() { show = "All"; unfolded = null; shown = null; pane = null; cards = new Map(); old = null; missed = []; signed++; results.clear(); form = null; found = null; query = ""; search.value = ""; asking++; drawing++; full = null; agents.clear(); root.classList.remove("open"); main.replaceChildren(); drawList(); },
  };
}
