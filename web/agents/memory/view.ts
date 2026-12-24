// The memory of the person's computers as they see it (page/memory.ts opens it): what agents there keep and read, in one
// list over all of them. First what holds only once the person says so: a decision an agent passed on, a brief. A line
// opens its note, whole, with what the person can do with it: confirm, change its words, pin it, put it away. Their own
// words are kept from here too, or from one of their messages (Remember). Each change to a note's words can be undone.
//
// - A note's text may be an agent's: it's text, never markup, and what doesn't show in it is written out. What puts it in
//   every agent's instructions (confirm, approve, pin) is pressed under the whole of it, by the person and not a script.
// - Words being typed stay till they're kept or thrown away: through a change of the list, and the window closed.
import { cut, el, type Kid, makeWindow, type Props, when, ago, whole, written } from "../window/window";
import type { Answer } from "../window/computers";
import { current, type Entry, type Host, type Memory, type Note, waits } from "./data";
import css from "./memory.css" with { type: "text" };

export type ViewOptions = { memory: Memory };
/** Words of the person's to keep: from a message of theirs, or none yet. */
export type Fresh = { host: string; text: string };
export type View = { open(where?: { host?: string; fresh?: Fresh }): void; changed(): void; gone(): void };

const KINDS: [string, string, string][] = [["decision", "decision", "Decisions"], ["profile", "about you", "About you"], ["fact", "fact", "Facts"], ["lesson", "lesson", "Lessons"], ["procedure", "how-to", "How-tos"], ["task", "task", "Tasks"], ["handoff", "handoff", "Handoffs"], ["brief", "brief", "Briefs"]];
const kindOf = (k: string) => KINDS.find((x) => x[0] === k)?.[1] ?? k;
type Draft = { description: string; body: string; kind?: string; scope?: string; replaces?: string };
const SHOWN = 200;

