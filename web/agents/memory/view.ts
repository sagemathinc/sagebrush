// The memory of the person's computers as they see it (page/memory.ts opens it): what agents there keep and read, in one
// list over all of them. First what holds only once the person says so: a decision an agent passed on, a brief. A line
// opens its note, whole, with what the person can do with it: confirm, change its words, pin it, put it away. Their own
// words are kept from here too, or from one of their messages (Remember). Each change to a note's words can be undone.
//
// - A note's text may be an agent's: it's text, never markup, and what doesn't show in it is written out. What puts it in
//   every agent's instructions (confirm, approve, pin) is pressed under the whole of it, by the person and not a script:
//   it's shown as Markdown, and as it's written too where the two differ in anything.
// - What is confirmed, approved or changed is the version that is read here: one that changed since is said, not done.
// - Words being typed stay till they're kept or thrown away: through a change of the list, a save under way, the window
//   closed (the note's line says that they wait) and the page loaded again: they're in the tab's storage, which has of a
//   note only the fields the person changed, whole as they'd be saved. A note changed elsewhere meanwhile: what they didn't touch is as it is now, and of what they did they see both.
import { cut, el, stays, type Kid, makeWindow, type Props, when, ago, whole, written } from "../window/window";
import type { Answer } from "../window/computers";
import { approvedNow, checksOf, current, ending, type Ends, endsOf, type Entry, EVERY, further, type Host, inPage, type Memory, type Note, replaced, waits } from "./data";
import { tooLong } from "../../../host/src/memory/budget.ts";
import { sameTriggers } from "../../../host/src/memory/read";
import { calledScope } from "../project-names";
import css from "./memory.css" with { type: "text" };
import { NO_ENDS, STAYS } from "./bulk";
import { openUpload } from "./upload";
import { isNew, openWaiting, told } from "./waiting";
import { Editor } from "../../mdedit/editor";
import { fromHtml } from "../../mdedit/from-html";
import editorCss from "../../mdedit/editor.css" with { type: "text" };

export type ViewOptions = { memory: Memory; /** the key of the tab's storage for what's typed and not saved */ drafts: string;
  /** an agent's Markdown into an element: cleaned, no picture fetched, nothing of its own look */ markdown: (e: HTMLElement, text: string) => void;
  /** the formulas in it (.math[data-tex]) drawn */ typeset: (e: Element) => void;
  /** what to say while the person's hosts may still have to come (page/missing.ts); "": nothing */
  untold: () => string;
  /** how a host is updated */
  update: (host: string) => void;
  /** the agent of a chat there, as the person knows it; "": it isn't known */
  agent: (host: string, conversation: string) => string };
/** Words of the person's to keep: from a message of theirs, or none yet. */
export type Fresh = { host: string; text: string };
export type View = { open(where?: { host?: string; fresh?: Fresh; /** only what is for those agents */ scope?: string }): void; changed(): void; gone(): void; shown(): boolean };

const KINDS: [string, string, string][] = [["decision", "decision", "Decisions"], ["profile", "about you", "About you"], ["fact", "fact", "Facts"], ["lesson", "lesson", "Lessons"], ["procedure", "how-to", "How-tos"], ["task", "task", "Tasks"], ["handoff", "handoff", "Handoffs"], ["brief", "brief", "Briefs"]];
const kindOf = (k: string) => KINDS.find((x) => x[0] === k)?.[1] ?? k;
type Words = { description: string; body: string };
/** base: the note as these words were begun from, or last seen beside them; theirs: what it says now where both were
 *  changed; sent: the words a save under way has; maybe: those of one that got no answer; v: the note's version they were last seen beside. */
type Draft = Words & { kind?: string; scope?: string; replaces?: string; base?: Words; theirs?: Partial<Words>; sent?: Words; maybe?: Words; v?: number };
const FIELDS = ["description", "body"] as const;
/** a note's words as its computer keeps them */
const kept = (f: (typeof FIELDS)[number], s: string) => (f === "body" ? s : s.replace(/\s+/g, " ")).trim();
/** what its host adds to an answer */
const also = (warn?: string) => (warn ? ` ${warn[0].toUpperCase()}${warn.slice(1)}.` : "");
const SHOWN = 200, RECENT = 7 * 86_400_000;
/** Whether Markdown says anything but what its drawing `e` shows, character for character, spaces aside. Of what is
 *  written only the marks of a heading, an item, bold and code may be missing there, each where it's drawn so; anything
 *  else (a link's address, a comment, a formula, another number before an item) is a difference. */
