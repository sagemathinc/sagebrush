// What can start the person's agents on its own, as the person sees it (page/activity.ts opens it): one window over all
// their computers. First what waits for them, a script or a prompt an agent proposed; then what runs now; then, for each
// computer, how much may wake its agents, what's held, and one line for each chat that has any. A chat's line opens that
// chat's own list: each watch, sensor and schedule, with what the person can do with it.
//
// - What an agent wrote is text, never markup, and what's approved is shown whole, as the computer has it: every line of
//   it, wrapped, with what doesn't show written out. Approve sends the sha of exactly what is shown; a proposal that
//   changes while it's being read folds, and has to be read again.
// - Approve takes the person's own click or key, never one made by a script on the page.
// - A computer that isn't connected is shown as it last was, with nothing to press; one too old to say so says that.
import { describeSchedule, nextAllowed } from "../../../host/src/sensors/schedule";
import type { Answer } from "../window/computers";
import type { Activity, Budget, Host, Item, Job, Proposal, Spec, Wait } from "./data";
import { asleep, awaits, ended, jobWords, pausedWords, foldOf, resting, says, runAt, waitOf, whatOf } from "./data";
import { folded, lineDiff } from "./diff";
import { ago, cut, el, type Kid, makeWindow, plural, type Props, whole, written } from "../window/window";
import { wakesPicture } from "./wakes-view";
import css from "./activity.css" with { type: "text" };

export type Running = { id: string; title: string; agent: string; /** its computer's name; none: this browser */ host?: string; /** the turn there, as that computer lists it */ turn?: string };
/** Something the person has open, or that runs: a notebook, a terminal, a whiteboard. */
export type Thing = {
  key: string; kind: "Notebooks" | "Terminals" | "Whiteboards"; title: string;
  /** what it does and where, in words; the chat it's beside; since when */
  words: string; chat?: string; at?: number;
  /** a dot: it runs now, or doesn't (none: it isn't said) */
  on?: boolean;
  open?: true;
  /** ends it, or what runs in it; `sure`: asked first */
  stop?: { label: string; title: string; sure?: string };
};
const KINDS: Thing["kind"][] = ["Notebooks", "Terminals", "Whiteboards"];
/** of the agents that stopped, this many are shown at first */
const FEW = 5;
export type ViewOptions = {
  activity: Activity;
  /** the notebooks, terminals and whiteboards there are */
  things: () => Thing[];
  openThing: (key: string) => void;
  /** what went wrong, if anything did; `label`: its button's words as they were pressed */
  stopThing: (key: string, label: string) => Promise<string | null>;
  /** the hosts asked anew which of them there are */
  look: () => void;
  /** the turns running now, on every computer and in this browser */
  running: () => Running[];
  /** the agents whose last turn didn't end well, the latest first: why in a few words, and what the provider said */
  stopped: () => { id: string; title: string; where: string; words: string; says: string; at: number; /** that it goes on by itself, and when */ then?: string }[];
  /** stops one: what went wrong, if anything did */
  stop: (r: Running) => Promise<string | null>;
  openChat: (id: string) => void;
  /** a computer's own window, at how many wakes a day are allowed (`paid`: for each chat on a paid model) */
  limit: (host: string, paid: boolean) => void;
  /** how a computer is updated */
  update?: (host: string) => void;
  /** a chat's name and its agent's, on its computer */
  chat: (host: string, conversation: string) => { title: string; agent: string } | null;
  /** a computer's chats, by name, the last used first */
  chats: (host: string) => { id: string; title: string }[];
  /** a message and a file with it, put in that chat's box (""; a new one's), not sent */
  write: (host: string, chat: string, prompt: string, name: string, text: string) => void;
  /** a script's text in colour: its parts, which join to it exactly */
  tokens: (code: string, language: string) => [string, string][];
};
/** A run of a sensor's, as its computer keeps it. */
type Run = { at: number; ms: number; woke: boolean; summary?: string; error?: string; by?: "person"; fresh?: true };
type Approved = { sha: string; at: number; spec: Spec };
export type Where = { host: string; conversation: string };
export type View = { open(where?: Where, sensor?: string): void; changed(): void; gone(): void };

const FILTER_OVER = 12;
/** Whether a schedule's words are of another time zone than this browser's. */
const elsewhere = (words: string) => { const z = /\(([\w+\-/:]+)\)$/.exec(words)?.[1]; return !!z && z !== Intl.DateTimeFormat().resolvedOptions().timeZone; };

