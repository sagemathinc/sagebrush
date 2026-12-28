// What the person's agents used, as they see it (page/usage.ts opens it): one window over all their computers and this
// browser. What it came to through the providers' APIs, a bar per day, then by model and by chat, for the days and the
// place chosen. A place that can't be asked is named, never left out of a sum without a word; so are tokens no price is
// known of. A chat's title is text.
import { PRICE_PAGES } from "../../workspace/agent-chat/prices";
import { modelWords, usdWords } from "../../workspace/agent-chat/use-box";
import { SUMS, type Sums, zero } from "../../workspace/agent-chat/use-sums";
import { el, type Kid, makeWindow, plural, type Props } from "../window/window";
import { add, bars, csv, dayAt, dayOf, type Range, stretch, summed, ticks, tokens, type Usage } from "./data";
import css from "./usage.css" with { type: "text" };

export type ViewOptions = {
  usage: Usage;
  /** a chat's title, where it's known; its place's id with it */
  title: (place: string, chat: string) => string | null;
  openChat: (id: string) => void;
};
export type View = { open(): void; changed(): void; gone(): void };

const RANGES: [Range, string][] = [["today", "Today"], ["7", "7 days"], ["30", "30 days"], ["month", "This month"], ["all", "All"]];
const FEW = 8, EVERY_MS = 60_000;
const SRC: Record<string, string> = { openrouter: "OpenRouter", own: "your endpoint", browser: "in this browser" };
const PAID: Record<string, string> = { plan: "included in your subscriptions", extra: "extra usage of your subscriptions", key: "paid with your API keys" };
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const few = (n: number) => (n < 10_000 ? n.toLocaleString("en") : compact.format(n));
const words = (day: string, year = false) => new Date(dayAt(day)).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
/** (a cent at the least: a sum of many is no place for ten-thousandths) */
const money = (x: number) => (x > 0 && x < 0.01 ? "under $0.01" : usdWords(x));
const costCell = (s: Sums, free = false) => (free ? "free" : s.none ? (s.usd ? `${usdWords(s.usd)}+` : "not known") : money(s.usd));