export function mountMemory(o: ViewOptions): View {
  const { memory } = o;
  if (!document.getElementById("memory-css")) document.head.append(el("style", "", { id: "memory-css" }, css));
  let query = "", kind = "", only = "", old = false, opened = "", edits: "note" | "new" | "" = "", log = false, said = "", more = SHOWN, freshOn = "";
  /** what's typed: a note's new words by "<computer>/<id>", a new one's by "new" */
  const drafts = new Map<string, Draft>(), busy = new Set<string>(), tags = new Map<string, string[]>();

  const button = (label: string, key: string, run: (e: MouseEvent) => unknown, cls = "btn", props: Props = {}) => { const b = el("button", cls, { type: "button", "data-key": key, disabled: busy.has(key), ...props }, label); b.onclick = (e) => { e.stopPropagation(); void run(e); }; return b; };
  async function ask<T>(host: string, key: string, method: string, params: unknown, done: (r: T) => string) {
    if (busy.has(key)) return;
    busy.add(key); said = ""; draw();
    let r: Answer<T>;
    try { r = await memory.call<T>(host, method, params); } finally { busy.delete(key); }
    // (what the computer changed comes by itself, memory.note; no answer: it's read again)
    // (forgotten meanwhile: nothing more of it is said)
    if (!memory.get(host)) said = ""; else if ("ok" in r) said = done(r.ok); else { said = r.no; if (r.unsure) void memory.load(host); }
    if (memory.get(host)?.log) void memory.log(host);
    draw();
  }
  const scopeWords = (h: Host, s: string) => (s === "global" ? "every computer" : s === "host" ? h.name : s.startsWith("group:") ? `group ${s.slice(6)} on ${h.name}` : s);
  const who = (n: Note) => (n.untrusted ? "not written by its host" : n.author.by === "person" ? "you" : n.from ? `@${n.from}` : "an agent");
  const field = (label: string, input: HTMLElement) => el("label", "mem-field", {}, el("span", "", {}, label), input);

  // ---- a note
  function words(key: string, d: Draft): HTMLElement[] {
    const line = el("input", "", { type: "text", value: d.description, maxLength: 200, "data-key": `line ${key}` }), text = el("textarea", "", { value: d.body, rows: 7, "data-key": `text ${key}`, "data-scroll": `text ${key}` });
    line.oninput = () => { d.description = line.value; }; text.oninput = () => { d.body = text.value; };
    return [field("In one line", line), field("The rest", text)];
  }
  function row(h: Host, n: Note): HTMLElement {
    const key = `${h.id}/${n.id}`, open = opened === key, wait = waits(h, n);
    const head = button("", `note ${key}`, () => { opened = open ? "" : key; edits = ""; said = ""; draw(); }, "mem-row", { "aria-expanded": String(open) });
    head.append(el("span", "mem-kind", {}, kindOf(n.kind)), el("span", "mem-t", {}, ...whole([["", n.description]])), el("span", "mem-when", {}, [n.pinned && "pinned", n.superseded_by ? "replaced" : n.archived && "put away", memory.all().length > 1 && h.name, ago(n.updated)].filter(Boolean).join(" · ")));
    if (!open) return head;
    const d = edits === "note" ? drafts.get(key) : undefined;
    const box = el("div", "mem-more");
    if (d) {
      box.append(...words(key, d), el("div", "mem-acts", {},
        button("Save", `save ${key}`, () => {
          const patch = { ...(d.description.trim() !== n.description ? { description: d.description.trim() } : {}), ...(d.body.trim() !== n.body ? { body: d.body } : {}) };
          if (!Object.keys(patch).length) { drafts.delete(key); edits = ""; return draw(); }
          if (!d.description.trim()) { said = "Say it in one line first."; return draw(); }
          return ask<{ warn?: string }>(h.id, `save ${key}`, "memory.edit", { id: n.id, ...patch }, (r) => { drafts.delete(key); edits = ""; return `Saved.${r.warn ? ` ${r.warn[0].toUpperCase()}${r.warn.slice(1)}.` : ""}`; });
        }, "btn primary", { disabled: !h.on || busy.has(`save ${key}`) }),
        button("Cancel", `cancel ${key}`, () => { drafts.delete(key); edits = ""; draw(); })));
      return el("div", "mem-open", {}, head, box);
    }
    const before = n.replaces ? h.notes.get(n.replaces) : undefined, hidden = [...written(n.description), ...written(n.body)].filter((x) => x.hidden).length;
    const facts = [n.kind === "brief" && n.name ? `brief “${n.name}”${n.approved ? ", approved" : ", not approved"}` : "", `for ${n.to ? `@${n.to}` : scopeWords(h, n.scope)}`, `by ${who(n)}`, when(n.updated), n.private ? "stays on that computer" : "", n.pr ? `${n.pr.repo}#${n.pr.number}` : "", n.triggers?.length ? `shown with: ${n.triggers.join(", ")}` : ""].filter(Boolean).join(" · ");
    const change = (label: string, what: Record<string, boolean>, done: string, cls = "btn", real = false) => { const k = `${Object.keys(what)[0]} ${key}`; return button(label, k, (e) => { if (!real || e.isTrusted) return ask(h.id, k, "memory.change", { id: n.id, ...what }, () => done); }, cls, { disabled: !h.on || busy.has(k) }); };
    const now = current(n);
    box.append(
      n.untrusted ? el("p", "", {}, `${h.name} didn't write this file: something else on it did. Agents don't take it as your word.`) : "",
      wait === "confirm" ? el("p", "", {}, before && !before.superseded_by ? `An agent wants this to replace “${cut(before.description, 100)}”. That one holds until you confirm this.` : "An agent says you said this. Confirm it, and agents there follow it as your word.") : wait === "approve" ? el("p", "", {}, "Agents aren't given this brief until you approve it as it is.") : "",
      hidden ? el("p", "", {}, "Characters in it that don't show are written out here, like U+202E.") : "",
      n.body ? el("div", "mem-text", { tabIndex: 0, "data-scroll": `body ${key}`, "data-key": `body ${key}`, role: "region", "aria-label": "The note" }, ...whole([["", n.body]])) : "",
      el("div", "mem-facts", {}, facts),
      el("div", "mem-acts", {},
        wait === "confirm" && change("Confirm", { confirm: true }, "Confirmed: agents there follow it as your word.", "btn primary", true),
        wait === "approve" && change("Approve", { approve: true }, "Approved.", "btn primary", true),
        n.kind === "brief" && now && n.approved && change("Take back the approval", { approve: false }, "Agents aren't given it any more."),
        now && button("Edit", `edit ${key}`, () => { if (!drafts.has(key)) drafts.set(key, { description: n.description, body: n.body }); edits = "note"; draw(); win.find(`[data-key="line ${CSS.escape(key)}"]`)?.focus(); }, "btn", { disabled: !h.on }),
        now && !n.untrusted && change(n.pinned ? "Unpin" : "Pin", { pinned: !n.pinned }, n.pinned ? "Unpinned." : "Pinned: agents there always have it.", "btn", !n.pinned),
        !n.superseded_by && change(n.archived ? "Bring back" : "Put away", { archived: !n.archived }, n.archived ? "Back." : "Put away: agents don't see it, and you can bring it back.")));
    return el("div", "mem-open", {}, head, box);
  }

  // ---- a new one
  async function groups(host: string) {
    if (tags.has(host)) return;
    tags.set(host, []);
    const a = await memory.call<{ agents: { tags?: string[] }[] }>(host, "messages.list");
    if ("ok" in a) tags.set(host, [...new Set(a.ok.agents.flatMap((x) => x.tags ?? []))].sort()); else tags.delete(host);
    draw();
  }
  function start(host: string, text = "") {
    const first = text.split("\n").find((l) => l.trim())?.trim() ?? "";
    // (words already begun are kept: they're put after)
    const was = drafts.get("new");
    if (was && text && was.body !== text) was.body = was.body ? `${was.body}\n\n${text}` : text;
    else if (!was) drafts.set("new", { description: cut(first, 160), body: first === text ? "" : text, kind: "decision", scope: "host", replaces: "" });
    freshOn = host; edits = "new"; opened = "";
    void groups(host);
  }
  function compose(): HTMLElement {
    const d = drafts.get("new")!, hosts = memory.all().filter((h) => h.has !== false), h = hosts.find((x) => x.id === freshOn) ?? hosts[0];
    if (!h) return el("p", "mem-none", {}, "None of your computers can keep it.");
    const pick = (key: string, value: string, opts: [string, string][], set: (v: string) => void) => { const s = el("select", "", { "data-key": key }, ...opts.map(([v, l]) => el("option", "", { value: v }, l))); s.value = value; s.onchange = () => { set(s.value); draw(); }; return s; };
    const mine = [...h.notes.values()].filter((n) => current(n) && n.kind === d.kind && n.scope === d.scope).sort((a, b) => b.updated - a.updated);
    if (d.replaces && !mine.some((n) => n.id === d.replaces)) d.replaces = "";
    const save = () => {
      if (!d.description.trim()) { said = "Say it in one line first."; draw(); win.find('[data-key="line new"]')?.focus(); return; }
      return ask<{ warn?: string }>(h.id, "keep new", "memory.write", { kind: d.kind, scope: d.scope, description: d.description.trim(), body: d.body, ...(d.replaces ? { replaces: d.replaces } : {}) }, (r) => { drafts.delete("new"); edits = ""; return `Kept on ${h.name}.${r.warn ? ` Note: ${r.warn}.` : ""}`; });
    };
    return el("section", "mem-new", {}, ...words("new", d),
      el("div", "mem-picks", {},
        field("What it is", pick("kind new", d.kind!, [["decision", "A decision of mine"], ["profile", "About me"], ["fact", "A fact"]], (v) => { d.kind = v; })),
        hosts.length > 1 && field("Computer", pick("host new", h.id, hosts.map((x) => [x.id, x.name]), (v) => { freshOn = v; d.scope = "host"; void groups(v); })),
        field("For", pick("scope new", d.scope!, [["host", `Every agent on ${h.name}`], ...(tags.get(h.id) ?? []).map((t): [string, string] => [`group:${t}`, `Group ${t}`])], (v) => { d.scope = v; })),
        mine.length > 0 && field("Instead of", pick("replaces new", d.replaces!, [["", "Nothing: it's new"], ...mine.slice(0, 200).map((n): [string, string] => [n.id, cut(n.description, 80)])], (v) => { d.replaces = v; }))),
      el("div", "mem-acts", {}, button("Remember", "keep new", save, "btn primary"), button("Throw away", "drop new", () => { drafts.delete("new"); edits = ""; draw(); })));
  }

  // ---- what changed
  function entry(h: Host, e: Entry): HTMLElement {
    const key = `${h.id}/${e.id}`, lines = e.changes.flatMap((c) => (["description", "body"] as const).flatMap((f) => (c.before && c.after && c.before[f] !== c.after[f] ? [el("div", "mem-text", { "data-scroll": `log ${key} ${f}`, tabIndex: 0 }, el("del", "", {}, ...whole([["", c.before[f]]])), "\n", el("ins", "", {}, ...whole([["", c.after[f]]])))] : [])));
    const line = e.changes.map((c) => c.after?.description ?? c.before?.description).filter(Boolean).join("; ");
    return el("div", "mem-log", {}, el("div", "", {}, el("span", "mem-t", {}, cut(line || e.summary, 140)), el("span", "mem-when", {}, `${e.action === "undo" ? "put back" : e.by === "gardener" ? "tidied" : "edited"}${e.undone ? ", undone" : ""} · ${memory.all().length > 1 ? `${h.name} · ` : ""}${ago(e.at)}`)), ...lines,
      !e.undone && !e.undoes && el("div", "mem-acts", {}, button("Undo", `undo ${key}`, () => ask(h.id, `undo ${key}`, "memory.undo", { entry: e.id }, () => "Put back as it was."), "btn", { disabled: !h.on || busy.has(`undo ${key}`) })));
  }

  function found(): { h: Host; n: Note }[] {
    const w = query.toLowerCase().split(/\s+/).filter(Boolean);
    return memory.all().filter((h) => !only || h.id === only).flatMap((h) => [...h.notes.values()].map((n) => ({ h, n })))
      .filter(({ n }) => (!kind || n.kind === kind) && (old || current(n)) && (!w.length || (() => { const t = `${n.description}\n${n.body}\n${n.scope}\n${n.name ?? ""}\n${n.id}`.toLowerCase(); return w.every((x) => t.includes(x)); })()))
      .sort((a, b) => Number(!!b.n.pinned) - Number(!!a.n.pinned) || b.n.updated - a.n.updated);
  }
  /** What a computer that can't show its notes says. */
  const trouble = (h: Host) => (h.has === false ? `${h.name} runs an older host program, which has no memory to show. Update it there.` : !h.on ? `${h.name} isn't connected${h.failed ? ` (${h.failed})` : ""}.${h.has ? " Its notes are as they last were." : ""}` : h.failed ? `${h.name} didn't answer: ${h.failed}.` : h.has === undefined ? `Reading ${h.name}…` : null);
  function body(): Kid[] {
    const hosts = memory.all(), say = hosts.map(trouble).filter((x): x is string => !!x).map((x) => el("p", "mem-none", {}, x));
    if (log) return [...say, ...hosts.flatMap((h) => (h.log ?? []).map((e) => ({ h, e }))).sort((a, b) => b.e.at - a.e.at).map(({ h, e }) => entry(h, e)), hosts.every((h) => h.log && !h.log.length) && el("p", "mem-none", {}, "No note's words were changed.")];
    if (edits === "new" && drafts.has("new")) return [...say, compose()];
    const find = el("input", "", { type: "search", placeholder: "Find a note", value: query, "aria-label": "Find a note", "data-key": "find" });
    find.oninput = () => { query = find.value; more = SHOWN; draw(); };
    const kinds = el("select", "", { "aria-label": "Kind", "data-key": "kind" }, el("option", "", { value: "" }, "Every kind"), ...KINDS.map(([v, , l]) => el("option", "", { value: v }, l)));
    kinds.value = kind; kinds.onchange = () => { kind = kinds.value; draw(); };
    const place = hosts.length > 1 && el("select", "", { "aria-label": "Computer", "data-key": "only" }, el("option", "", { value: "" }, "Every computer"), ...hosts.map((h) => el("option", "", { value: h.id }, h.name)));
    if (place) { place.value = only; place.onchange = () => { only = place.value; draw(); }; }
    const box = el("input", "", { type: "checkbox", checked: old, "data-key": "old" });
    box.onchange = () => { old = box.checked; draw(); };
    const all = found(), asks = all.filter(({ h, n }) => waits(h, n)), rest = all.filter(({ h, n }) => !waits(h, n));
    return [
      el("div", "mem-tools", {}, find, kinds, place, el("label", "", {}, box, "Also replaced and put away")),
      el("div", "mem-acts", {}, button(drafts.has("new") ? "Go on with what you began" : "Remember something…", "new", () => { if (drafts.has("new")) { edits = "new"; opened = ""; } else start(only || (hosts.find((h) => h.on && h.has) ?? hosts[0])?.id || ""); draw(); win.find('[data-key="line new"]')?.focus(); }), button("What changed", "log", () => { log = true; said = ""; for (const h of hosts) if (h.on && h.has) void memory.log(h.id); draw(); win.top(); })),
      ...say,
      asks.length > 0 && el("section", "", {}, el("h4", "", {}, "Waiting for you"), ...asks.map(({ h, n }) => row(h, n))),
      rest.length > 0 && el("section", "", {}, asks.length > 0 && el("h4", "", {}, "Kept"), ...rest.slice(0, more).map(({ h, n }) => row(h, n))),
      rest.length > more && button(`Show more (${(rest.length - more).toLocaleString("en")})`, "more", () => { more += SHOWN; draw(); }),
      !all.length && hosts.some((h) => h.has) && el("p", "mem-none", {}, query || kind || only ? "No note matches." : "No notes yet. Agents keep them as they work; Remember on one of your messages keeps your own words."),
    ];
  }

  /** A computer forgotten takes along what was said of it, and what was typed over its notes. */
  let drawnHosts: string[] = [];
  function left() {
    const now = memory.all().map((h) => h.id), gone = drawnHosts.filter((id) => !now.includes(id));
    if (gone.length) said = "";
    for (const m of [drafts, tags]) for (const k of [...m.keys()]) if (gone.some((id) => k === id || k.startsWith(`${id}/`))) m.delete(k);
    drawnHosts = now;
  }
  const win = makeWindow({
    label: "Memory",
    sig: () => { left(); return JSON.stringify([query, kind, only, old, opened, edits, log, said, more, freshOn, drafts.has("new"), drafts.get("new")?.kind, drafts.get("new")?.scope, drafts.get("new")?.replaces, [...busy], [...tags], Math.floor(Date.now() / 60_000),
      memory.all().map((h) => [h.id, h.name, h.on, h.has, h.failed, h.log?.map((e) => [e.id, e.undone]), [...h.notes.values()].map((n) => `${n.id} ${n.version}`)])]); },
    title: () => (log || edits === "new" ? [button("‹ All", "all", () => { log = false; edits = ""; said = ""; draw(); win.find("[data-key='find']")?.focus(); }, "win-back", { "aria-label": "All notes" }), el("span", "", {}, log ? "What changed" : "Remember")] : ["Memory"]),
    body, said: () => said,
    closed: () => { said = ""; },
  });
  const draw = win.draw;
  return {
    open(w) {
      only = w?.host ?? ""; log = false; said = ""; query = kind = ""; old = false; more = SHOWN; edits = "";
      memory.sync();
      if (w?.fresh) start(w.fresh.host, w.fresh.text);
      win.open();
      if (w?.fresh) win.find('[data-key="line new"]')?.focus();
    },
    changed: draw,
    gone() { drafts.clear(); tags.clear(); opened = query = said = ""; edits = ""; win.close(); },
  };
}