export function mountActivity(o: ViewOptions): View {
  const { activity } = o;
  if (!document.getElementById("activity-css")) document.head.append(el("style", "", { id: "activity-css" }, css));
  let where: Where | null = null, filter = "";
  /** the proposal being read, with its sha; the row opened; what's asked to confirm */
  let reading: { key: string; sha: string } | null = null, opened = "", sure = "", menu = "";
  let timer: ReturnType<typeof setInterval> | undefined, clock: ReturnType<typeof setInterval> | undefined;
  /** when the first of the runs shown with the proposal being read is past; the computers last drawn */
  let due = Infinity, drawnHosts: string[] = [];
  /** what's under way, and what was last said */
  const busy = new Set<string>(), shownAll = new Set<string>();
  /** what was pressed whose answer never came, a proposal's with the version it was: it may have been done */
  const unsure = new Set<string>();
  let said = "";

  const button = (label: string, key: string, run: (e: MouseEvent) => unknown, cls = "btn", props: Props = {}) => { const b = el("button", cls, { type: "button", "data-key": key, disabled: busy.has(key), ...props }, label); b.onclick = (e) => { e.stopPropagation(); void run(e); }; return b; };
  const say = (text: string) => { said = text; draw(); };
  /** One thing asked of a computer: its button waits, what came of it is said, and its lists are asked for again. */
  async function ask<T>(host: string, key: string, method: string, params: unknown, done: (r: T) => string, what = key) {
    if (busy.has(key)) return;
    busy.add(key); unsure.delete(what); said = ""; draw();
    let r: Answer<T>;
    try { r = await activity.call<T>(host, method, params); } finally { busy.delete(key); }
    if ("no" in r && r.unsure) unsure.add(what);
    // (forgotten meanwhile: nothing more of it is said)
    said = !activity.get(host) ? "" : "ok" in r ? done(r.ok) : r.no;
    draw();
    await activity.load(host);
  }
  /** Something of a sensor's read when it's looked at: its last runs, or what the person approved. Gone when it's closed.
   *  One for the line that's open (`read`), one for the proposal being read, which is held against it (`was`); `of`: what
   *  it was read for (the last run; the computer's list as it was), read again once that's another. */
  type Read = { key: string; what: "runs" | "spec" | "was"; of: unknown; runs?: Run[]; approved?: Approved; no?: string; old?: true };
  let read: Read | null = null, was: Read | null = null;
  async function look(host: string, id: string, what: Read["what"], of: Read["of"]) {
    const now = () => (what === "was" ? was : read), had = now(), key = `${host}/${id}`;
    const mine: Read = { key, what, of, ...(had?.what === what && had.key === key ? { runs: had.runs, approved: had.approved } : {}) };
    if (what === "was") was = mine; else read = mine;
    const r = await activity.call<{ runs: Run[] } & Approved>(host, what === "runs" ? "sensor.runs" : "sensor.approved", { id });
    if (now() !== mine) return;
    if ("no" in r) { mine.no = r.no; mine.old = r.old; mine.runs = mine.approved = undefined; } else if (what === "runs") mine.runs = r.ok.runs; else mine.approved = r.ok;
    draw();
  }
  /** What was approved, read again once the computer's list came anew, even one that says the same: another version may be
   *  the approved one. */
  function again(x: Read | null) {
    const h = x && x.what !== "runs" && activity.all().find((y) => x.key.startsWith(`${y.id}/`));
    if (x && h && h.on && x.of !== h.items) queueMicrotask(() => { if (x === read || x === was) void look(h.id, x.key.slice(h.id.length + 1), x.what, h.items); });
  }
  const titleOf = (host: string, conversation: string) => o.chat(host, conversation)?.title ?? "a chat that isn't in your list";
  const agentOf = (host: string, conversation: string) => o.chat(host, conversation)?.agent ?? "its agent";

  // ---- a proposal
  const words = (s: Proposal["spec"]) => { try { return describeSchedule(s.schedule); } catch { return "on a schedule this page can't read"; } };
  /** When it runs, were it approved now: by the computer's own rule, from the last run of the one it replaces on. */
  function runsOf(p: Proposal): string {
    const out: number[] = [];
    try { for (let t = Date.now(), slot = p.slot; out.length < 3; ) { const n = nextAllowed(p.spec, slot, t); if (n === null || !(n > t)) break; out.push(n); t = slot = n; } } catch {}
    due = out[0] ?? Infinity;
    return `${words(p.spec)}${out.length ? `; next${elsewhere(words(p.spec)) ? ", in your time:" : ""} ${out.map(runAt).join("; ")}` : ""}`;
  }
  /** (a run shown is past: the words alone are said anew, what's read under them stays as it is) */
  function tick() {
    const e = Date.now() >= due && reading && win.find("[data-runs]"), p = e && activity.all().flatMap((h) => h.proposals.filter((x) => key(h, x) === reading!.key && x.sha === reading!.sha))[0];
    if (e && p) e.textContent = runsOf(p);
  }
  /** Why the version approved before doesn't run, if it's paused itself. */
  const oldPaused = (h: Host, id: string) => { const s = h.items.find((i) => i.id === id)?.state ?? ""; return s.startsWith("paused: ") ? s.slice(8) : ""; };
  function codeOf(id: string, s: Spec): HTMLElement {
    const text = s.kind === "script" ? s.script : s.prompt, pre = el("pre", "win-code", { tabIndex: 0, "data-scroll": `code ${id}`, "aria-label": s.kind === "script" ? "The whole script" : "The whole prompt" });
    const parts: [string, string][] = s.kind === "script" ? o.tokens(text, s.language) : [["", text]];
    // (the colours never decide what is shown: only parts that join to the text)
    pre.append(...whole(parts.map((x) => x[1]).join("") === text ? parts : [["", text]]));
    return pre;
  }
  /** What each of its new sessions is told to do. */
  const told = (id: string, s: Spec): Node[] => (s.fresh ? [el("div", "act-cap", {}, "What each new session is told"), el("pre", "win-code", { tabIndex: 0, "data-scroll": `told ${id}`, "aria-label": "The whole instructions" }, ...whole([["", s.fresh.instructions]]))] : []);
  /** What a new version changes in the one approved: its fields, then its lines, those that stay counted. */
  function changes(before: Approved, p: Proposal): Kid[] {
    const a = before.spec, b = p.spec, dl = el("dl", ""), f = (k: string, x: string, y: string) => { if (x !== y) dl.append(el("dt", "", {}, k), el("dd", "", {}, ...whole([["", x || "nothing"]]), " → ", ...whole([["", y || "nothing"]]))); };
    const said = (s: Spec) => { try { return describeSchedule(s.schedule); } catch { return JSON.stringify(s.schedule); } };
    f("Title", a.title, b.title); f("Kind", a.kind, b.kind); f("In a new session", a.fresh?.instructions ?? "", b.fresh?.instructions ?? "");
    // (a prompt has none of these: they go with the script, or come with it)
    const own = (s: Spec) => (s.kind === "script" ? [s.purpose, s.language, `${s.timeout_seconds} s`] : ["", "", ""]), [x, y] = [own(a), own(b)];
    ["What for", "Language", "Time limit"].forEach((k, i) => f(k, x[i], y[i]));
    // (said the same, though they differ, e.g. in a zone the words leave out: as they are)
    if (JSON.stringify(a.schedule) !== JSON.stringify(b.schedule)) { const [x, y] = [said(a), said(b)]; if (x !== y) f("Runs", x, y); else f("Runs", JSON.stringify(a.schedule), JSON.stringify(b.schedule)); }
    const text = (s: Spec) => (s.kind === "script" ? s.script : s.prompt), d = lineDiff(text(a), text(b)), lines = d.some((x) => x.op !== " ");
    const pre = lines && el("pre", "win-code act-diff", { tabIndex: 0, "data-scroll": `diff ${p.id}`, "aria-label": "What changes, line by line" });
    if (pre) for (const x of folded(d)) pre.append("same" in x ? el("span", "act-same", {}, `  ${plural(x.same, "line")} the same\n`) : el(x.op === "+" ? "ins" : x.op === "-" ? "del" : "span", "", {}, `${x.op} `, ...whole([["", x.op === " " ? x.line.replace(/\r$/, "") : x.line]]), "\n"));
    return [el("div", "act-cap", {}, dl.childElementCount || lines ? `What changes, against the version you approved ${ago(before.at)}` : "It's the same as the version you approved."), dl.childElementCount > 0 && dl, pre];
  }
  function proposal(h: Host, p: Proposal): HTMLElement {
    const key = `${h.id}/${p.id}`, s = p.spec, open = reading?.key === key && reading.sha === p.sha, text = s.kind === "script" ? s.script : s.prompt, agent = agentOf(h.id, p.conversation), old = p.replaces ? oldPaused(h, p.id).replace(/^by the person$/, "by you") : "";
    const card = el("article", `act-ask${open ? " open" : ""}`, { "data-proposal": p.id, "aria-label": s.title },
      el("div", "act-line", {}, el("span", "act-kind", {}, s.kind), el("b", "act-t", {}, s.title), el("span", "act-when", {}, words(s))),
      el("div", "act-sub", {}, `${agent} proposed ${p.replaces ? "a new version of this" : "this"} ${ago(p.at)}${where ? "" : ` in “${cut(titleOf(h.id, p.conversation), 60)}”`}, on ${h.name}`));
    const decline = button("Decline", `no ${key}`, () => ask<{ rejected: boolean }>(h.id, `no ${key}`, "sensor.reject", { id: p.id }, (r) => (reading?.key === key && (reading = null), r.rejected ? `Declined “${s.title}”.${!p.replaces ? "" : old ? " The version you approved before stays, paused." : " The version you approved before stays."}` : "It wasn't waiting any more."), `no ${key} ${p.sha}`), "btn", { disabled: !h.on || busy.has(`no ${key}`) });
    if (!open) {
      card.append(el("div", "act-acts", {}, button("Review", `read ${key}`, () => { reading = { key, sha: p.sha }; said = ""; was = null; if (p.replaces) void look(h.id, p.id, "was", h.items); draw(); }, "btn primary", { "aria-expanded": "false" }), decline));
      return card;
    }
    const held = p.replaces && was?.key === key ? was : null;
    const facts = el("dl", ""), add = (k: string, v: string, props: Props = {}) => facts.append(el("dt", "", {}, k), el("dd", "", props, v));
    if (s.kind === "script" && s.purpose) add("What for", s.purpose);
    add("Runs", runsOf(p), { "data-runs": "" });
    if (s.kind === "script") add("Time limit", `${s.timeout_seconds} seconds a run`);
    add("Version", p.sha.slice(0, 12));
    const lines = text.replace(/\n$/, "").split("\n").length, hidden = p.invisible.n, seen = written(text).filter((x) => x.hidden).length;
    card.append(
      el("p", "act-warn", {}, s.kind === "script"
        ? `If you approve it, this ${s.language} script runs by itself on ${h.name}, as you, with your files there, and it can ${s.fresh ? `start a new session of ${agent}, on your account` : `wake ${agent}`}. What it starts in the background can go on after its time limit.`
        : `If you approve it, this prompt is sent to ${s.fresh ? `a new session of ${agent}` : agent} on ${h.name} by itself. Each time starts a turn on your account.`),
      ...(p.replaces ? [el("p", "act-note", {}, old ? `This is a new version of one you approved, which is paused: ${old}. Approving this one starts it again, on the schedule below; if you decline, the old one stays, paused.` : "This is a new version of one you approved. The old one stays as it is until you approve this one, and if you decline.")] : []),
      facts,
      ...(seen || hidden ? [el("p", "act-warn", {}, `${plural(Math.max(seen, hidden), "character")} in it ${Math.max(seen, hidden) === 1 ? "doesn't" : "don't"} show. ${seen >= hidden ? "They're written out below, like U+202E." : `${h.name} found them at ${p.invisible.marks.map((m) => `line ${m.line} (${m.code})`).join(", ")}.`}`)] : []),
      ...(held?.approved ? changes(held.approved, p) : held?.no ? [!held.old && el("p", "act-note", {}, `What changes can't be shown: ${held.no}`)] : []).filter((x): x is Node | string => !!x),
      el("div", "act-cap", {}, `The whole ${s.kind}, ${plural(lines, "line")}`), codeOf(p.id, s), ...told(p.id, s),
      el("div", "act-acts", {},
        button(p.replaces ? "Approve the new version" : "Approve", `yes ${key}`, (e) => { if (e.isTrusted) return ask(h.id, `yes ${key}`, "sensor.approve", { id: p.id, sha: p.sha, ...(s.fresh ? { fresh: true } : {}) }, () => { reading = null; return `Approved “${s.title}”.`; }, `yes ${key} ${p.sha}`); }, "btn primary", { disabled: !h.on || busy.has(`yes ${key}`) }),
        decline, button("Close", `shut ${key}`, () => { reading = null; draw(); })));
    return card;
  }

  // ---- one computer
  const live = (h: Host) => h.items.filter((i) => !ended(i) && !waits(i));
  const waits = (i: Item) => i.state.startsWith("waiting");
  const off = (i: Item) => i.state.startsWith("paused");
  const failing = (i: Item) => !!i.checked && !i.checked.ok && !awaits(i);
  const paused = (h: Host, on: boolean) => ask<{ paused: boolean }>(h.id, `pause ${h.id}`, "sensor.pause", { paused: on }, () => (on ? `Nothing on ${h.name} wakes an agent until you resume. What comes up is kept.` : `Wake-ups on ${h.name} are on again.`));
  const budget = (h: Host, p: { raise: true }, done: (b: Budget) => string) => ask<{ budget: Budget }>(h.id, `budget ${h.id}`, "sensor.budget", p, (r) => done(r.budget));
  function menuOf(h: Host): HTMLElement {
    const key = `menu ${h.id}`, item = (label: string, run: () => unknown) => button(label, `${key} ${label}`, () => { menu = ""; void run(); draw(); }, "", { role: "menuitem" });
    const b = button("⋯", key, () => { menu = menu === h.id ? "" : h.id; draw(); }, "act-dots", { "aria-label": `Wake-ups on ${h.name}`, "aria-haspopup": "menu", "aria-expanded": String(menu === h.id) });
    if (menu !== h.id) return el("span", "act-menu", {}, b);
    return el("span", "act-menu", {}, b, el("div", "", { role: "menu" },
      item(h.paused ? "Resume wake-ups" : "Pause wake-ups", () => paused(h, !h.paused)),
      item("Allow 1,000 more for 24 hours", () => { const had = h.budget?.limit ?? 0; return budget(h, { raise: true }, (b) => `${plural(b.limit - had, "more wake")} on ${h.name} for 24 hours.`); }),
      item("Wakes a day…", () => limit(h)),
      // (named in the host's own notice of a paid chat's limit: watches/budget.ts)
      h.budget?.paidDaily === undefined ? null : item("Paid OpenRouter wakes per chat…", () => limit(h, true))));
  }
  /** How many a day are allowed stands in the computer's own window, and is changed there. */
  function limit(h: Host, paid = false) { win.close(); o.limit(h.id, paid); }
  /** What a computer says before its list: how much may wake its agents, and what's held. */
  function top(h: Host): Kid[] {
    if (h.has === false) return [el("p", "act-none", {}, `${h.name} runs an older host program, which can't list what wakes its agents. Update it there.`)];
    if (h.old) return [el("p", "act-none", {}, h.old, " ", o.update && button("How to update", `update ${h.id}`, () => o.update!(h.id)))];
    if (h.has === undefined) return [el("p", "act-none", {}, h.on ? (h.failed ? `${h.name} didn't answer: ${h.failed}. Asking again…` : `Asking ${h.name}…`) : h.coming ? `${h.name}: ${h.coming}` : `${h.name} isn't connected${h.failed ? `: ${h.failed}` : ""}.`)];
    // (what holds them, with what the person may do, and by a chat's own list an ordinary wait, in plain words. The pause is
    //  said once)
    const said = h.held.filter((x) => !where || x.conversation === where.conversation).flatMap((x) => { const w = waitOf(h, x, `“${cut(titleOf(h.id, x.conversation), 60)}”`, h.on ? o.running().some((r) => r.id === x.conversation) : undefined); return w ? [w] : []; });
    const act = (w: Wait) => (w.act === "raise" || w.act === "raise-chat") && button("Raise…", `raise ${h.id}`, () => limit(h, w.act === "raise-chat"), "btn", { disabled: !h.on });
    return [
      !h.on ? el("p", "act-none", {}, `${h.name}${h.coming ? `: ${h.coming}` : " isn't connected."} This is how it last was; it works on without this page.`) : h.failed ? el("p", "act-none", {}, `${h.name} didn't answer: ${h.failed}. This is how it last was.`) : null,
      h.paused && el("div", "act-held holds", {}, el("span", "", {}, (where && said[0]?.words) || `${pausedWords(h)} What comes is kept until you resume.`), button("Resume", `pause ${h.id}`, () => paused(h, false), "btn", { disabled: !h.on || busy.has(`pause ${h.id}`) })),
      ...(h.paused ? [] : said.filter((w) => where || w.holds)).map((w) => el("div", w.holds ? "act-held holds" : "act-none", {}, el("span", "", {}, w.words), act(w))),
    ];
  }
  // (over a picture that says how many there were, only how many there may be: one number for one thing)
  const budgetWords = (h: Host) => (h.budget ? wakes.counted(h) ? `at most ${h.budget.limit.toLocaleString("en")} in 24 hours` : `${h.budget.used.toLocaleString("en")} of ${plural(h.budget.limit, "wake")} used in 24 hours` : "");

  const about = (h: Host, l: Item[]) => { const no = l.filter((i) => asleep(h, i)).length, can = l.length - no; return [no ? `${no} paused` : "", l.length === 1 ? cut(whatOf(l[0]), 50) : can ? `${can} can wake it` : ""].filter(Boolean).join(" · "); };
  const itsOf = (h: Host, chat: string) => live(h).filter((i) => i.conversation === chat);
  const wakes = wakesPicture({
    button, draw: () => draw(), titleOf: (host, chat) => titleOf(host, chat), open: (host, conversation) => go({ host, conversation }), chats: o.chats,
    about: (h, chat) => about(h, itsOf(h, chat)), call: activity.call,
    write: (host, chat, prompt, text) => { win.close(); o.write(host, chat, prompt, "wakes.txt", text); },
  });
  /** The overview's part for a computer: what needs the person, then the picture of its last 24 hours (wakes-view.ts), then
   *  the chats that something can wake and nothing did, folded if there's a picture. */
  function computer(h: Host): HTMLElement {
    const woken = wakes.woken(h), per = new Map<string, Item[]>();
    for (const i of live(h)) per.set(i.conversation, [...(per.get(i.conversation) ?? []), i]);
    const fails = [...per].flatMap(([conversation, l]) => { const n = l.filter(failing).length; return n && woken.has(conversation) ? [{ conversation, n }] : []; });
    const quiet = [...per].filter(([c]) => !woken.has(c)).sort((a, b) => b[1].length - a[1].length), fold = `quiet ${h.id}`, shown = !woken.size || quiet.length < 3 || shownAll.has(fold);
    const rows = quiet.map(([conversation, l]) => {
      const bad = l.filter(failing).length;
      const b = button("", `chat ${h.id}/${conversation}`, () => { go({ host: h.id, conversation }); }, "act-row");
      b.append(el("span", "act-t", {}, titleOf(h.id, conversation)), el("span", "act-when", {}, bad > 0 && el("span", "bad", {}, `${bad} failing`), bad > 0 && " · ", about(h, l)));
      return b;
    });
    // (what fails is never behind a fold)
    const seen = shown ? rows : rows.filter((_, i) => quiet[i][1].some(failing)), rest = rows.length - seen.length;
    return el("section", `act-host${h.on ? "" : " off"}`, { "data-host": h.id },
      el("div", "act-h", {}, el("h4", "", {}, h.name), h.has && (h.on && h.budget ? button(budgetWords(h), `wakes ${h.id}`, () => limit(h), "act-sub act-wakes", { title: `Change how many a day, in the window of ${h.name}` }) : el("span", "act-sub", {}, budgetWords(h))), h.has && h.on && woken.size > 0 && wakes.askButton(h), h.has && h.on && menuOf(h)),
      ...top(h), ...fails.map(({ conversation, n }) => el("div", "act-held holds", {}, el("span", "", {}, `“${cut(titleOf(h.id, conversation), 60)}”: ${n} of what can wake it ${n === 1 ? "fails" : "fail"}.`), button("Look", `fails ${h.id}/${conversation}`, () => go({ host: h.id, conversation })))),
      h.has && wakes.askBox(h), ...(woken.size || wakes.dark(h) ? wakes.picture(h) : []), woken.size > 0 && seen.length > 0 && el("div", "act-cap", {}, wakes.whole(h) ? "Not woken in the last 24 hours" : "Others that can be woken"), ...seen,
      woken.size > 0 && (rest > 0 || shownAll.has(fold)) && button(rest > 0 ? `${plural(rest, "more agent")} that can be woken${wakes.whole(h) ? `, and ${rest === 1 ? "wasn't" : "weren't"}` : ""}` : "Show fewer", fold, () => { if (!shownAll.delete(fold)) shownAll.add(fold); draw(); }, "act-more-of", { "aria-expanded": String(!rest) }),
      h.has && !rows.length && !woken.size && !wakes.dark(h) && h.on && el("p", "act-none", {}, "Nothing here wakes an agent by itself."));
  }

  // ---- one chat's
  /** A sensor's last runs, or what the person approved, under its facts. */
  function readOut(h: Host, i: Item): Kid[] {
    const r = read;
    if (!r || r.key !== `${h.id}/${i.id}`) return [];
    if (r.no) return [el("p", "act-none", {}, r.no)];
    // (it ran again since: its runs read again)
    if (r.what === "runs" && h.on && r.of !== (i.last?.at ?? 0)) queueMicrotask(() => { if (read === r) void look(h.id, i.id, "runs", i.last?.at ?? 0); });
    if (r.runs) return [r.runs.length ? el("ol", "act-runs", { tabIndex: 0, "data-scroll": `runs ${i.id}`, "aria-label": "Its last runs" }, ...r.runs.map((x) => el("li", "", {},
      el("span", "act-when", {}, runAt(x.at)), el("span", x.error ? "bad" : "", {}, ...whole([["", x.error ?? (x.woke ? `${x.fresh ? "started a new session" : "woke its agent"}${x.summary ? `: ${x.summary}` : ""}` : "nothing to say")]]), x.by === "person" && el("span", "act-sub", {}, " (you ran it)"))))) : el("p", "act-none", {}, "It hasn't run yet.")];
    if (r.approved) return [el("div", "act-cap", {}, `As you approved it ${ago(r.approved.at)}, version ${r.approved.sha.slice(0, 12)}`), codeOf(i.id, r.approved.spec), ...told(i.id, r.approved.spec)];
    return [el("p", "act-none", {}, `Asking ${h.name}…`)];
  }
  function row(h: Host, i: Item): HTMLElement {
    const key = `${h.id}/${i.id}`, open = opened === key, bad = failing(i), own = i.source !== "watch";
    // (all of them are paused with the computer's wake-ups: that's said once, over the list)
    const itsOwn = resting(h, i), next = i.next ? `${runAt(i.next)}${elsewhere(i.what) ? " your time" : ""}` : "";
    const right = itsOwn ? "paused" : bad ? "failing" : awaits(i) ? "waiting for the file" : next && !h.paused ? `next ${next}` : i.last ? ago(i.last.at) : "";
    const head = button("", `row ${key}`, () => { opened = open ? "" : key; sure = ""; read = null; draw(); }, "act-row", { "aria-expanded": String(open) });
    head.append(el("span", "act-kind", {}, i.kind), el("span", "act-t", {}, whatOf(i)), el("span", `act-when${bad && !itsOwn ? " bad" : ""}`, {}, right));
    if (!open) return head;
    const facts = el("dl", ""), add = (k: string, v: string) => facts.append(el("dt", "", {}, k), el("dd", "", {}, v));
    if (itsOwn) add("State", i.state.replace(/^paused: by the person$/, "paused by you"));
    if (next) add("Next", next);
    add("Last", i.last ? `${i.last.what}, ${ago(i.last.at)}` : "nothing yet");
    if (i.checked) add("Checked", `${ago(i.checked.at)}${i.checked.ok ? "" : `: ${i.checked.error ?? "it failed"}`}`);
    add("Wakes", `${i.wakes24h.toLocaleString("en")} in the last 24 hours`);
    if (i.until) add("Ends", runAt(i.until));
    const on = (k: string) => ({ disabled: !h.on || busy.has(k) });
    const seen = read?.key === key ? read.what : "";
    const more = (label: string, what: "runs" | "spec") => button(label, `${what} ${key}`, () => { if (seen === what) read = null; else { read = null; void look(h.id, i.id, what, what === "runs" ? i.last?.at ?? 0 : h.items); } draw(); }, "act-more-of", { "aria-expanded": String(seen === what), disabled: !h.on });
    const acts = sure === key
      ? el("div", "act-acts", { role: "alertdialog", "aria-label": "Delete it?" }, el("span", "", {}, "Delete it? It won't run again. A wake it gave before, kept or on its way, still reaches the agent."),
        button("Delete", `end ${key}`, () => ask<{ ended: boolean }>(h.id, `end ${key}`, "sensor.end", { id: i.id }, (r) => { sure = ""; opened = ""; return r.ended ? "Deleted." : "It had ended already."; }), "btn danger", on(`end ${key}`)), button("Keep", `keep ${key}`, () => { sure = ""; draw(); }))
      : el("div", "act-acts", {},
        own && itsOwn && button("Resume", `resume ${key}`, () => ask(h.id, `resume ${key}`, "sensor.resume", { id: i.id }, () => "It runs again."), "btn", on(`resume ${key}`)),
        own && !off(i) && button("Pause", `suspend ${key}`, () => ask<{ suspended: boolean }>(h.id, `suspend ${key}`, "sensor.suspend", { id: i.id }, (r) => (r.suspended ? "Paused until you resume it." : "It wasn't running any more.")), "btn", on(`suspend ${key}`)),
        own && button("Run now", `run ${key}`, () => ask<{ started: boolean; queued?: boolean }>(h.id, `run ${key}`, "sensor.run", { id: i.id }, (r) => (r.started ? "Started." : r.queued ? "It runs as soon as it can." : "It isn't there any more.")), "btn", on(`run ${key}`)),
        button("Delete…", `ask ${key}`, () => { sure = key; draw(); win.find(`[data-key="keep ${CSS.escape(key)}"]`)?.focus(); }, "btn", { disabled: !h.on }));
    return el("div", "act-open", {}, head, el("div", "act-more", {}, facts, own && el("div", "act-looks", {}, more("Last runs", "runs"), more(i.source === "schedule" ? "The prompt" : "The script", "spec")), ...readOut(h, i), acts));
  }
  function chatList(h: Host): Kid[] {
    const its = live(h).filter((i) => i.conversation === where!.conversation).sort((a, b) => Number(off(a)) - Number(off(b)) || b.wakes24h - a.wakes24h || b.created - a.created);
    const q = filter.trim().toLowerCase(), l = q ? its.filter((i) => `${i.kind} ${whatOf(i)}`.toLowerCase().includes(q)) : its;
    const search = its.length > FILTER_OVER || q ? el("input", "act-find", { type: "search", placeholder: "Find one", value: filter, "aria-label": "Find one of them", "data-key": "find" }) : null;
    if (search) search.oninput = () => { filter = search.value; draw(); };
    return [search, ...l.map((i) => row(h, i)), h.has && !l.length && el("p", "act-none", {}, q ? "None of them says that." : h.held.some((x) => x.conversation === where!.conversation) ? "Nothing else wakes this chat's agent by itself." : "Nothing wakes this chat's agent by itself.")];
  }

  /** the last pressed, and when */
  let last = { key: "", label: "", at: 0 };
  async function stopThing(t: Thing) {
    const key = `end ${t.key}`;
    const { label } = t.stop!;
    // (the second click of a double one, on what the button has become: "Stop", now "Shut down")
    if (busy.has(key) || (last.key === key && last.label !== label && performance.now() - last.at < 500)) return;
    last = { key, label, at: performance.now() };
    busy.add(key); said = sure = ""; draw();
    let no: string | null;
    try { no = await o.stopThing(t.key, label); } finally { busy.delete(key); }
    said = no ?? "";
    draw();
  }
  function thing(t: Thing): HTMLElement {
    const s = t.stop, name = `${t.title}, ${t.words}`;
    if (s?.sure && sure === t.key) return el("div", "act-run act-sure", { role: "alertdialog", "aria-label": s.sure }, el("span", "", {}, s.sure),
      button(s.label, `end ${t.key}`, () => stopThing(t), "btn danger"), button("Keep", `keep ${t.key}`, () => { sure = ""; draw(); }));
    return el("div", "act-run", { "data-thing": t.key },
      t.on !== undefined && el("span", `act-dot${t.on ? " on" : ""}`, { "aria-hidden": "true" }),
      el("span", "act-t", { title: t.title }, t.title),
      el("span", "act-sub", {}, [t.words, t.chat ? `beside “${cut(t.chat, 40)}”` : "", t.at ? `opened ${ago(t.at)}` : ""].filter(Boolean).join(", ")),
      t.open && button("Open", `show ${t.key}`, () => { win.close(); o.openThing(t.key); }, "btn", { "aria-label": `Open ${name}` }),
      s && button(s.label, s.sure ? `ask ${t.key}` : `end ${t.key}`, () => { if (!s.sure) return stopThing(t); sure = t.key; draw(); win.find(`[data-key="keep ${CSS.escape(t.key)}"]`)?.focus(); }, "btn", { title: s.title, "aria-label": `${s.label} ${name}` }));
  }
  /** Those of one kind; of many that are only open a few, until they're all asked for: what runs, or has, is shown. */
  function group(kind: Thing["kind"], all: Thing[]): Kid {
    const l = all.filter((t) => t.kind === kind), rest = shownAll.has(kind) ? [] : foldOf(l);
    return l.length > 0 && el("section", `act-things act-${kind.toLowerCase()}`, {}, el("h4", "", {}, kind), ...l.filter((t) => !rest.includes(t)).map(thing),
      rest.length > 0 && button(`${rest.length} more`, `more ${kind}`, () => { shownAll.add(kind); draw(); }, "act-more-of"));
  }
  /** What stopped an agent, till it's set going again. */
  function stops(): Kid {
    const l = o.stopped(), few = l.length > FEW + 1 && !shownAll.has("Stopped") ? l.slice(0, FEW) : l;
    return l.length > 0 && el("section", "act-things act-stops", {}, el("h4", "", {}, "Stopped"), ...few.map((s) => el("div", "act-run", { "data-stopped": s.id },
      el("span", s.then ? "act-dot" : "act-dot bad", { "aria-hidden": "true" }), el("span", "act-t", { title: s.title }, s.title), el("span", "act-sub", { title: s.says }, `${s.words}, ${ago(s.at)}, ${s.where}${s.then ? `. ${s.then}` : ""}`),
      button("Open", `stopped ${s.id}`, () => { win.close(); o.openChat(s.id); }, "btn", { "aria-label": `Open ${s.title}` }))),
      few.length < l.length && button(`${l.length - few.length} more`, "more Stopped", () => { shownAll.add("Stopped"); draw(); }, "act-more-of"));
  }
  /** The commands agents left running: those with a name a person can read, then one line for the others and for those that
   *  have printed nothing for hours. */
  function jobs(l: { h: Host; j: Job }[]): Kid {
    const some = l.filter(({ j }) => says(j) && !j.quiet), rest = l.filter((x) => !some.includes(x)), fold = rest.length > 1 && !where && !shownAll.has("jobs");
    return l.length > 0 && el("section", "act-things act-jobs", {}, el("h4", "", {}, "Jobs that go on after a turn"), ...some.map(({ h, j }) => job(h, j)), ...(fold ? [button(`${rest.length} more, without a name or quiet for hours`, "more jobs", () => { shownAll.add("jobs"); draw(); }, "act-more-of")] : rest.map(({ h, j }) => job(h, j))));
  }
  /** A command an agent left running, which can be ended. */
  function job(h: Host, j: Job): HTMLElement {
    const key = `job ${h.id}/${j.id}`;
    return el("div", "act-run act-job", { "data-job": j.id }, el("span", "act-dot on", { "aria-hidden": "true" }), el("span", "act-t", { title: j.command.slice(0, 1000) }, j.title),
      el("span", "act-sub", {}, `${where ? "" : `of “${cut(titleOf(h.id, j.conversation), 40)}” on ${h.name}, `}${jobWords(j)}`),
      button("End", key, () => ask<{ ended: boolean }>(h.id, key, "job.end", { id: j.id }, (r) => (r.ended ? "Ending it. Its agent is told." : "It had ended already.")), "btn", { disabled: !h.on || busy.has(key), "aria-label": `End ${j.title}`, title: "Ends the command, with what it runs" }));
  }
  function go(w: Where | null) { where = w; opened = sure = filter = menu = said = ""; reading = read = was = null; draw(); win.top(); win.find("[data-key='all'], [data-key='close']")?.focus(); }
  const key = (h: Host, p: Proposal) => `${h.id}/${p.id}`;
  /** What was being read is gone, and not by a button here: said, or it would seem that something was pressed. */
  let title = "";
  function takenBack(hosts: Host[]) {
    const h = reading && hosts.find((x) => reading!.key.startsWith(`${x.id}/`)), p = h && h.proposals.find((x) => key(h, x) === reading!.key);
    if (p) title = p.spec.title;
    else if (h?.has && !busy.has(`yes ${reading!.key}`) && !busy.has(`no ${reading!.key}`)) said = `“${title}” doesn't wait any more${unsure.has(`yes ${reading!.key} ${reading!.sha}`) ? `. No answer came when you pressed Approve, so it may be approved: ${h.name}'s list says what runs now.` : unsure.has(`no ${reading!.key} ${reading!.sha}`) ? ". Nothing was approved here." : ": its agent took it back, or you answered it elsewhere. Nothing was approved here."}`;
  }
  const win = makeWindow({
    label: "Activity",
    sig() {
      const hosts = activity.all();
      // (a computer forgotten takes what was said of it along)
      if (drawnHosts.some((id) => !hosts.some((h) => h.id === id))) said = "";
      drawnHosts = hosts.map((h) => h.id);
      if (!hosts.some((h) => h.id === where?.host)) where = null;
      takenBack(hosts);
      // (what was being read changed, or is no longer there: it has to be looked at again)
      const now = reading && hosts.flatMap((h) => h.proposals.filter((p) => key(h, p) === reading!.key))[0];
      if (reading && now?.sha !== reading.sha) { if (now) said = "What you were reading has changed. Review it again."; reading = was = null; }
      const none = (x: Read | null) => !!x && !hosts.some((h) => x.key.startsWith(`${h.id}/`));
      if (none(read)) read = null;
      if (none(was)) was = null;
      again(read); again(was);
      const shown = (x: Read | null) => x && [x.key, x.what, x.runs, x.approved, x.no];
      const names = hosts.flatMap((h) => [...h.items, ...h.proposals, ...h.jobs].map((x) => o.chat(h.id, x.conversation)?.title));
      // (times are said anew each minute, but not under a script that's being read)
      return JSON.stringify([where, filter, reading, opened, sure, menu, said, [...busy], hosts, o.running(), o.stopped(), where ? [] : o.things(), [...shownAll], wakes.state(), where ? [] : hosts.map((h) => wakes.names(h)), names, shown(read), shown(was), reading ? 0 : Math.floor(Date.now() / 60_000)]);
    },
    title: () => (where ? [button("‹ All", "all", () => go(null), "win-back", { "aria-label": "All activity" }), el("span", "", {}, titleOf(where.host, where.conversation))] : ["Activity"]),
    body() {
      const hosts = activity.all(), at = where && hosts.find((h) => h.id === where!.host), running = where ? [] : o.running(), things = where ? [] : o.things();
      const asks = hosts.flatMap((h) => h.proposals.filter((p) => !where || (h.id === where.host && p.conversation === where.conversation)).map((p) => proposal(h, p)));
      return [
        asks.length > 0 && el("section", "", {}, el("h4", "", {}, "Waiting for you"), ...asks),
        running.length > 0 && el("section", "", {}, el("h4", "", {}, "Running now"), ...running.map((r) => el("div", "act-run", {}, el("span", "act-t", {}, r.title), el("span", "act-sub", {}, r.host ? `${r.agent} on ${r.host}` : `${r.agent} in this browser`), button("Open", `open ${r.id}`, () => { win.close(); o.openChat(r.id); }), button("Stop", `stop ${r.id}`, async () => { say("Stopping it…"); say((await o.stop(r)) ?? ""); })))),
        !where && stops(),
        jobs(hosts.flatMap((h) => h.jobs.filter((j) => !where || (h.id === where.host && j.conversation === where.conversation)).map((j) => ({ h, j })))),
        ...KINDS.map((k) => group(k, things)),
        ...(where && at ? [el("section", at.on ? "" : "off", {}, ...top(at), ...chatList(at)), el("div", "act-acts", {}, button("Open the chat", "chat", () => { const c = where!.conversation; win.close(); o.openChat(c); }))] : hosts.map(computer)),
      ];
    },
    said: () => said,
    press: (t) => !!menu && !t.closest(".act-menu") && ((menu = ""), true),
    escape: () => !!menu && ((menu = ""), true),
    closed() { shownAll.clear(); wakes.closed(); clearInterval(timer); clearInterval(clock); reading = read = was = null; },
  });
  const draw = win.draw;
  function open(w?: Where, sensor?: string) {
    where = w ?? null; filter = opened = sure = said = menu = "";
    const p = sensor ? activity.get(w?.host ?? "")?.proposals.find((x) => x.id === sensor) : undefined;
    reading = p ? { key: `${w!.host}/${p.id}`, sha: p.sha } : null; read = was = null;
    if (p?.replaces) void look(w!.host, p.id, "was", activity.get(w!.host)!.items);
    clearInterval(timer); clearInterval(clock);
    let n = 0;
    timer = setInterval(() => activity.refresh(), 60_000);
    // (the terminals too, every 5 s, and what the jobs last printed)
    clock = setInterval(() => { tick(); if (++n % 5) return; if (!where) o.look(); for (const h of activity.all()) if (h.on && h.jobs.length) void activity.load(h.id); }, 1000);
    o.look();
    activity.refresh(true);
    win.open();
  }
  return { open, changed: draw, gone: win.close };
}
