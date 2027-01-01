// What the person's agents used, as they see it (page/usage.ts opens it): one window over all their computers and this
// browser. First how fast their subscriptions are used, and whether they last (rate.ts). Then what was paid for it, and beside that, never added to it, what a subscription's part would have cost through
// the providers' APIs: both in total, per day, by model and by chat, for the days and the place chosen. A place that can't be asked is named, never left out of a sum without a word; so are tokens no price is
// known of. A chat's title is text.
import { PRICE_PAGES } from "../../workspace/agent-chat/prices";
import { modelWords, usdWords } from "../../workspace/agent-chat/use-box";
import type { Computers } from "../window/computers";
import { el, type Kid, makeWindow, plural } from "../window/window";
import { add, apiNone, apiOf, bars, csv, dayAt, dayOf, type Range, stretch, summed, type Sums, ticks, tokens, type Usage, zero } from "./data";
import { limits, type Used, wordsOf } from "./limits";
import { pace } from "./rate";
import rateCss from "./rate.css" with { type: "text" };
import css from "./usage.css" with { type: "text" };
import { type At, openWeeks } from "./weeks";

export type ViewOptions = {
  usage: Usage;
  computers: Computers;
  /** a chat's title, where it's known; its place's id with it */
  title: (place: string, chat: string) => string | null;
  openChat: (id: string) => void;
  /** the subscriptions signed in to on the person's computers, with how much of each is used */
  subs: () => Sub[];
  /** the window was closed */
  closed?: () => void;
};
export type Sub = { place: string; where: string; program: string; name: string; /** its computer's own, whose name says which computer */ own: boolean; who: string; usage: Used };
export type View = { /** at: with that sign-in in view */ open(at?: At): void; pricesChanged(): void; changed(): void; gone(): void };

const RANGES: [Range, string][] = [["today", "Today"], ["7", "7 days"], ["30", "30 days"], ["month", "This month"], ["all", "All"]];
const FEW = 8, EVERY_MS = 60_000;
const SRC: Record<string, string> = { openrouter: "OpenRouter", own: "your endpoint", browser: "in this browser" };
const PAID: Record<string, string> = { openrouter: "OpenRouter", own: "your endpoints", extra: "extra usage of your subscriptions", key: "your API keys" };
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const few = (n: number) => (n < 10_000 ? n.toLocaleString("en") : compact.format(n));
const words = (day: string, year = false) => new Date(dayAt(day)).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
/** (a cent at the least: a sum of many is no place for ten-thousandths) */
const money = (x: number) => (x > 0 && x < 0.01 ? "under $0.01" : usdWords(x));
/** A sum of money in a table: `none`, tokens of it no price is known of. */
const cell = (usd: number, none = 0) => (none ? (usd ? `${usdWords(usd)}+` : "not known") : usd ? money(usd) : "–");
const used = (s: Sums) => tokens(s) > 0 || s.usd > 0 || s.missingSearches > 0;
const paidCell = (s: Sums, maybeGuess = false): Kid => {
  const mark = (maybeGuess || s.guess > 0) && s.spent ? "≈" : "";
  if (s.missingSearches && s.spent) return el("span", "use-bound", {}, `at least ${mark}${usdWords(s.spent)}`);
  return mark + cell(s.spent, s.paidNone || s.missingSearches);
};
const paidWords = (s: Sums) => s.missingSearches ? (s.spent ? `at least ${usdWords(s.spent)}` : "amount not known")
  : (s.guess > 0 ? (s.spent < 0.01 ? "≈" : "about ") : "") + money(s.spent);
const paymentUnknown = (s: Sums) => `Payment unknown · ${cell(s.apart, s.apartNone)}`;
/** Keep an unknown payment method or split out of both money columns. */
const withPayment = (name: Kid, s: Sums, unclear = false) => s.apart || s.apartNone
  ? el("div", "", {}, name, el("small", "use-apart", {}, unclear ? "Payment split unknown" : paymentUnknown(s))) : name;