function saysMore(text: string, e: HTMLElement): boolean {
  // (a formula: typeset a moment later, when its source is gone from the drawing)
  if (e.querySelector(".math[data-tex]")) return true;
  const seen = e.cloneNode(true) as HTMLElement, bare = (s: string) => s.replace(/\s+/g, "");
  for (const l of seen.querySelectorAll("ol, ul")) [...l.children].forEach((x, i) => x.prepend(l.tagName === "OL" ? `${((l as HTMLOListElement).start ?? 1) + i}.` : "\u2022"));
  for (const x of seen.querySelectorAll("strong")) { x.prepend("\ue000"); x.append("\ue000"); }
  for (const x of seen.querySelectorAll("code")) if (!x.closest("pre")) { x.prepend("\ue001"); x.append("\ue001"); }
  for (const x of seen.querySelectorAll("h1, h2, h3, h4, h5, h6")) x.prepend("\ue002".repeat(Number(x.tagName[1])));
  const said = text.split("\n").map((l) => l.replace(/^#{1,6}(?= )/, (m) => "\ue002".repeat(m.length)).replace(/^\s*[-*+](?= )/, "\u2022")).join("\n").replace(/\*\*/g, "\ue000").replace(/`/g, "\ue001");
  return bare(seen.textContent ?? "") !== bare(said);
}
/** The first line of what was begun, to know it by. */
const firstLine = (d: Words) => cut(written((d.description.trim() || d.body.trim()).split("\n")[0]).map((x) => x.text).join("") || "nothing yet", 60);
/** What's kept of one note's words, and of all of them: bytes, as stored (a note has 16,000 characters at most). */
const DRAFT_MAX = 64 * 1024, DRAFTS_MAX = 256 * 1024, bytes = (s: string) => new TextEncoder().encode(s).length;

export function mountMemory(o: ViewOptions): View {
  const { memory } = o;
  if (!document.getElementById("memory-css")) document.head.append(el("style", "", { id: "memory-css" }, editorCss + css));
  const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
  let query = "", kind = "", only = "", about = "", old = false, opened = "", edits: "note" | "new" | "" = "", log = false, said = "", more = SHOWN, freshOn = "";
  /** what's typed: a note's new words by "<computer>/<id>", a new one's by "new <computer>" */
  const drafts = new Map<string, Draft>(), busy = new Set<string>(), tags = new Map<string, string[]>(), asking = new Set<string>(), logged = new Set<string>();
  /** whom a new note is for, before the person says */
  const home = (host: string) => (host === EVERY ? "global" : "host");
  const fresh = (host = freshOn) => drafts.get(`new ${host}`);

  // ---- what's typed, in the tab's storage: read when its computer is first there, and each entry written alone into what
  // is stored then, so what a sign-out or a forgotten computer took away isn't written back
  const hostIn = (key: string) => (key.startsWith("new ") ? key.slice(4) : key.split("/")[0]);
  const stored = (): Record<string, any> => { try { const v = JSON.parse(sessionStorage.getItem(o.drafts) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
  /** the ones not stored (too long, or no room): leaving the page asks first, by a listener that's there only while one is */
  const unkept = new Set<string>(), asksFirst = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
  const guard = () => (unkept.size ? addEventListener : removeEventListener)("beforeunload", asksFirst as EventListener);
  function keep(key: string) {
    if (!memory.get(hostIn(key))) return;
    const d = drafts.get(key), all = stored();
    // (of a note's change only the fields that aren't the note's own, or, while a save is under way, won't be once it's done, or may not be, as no answer came)
    const sent = d?.sent ?? d?.maybe, typed = (f: (typeof FIELDS)[number]) => d![f] !== d!.base![f] || (!!sent && d![f] !== sent[f]);
    const mine = !d ? null : key.startsWith("new ") ? (d.description.trim() || d.body.trim() ? { description: d.description, body: d.body, kind: d.kind, scope: d.scope, replaces: d.replaces } : null) : FIELDS.some(typed) ? { ...Object.fromEntries(FIELDS.filter(typed).map((f) => [f, d[f]])), v: d.v } : null;
    if (mine) all[key] = mine; else delete all[key];
    const text = JSON.stringify(all);
    let there = !mine || (bytes(JSON.stringify(mine)) <= DRAFT_MAX && bytes(text) <= DRAFTS_MAX);
    if (there) try { sessionStorage.setItem(o.drafts, text); } catch { there = !mine; }
    if (there) unkept.delete(key); else unkept.add(key);
    guard();
    // (the note's line says so as it's typed, or put back)
    const h = memory.get(hostIn(key)), n = h?.notes.get(key.slice(key.indexOf("/") + 1)), says = h && n && !key.startsWith("new ") ? win.find(`[data-key="note ${CSS.escape(key)}"] .mem-when`) : null;
    if (says) says.textContent = facts(h!, n!, !!d && differs(d, n!));
  }
  /** What was typed for a computer before the page was loaded again. */
  function back(host: string) {
    for (const [k, v] of Object.entries(stored())) {
      if (hostIn(k) !== host || drafts.has(k) || !v || typeof v !== "object") continue;
      const d = Object.fromEntries(["description", "body", "kind", "scope", "replaces"].filter((f) => typeof v[f] === "string").map((f) => [f, v[f]]));
      if (k.startsWith("new ")) drafts.set(k, { description: "", body: "", kind: "decision", scope: home(host), replaces: "", ...d });
      // (the words of the note that weren't changed come from the note: beside)
      else drafts.set(k, { ...d, v: Number(v.v) } as Draft);
    }
  }

  const button = (label: string, key: string, run: (e: MouseEvent) => unknown, cls = "btn", props: Props = {}) => { const b = el("button", cls, { type: "button", "data-key": key, disabled: busy.has(key), ...props }, label); b.onclick = (e) => { e.stopPropagation(); void run(e); }; return b; };
  async function ask<T>(host: string, key: string, method: string, params: Record<string, unknown>, done: (r: T) => string | Promise<string>, read?: Note) {
    if (busy.has(key)) return;
    busy.add(key); said = ""; draw();
    let r: Answer<T>;
    // (what an input method composes then is typed too: in before it's said what was saved)
    try { r = await memory.call<T>(host, method, !read ? params : { ...params, version: read.version }); await win.quiet(); } finally { busy.delete(key); }
    // (…which doesn't look at the note that ends by it: as before)
    if ("no" in r && NO_ENDS.test(r.no) && read && further(memory.get(host)!, read)) r = { no: `${memory.get(host)?.name}: ${STAYS}` };
    else if ("no" in r && NO_ENDS.test(r.no) && "ends" in params) { const { ends: _, ...rest } = params; busy.delete(key); return ask(host, key, method, rest, done, read); }
    // (an older computer, which can't be told what was read: nothing is changed there)
    if ("no" in r && /no field version/.test(r.no)) r = { no: `${memory.get(host)?.name} runs an older Sagebrush, which can't change notes from here. Update it there: nothing was changed.` };
    // (what the computer changed comes by itself, memory.note; no answer: it's read again)
    // (forgotten meanwhile: nothing more of it is said)
    if (!memory.get(host)) said = ""; else if ("ok" in r) said = await done(r.ok); else { said = /changed since it was shown/.test(r.no) ? "It was changed meanwhile, so nothing was done: read it as it is now, then press again." : r.no; if (r.unsure) void memory.load(host); }
    if (memory.get(host)?.log) void memory.log(host);
    draw();
    return r;
  }
  const scopeWords = (h: Host, s: string) => (s === "global" ? "every agent on every computer" : s === "host" ? h.name : s.startsWith("group:") ? `${calledScope(s)} on ${h.name}` : s);
  const who = (n: Note) => (n.untrusted ? "not written by Sagebrush" : n.author.by === "person" ? "you" : n.from ? `@${n.from}` : "an agent");
  const field = (label: string, input: HTMLElement) => el("label", "mem-field", {}, el("span", "", {}, label), input);

  /** Whether a pin only puts a note first in the list, as agents are given it, or not, by another rule: a brief once it's
   *  approved, what's about the person and their decisions once they're confirmed, and one too long for their instructions. */
  const top = (n: Note) => n.kind === "brief" || n.kind === "handoff" || n.kind === "profile" || (n.kind === "decision" && n.provenance === "confirmed") || tooLong(n);
  /** What a pin does, by what the computer puts in its agents' instructions (host/src/memory/store.ts, standingPart). */
  const pinned = (n: Note) => (n.kind === "brief" ? "It's at the top of this list now. Agents are given a brief once you approve it." : n.kind !== "handoff" && tooLong(n) ? "It's at the top of this list now. It's too long for agents' instructions: they look it up when they need it." : n.kind === "profile" && n.provenance !== "confirmed" ? "It's at the top of this list now. Agents are given it once you keep it, while there's room." : n.kind === "handoff" ? "It's at the top of this list now." : top(n) ? "It's at the top of this list now. Agents are given it, as you confirmed it, while there's room." : "The agents it's for are given it now, in their instructions, while there's room. Others they look up when they need them.");

  /** What a note has its computer look up, in words. A file's name is last, whole and in a box of its own: it may have
   *  any words in it, or spaces that count. */
  const looksUp = (c: ReturnType<typeof checksOf>[number]): Kid[] => {
    const expect = c.expect ? `, expecting ${Object.entries(c.expect).map(([k, v]) => `${k}: ${v}`).join(", ")}` : "";
    return c.kind === "file-exists" ? [`whether there's a file${expect}: `, el("code", "", {}, ...whole([["", c.path]]))] : [`${c.kind === "gh-pr" ? `pull request ${c.repo}#${c.number}` : `run ${c.id} of ${c.repo}`} on GitHub${expect}`];
  };

  // ---- a note
  function noteText(key: string, n: Note): HTMLElement[] {
    const e = el("div", "mem-md board-text", { tabIndex: 0, "data-scroll": `body ${key}`, "data-key": `body ${key}`, role: "region", "aria-label": "The note" });
    o.markdown(e, written(n.body).map((x) => x.text).join(""));
    return [...(n.body ? [e] : []), ...(n.body && saysMore(n.body, e) ? [el("p", "mem-none", {}, "As it's written, which is what agents are given:"), el("div", "mem-text", { tabIndex: 0, "data-scroll": `source ${key}`, "data-key": `source ${key}`, role: "region", "aria-label": "The note as it's written" }, ...whole([["", n.body]]))] : []),
      // (changed in two of the person's browsers at once: one of the two is what holds, everywhere the same)
      ...(n.beside ?? []).map((b, i) => el("div", "mem-theirs", {}, el("p", "", {}, `Changed in another of your browsers at the same time. ${b.archived ? "It was hidden there." : "There it says:"} Your next change replaces both.`), ...(b.archived ? [] : [el("div", "mem-text", { tabIndex: 0, "data-scroll": `beside ${i} ${key}`, "data-key": `beside ${i} ${key}`, role: "region", "aria-label": "What the other browser says" }, ...whole([["", b.description + (b.body ? `\n${b.body}` : "") + (sameTriggers(b.triggers, n.triggers) ? "" : `\nshown with: ${(b.triggers ?? []).join(", ") || "nothing"}`)]]))])))];
  }
  function words(key: string, d: Draft): HTMLElement[] {
    const line = el("input", "", { type: "text", value: d.description, maxLength: 200, "data-key": `line ${key}` }), w = writer(key, d), ed = w.ed;
    const theirs = (f: (typeof FIELDS)[number]) => (d.theirs?.[f] === undefined ? [] : [el("div", "mem-theirs", {}, el("p", "", {}, "Changed elsewhere meanwhile. Save puts yours in its place:"), el("div", "mem-text", { tabIndex: 0, "data-scroll": `theirs ${f} ${key}` }, ...whole([["", d.theirs[f]!]])))]);
    const at = key === "new" ? `new ${freshOn}` : key;
    line.oninput = () => { d.description = line.value; keep(at); };
    w.raw = button("", `raw ${key}`, () => { ed.setRaw(!ed.ta); ed.focus(); }, "");
    w.unseen = el("p", "mem-none");
    named(w); unseen(w);
    return [field("In one line", line), ...theirs("description"),
      el("div", "mem-write", {}, el("div", "mem-head", {}, el("span", "", {}, "The rest"), w.raw), stays(ed.el)), w.unseen,
      ...theirs("body")];
  }
  /** The Markdown editor of a draft's text: one for each draft, there through every drawing of the window, so that its caret
   *  and what can be undone stay. `key`: whose words they are now (words for a new note become a change to it). */
  type Writer = { ed: Editor; key: string; d: Draft; /** the button beside it, and what is said under it */ raw?: HTMLElement; unseen?: HTMLElement };
  const writers = new Map<Draft, Writer>();
  function writer(key: string, d: Draft): Writer {
    let w = writers.get(d);
    if (!w) {
      const its = { key, d } as Writer;
      its.ed = new Editor(document.createDocumentFragment() as unknown as Element, {
        value: d.body, label: "The rest", breaks: true, fromHtml,
        onChange: (v) => { its.d.body = v; unseen(its); keep(its.key === "new" ? `new ${freshOn}` : its.key); },
        // (Tab indents an item or code and goes on in a table; the way out from there by keyboard is Escape, then Tab, and
        //  that Escape doesn't close the window. From any other text Tab leaves, as it leaves a box.)
        onKey: (e, ed) => {
          if (ed.ta || ed.leave) return false;
          const its = /^(code|cell|math)$/.test(ed.m.leafAt(ed.m.f).type) || ed.m.items().length > 0;
          if (e.key === "Tab" && !its) ed.leave = true;
          return e.key === "Escape" && its && (ed.leave = true);
        },
        onFocus: (ed) => { ed.leave = false; },
        onMode: () => named(its),
        math: (tex, display, into) => { into.append(el("span", display ? "math display" : "math", { "data-tex": tex }, tex)); o.typeset(into); },
      });
      writers.set(d, (w = its));
    }
    w.key = key;
    // (changed elsewhere, or as it was saved: the caret stays at its words)
    if (w.ed.value !== d.body) w.ed.setFromOutside(d.body);
    return w;
  }
  /** What the window knows its box by: its caret and its place come back after a drawing. */
  function named({ ed, key, raw }: Writer) {
    (ed.ta ?? ed.c).dataset.key = `text ${key}`; ed.el.dataset.scroll = `text ${key}`;
    if (raw) raw.textContent = ed.ta ? "Show it drawn" : "Show the Markdown";
  }
  /** What doesn't show in the text as it is now, each by its name and place. */
  function unseen({ d, unseen: e }: Writer) {
    if (!e) return;
    const l: string[] = [];
    let n = 0, before = "";
    for (const x of written(d.body)) if (!x.hidden) before = (before + x.text).slice(-40); else if (++n <= 5) l.push(`${x.text} ${before.trim() ? `after “${before.replace(/\s+/g, " ").trimStart().slice(-20)}”` : "at its start"}`);
    e.hidden = !n;
    e.textContent = n ? `${n === 1 ? "A character" : `${n.toLocaleString("en")} characters`} in it ${n === 1 ? "doesn't" : "don't"} show here: ${l.join(", ")}${n > 5 ? ", and more" : ""}.` : "";
  }
  /** The editors of words that were saved or dropped are over, and so is a change that isn't one, once it's out of sight. */
  function sweep() {
    const shown = !win.shown ? undefined : edits === "note" ? drafts.get(opened) : edits === "new" ? fresh() : undefined, blank = new Set<Draft>();
    for (const [key, d] of [...drafts]) {
      if (d === shown || d.sent || d.maybe) continue;
      if (key.startsWith("new ")) { if (!d.body.trim() && !d.description.trim()) blank.add(d); continue; }
      const n = memory.get(hostIn(key))?.notes.get(key.slice(key.indexOf("/") + 1));
      if (n && !yours(key, n)) drafts.delete(key);
    }
    const live = new Set(drafts.values());
    for (const [d, w] of writers) if (!live.has(d) || blank.has(d)) { w.ed.destroy(); writers.delete(d); }
  }
  /** What a note says now, beside the words being typed for it. */
  function beside(key: string, d: Draft, n: Note) {
    // (back after the page was loaded again; the note changed since: whether in those words isn't known, so both are shown)
    if (!d.base) for (const f of FIELDS) if (d[f] === undefined) d[f] = n[f]; else if (d.v !== undefined && d.v !== n.version && kept(f, d[f]) !== n[f]) d.theirs = { ...d.theirs, [f]: n[f] };
    const first = !d.base, base = (d.base ??= { description: n.description, body: n.body }), was = { ...base }, sent = d.sent ?? d.maybe;
    for (const f of FIELDS) {
      if (n[f] === base[f]) continue;
      // (put back to the older words while a save is under way: typed, all the same)
      if (d[f] === base[f] && (!sent || sent[f] === d[f])) { d[f] = n[f]; delete d.theirs?.[f]; }
      // (what it says now is the person's own, typed or saved: nothing of another's is under it)
      else if (kept(f, d[f]) === n[f] || (sent && kept(f, sent[f]) === n[f])) delete d.theirs?.[f];
      else d.theirs = { ...d.theirs, [f]: n[f] };
      base[f] = n[f];
    }
    // (the note as it is after that save, or another's change: no more to wait for)
    if (FIELDS.some((f) => base[f] !== was[f])) d.maybe = undefined;
    // (the version stays the older one while both are shown: loaded again, the page shows both again)
    if (d.v !== n.version && !d.sent && !FIELDS.some((f) => d.theirs?.[f] !== undefined)) { d.v = n.version; keep(key); }
    // (a field that's the note's own again isn't kept as typed)
    else if (first || FIELDS.some((f) => base[f] !== was[f])) keep(key);
  }
  const changes = (f: (typeof FIELDS)[number], d: Draft, n: Note) => kept(f, d[f]) !== n[f] || (!!d.maybe && kept(f, d[f]) !== kept(f, d.maybe[f]));
  const differs = (d: Draft, n: Note) => FIELDS.some((f) => changes(f, d, n));
  /** What a note's line says beside its words. */
  const facts = (h: Host, n: Note, mine: boolean) => [isNew({ h, n }) ? "new" : waits(h, n) && "waits for you", mine && "your change isn't saved", n.pinned && (top(n) ? "at the top" : current(h, n) && "given while there's room"), replaced(h, n) ? "replaced" : n.archived && "hidden from agents", memory.all().length > 1 && h.name, ago(n.updated)].filter(Boolean).join(" · ");
  /** Whether a change of the person's to a note waits to be saved. */
  function yours(key: string, n: Note): boolean {
    const d = drafts.get(key);
    if (d) beside(key, d, n);
    return !!d && differs(d, n);
  }
  /** Those words saved as this note: gone, but for what was typed since they were sent. */
  function saved(d: Draft, n: Note): boolean {
    const sent = d.sent!, more = FIELDS.some((f) => d[f] !== sent[f]);
    for (const f of FIELDS) if (d[f] === sent[f]) d[f] = n[f];
    d.base = { description: n.description, body: n.body }; d.v = n.version;
    d.sent = d.theirs = d.maybe = undefined;
    return !more;
  }
  function row(h: Host, n: Note): HTMLElement {
    const key = `${h.id}/${n.id}`, open = opened === key, wait = waits(h, n), mine = yours(key, n);
    const head = button("", `note ${key}`, () => { opened = open ? "" : key; edits = ""; said = ""; draw(); }, "mem-row", { "aria-expanded": String(open) });
    head.append(el("span", "mem-kind", {}, kindOf(n.kind)), el("span", "mem-t", {}, ...whole([["", n.description]])), el("span", "mem-when", {}, facts(h, n, mine)));
    if (!open) return head;
    const d = edits === "note" ? drafts.get(key) : undefined;
    const box = el("div", "mem-more");
    if (d) {
      box.append(...words(key, d), el("div", "mem-acts", {},
        button("Save", `save ${key}`, () => {
          const patch = Object.fromEntries(FIELDS.filter((f) => changes(f, d, n)).map((f) => [f, d[f].trim()]));
          if (!Object.keys(patch).length) { drafts.delete(key); keep(key); edits = ""; return draw(); }
          if (!d.description.trim()) { said = "Say it in one line first."; return draw(); }
          d.sent = { description: d.description, body: d.body };
          return ask<{ note: Note; warn?: string }>(h.id, `save ${key}`, "memory.edit", { id: n.id, ...patch }, async (r) => {
            await memory.took(h.id, r.note);
            const all = saved(d, r.note);
            if (all && drafts.get(key) === d) drafts.delete(key);
            keep(key);
            if (all) { if (opened === key && edits === "note") edits = ""; } else return "Saved, but for what you typed since: save that too.";
            return `Saved.${also(r.warn)}`;
          }, n).then((r) => { if (r && "no" in r && r.unsure) d.maybe = d.sent; }).finally(() => { d.sent = undefined; if (drafts.get(key) === d) keep(key); });
        }, "btn primary", { disabled: !h.on || busy.has(`save ${key}`) }),
        button("Cancel", `cancel ${key}`, () => { drafts.delete(key); keep(key); edits = ""; draw(); }, "btn", { disabled: busy.has(`save ${key}`) })));
      return el("div", "mem-open", {}, head, box);
    }
    const before = wait === "confirm" ? ending(h, n) : null, checks = checksOf(n), hidden = [...written(n.description), ...written(n.body), ...written((n.triggers ?? []).join(" ")), ...checks.flatMap((c) => (c.kind === "file-exists" ? written(c.path) : []))].filter((x) => x.hidden).length;
    const about = [n.kind === "brief" && n.name ? `brief “${n.name}”${approvedNow(n) ? ", approved" : n.approved ? ", changed since you approved it" : ", not approved"}` : "", `for ${n.to ? `@${n.to}` : scopeWords(h, n.scope)}`, `by ${(wait && n.source?.conversation && o.agent(h.id, n.source.conversation)) || who(n)}${wait && h.id === EVERY && n.author.host ? ` on ${n.author.host}` : ""}`, when(n.updated), n.private ? "stays on that computer" : "", n.pr ? `${n.pr.repo}#${n.pr.number}` : "", n.triggers?.length ? `shown with: ${n.triggers.join(", ")}` : ""].filter(Boolean).join(" · ");
    const change = (label: string, what: { [k: string]: boolean | Ends["ends"] }, done: string, cls = "btn", real = false) => { const k = `${Object.keys(what)[0]} ${key}`; return button(label, k, (e) => { if (!real || e.isTrusted) return ask(h.id, k, "memory.change", { id: n.id, ...what }, async (r: { note: Note; warn?: string }) => { await memory.took(h.id, r.note); return done + also(r.warn); }, n); }, cls, { disabled: !h.on || busy.has(k) }); };
    const now = current(h, n), page = inPage(h, n);
    box.append(
      page ? el("p", "", {}, "This is for every agent on every computer. Change it under Every computer, once it's there.") : "",
      n.untrusted ? el("p", "", {}, `${h.name} didn't write this file: something else on it did. Agents don't take it as your word.`) : "",
      wait === "confirm" ? el("p", "", {}, ...(before ? ["An agent wants this to replace the note below it. That one holds until you keep this."] : ["An agent says you said this. Keep it, and agents there follow it as your word."]).flatMap((x) => whole([["", x]]))) : wait === "approve" ? el("p", "", {}, n.approved ? "Its words changed since you approved it: agents aren't given it until you approve it as it is now." : "Agents aren't given this brief until you approve it as it is.") : "",
      hidden ? el("p", "", {}, "Characters in it that don't show are written out here, like U+202E.") : "",
      ...(n.body || n.beside?.length ? noteText(key, n) : []),
      before ? el("div", "mem-old", {}, el("div", "mem-facts", {}, "Until now:"), el("div", "mem-was", {}, ...whole([["", before.description]])), before.body && el("div", "mem-all", {}, ...whole([["", before.body]]))) : "",
      ...(checks.length ? [el("p", "", {}, `${h.name} looks this up, and gives agents what it finds with the note:`), el("ul", "mem-checks", {}, ...checks.map((c) => el("li", "", {}, ...looksUp(c))))] : []),
      el("div", "mem-facts", {}, ...whole([["", about]])),
      el("div", "mem-acts", {},
        wait === "confirm" && change("Keep", { confirm: true, ...endsOf(h, n) }, "Kept: agents there follow it as your word.", "btn primary", true),
        wait === "approve" && change("Approve", { approve: true }, "Approved.", "btn primary", true),
        n.kind === "brief" && now && !page && approvedNow(n) && change("Take back the approval", { approve: false }, "Agents aren't given it any more."),
        ((now && !page) || mine) && button(mine ? "Continue editing" : "Edit", `edit ${key}`, () => { if (!drafts.has(key)) drafts.set(key, { description: n.description, body: n.body }); edits = "note"; draw(); win.find(`[data-key="line ${CSS.escape(key)}"]`)?.focus(); }, "btn", { disabled: !h.on }),
        now && !page && !n.untrusted && change(top(n) ? (n.pinned ? "Not at the top" : "Keep at the top") : n.pinned ? "Don't always give" : "Always give to agents", { pinned: !n.pinned }, n.pinned ? (top(n) ? "It's in its place by date again." : "Agents look it up when they need it, as the others.") : pinned(n), "btn", !n.pinned),
        !n.superseded_by && change(n.archived ? "Show to agents again" : wait && told(n) ? "Not what I said" : "Hide from agents", { archived: !n.archived }, n.archived ? "Agents find it again." : "Hidden: agents aren't given it and don't find it. It isn't deleted: tick “Also replaced and hidden” to find it.")));
    return el("div", "mem-open", {}, head, box);
  }

  // ---- a new one
  async function groups(host: string) {
    // (asked each time: groups come and go; the ones known are offered meanwhile)
    if (asking.has(host)) return;
    asking.add(host);
    const a = await memory.call<{ agents: { tags?: string[] }[] }>(host, "messages.list");
    if ("ok" in a) tags.set(host, [...new Set(a.ok.agents.flatMap((x) => x.tags ?? []))].sort());
    asking.delete(host);
    draw();
  }
  function start(host: string, text = "") {
    const first = text.split("\n").find((l) => l.trim())?.trim() ?? "";
    // (words already begun are kept: they're put after)
    const was = fresh(host);
    if (was && text && was.body !== text) was.body = was.body ? `${was.body}\n\n${text}` : text;
    else if (!was) drafts.set(`new ${host}`, { description: first.length > 200 ? cut(first, 160) : first, body: first === text && first.length <= 200 ? "" : text, kind: "decision", scope: home(host), replaces: "" });
    keep(`new ${host}`);
    freshOn = host; edits = "new"; opened = "";
    void groups(host);
  }
  /** The words begun, for another computer: they go there, but not over ones begun for it. */
  function moveTo(host: string) {
    const d = fresh();
    if (!d || host === freshOn) return;
    if (fresh(host)) said = `This is what you began for ${memory.get(host)?.name}. The other is still there, for ${memory.get(freshOn)?.name}.`;
    else { drafts.delete(`new ${freshOn}`); drafts.set(`new ${host}`, Object.assign(d, { scope: home(host), replaces: "" })); said = ""; keep(`new ${freshOn}`); keep(`new ${host}`); }
    freshOn = host;
    void groups(host);
  }
  function compose(d: Draft): HTMLElement {
    const hosts = memory.all(), h = memory.get(freshOn);
    if (!h) return el("p", "mem-none", {}, "None of your computers can keep it.");
    const key = `new ${h.id}`, saving = busy.has("keep new"), old = h.has === false;
    const pick = (k: string, value: string, opts: [string, string][], set: (v: string) => void) => { const s = el("select", "", { "data-key": k, disabled: saving }, ...opts.map(([v, l]) => el("option", "", { value: v }, l))); s.value = value; s.onchange = () => { set(s.value); keep(key); draw(); }; return s; };
    const mine = [...h.notes.values()].filter((n) => current(h, n) && n.kind === d.kind && n.scope === d.scope).sort((a, b) => b.updated - a.updated);
    // (its notes not read yet, as after the page was loaded again: what was chosen stays)
    if (h.has && d.replaces && !mine.some((n) => n.id === d.replaces)) { d.replaces = ""; keep(key); }
    // (a group none is in any more: still what was chosen, and said)
    const groupsThere = tags.get(h.id) ?? [], was = d.scope!.startsWith("group:") && !groupsThere.includes(d.scope!.slice(6)) ? d.scope!.slice(6) : "";
    const save = () => {
      if (!d.description.trim()) { said = "Say it in one line first."; draw(); win.find('[data-key="line new"]')?.focus(); return; }
      d.sent = { description: d.description, body: d.body };
      return ask<{ note: Note; warn?: string }>(h.id, "keep new", "memory.write", { kind: d.kind, scope: d.scope, description: d.description.trim(), body: d.body, ...(d.replaces ? { replaces: d.replaces } : {}) }, async (r) => {
        await memory.took(h.id, r.note);
        const all = saved(d, r.note), here = edits === "new" && freshOn === h.id;
        drafts.delete(key); keep(key);
        if (here) edits = "";
        if (all) return `Kept ${h.id === EVERY ? "for every agent" : `on ${h.name}`}.${r.warn ? ` Note: ${r.warn}.` : ""}`;
        // (typed while it was being kept: a change to the note it is now)
        const id = `${h.id}/${r.note.id}`;
        const more: Draft = { description: d.description, body: d.body, base: d.base, v: r.note.version }, w = writers.get(d);
        drafts.set(id, more);
        // (in the same box, where the caret may be)
        if (w) { writers.delete(d); w.d = more; w.key = id; writers.set(more, w); }
        keep(id);
        if (here) { edits = "note"; opened = id; query = kind = ""; if (only !== h.id) only = ""; }
        return `Kept ${h.id === EVERY ? "for every agent" : `on ${h.name}`}, but for what you typed since: save that too.`;
      }).finally(() => { d.sent = undefined; });
    };
    return el("section", "mem-new", {}, ...words("new", d),
      el("div", "mem-picks", {},
        field("What it is", pick("kind new", d.kind!, [["decision", "A decision of mine"], ["profile", "About me"], ["fact", "A fact"]], (v) => { d.kind = v; d.replaces = ""; })),
        h.id !== EVERY && (hosts.length > 2 || old) && field("Computer", pick("host new", h.id, hosts.filter((x) => x.id !== EVERY).map((x) => [x.id, x.has === false || x.needs ? `${x.name} (needs an update)` : x.on ? x.name : `${x.name} (${x.coming || "offline"})`]), moveTo)),
        field("For", pick("scope new", d.scope!, h.id === EVERY ? [["global", "Every agent on every computer"], ...hosts.filter((x) => x.id !== EVERY && x.has).map((x): [string, string] => [`to ${x.id}`, `Every agent on ${x.name}`])] : [...(memory.get(EVERY) ? [[`to ${EVERY}`, "Every agent on every computer"] as [string, string]] : []), ["host", `Every agent on ${h.name}`], ...groupsThere.map((t): [string, string] => [`group:${t}`, cap(calledScope(`group:${t}`)!)]), ...(was ? [[d.scope!, `${cap(calledScope(d.scope!)!)} (no agent is in it now)`] as [string, string]] : [])], (v) => { if (v.startsWith("to ")) moveTo(v.slice(3)); else { d.scope = v; d.replaces = ""; } })),
        // (there from the start, so that Remember doesn't move away under a click as the notes come)
        field("Instead of", pick("replaces new", d.replaces!, [["", "Nothing: it's new"], ...(d.replaces && !mine.some((n) => n.id === d.replaces) ? [[d.replaces, "The note you chose (its words aren't here yet)"] as [string, string]] : []), ...mine.map((n): [string, string] => [n.id, written(cut(n.description, 80)).map((x) => x.text).join("")])], (v) => { d.replaces = v; }))),
      el("div", "mem-acts", {}, button("Remember", "keep new", save, "btn primary", { disabled: old || saving }), button("Cancel", "drop new", () => { drafts.delete(key); keep(key); edits = ""; draw(); }, "btn", { disabled: saving })));
  }

  // ---- what changed
  function entry(h: Host, e: Entry): HTMLElement {
    const key = `${h.id}/${e.id}`, lines = e.changes.flatMap((c) => (["description", "body"] as const).flatMap((f) => (c.before && c.after && c.before[f] !== c.after[f] ? [el("div", "mem-text", { "data-scroll": `log ${key} ${f}`, tabIndex: 0 }, el("del", "", {}, ...whole([["", c.before[f]]])), "\n", el("ins", "", {}, ...whole([["", c.after[f]]])))] : [])));
    const line = e.changes.map((c) => c.after?.description ?? c.before?.description).filter(Boolean).join("; ");
    return el("div", "mem-log", {}, el("div", "", {}, el("span", "mem-t", {}, ...whole([["", cut(line || e.summary, 140)]])), el("span", "mem-when", {}, `${e.action === "undo" ? "put back" : e.by === "gardener" ? "tidied" : "edited"}${e.undone ? ", undone" : ""} · ${memory.all().length > 1 ? `${h.name} · ` : ""}${ago(e.at)}`)), ...lines,
      !e.undone && !e.undoes && !e.changes[e.action === "import" ? "every" : "some"]((c) => c.after && inPage(h, c.after)) && el("div", "mem-acts", {}, button("Undo", `undo ${key}`, () => ask(h.id, `undo ${key}`, "memory.undo", { entry: e.id }, (r: { warn?: string }) => `Put back as it was.${also(r.warn)}`), "btn", { disabled: !h.on || busy.has(`undo ${key}`) })));
  }

  function found(): { h: Host; n: Note }[] {
    const w = query.toLowerCase().split(/\s+/).filter(Boolean);
    return memory.all().filter((h) => !only || h.id === only).flatMap((h) => [...h.notes.values()].map((n) => ({ h, n })))
      .filter(({ h, n }) => (!about || n.scope === about) && (!kind || n.kind === kind) && (old || current(h, n) || yours(`${h.id}/${n.id}`, n)) && (!w.length || (() => { const t = `${n.description}\n${n.body}\n${n.scope}\n${n.name ?? ""}\n${n.id}`.toLowerCase(); return w.every((x) => t.includes(x)); })()))
      .sort((a, b) => Number(!!b.n.pinned) - Number(!!a.n.pinned) || b.n.updated - a.n.updated);
  }
  /** The notes as a file of the person's own: a backup, or to take to another site. Everything of them, the replaced and
   *  hidden too, each with its host; `recent`: what was made or changed in the last week. */
  async function download(recent: boolean) {
    // (the hosts shown as it's pressed, whichever are by the time their notes are read)
    const on = only, which = () => memory.all().filter((h) => !on || h.id === on), what = recent ? "download recent" : "download all";
    // (one whose notes are being read, as just after it was away: with those)
    if (busy.has(what)) return;
    const reading = which().filter((h) => h.reading);
    if (reading.length) {
      busy.add(what); said = `Reading ${reading.map((h) => h.name).join(", ")}…`; draw();
      await Promise.race([Promise.all(reading.map((h) => memory.load(h.id))), new Promise((r) => setTimeout(r, 20_000))]);
      busy.delete(what);
    }
    const all = which(), not = all.filter((h) => !h.has).map((h) => h.name), hosts = all.filter((h) => h.has), since = Date.now() - RECENT, old = hosts.filter((h) => !h.on || h.failed || h.reading).map((h) => h.name);
    const notes = hosts.flatMap((h) => [...h.notes.values()].filter((n) => !recent || n.updated >= since).sort((a, b) => b.updated - a.updated).map(({ asApproved: _, ...n }) => ({ on: h.name, ...n })));
    const day = new Date(), two = (x: number) => String(x).padStart(2, "0"), name = `memory-${recent ? "recent-" : ""}${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}.json`;
    const stay = notes.filter((n) => n.private).length, missing = `${not.length ? ` Not in it, as their notes couldn't be read: ${not.join(", ")}.` : ""}${old.length ? ` As they last were: ${old.join(", ")}.` : ""}`;
    if (!notes.length) { said = `${recent ? "No note was made or changed in the last 7 days." : "No notes to download."}${missing}`; return draw(); }
    const url = URL.createObjectURL(new Blob([JSON.stringify({ format: "sagebrush-memory", version: 1, made: day.toISOString(), notes }, null, 1)], { type: "application/json" })), a = el("a", "", { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    said = `${notes.length.toLocaleString("en")} ${notes.length === 1 ? "note" : "notes"} in ${name}.${stay ? ` ${stay === 1 ? "One is" : `${stay} are`} marked to stay on ${stay === 1 ? "its" : "their"} computer: keep the file to yourself.` : ""}${missing}`;
    draw();
  }
  /** Whether its notes are being read for the first time. */
  const reads = (h: Host) => h.on && !h.failed && h.has === undefined;
  /** What a computer that can't show its notes says. (A close that gave no words has only a number, which says nothing.) */
  const trouble = (h: Host) => (h.has === false ? `${h.name} runs an older Sagebrush, which has no memory to show. Update it there.` : h.needs ? `${h.needs}${h.has ? " Its notes are as they last were." : ""}` : !h.on && h.coming ? `${h.name}: ${h.coming}${h.has ? " Its notes are as they last were." : ""}` : !h.on ? `${h.name} isn't connected${h.failed && !/^closed \(\d+\)$/.test(h.failed) ? ` (${h.failed})` : ""}.${h.has ? " Its notes are as they last were." : ""}` : h.failed ? `${h.name} didn't answer: ${h.failed}.` : reads(h) ? `Reading ${h.name}…` : h.trouble ? `${h.name}: ${h.trouble}.` : null);
  function body(): Kid[] {
    const hosts = memory.all(), troubles = (quiet = false) => hosts.flatMap((h) => { const x = quiet && reads(h) ? null : trouble(h); return x ? [el("p", "mem-none", {}, x, h.on && h.failed && h.has !== false && button("Try again", `again ${h.id}`, () => { h.failed = undefined; void memory.load(h.id); draw(); }, "mem-again"), h.needs && button("How to update", `update ${h.id}`, () => o.update(h.id), "mem-again"))] : []; }), say = troubles();
    // (a browser's first look: some may be on hosts it hasn't been told of)
    const untold = o.untold();
    if (untold) say.unshift(el("p", "mem-none", {}, untold));
    const showMore = (n: number) => n > more && button(`Show more (${(n - more).toLocaleString("en")})`, "more", () => { more += SHOWN; draw(); });
    // (words begun, each with its computer; and new ones, for the computer shown)
    const begun = hosts.filter((h) => fresh(h.id)), next = only || (hosts.find((h) => h.on && h.has) ?? hosts[0])?.id || "";
    const begin = (host: string) => { start(host); draw(); win.find('[data-key="line new"]')?.focus(); };
    if (log) {
      const all = hosts.flatMap((h) => (h.log ?? []).map((e) => ({ h, e }))).sort((a, b) => b.e.at - a.e.at);
      return [...say, ...hosts.filter((h) => h.on && h.has && !h.log).map((h) => el("p", "mem-none", {}, h.logFailed ? `${h.name} didn't answer: ${h.logFailed}` : `Reading what changed on ${h.name}…`)), ...all.slice(0, more).map(({ h, e }) => entry(h, e)), showMore(all.length),
        all.length <= more && hosts.filter((h) => h.older).map((h) => `${h.name} has older changes than these, which aren't shown.`).map((x) => el("p", "mem-none", {}, x)), hosts.every((h) => h.log && !h.log.length) && el("p", "mem-none", {}, "No note's words were changed.")].flat();
    }
    const d = edits === "new" ? fresh() : undefined;
    // (which notes are being read isn't said over the words begun: a line that goes a moment later would move the button)
    if (d) return [...troubles(true), compose(d)];
    if (upload.on()) return [...say, ...upload.body()];
    const find = el("input", "", { type: "search", placeholder: "Find a note", value: query, "aria-label": "Find a note", "data-key": "find" });
    find.oninput = () => { query = find.value; more = SHOWN; draw(); };
    const kinds = el("select", "", { "aria-label": "Kind", "data-key": "kind" }, el("option", "", { value: "" }, "Every kind"), ...KINDS.map(([v, , l]) => el("option", "", { value: v }, l)));
    kinds.value = kind; kinds.onchange = () => { kind = kinds.value; draw(); };
    const place = hosts.length > 1 && el("select", "", { "aria-label": "Computer", "data-key": "only" }, el("option", "", { value: "" }, "All notes"), ...hosts.map((h) => el("option", "", { value: h.id }, h.id === EVERY ? "For every computer" : h.name)));
    if (place) { place.value = only; place.onchange = () => { only = place.value; draw(); }; }
    const box = el("input", "", { type: "checkbox", checked: old, "data-key": "old" });
    box.onchange = () => { old = box.checked; draw(); };
    // (the new ones of the computers and the group shown, whatever is looked for)
    const news = memory.all().filter((h) => !only || h.id === only).flatMap((h) => [...h.notes.values()].filter((n) => !about || n.scope === about).map((n) => ({ h, n }))).filter(isNew), few = waitsFor.only(news);
    const all = found().filter((x) => !few || isNew(x));
    return [
      ...waitsFor.line(news),
      el("div", "mem-tools", {}, find, kinds, place, el("label", "", {}, box, "Also replaced and hidden")),
      el("div", "mem-acts", {}, !fresh(next) && button("Remember something…", "new", () => begin(next)),
        ...begun.map((h) => button(`Draft: ${firstLine(fresh(h.id)!)}${hosts.length > 1 ? ` (${h.name})` : ""}`, `go ${h.id}`, () => begin(h.id))),
        button("Download all", "download all", () => download(false)), button("Download recent", "download recent", () => download(true), "btn", { title: "Notes made or changed in the last 7 days" }), button("Upload…", "upload", () => upload.choose(only), "btn", { title: "Notes from a file that Download made" }),
        button("What changed", "log", () => { log = true; said = ""; more = SHOWN; logged.clear(); readLogs(); draw(); win.top(); })),
      about && el("div", "mem-acts", {}, el("span", "", { style: "align-self: center" }, `Only what is for ${calledScope(about) ?? "all"}`), button("Show all notes", "all of them", () => { about = ""; draw(); win.find('[data-key="find"]')?.focus(); })),
      ...say, ...memory.extra(),
      all.length > 0 && el("section", "", {}, ...all.slice(0, more).map(({ h, n }) => row(h, n))),
      showMore(all.length),
      // (not while one shown here is still being reached or read, which is said above: it may have some)
      !all.length && (!untold || query || kind || only || about) && hosts.some((h) => h.has) && !hosts.some((h) => (!only || h.id === only) && h.has === undefined && !h.failed && (h.on || h.coming)) && el("p", "mem-none", {}, about && !query && !kind && !only ? "No notes for it yet. Its agents keep them as they work." : query || kind || only || about ? "No note matches." : "No notes yet. Agents keep them as they work; Remember on one of your messages keeps your own words."),
      ...memory.foot(),
    ];
  }

  /** A computer forgotten takes along what was said of it, and what was typed over its notes. */
  let drawnHosts: string[] = [];
  function left() {
    const now = memory.all().map((h) => h.id), gone = drawnHosts.filter((id) => !now.includes(id));
    for (const id of now) if (!drawnHosts.includes(id)) back(id);
    if (gone.length) said = "";
    upload.left();
    // (the list was of that one alone, and with one left there's nothing to choose from)
    if (gone.includes(only)) only = "";
    for (const m of [drafts, tags]) for (const k of [...m.keys()]) if (gone.some((id) => k === id || k === `new ${id}` || k.startsWith(`${id}/`))) { m.delete(k); unkept.delete(k); }
    guard();
    // (a note for every host, which the page has too from now on: what's typed for it goes along)
    const own = memory.get(EVERY);
    if (own) for (const [k, d] of [...drafts]) {
      const id = k.slice(k.indexOf("/") + 1), h = memory.get(hostIn(k)), n = own.notes.get(id), to = `${EVERY}/${id}`;
      if (k.startsWith("new ") || k === to || !h?.has || h.notes.has(id) || !n || d.sent || drafts.has(to)) continue;
      drafts.delete(k); drafts.set(to, d);
      if (d.base) keep(to); else beside(to, d, n);
      keep(k);
      const w = writers.get(d);
      if (w) w.key = to;
      if (opened === k) opened = to;
    }
    if (edits === "new" && !fresh()) edits = "";
    drawnHosts = now;
  }
  const win = makeWindow({
    label: "Memory",
    sig: () => { left(); return JSON.stringify([o.untold(), query, kind, only, about, old, opened, edits, log, said, more, freshOn, [...drafts].map(([k, d]) => [k, d.kind, d.scope, d.replaces]), [...busy], [...tags], Math.floor(Date.now() / 60_000), memory.extra().map((e) => e.textContent), upload.sig(), waitsFor.sig(),
      memory.all().map((h) => [h.id, h.name, h.on, h.coming, h.needs, h.has, h.failed, h.logFailed, h.log?.map((e) => [e.id, e.undone]), [...h.notes.values()].map((n) => `${n.id} ${n.version}`)])]); },
    title: () => (log || edits === "new" ? [button("‹ All", "all", () => { log = false; edits = ""; said = ""; more = SHOWN; draw(); win.find("[data-key='find']")?.focus(); }, "win-back", { "aria-label": "All notes" }), el("span", "", {}, log ? "What changed" : "Remember")] : upload.on() ? ["Upload notes"] : ["Memory"]),
    body, said: () => said,
    drawn: (was) => {
      // (typed on while a new note was being kept: it's a change to that note now, and the caret goes along)
      const m = /^(text|line) new$/.exec(was ?? "");
      if (m && edits === "note") { const e = win.find(`[data-key="${m[1]} ${CSS.escape(opened)}"]`); if (e && document.activeElement !== e) { e.focus({ preventScroll: true }); if (e instanceof HTMLInputElement) e.setSelectionRange(e.value.length, e.value.length); } }
      sweep();
    },
    closed: () => { said = ""; upload.close(); waitsFor.closed(); sweep(); },
  });
  const draw = win.draw;
  const waitsFor = openWaiting({ memory, draw: () => draw(), busy, button, clear: () => { query = kind = ""; } });
  const upload = openUpload({ memory, draw, say: (words) => { said = words; }, button });
  /** What changed, asked of each computer once it's there (and once again after it was away). */
  function readLogs() { for (const h of memory.all()) if (!h.on) logged.delete(h.id); else if (h.has && !logged.has(h.id)) { logged.add(h.id); void memory.log(h.id); } }
  return {
    shown: () => win.shown,
    open(w) {
      only = w?.host ?? ""; about = w?.scope ?? ""; log = false; said = ""; query = kind = ""; old = false; more = SHOWN; edits = "";
      memory.sync(true);
      if (w?.fresh) { upload.close(); start(w.fresh.host, w.fresh.text); }
      win.open();
      if (w?.fresh) win.find('[data-key="line new"]')?.focus();
    },
    changed() { left(); if (log) readLogs(); draw(); },
    gone() { upload.gone(); waitsFor.closed(); drafts.clear(); sweep(); unkept.clear(); guard(); drawnHosts = []; tags.clear(); logged.clear(); opened = query = said = ""; edits = ""; win.close(); },
  };
}