export function mountUsage(o: ViewOptions): View {
  const { usage } = o;
  if (!document.getElementById("usage-css")) document.head.append(el("style", "", { id: "usage-css" }, css));
  /** the place shown ("*": all of them); whether every chat is listed; the bar looked at */
  let only = "*", all = false, at = -1, busy = false, said = "", timer: ReturnType<typeof setTimeout> | undefined;

  // Refresh every minute, or at the start of the next local day if that's sooner.
  function refresh(dial = false) {
    const now = Date.now();
    timer = setTimeout(() => refresh(), Math.min(EVERY_MS, stretch("today", now).to - now));
    usage.refresh(dial);
  }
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
    const text = csv(["day", "place", "chat", "title", "agent", "model", "ran on", "paid by", "new input", "read from cache", "written to cache", "of that for an hour", "output", "of that thinking", "US dollars through the API", "tokens with no known price"],
      rows.map((r) => [r.day, r.place, r.chat, o.title(r.placeId, r.chat) ?? "", r.agent, r.model, r.src, r.paid, r.input ?? 0, r.read ?? 0, r.write ?? 0, r.write1h ?? 0, r.output ?? 0, r.thinking ?? 0, Math.round((r.usd ?? 0) * 1e6) / 1e6, r.none ?? 0]));
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    el("a", "", { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    said = `${plural(rows.length, "row")} in ${name}.${not.length ? ` Not in it: ${not.join(", ")}.` : ""}`;
    win.draw();
  }

  /** The days, as bars; one is looked at with the pointer or the arrow keys, and said in the line over them. */
  function chart(days: ReturnType<typeof bars>, unit: "usd" | "tokens"): Kid {
    if (days.length < 2) return null;
    const of = (s: Sums) => (unit === "usd" ? s.usd : tokens(s)), up = ticks(Math.max(...days.map((d) => of(d.sums)))), top = up[up.length - 1], year = days[0].from.slice(0, 4) !== days[days.length - 1].to.slice(0, 4);
    const axis = (x: number) => (unit === "usd" ? `$${x >= 10_000 ? compact.format(x) : x.toLocaleString("en", { maximumFractionDigits: 6, minimumFractionDigits: x && top < 10 ? 2 : 0 })}` : few(x));
    const span = (d: { from: string; to: string }) => (d.from === d.to ? words(d.from, year) : `${words(d.from, year)} – ${words(d.to, year)}`);
    const tell = (d: (typeof days)[number]) => `${span(d)}: ${tokens(d.sums) ? `${d.sums.none && !d.sums.usd ? "cost not known" : `${d.sums.none ? "at least " : ""}${d.sums.none ? usdWords(d.sums.usd) : money(d.sums.usd)}`}, ${few(tokens(d.sums))} tokens` : "nothing"}`;
    const head = `${unit === "usd" ? "Cost" : "Tokens"} per ${days[1].from === dayOf(dayAt(days[0].from, 1)) ? "day" : days[1].from === dayOf(dayAt(days[0].from, 7)) ? "week" : "month"}`;
    const line = el("div", "use-line", { role: "status" }), cols = days.map((d) => { const v = of(d.sums), b = el("i", "use-bar"); b.style.height = v > 0 ? `max(2px, ${(v / top) * 100}%)` : "0"; return el("div", "use-col", {}, b); });
    const look = (i: number) => { at = i; cols.forEach((c, k) => c.classList.toggle("on", k === i)); line.textContent = i < 0 ? head : tell(days[i]); };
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
    const every = usage.places(), shown = places(), { from, to } = stretch(usage.range), days = shown.flatMap((p) => p.answer?.days ?? []), sum = summed(days), total = tokens(sum);
    const pick = el("select", "use-place", { "data-key": "place", "aria-label": "Where" }, el("option", "", { value: "*" }, "Everywhere"), ...every.map((p) => el("option", "", { value: p.id }, p.name)));
    pick.value = shown.length === every.length ? "*" : only;
    pick.onchange = () => { only = pick.value; at = -1; all = false; said = ""; win.draw(); };
    const row = el("div", "use-filters", {}, el("div", "use-ranges", { role: "group", "aria-label": "When" }, ...RANGES.map(([r, label]) => { const b = el("button", "", { type: "button", "data-key": `range ${r}`, "aria-pressed": String(usage.range === r) }, label); b.onclick = () => { if (usage.range !== r) choose(r); }; return b; })), every.length > 1 && pick);
    const waits = shown.some((p) => p.asking && !p.answer), not = shown.filter((p) => p.no), reading = shown.filter((p) => p.answer?.reading), torn = shown.filter((p) => p.answer?.unread?.length);

    // ---- by model, and by how it was paid
    const models = new Map<string, { model: string; src: string; sums: Sums }>(), paid = new Map<string, number>();
    for (const d of days) {
      const k = `${d.src} ${d.model}`, m = models.get(k) ?? { model: d.model, src: d.src, sums: zero() };
      add(m.sums, d); models.set(k, m);
      if (d.usd && PAID[d.paid] && !d.src) paid.set(d.paid, (paid.get(d.paid) ?? 0) + d.usd);
    }
    const byModel = [...models.values()].sort((a, b) => b.sums.usd - a.sums.usd || tokens(b.sums) - tokens(a.sums));
    // (all of it paid one way: that's said without its amount again)
    const how = [...paid].sort((a, b) => b[1] - a[1]).map(([k, usd]) => (paid.size === 1 && usd > sum.usd * 0.999 ? PAID[k] : `${money(usd)} ${PAID[k]}`));
    const big = !total ? (waits ? "…" : "Nothing used") : sum.usd || !sum.none ? sum.usd < 0.01 && !sum.none ? money(sum.usd).replace(/^u/, "U") : `${sum.none ? "At least " : "About "}${usdWords(sum.usd)}` : "Cost not known";
    const pending = total && waits ? el("div", "", { role: "status" }, "Partial total. Still waiting for a computer to reply.") : null;
    const head = el("div", "use-head", {}, el("div", "use-big", {}, big), el("div", "use-sub", {}, el("div", "", {}, total ? `through the API · ${few(total)} tokens` : waits ? "Adding it up" : ""), pending, el("div", "", {}, how.join(", ").replace(/^./, (x) => x.toUpperCase()))));

    // If only a computer has usage, keep the chart's focus here while waiting for the new day's totals.
    if (!total && waits) { head.dataset.key = "chart"; head.tabIndex = -1; }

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
    const down = el("button", "btn", { type: "button", "data-key": "csv", disabled: busy || !total }, "Download CSV");
    down.onclick = () => void save();
    const link = (k: keyof typeof PRICE_PAGES, label: string) => el("a", "", { href: PRICE_PAGES[k].url, target: "_blank", rel: "noopener noreferrer", "data-key": `prices ${k}` }, label);
    const many = shown.length > 1;

    return [row, head,
      ...(not.length || reading.length || torn.length ? [el("div", "use-not", { role: "status" }, ...not.map((p) => el("div", "", {}, p.answer ? `${p.no}: what it last said is counted.` : `Not counted: ${p.no}.`)), ...reading.map((p) => el("div", "", {}, `${p.name} is still adding up its older chats (${p.answer!.reading!.done} of ${p.answer!.reading!.total}).`)), ...torn.map((p) => el("div", "", {}, unreadWords(p.name, p.answer!.unread!.map((c) => o.title(p.id, c))))))] : []),
      total > 0 && chart(bars(days, from, to), sum.usd ? "usd" : "tokens"),
      total > 0 && el("section", "", {}, el("h4", "", {}, "Models"), table("models", ["Model", "New input", "From cache", "Output", "Cost"], byModel.map((m) => [
        el("span", "", { title: m.model }, m.model ? modelWords(m.model) : "Not recorded", m.src && el("small", "", {}, ` ${SRC[m.src] ?? m.src}`)),
        few(m.sums.input + m.sums.write), few(m.sums.read), few(m.sums.output), costCell(m.sums, m.src === "browser")]))),
      total > 0 && el("section", "", {}, el("h4", "", {}, "Chats"), table("chats", ["Chat", ...(many ? ["Where"] : []), "Tokens", "Cost"], (all ? chats : chats.slice(0, FEW)).map((c) => [name(c), ...(many ? [c.place.name] : []), few(tokens(c.sums)), costCell(c.sums, !c.sums.usd && !c.sums.none)])),
        chats.length > FEW && rest, more > 0 && all && el("p", "use-note", {}, `And ${plural(more, "chat")} that used less: they're in the file.`)),
      el("div", "use-foot", {}, el("p", "use-note", {}, ...(sum.none ? [`${few(sum.none)} tokens aren't in the cost: no price is known of their model, or they're from before it was recorded. `] : []), "By the prices of ", link("anthropic", "Anthropic"), " and ", link("openai", "OpenAI"), `, read ${words(PRICE_PAGES.anthropic.read, true)}. What a subscription includes costs nothing more.`), down),
    ];
  }
  const win = makeWindow({
    label: "Usage",
    sig: () => JSON.stringify([usage.range, only, all, busy, said, dayOf(Date.now()), usage.places().map((p) => [p.id, p.name, p.asking && !p.answer, p.no, p.answer, p.answer?.chats.slice(0, 200).map((c) => o.title(p.id, c.chat))])]),
    title: () => [el("span", "", {}, "Usage")],
    body, said: () => said,
    closed: () => { clearTimeout(timer); usage.stop(); said = ""; at = -1; all = false; },
  });
  return {
    open() { if (!win.shown) refresh(true); win.open(); },
    changed: () => { if (win.shown) win.draw(); },
    gone() { usage.forget(); only = "*"; win.close(); },
  };
}

/** (the page opens both together: page/usage.ts) */
export { openUsage } from "./data";