/** One of the two totals: at the least so much, where some of it has no price known. */
const total2 = (usd: number, none: number, sure: boolean) => (none ? (usd ? `At least ${usdWords(usd)}` : "Not known") : usd > 0 && usd < 0.01 ? "Under $0.01" : `${sure ? "" : "About "}${usdWords(usd)}`);

export function mountUsage(o: ViewOptions): View {
  const { usage } = o;
  if (!document.getElementById("usage-css")) document.head.append(el("style", "", { id: "usage-css" }, css + rateCss));
  /** the place shown ("*": all of them); whether every chat is listed; the bar looked at */
  let only = "*", all = false, at = -1, busy = false, said = "", timer: ReturnType<typeof setTimeout> | undefined, asked = 0;
  const weeks = openWeeks({ ...o.computers, changed: () => { if (win.shown) win.draw(); } });
  /** the sign-in it was opened for; `aims`: it's to be brought into view once it's there */
  let here: At | null = null, aims = 0;
  /** what the person opened of each program's rate */
  let opened: Record<string, { how?: boolean; all?: boolean }> = {};

  // Refresh every minute, or at the start of the next local day if that's sooner.
  function refresh(dial = false) {
    const now = Date.now();
    timer = setTimeout(() => { refresh(); win.draw(); }, Math.min(EVERY_MS, stretch("today", now).to - now));
    usage.refresh(dial);
    asked = now; weeks.refresh(dial);
  }
  /** How fast the subscriptions are used: of all the computers, whatever place is chosen for what's below. */
  function rates(): Kid[] {
    const now = Date.now(), l = weeks.weeks(now, (p) => o.subs().some((s) => s.program.startsWith(p)), here), not = l.length ? weeks.not() : [];
    return [...l.map(({ program, rate, here }) => rate ? pace(program, rate, now, (opened[program] ??= {}), () => win.draw(), here)
      : el("section", "pace waits", { "aria-label": `${program} subscriptions`, "aria-busy": "true" }, el("header", "pace-head", {}, el("h4", "", {}, program), el("p", "pace-state", {}, "…")))),
      ...(not.length ? [el("div", "pace-not", { role: "status" }, ...not.map((p) => el("div", "", {}, p.first ? `Still asking ${p.name}: its subscriptions aren't counted yet.` : p.before ? `No answer from ${p.name}: its subscriptions are as it last said.` : `Subscriptions on ${p.name} aren't counted.`)))] : [])];
  }
  const subs = () => { const l = places(); return o.subs().filter((s) => l.some((p) => p.id === s.place)); };
  const places = () => { const l = usage.places(); return l.some((p) => p.id === only) ? l.filter((p) => p.id === only) : l; };
  function choose(r: Range) { at = -1; all = false; said = ""; usage.set(r); win.draw(); }
  async function save() {
    if (busy) return;
    busy = true; said = ""; win.draw();
    const { from } = stretch(usage.range), { rows, not } = await usage.rows(places().map((p) => p.id));
    busy = false;
    if (!win.shown) return;
    if (!rows.length) { said = not.length ? `Nothing to download: no answer from ${not.join(", ")}.` : "Nothing was used then."; return win.draw(); }
    rows.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    const name = `usage-${usage.range === "all" ? "" : `${dayOf(from)}-to-`}${dayOf(Date.now())}.csv`;
    const text = csv(["day", "place", "chat", "title", "agent", "model", "ran on", "paid by", "new input", "read from cache", "written to cache", "of that for an hour", "output", "of that thinking", "US dollars paid", "of that an estimate", "US dollars at API prices (not paid)", "tokens with no known price", "US dollars with unknown payment method", "searches with no known price", "paid amount qualifier"],
      rows.map((r) => [r.day, r.place, r.chat, o.title(r.placeId, r.chat) ?? "", r.agent, r.model, r.src, r.paid || (r.src ? "" : "unknown"), r.input ?? 0, r.read ?? 0, r.write ?? 0, r.write1h ?? 0, r.output ?? 0, r.thinking ?? 0, ...[r.spent ?? 0, r.guess ?? 0, apiOf(r)].map((x) => Math.round(x * 1e6) / 1e6), r.none ?? 0, Math.round((r.apart ?? 0) * 1e6) / 1e6, r.missingSearches ?? 0, r.missingSearches || r.paidNone ? (r.spent ? "at least" : "unknown") : ""]));
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    el("a", "", { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    said = `${plural(rows.length, "row")} in ${name}.${not.length ? ` Not in it: ${not.join(", ")}.` : ""}`;
    win.draw();
  }

  /** The days, as bars; one is looked at with the pointer or the arrow keys, and said in the line over them. */
  function chart(days: ReturnType<typeof bars>, unit: "usd" | "tokens"): Kid {
    if (days.length < 2) return null;
    // (a separate bar for each amount, side by side)
    const amounts: [string, string, (s: Sums) => number][] = [["paid", "Paid", (s) => s.spent], ["api", "API price", apiOf], ["apart", "Payment unknown", (s) => s.apart]], all = unit === "usd" ? amounts.filter(([, , f]) => days.some((d) => f(d.sums))) : [["api", "Tokens", tokens] as (typeof amounts)[number]];
    // (the days it was last told of are over, and the new ones aren't known yet: no day here has anything)
    if (!all.length) return null;
    const up = ticks(Math.max(...days.flatMap((d) => all.map(([, , f]) => f(d.sums))))), top = up[up.length - 1], year = days[0].from.slice(0, 4) !== days[days.length - 1].to.slice(0, 4);
    const axis = (x: number) => (unit === "usd" ? `$${x >= 10_000 ? compact.format(x) : x.toLocaleString("en", { maximumFractionDigits: 6, minimumFractionDigits: x && top < 10 ? 2 : 0 })}` : few(x));
    const span = (d: { from: string; to: string }) => (d.from === d.to ? words(d.from, year) : `${words(d.from, year)} – ${words(d.to, year)}`);
    const costs = (s: Sums) => (s.none && !s.usd ? ["cost not known"] : [s.spent || s.missingSearches ? `paid ${paidWords(s)}` : "", apiOf(s) ? `API price ${money(apiOf(s))}` : "", s.apart ? `payment unknown ${money(s.apart)}` : "", s.none ? "some not known" : ""].filter(Boolean));
    const tell = (d: (typeof days)[number]) => `${span(d)}: ${used(d.sums) ? [...costs(d.sums), `${few(tokens(d.sums))} tokens`].join(", ") : "nothing"}`;
    const head = `${unit !== "usd" ? "Tokens" : all.length > 1 ? "Cost" : all[0][1]} per ${days[1].from === dayOf(dayAt(days[0].from, 1)) ? "day" : days[1].from === dayOf(dayAt(days[0].from, 7)) ? "week" : "month"}`;
    const line = el("div", "use-line", { role: "status" }), cols = days.map((d) => el("div", "use-col", {}, ...all.map(([k, , f]) => { const v = f(d.sums), b = el("i", `use-bar ${k}`); b.style.height = v > 0 ? `max(2px, ${(v / top) * 100}%)` : "0"; return b; })));
    const key = () => [`${head} `, ...(all.length > 1 ? all.map(([k, label]) => el("span", `use-key ${k}`, {}, label)) : [])];
    const look = (i: number) => { at = i; cols.forEach((c, k) => c.classList.toggle("on", k === i)); if (i < 0) line.replaceChildren(...key()); else line.textContent = tell(days[i]); };
    // (as many dates under them as fit on a phone too)
    const every = Math.ceil(days.length / (year ? 4 : 5)), plot = el("div", "use-plot", { tabIndex: 0, "data-key": "chart", role: "group", "aria-label": `${head}. Left and right arrow keys: each one` },
      ...up.map((x) => { const g = el("div", "use-grid", {}, el("span", "", {}, axis(x))); g.style.bottom = `${(x / top) * 100}%`; return g; }), el("div", "use-cols", {}, ...cols));
    plot.onpointermove = plot.onpointerdown = (e) => { const r = cols[0].parentElement!.getBoundingClientRect(), i = Math.floor(((e.clientX - r.left) / r.width) * days.length); if (i >= 0 && i < days.length) look(i); };
    plot.onpointerleave = (e) => { if (e.pointerType === "mouse") look(-1); };
    plot.onblur = () => queueMicrotask(() => { if (plot.isConnected) look(-1); });
    plot.onkeydown = (e) => {
      const i = { ArrowLeft: at < 0 ? days.length - 1 : Math.max(0, at - 1), ArrowRight: at < 0 ? 0 : Math.min(days.length - 1, at + 1), Home: 0, End: days.length - 1 }[e.key];
      if (i !== undefined) { e.preventDefault(); look(i); }
    };
    look(at < days.length ? at : -1);
    return el("section", "use-chart", {}, line, plot, el("div", "use-days", { "aria-hidden": "true" }, ...days.map((d, i) => el("span", "", {}, i % every ? "" : words(d.from, false)))));
  }
  const table = (cls: string, head: string[], rows: Kid[][]) => el("table", `use-table ${cls}`, {}, el("thead", "", {}, el("tr", "", {}, ...head.map((h) => el("th", "", { scope: "col" }, h)))), el("tbody", "", {}, ...rows.map((r) => el("tr", "", {}, ...r.map((c) => el("td", "", {}, c))))));

  /** Which chats couldn't be read: by their titles, the first few. */
  const unreadWords = (where: string, titles: (string | null)[]) => {
    const named = titles.filter((t): t is string => !!t).slice(0, 3).map((t) => `“${t}”`), more = titles.length - named.length;
    const what = [...named, ...(more ? [named.length ? `${more} more` : more === 1 ? "one chat" : `${more} chats`] : [])];
    return `Not all counted: ${where} couldn't read ${what.length > 1 ? `${what.slice(0, -1).join(", ")} and ${what.at(-1)}` : what[0]}.`;
  };
  function body(): Kid[] {
    const every = usage.places(), shown = places(), { from, to } = stretch(usage.range), days = shown.flatMap((p) => p.answer?.days ?? []), sum = summed(days), total = tokens(sum), any = used(sum);
    const pick = el("select", "use-place", { "data-key": "place", "aria-label": "Where" }, el("option", "", { value: "*" }, "Everywhere"), ...every.map((p) => el("option", "", { value: p.id }, p.name)));
    pick.value = shown.length === every.length ? "*" : only;
    pick.onchange = () => { only = pick.value; at = -1; all = false; said = ""; win.draw(); };
    const row = el("div", "use-filters", {}, el("div", "use-ranges", { role: "group", "aria-label": "When" }, ...RANGES.map(([r, label]) => { const b = el("button", "", { type: "button", "data-key": `range ${r}`, "aria-pressed": String(usage.range === r) }, label); b.onclick = () => { if (usage.range !== r) choose(r); }; return b; })), every.length > 1 && pick);
    const waits = shown.some((p) => p.asking && !p.answer), not = shown.filter((p) => p.no), reading = shown.filter((p) => p.answer?.reading), torn = shown.filter((p) => p.answer?.unread?.length);

    // ---- by model, and by how it was paid
    const models = new Map<string, { model: string; src: string; sums: Sums }>(), ways = new Map<string, Sums>();
    for (const d of days) {
      const k = `${d.src} ${d.model}`, m = models.get(k) ?? { model: d.model, src: d.src, sums: zero() };
      add(m.sums, d); models.set(k, m);
      if (d.spent) ways.set(d.src || d.paid, add(ways.get(d.src || d.paid) ?? zero(), d));
    }
    const byModel = [...models.values()].sort((a, b) => b.sums.usd - a.sums.usd || tokens(b.sums) - tokens(a.sums));

    // ---- the two totals, each with what it is
    const how = [...ways].sort((a, b) => b[1].usd - a[1].usd).map(([k, s]) => (ways.size === 1 ? PAID[k] : `${PAID[k]} ${paidWords(s)}`)).join(", ");
    const guess = sum.spent && sum.guess > 0 ? (sum.guess > sum.spent * 0.999 ? "an estimate" : `${money(sum.guess)} of it an estimate`) : "";
    const planned = days.some((d) => d.paid === "plan" && !d.src);
    const pending = any && waits ? el("div", "", { role: "status" }, "Partial total. Still waiting for a computer to reply.") : null;
    const sumOf = (name: string, value: string, what: string, extra: Kid = null) => el("div", `use-sum ${name}`, {}, el("div", "use-name", {}, name === "paid" ? "Paid" : "API price"), el("div", "use-big", {}, value), el("div", "use-sub", {}, what.replace(/^./, (x) => x.toUpperCase()), extra));
    const head = el("div", "use-head", {}, ...(!any ? [el("div", "use-sum", {}, el("div", "use-name", {}, "\u00a0"), el("div", "use-big", {}, waits ? "…" : "Nothing used"), el("div", "use-sub", {}, waits ? "Adding it up" : ""))] : [
      sumOf("paid", total2(sum.spent, sum.paidNone || sum.missingSearches, sum.guess === 0), [how, guess].filter(Boolean).join("; "), pending),
      sumOf("api", total2(apiOf(sum), apiNone(sum), !apiOf(sum)), planned ? "of what your subscriptions include" : sum.apart || sum.apartNone ? "" : "nothing used on a subscription"),
      el("div", "use-all-tokens", {}, `${few(total)} tokens`, sum.apart || sum.apartNone ? ` · ${paymentUnknown(sum)} (excluded from both totals)` : "")]));

    // If only a computer has usage, keep the chart's focus here while waiting for the new day's totals.
    if (!any && waits) { head.dataset.key = "chart"; head.tabIndex = -1; }

    // ---- by chat
    const chats = shown.flatMap((p) => (p.answer?.chats ?? []).map((c) => ({ place: p, ...c, sums: summed([c]) }))).sort((a, b) => b.sums.usd - a.sums.usd || tokens(b.sums) - tokens(a.sums)), more = shown.reduce((n, p) => n + (p.answer?.more ?? 0), 0);
    const name = (c: (typeof chats)[number]): Kid => {
      const t = c.gone ? null : o.title(c.place.id, c.chat);
      if (t === null) return el("span", "use-gone", { title: c.chat }, c.gone ? "A chat you removed" : "A chat not in the list here");
      const b = el("button", "use-chat", { type: "button", "data-key": `chat ${c.place.id}/${c.chat}`, title: t }, t || "Untitled chat");
      b.onclick = () => { win.close(); o.openChat(c.chat); };
      return b;
    };
    const rest = el("button", "btn", { type: "button", "data-key": "all chats" }, all ? "Show fewer" : `Show all ${chats.length}`);
    rest.onclick = () => { all = !all; win.draw(); };
    const down = el("button", "btn", { type: "button", "data-key": "csv", disabled: busy || !any }, "Download CSV");
    down.onclick = () => void save();
    const link = (k: keyof typeof PRICE_PAGES, label: string) => el("a", "", { href: PRICE_PAGES[k].url, target: "_blank", rel: "noopener noreferrer", "data-key": `prices ${k}` }, label);
    const many = shown.length > 1;

    return [...rates(), row, head,
      ...(not.length || reading.length || torn.length ? [el("div", "use-not", { role: "status" }, ...not.map((p) => el("div", "", {}, p.answer ? `${p.no}: what it last said is counted.` : `Not counted: ${p.no}.`)), ...reading.map((p) => el("div", "", {}, `${p.name} is still adding up its older chats (${p.answer!.reading!.done} of ${p.answer!.reading!.total}).`)), ...torn.map((p) => el("div", "", {}, unreadWords(p.name, p.answer!.unread!.map((c) => o.title(p.id, c))))))] : []),
      subs().length > 0 && el("section", "use-subs", {}, el("h4", "", {}, "Subscriptions"), ...subs().map((s) => el("div", "use-subscription", {},
        el("div", "", {}, el("b", "", {}, s.program), ` ${s.who || s.name}`, el("small", "", {}, [s.who ? s.name : "", s.own || new Set(subs().map((x) => x.place)).size < 2 ? "" : `on ${s.where}`].filter(Boolean).join(" · "))), limits(s.usage, weeks.in(s.place)).el))),
      (total > 0 || sum.usd > 0) && chart(bars(days, from, to), sum.usd > 0 ? "usd" : "tokens"),
      any && el("section", "", {}, el("h4", "", {}, "Models"), table("models", ["Model", "New input", "From cache", "Output", "Paid", "API price"], byModel.map((m) => [
        withPayment(el("span", "", { title: m.model }, m.model ? modelWords(m.model) : "Not recorded", m.src && el("small", "", {}, ` ${SRC[m.src] ?? m.src}`)), m.sums),
        few(m.sums.input + m.sums.write), few(m.sums.read), few(m.sums.output), m.src === "browser" ? "free" : paidCell(m.sums), cell(apiOf(m.sums), apiNone(m.sums))]))),
      any && el("section", "", {}, el("h4", "", {}, "Chats"), table("chats", ["Chat", ...(many ? ["Where"] : []), "Tokens", "Paid", "API price"], (all ? chats : chats.slice(0, FEW)).map((c) => [withPayment(name(c), c.sums, c.unclear), ...(many ? [c.place.name] : []), few(tokens(c.sums)), paidCell(c.sums, c.maybeGuess), cell(apiOf(c.sums), apiNone(c.sums))])),
        chats.length > FEW && rest, more > 0 && all && el("p", "use-note", {}, `And ${plural(more, "chat")} that used less: they're in the file.`)),
      el("div", "use-foot", {}, el("p", "use-note", {}, sum.missingSearches ? `${plural(sum.missingSearches, "search", "searches")} with no known price excluded from Paid. ` : "", ...(sum.none ? [`${few(sum.none)} tokens aren't in the cost: no price is known of their model, or they're from before it was recorded. `] : []), "≈ marks a total that may include an estimate. Paid uses OpenRouter's reported charges when available. We estimate missing charges, API key costs and extra usage. Subscription fees are excluded. API price is what your subscriptions' part would have cost by the token. By the prices of ", link("anthropic", "Anthropic"), " and ", link("openai", "OpenAI"), `, read ${words(PRICE_PAGES.anthropic.read, true)}.`), down),
    ];
  }
  const win = makeWindow({
    label: "Usage",
    sig: () => JSON.stringify([here, weeks.sig(), opened, Math.floor(Date.now() / EVERY_MS), usage.range, only, all, busy, said, dayOf(Date.now()), usage.places().map((p) => [p.id, p.name, p.asking && !p.answer, p.no, p.answer, p.answer?.chats.slice(0, 200).map((c) => o.title(p.id, c.chat))]), subs().map((s) => [s.place, s.where, s.program, s.name, s.who, wordsOf(s.usage)])]),
    title: () => [el("span", "", {}, "Usage")],
    body, said: () => said,
    // (once, unless the person has begun to use the window meanwhile)
    drawn: (was) => {
      const row = aims && win.find(".pace-sub.here");
      if (!row) return;
      const late = Date.now() > aims || (was !== undefined && was !== "close");
      aims = 0;
      if (!late) { row.focus({ preventScroll: true }); row.scrollIntoView({ block: "nearest" }); }
    },
    closed: () => { o.closed?.(); clearTimeout(timer); opened = {}; here = null; aims = 0; usage.stop(); said = ""; at = -1; all = false; },
  });
  return {
    open(at) { if (at) { here = at; aims = Date.now() + 10_000; } if (!win.shown) refresh(true); win.open(); },
    pricesChanged: () => { if (win.shown) usage.refresh(); },
    // (a sign-in's use changed, say: asked again, not more than every few seconds)
    changed: () => { if (!win.shown) return; if (Date.now() - asked > 5000) { asked = Date.now(); weeks.refresh(); } win.draw(); },
    gone() { usage.forget(); weeks.forget(); only = "*"; win.close(); },
  };
}

/** (the page opens both together: page/usage.ts) */
export { openUsage } from "./data";
