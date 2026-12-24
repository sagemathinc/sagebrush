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
import { describeSchedule, nextRun } from "../../../host/src/sensors/schedule";
import type { Activity, Answer, Host, Item, Proposal } from "./data";
import { ended } from "./data";
import css from "./activity.css" with { type: "text" };

export type Running = { id: string; title: string; agent: string; /** its computer's name; none: this browser */ host?: string };
export type ViewOptions = {
  activity: Activity;
  /** the turns running now, on every computer and in this browser */
  running: () => Running[];
  /** stops one: what went wrong, if anything did */
  stop: (r: Running) => Promise<string | null>;
  openChat: (id: string) => void;
  /** a chat's name and its agent's, on its computer */
  chat: (host: string, conversation: string) => { title: string; agent: string } | null;
  /** a script's text in colour: its parts, which join to it exactly */
  tokens: (code: string, language: string) => [string, string][];
};
export type Where = { host: string; conversation: string };
export type View = { open(where?: Where, sensor?: string): void; changed(): void; gone(): void; readonly shown: boolean };

type Kid = Node | string | null | undefined | false;
type Props = Record<string, unknown>;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, props: Props = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(props)) if (v === undefined || v === null) continue; else if (k.includes("-") || k === "role") e.setAttribute(k, String(v)); else (e as any)[k] = v;
  e.append(...kids.filter((x): x is Node | string => x !== null && x !== undefined && x !== false));
  return e;
}
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const span = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 1 ? "under a minute" : m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`; };
const ago = (at: number) => (Date.now() - at < 60_000 ? "just now" : `${span(Date.now() - at)} ago`);
const when = (at: number) => new Date(at).toLocaleString("en-US", { ...(new Date(at).toDateString() === new Date().toDateString() ? {} : { weekday: "short", month: "short", day: "numeric" }), hour: "numeric", minute: "2-digit" });
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const FILTER_OVER = 12;

/** What doesn't show in a text, as the computer counts it (host/src/checks/checks.ts); and the two line separators, which
 *  end a comment in JavaScript and show as nothing here. */
export const HIDDEN_SRC = "\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f\\p{Cf}\\u{E0000}-\\u{E007F}\\uFE00-\\uFE0F\\u{E0100}-\\u{E01EF}\\u180B-\\u180F\\u034F\\u115F\\u1160\\u3164\\uFFA0\\u2800";
const HIDDEN = new RegExp(`[${HIDDEN_SRC}\\u2028\\u2029]`, "gu");
/** A text's parts: as it is, or a character that doesn't show, by its name. */
export function written(text: string): { text: string; hidden?: true }[] {
  const out: { text: string; hidden?: true }[] = [];
  let at = 0;
  for (const m of text.matchAll(HIDDEN)) {
    // (a line's end as Windows writes it)
    if (m[0] === "\r" && text[m.index! + 1] === "\n") continue;
    if (m.index! > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: `U+${m[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`, hidden: true });
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

export function mountActivity(o: ViewOptions): View {
  const { activity } = o;
  if (!document.getElementById("activity-css")) document.head.append(el("style", "", { id: "activity-css" }, css));
  let dlg: HTMLDialogElement | null = null, where: Where | null = null, filter = "";
  /** the proposal being read, with its sha; the row opened; what's asked to confirm; the daily budget being typed */
  let reading: { key: string; sha: string } | null = null, opened = "", sure = "", typing: { host: string; text: string } | null = null, menu = "";
  let pressed = false, owed = false, drawn = "", timer: ReturnType<typeof setInterval> | undefined;
  /** what's under way, and what was last said */
  const busy = new Set<string>();
  let said = "";

  const button = (label: string, key: string, run: (e: MouseEvent) => unknown, cls = "btn", props: Props = {}) => { const b = el("button", cls, { type: "button", "data-key": key, disabled: busy.has(key), ...props }, label); b.onclick = (e) => { e.stopPropagation(); void run(e); }; return b; };
  const say = (text: string) => { said = text; draw(); };
  /** One thing asked of a computer: its button waits, what came of it is said, and its lists are asked for again. */
  async function ask<T>(host: string, key: string, method: string, params: unknown, done: (r: T) => string) {
    if (busy.has(key)) return;
    busy.add(key); said = ""; draw();
    let r: Answer<T>;
    try { r = await activity.call<T>(host, method, params); } finally { busy.delete(key); }
    said = "ok" in r ? done(r.ok) : r.no;
    draw();
    await activity.load(host);
  }
  const titleOf = (host: string, conversation: string) => o.chat(host, conversation)?.title ?? "a chat that isn't in your list";
  const agentOf = (host: string, conversation: string) => o.chat(host, conversation)?.agent ?? "its agent";

  // ---- a proposal
  const words = (s: Proposal["spec"]) => { try { return describeSchedule(s.schedule); } catch { return "on a schedule this page can't read"; } };
  function nextRuns(p: Proposal): number[] {
    const out: number[] = [];
    try { for (let t = Date.now(); out.length < 3; ) { const n = nextRun(p.spec.schedule, t); if (n === null || !(n > t)) break; out.push(n); t = n; } } catch {}
    return out;
  }
  function codeOf(p: Proposal): HTMLElement {
    const s = p.spec, text = s.kind === "script" ? s.script : s.prompt, pre = el("pre", "act-code", { tabIndex: 0, "data-scroll": `code ${p.id}`, "aria-label": s.kind === "script" ? "The whole script" : "The whole prompt" });
    const parts: [string, string][] = s.kind === "script" ? o.tokens(text, s.language) : [["", text]];
    // (the colours never decide what is shown: only parts that join to the text)
    for (const [cls, t] of parts.map((x) => x[1]).join("") === text ? parts : [["", text]]) for (const w of written(t)) pre.append(w.hidden ? el("mark", "", { title: "A character that doesn't show" }, w.text) : cls ? el("span", cls, {}, w.text) : w.text);
    return pre;
  }
  function proposal(h: Host, p: Proposal): HTMLElement {
    const key = `${h.id}/${p.id}`, s = p.spec, open = reading?.key === key && reading.sha === p.sha, text = s.kind === "script" ? s.script : s.prompt, agent = agentOf(h.id, p.conversation);
    const card = el("article", `act-ask${open ? " open" : ""}`, { "data-proposal": p.id, "aria-label": s.title },
      el("div", "act-line", {}, el("span", "act-kind", {}, s.kind), el("b", "act-t", {}, s.title), el("span", "act-when", {}, words(s))),
      el("div", "act-sub", {}, `${agent} proposed ${p.replaces ? "a new version of this" : "this"} ${ago(p.at)}${where ? "" : ` in “${cut(titleOf(h.id, p.conversation), 60)}”`}, on ${h.name}`));
    const decline = button("Decline", `no ${key}`, () => ask<{ rejected: boolean }>(h.id, `no ${key}`, "sensor.reject", { id: p.id }, (r) => (r.rejected ? `Declined “${s.title}”.${p.replaces ? " The version you approved before still runs." : ""}` : "It wasn't waiting any more.")), "btn", { disabled: !h.on || busy.has(`no ${key}`) });
    if (!open) {
      card.append(el("div", "act-acts", {}, button("Review", `read ${key}`, () => { reading = { key, sha: p.sha }; said = ""; draw(); }, "btn primary", { "aria-expanded": "false" }), decline));
      return card;
    }
    const facts = el("dl", ""), add = (k: string, v: string) => facts.append(el("dt", "", {}, k), el("dd", "", {}, v)), next = nextRuns(p);
    if (s.kind === "script" && s.purpose) add("What for", s.purpose);
    add("Runs", `${words(s)}${next.length ? `; next ${next.map(when).join(", ")}` : ""}`);
    if (s.kind === "script") add("Time limit", `${s.timeout_seconds} seconds a run`);
    add("Version", p.sha.slice(0, 12));
    const lines = text.split("\n").length, hidden = p.invisible.n, seen = [...text.matchAll(HIDDEN)].filter((m) => !(m[0] === "\r" && text[m.index! + 1] === "\n")).length;
    card.append(
      el("p", "act-warn", {}, s.kind === "script"
        ? `If you approve it, this ${s.language} script runs by itself on ${h.name}, as you, with your files there, and it can wake ${agent}. What it starts in the background can go on after its time limit.`
        : `If you approve it, this prompt is sent to ${agent} on ${h.name} by itself. Each time starts a turn on your account.`),
      ...(p.replaces ? [el("p", "act-note", {}, "This is a new version of one you approved. The old one runs until you approve this one, and stays if you decline.")] : []),
      facts,
      ...(seen || hidden ? [el("p", "act-warn", {}, `${plural(Math.max(seen, hidden), "character")} in it ${Math.max(seen, hidden) === 1 ? "doesn't" : "don't"} show. ${seen >= hidden ? "They're written out below, like U+202E." : `${h.name} found them at ${p.invisible.marks.map((m) => `line ${m.line} (${m.code})`).join(", ")}.`}`)] : []),
      el("div", "act-cap", {}, `The whole ${s.kind}, ${plural(lines, "line")}`), codeOf(p),
      el("div", "act-acts", {},
        button(p.replaces ? "Approve the new version" : "Approve", `yes ${key}`, (e) => { if (e.isTrusted) return ask(h.id, `yes ${key}`, "sensor.approve", { id: p.id, sha: p.sha }, () => { reading = null; return `Approved “${s.title}”.`; }); }, "btn primary", { disabled: !h.on || busy.has(`yes ${key}`) }),
        decline, button("Close", `shut ${key}`, () => { reading = null; draw(); })));
    return card;
  }

  // ---- one computer
  const live = (h: Host) => h.items.filter((i) => !ended(i) && !waits(i));
  const waits = (i: Item) => i.state.startsWith("waiting");
  const off = (i: Item) => i.state.startsWith("paused");
  const paused = (h: Host, on: boolean) => ask<{ paused: boolean }>(h.id, `pause ${h.id}`, "sensor.pause", { paused: on }, () => (on ? `Nothing on ${h.name} wakes an agent until you resume. What comes up is kept.` : `Wake-ups on ${h.name} are on again.`));
  const budget = (h: Host, p: { daily?: number | null; raise?: true }, done: string) => { typing = null; return ask(h.id, `budget ${h.id}`, "sensor.budget", p, () => done); };
  function menuOf(h: Host): HTMLElement {
    const key = `menu ${h.id}`, item = (label: string, run: () => unknown) => button(label, `${key} ${label}`, () => { menu = ""; void run(); draw(); }, "", { role: "menuitem" });
    const b = button("⋯", key, () => { menu = menu === h.id ? "" : h.id; draw(); }, "act-dots", { "aria-label": `Wake-ups on ${h.name}`, "aria-haspopup": "menu", "aria-expanded": String(menu === h.id) });
    if (menu !== h.id) return el("span", "act-menu", {}, b);
    return el("span", "act-menu", {}, b, el("div", "", { role: "menu" },
      item(h.paused ? "Resume wake-ups" : "Pause wake-ups", () => paused(h, !h.paused)),
      item("Allow 50 more for 24 hours", () => budget(h, { raise: true }, `50 more wakes on ${h.name} for 24 hours.`)),
      item("Wakes a day…", () => { typing = { host: h.id, text: String(h.budget?.daily ?? h.budget?.limit ?? "") }; }),
      ...(h.budget?.daily !== null && h.budget ? [item("Set the number by itself again", () => budget(h, { daily: null }, `${h.name} sets its number of wakes again.`))] : [])));
  }
  function daily(h: Host): HTMLElement {
    const box = el("input", "", { type: "text", inputMode: "numeric", value: typing!.text, "data-key": `daily ${h.id}`, "aria-label": `Wakes a day on ${h.name}` });
    const set = () => { const n = Number(box.value.trim()); if (!/^\d+$/.test(box.value.trim()) || n < 1) return say("Give a whole number of wakes a day."); return budget(h, { daily: n }, `At most ${plural(n, "wake")} a day on ${h.name}.`); };
    box.oninput = () => { typing = { host: h.id, text: box.value }; };
    box.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); void set(); } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); typing = null; draw(); } };
    return el("div", "act-daily", {}, "At most", box, "wakes a day", button("Set", `set ${h.id}`, set), button("Cancel", `unset ${h.id}`, () => { typing = null; draw(); }));
  }
  /** What a computer says before its list: how much may wake its agents, and what's held. */
  function top(h: Host): Kid[] {
    if (h.has === false) return [el("p", "act-none", {}, `${h.name} runs an older host program, which can't list what wakes its agents. Update it there.`)];
    if (h.has === undefined) return [el("p", "act-none", {}, h.on ? (h.failed ? `${h.name} didn't answer: ${h.failed}. Asking again…` : `Asking ${h.name}…`) : `${h.name} isn't connected${h.failed ? `: ${h.failed}` : ""}.`)];
    // (one on its way, about to be sent, isn't held)
    const held = h.held.filter((x) => (!where || x.conversation === where.conversation) && (h.paused || Date.now() - x.oldest > 60_000 || !x.why.startsWith("waiting")));
    return [
      !h.on ? el("p", "act-none", {}, `${h.name} isn't connected. This is how it last was; it works on without this page.`) : h.failed ? el("p", "act-none", {}, `${h.name} didn't answer: ${h.failed}. This is how it last was.`) : null,
      h.paused && el("div", "act-held", {}, el("span", "", {}, `Wake-ups on ${h.name} are paused. What comes up is kept until you resume.`), button("Resume", `pause ${h.id}`, () => paused(h, false), "btn", { disabled: !h.on || busy.has(`pause ${h.id}`) })),
      ...held.map((x) => el("div", "act-held", {}, `${plural(x.n, "wake")} kept for “${cut(titleOf(h.id, x.conversation), 60)}”: ${x.why}. The oldest came ${ago(x.oldest)}.`)),
      typing?.host === h.id && h.on && daily(h),
    ];
  }
  const budgetWords = (h: Host) => (h.budget ? `${h.budget.used.toLocaleString("en")} of ${plural(h.budget.limit, "wake")} used in 24 hours` : "");

  /** The overview's part for a computer: a line for each chat, the one that wakes most first. */
  function computer(h: Host): HTMLElement {
    const per = new Map<string, Item[]>();
    for (const i of live(h)) per.set(i.conversation, [...(per.get(i.conversation) ?? []), i]);
    const wakes = (l: Item[]) => l.reduce((n, i) => n + i.wakes24h, 0);
    const rows = [...per].map(([conversation, l]) => ({ conversation, l, n: wakes(l) })).sort((a, b) => b.n - a.n || b.l.length - a.l.length).map(({ conversation, l, n }) => {
      const bad = l.filter((i) => i.checked && !i.checked.ok).length, no = h.paused ? 0 : l.filter(off).length, title = titleOf(h.id, conversation);
      const b = button("", `chat ${h.id}/${conversation}`, () => { go({ host: h.id, conversation }); }, "act-row");
      b.append(el("span", "act-t", {}, title), el("span", `act-when${bad ? " bad" : ""}`, {}, [bad ? `${bad} failing` : "", no ? `${no} paused` : "", l.length === 1 ? cut(l[0].what, 50) : `${l.length} can wake it`, n ? `${plural(n, "wake")} in 24 hours` : ""].filter(Boolean).join(" · ")));
      return b;
    });
    return el("section", `act-host${h.on ? "" : " off"}`, { "data-host": h.id },
      el("div", "act-h", {}, el("h4", "", {}, h.name), h.has && el("span", "act-sub", {}, budgetWords(h)), h.has && h.on && menuOf(h)),
      ...top(h), ...rows, h.has && !rows.length && h.on && el("p", "act-none", {}, "Nothing here wakes an agent by itself."));
  }

  // ---- one chat's
  function row(h: Host, i: Item): HTMLElement {
    const key = `${h.id}/${i.id}`, open = opened === key, bad = !!i.checked && !i.checked.ok, own = i.source !== "watch";
    // (all of them are paused with the computer's wake-ups: that's said once, over the list)
    const itsOwn = off(i) && (!h.paused || i.state !== "paused");
    const right = itsOwn ? "paused" : bad ? "failing" : i.next && !h.paused ? `next ${when(i.next)}` : i.last ? ago(i.last.at) : "";
    const head = button("", `row ${key}`, () => { opened = open ? "" : key; sure = ""; draw(); }, "act-row", { "aria-expanded": String(open) });
    head.append(el("span", "act-kind", {}, i.kind), el("span", "act-t", {}, i.what), el("span", `act-when${bad && !itsOwn ? " bad" : ""}`, {}, right));
    if (!open) return head;
    const facts = el("dl", ""), add = (k: string, v: string) => facts.append(el("dt", "", {}, k), el("dd", "", {}, v));
    if (itsOwn) add("State", i.state);
    if (i.next) add("Next", when(i.next));
    add("Last", i.last ? `${i.last.what}, ${ago(i.last.at)}` : "nothing yet");
    if (i.checked) add("Checked", `${ago(i.checked.at)}${i.checked.ok ? "" : `: ${i.checked.error ?? "it failed"}`}`);
    add("Wakes", `${i.wakes24h.toLocaleString("en")} in the last 24 hours`);
    if (i.until) add("Ends", when(i.until));
    const on = (k: string) => ({ disabled: !h.on || busy.has(k) });
    const acts = sure === key
      ? el("div", "act-acts", { role: "alertdialog", "aria-label": "Delete it?" }, el("span", "", {}, "Delete it? It stops, and won't wake the agent again."),
        button("Delete", `end ${key}`, () => ask<{ ended: boolean }>(h.id, `end ${key}`, "sensor.end", { id: i.id }, (r) => { sure = ""; opened = ""; return r.ended ? "Deleted." : "It had ended already."; }), "btn danger", on(`end ${key}`)), button("Keep", `keep ${key}`, () => { sure = ""; draw(); }))
      : el("div", "act-acts", {},
        own && itsOwn && button("Resume", `resume ${key}`, () => ask(h.id, `resume ${key}`, "sensor.resume", { id: i.id }, () => "It runs again."), "btn", on(`resume ${key}`)),
        own && button("Run now", `run ${key}`, () => ask<{ started: boolean; queued?: boolean }>(h.id, `run ${key}`, "sensor.run", { id: i.id }, (r) => (r.started ? "Started." : r.queued ? "It runs as soon as it can." : "It isn't there any more.")), "btn", on(`run ${key}`)),
        button("Delete…", `ask ${key}`, () => { sure = key; draw(); body()?.querySelector<HTMLElement>(`[data-key="keep ${CSS.escape(key)}"]`)?.focus(); }, "btn", { disabled: !h.on }));
    return el("div", "act-open", {}, head, el("div", "act-more", {}, facts, acts));
  }
  function chatList(h: Host): Kid[] {
    const its = live(h).filter((i) => i.conversation === where!.conversation).sort((a, b) => Number(off(a)) - Number(off(b)) || b.wakes24h - a.wakes24h || b.created - a.created);
    const q = filter.trim().toLowerCase(), l = q ? its.filter((i) => `${i.kind} ${i.what}`.toLowerCase().includes(q)) : its;
    const search = its.length > FILTER_OVER || q ? el("input", "act-find", { type: "search", placeholder: "Find one", value: filter, "aria-label": "Find one of them", "data-key": "find" }) : null;
    if (search) search.oninput = () => { filter = search.value; draw(); };
    return [search, ...l.map((i) => row(h, i)), h.has && !l.length && el("p", "act-none", {}, q ? "None of them says that." : "Nothing wakes this chat's agent by itself.")];
  }

  const body = () => dlg?.querySelector<HTMLElement>(".act-body");
  function go(w: Where | null) { where = w; opened = sure = filter = menu = said = ""; typing = null; reading = null; draw(); body()?.scrollTo(0, 0); (dlg?.querySelector("[data-key='all'], [data-key='close']") as HTMLElement | null)?.focus(); }
  function draw() {
    if (!dlg) return;
    // (a button pressed is let go first, or its click is lost)
    if (pressed) { owed = true; return; }
    const hosts = activity.all(), at = where && hosts.find((h) => h.id === where!.host);
    if (!at) where = null;
    const running = where ? [] : o.running();
    // (what was being read changed, or is no longer there: it has to be looked at again)
    if (reading && !hosts.some((h) => h.proposals.some((p) => `${h.id}/${p.id}` === reading!.key && p.sha === reading!.sha))) { if (hosts.some((h) => h.proposals.some((p) => `${h.id}/${p.id}` === reading!.key))) said = "What you were reading has changed. Review it again."; reading = null; }
    const asks = hosts.flatMap((h) => h.proposals.filter((p) => !where || (h.id === where.host && p.conversation === where.conversation)).map((p) => ({ h, p })));
    const names = hosts.flatMap((h) => [...h.items, ...h.proposals].map((x) => o.chat(h.id, x.conversation)?.title));
    const sig = JSON.stringify([where, filter, reading, opened, sure, typing?.host, menu, said, [...busy], hosts, running, names, reading ? 0 : Math.floor(Date.now() / 60_000)]);
    if (sig === drawn) return;
    drawn = sig;
    const b = body()!, focus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".act-dlg [data-key]"), key = focus?.dataset.key, sel = focus instanceof HTMLInputElement ? [focus.selectionStart, focus.selectionEnd] as const : null;
    const scrolls = new Map([...b.querySelectorAll<HTMLElement>("[data-scroll]")].map((e) => [e.dataset.scroll!, e.scrollTop])), y = b.scrollTop;
    const nothing = !where && !asks.length && !running.length && !hosts.length;
    dlg.querySelector(".act-title")!.replaceChildren(...(where ? [button("‹ All", "all", () => go(null), "act-back", { "aria-label": "All activity" }), el("span", "", {}, titleOf(where.host, where.conversation))] : ["Activity"]));
    b.replaceChildren(...[
      asks.length > 0 && el("section", "", {}, el("h4", "", {}, "Waiting for you"), ...asks.map(({ h, p }) => proposal(h, p))),
      running.length > 0 && el("section", "", {}, el("h4", "", {}, "Running now"), ...running.map((r) => el("div", "act-run", {}, el("span", "act-t", {}, r.title), el("span", "act-sub", {}, r.host ? `${r.agent} on ${r.host}` : `${r.agent} in this browser`), button("Open", `open ${r.id}`, () => { close(); o.openChat(r.id); }), button("Stop", `stop ${r.id}`, async () => { say("Stopping it…"); say((await o.stop(r)) ?? ""); })))),
      ...(where && at ? [el("section", at.on ? "" : "off", {}, ...top(at), ...chatList(at)), el("div", "act-acts", {}, button("Open the chat", "chat", () => { const c = where!.conversation; close(); o.openChat(c); }))] : hosts.map(computer)),
      nothing && el("p", "act-none", {}, "Nothing is running, and none of your computers is paired with this browser."),
    ].filter((x): x is HTMLElement => !!x));
    const status = dlg.querySelector(".act-said")!;
    if (status.textContent !== said) status.textContent = said;
    for (const e of b.querySelectorAll<HTMLElement>("[data-scroll]")) e.scrollTop = scrolls.get(e.dataset.scroll!) ?? 0;
    b.scrollTop = y;
    if (key && !document.activeElement?.closest(".act-dlg [data-key]")) { const e = dlg.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`); e?.focus({ preventScroll: true }); if (sel && e instanceof HTMLInputElement) try { e.setSelectionRange(...sel); } catch {} }
    const box = typing && dlg.querySelector<HTMLInputElement>(`[data-key="daily ${CSS.escape(typing.host)}"]`);
    if (box && key?.startsWith("menu ")) { box.focus(); box.select(); }
  }
  function close() { dlg?.close(); }
  function open(w?: Where, sensor?: string) {
    where = w ?? null; filter = opened = sure = said = menu = drawn = ""; typing = null;
    const p = sensor && activity.get(w?.host ?? "")?.proposals.find((x) => x.id === sensor);
    reading = p ? { key: `${w!.host}/${p.id}`, sha: p.sha } : null;
    if (!dlg) {
      const d = (dlg = el("dialog", "act-dlg", { "aria-label": "Activity" }, el("div", "act-top", {}, el("h3", "act-title"), button("✕", "close", close, "act-x", { "aria-label": "Close" })), el("div", "act-body", {}), el("div", "act-said", { role: "status" })));
      const up = () => { if (!pressed) return; pressed = false; if (owed) { owed = false; setTimeout(draw); } };
      d.addEventListener("pointerdown", (e) => { pressed = true; if (menu && !(e.target as Element).closest(".act-menu")) { menu = ""; owed = true; } });
      addEventListener("pointerup", up); addEventListener("pointercancel", up);
      d.addEventListener("cancel", (e) => { if (menu) { e.preventDefault(); menu = ""; draw(); } });
      d.addEventListener("click", (e) => { if (e.target !== d) return; const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close(); });
      d.addEventListener("close", () => { removeEventListener("pointerup", up); removeEventListener("pointercancel", up); clearInterval(timer); d.remove(); if (dlg === d) dlg = null; pressed = owed = false; reading = null; typing = null; });
      document.body.append(d);
      d.showModal();
      timer = setInterval(() => activity.refresh(), 60_000);
    }
    activity.refresh(true);
    draw();
  }
  return { open, changed: draw, gone: close, get shown() { return !!dlg; } };
}
