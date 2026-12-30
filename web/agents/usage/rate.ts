// How fast the person's Claude and Codex subscriptions are used, for each program on its own (the Usage window, view.ts):
// whether that lasts, in a few words; what's left, used and renewed a day as numbers; the pace against what would last the
// week; and what is left of each subscription, by its next reset. The numbers come counted (agent-chat/week-rate.ts: agents
// are told the same ones); here they're only drawn, with times in the person's own zone.
//   - What isn't known is said to be so: an empty outline, never 0%.
//   - Each number a mark shows is text beside it, or its label.
import { type Rate, ratesShown, type State, type SubNow } from "../../workspace/agent-chat/week-rate";
import { el, type Kid } from "../window/window";

const HOUR = 3_600_000, DAY = 24 * HOUR, FEW = 6;
/** What will be unused at a reset is marked from this much on. */
const LOST = 0.1;
const clock = (at: number, day: boolean) => new Date(at).toLocaleString("en-US", { ...(day ? { weekday: "short" } : {}), hour: "numeric", ...(new Date(at).getMinutes() ? { minute: "2-digit" } : {}) });
/** A time within a week: "9 PM" today, "Thu 9 PM" after; with its date six days or more from
 *  now, before or after, where the weekday would say another week's. (A moment before the hour is that hour, and its day) */
export const soon = (t: number, now: number, at = Math.round(t / 60_000) * 60_000) => (Math.abs(at - now) >= 6 * DAY ? `${new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${clock(at, false)}` : clock(at, new Date(at).toDateString() !== new Date(now).toDateString()));
/** One decimal; a whole number, of whole things, without. */
const num = (x: number) => (x > 0 && x < 0.05 ? "under 0.1" : x.toFixed(1));
/** What renews a day: two decimals under one, as the rates beside it (ratesShown). */
const perDay = (x: number) => (x >= 0.995 || x <= 0 ? x.toFixed(1) : x < 0.005 ? "under 0.01" : x.toFixed(2));
/** Never 0% while something is left, nor 100% once something is used. */
export const percent = (x: number) => (x <= 0 ? 0 : x >= 1 ? 100 : Math.min(99, Math.max(1, Math.round(x * 100))));

const SHAPES: Record<State | "lost", string[]> = {
  more: ["M8 13V3.4M3.8 7.4 8 3.2l4.2 4.2"],
  right: ["m3.2 8.6 3.1 3.1 6.5-7"],
  out: ["M8 2.4 14.2 13H1.8L8 2.4Z", "M8 6.6v2.9M8 11.3v.1"],
  none: ["M4 8h8"],
  measuring: ["M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Z", "M8 4.8V8l2.2 1.6"],
  lost: ["M4 2.5h8M4 13.5h8M5 2.5c0 3 6 4.5 6 11M11 2.5c0 3-6 4.5-6 11"],
};
function icon(kind: keyof typeof SHAPES): SVGElement {
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg");
  for (const [k, v] of Object.entries({ class: `pace-icon ${kind}`, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) s.setAttribute(k, v);
  for (const d of SHAPES[kind]) { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d); s.append(p); }
  return s;
}

/** (never a time that's past already; rounded up where it's the latest it can be) */
const forecast = (out: number, now: number, latest?: boolean) => { const step = out - now < 2 * HOUR ? 60_000 : HOUR; return (latest ? Math.ceil(out / step) : Math.round(out / step)) * step; };
/** How long, short: "5 h". */
const ago = (ms: number) => { const m = Math.max(1, Math.round(ms / 60_000)); return m < 60 ? `${m} min` : ms < 47.5 * HOUR ? `${Math.round(ms / HOUR)} h` : `${Math.round(ms / HOUR / 24)} days`; };
/** The answer, in a few words. When they run out is a forecast: to the hour, to the minute in the last two; and of those with
 *  a number alone, where some have none. Where more was used, perhaps, than is known (`least`): only probably, or by then. */
export const headline = (r: Rate, now: number) => r.state === "more" ? (r.least || r.old ? "Probably room to use more" : "Room to use more") : r.state === "right" ? (r.least || r.old ? "Probably about right" : "About right")
  : r.state === "out" ? `${r.unknown.length ? `${r.known} of ${r.all} ` : ""}${r.out === null || r.out <= now ? "used up" : `${r.unknown.length && r.known > 1 ? "run" : "runs"} out ${r.old ? "about " : r.least ? "by " : ""}${soon(forecast(r.out, now, r.least && !r.old), now)}`}`.replace(/^[ru]/, (c) => c.toUpperCase()) : r.state === "none" ? "Not reported yet" : `Measuring since ${soon(r.since, now)}`;

/** One program's block. `open`: what the person opened of it, kept by who draws it anew; `redraw` once that changed. */
export function pace(program: string, r: Rate, now: number, open: { how?: boolean; all?: boolean }, redraw: () => void): HTMLElement {
  const key = program.toLowerCase(), used = r.perDay, over = r.old ? `over ${Math.round(r.recorded / HOUR)} h` : r.recorded > 23.5 * HOUR ? "last 24 h" : `last ${Math.round(r.recorded / HOUR)} h`;
  const by = r.under !== undefined ? "" : r.old ? "about " : r.least ? "at least " : "", told = r.state !== "measuring";
  const tile = (label: string, value: Kid[]) => el("div", "", {}, el("dt", "", {}, label), el("dd", "", {}, ...value));
  const shown = ratesShown(r), a = (x: string) => [x, el("small", "", {}, " a day")];
  const tiles = r.known > 0 && el("dl", "pace-tiles", {},
    tile(`weekly limit${r.known === 1 ? "" : "s"} left`, [num(r.left), el("small", "", {}, ` of ${r.known}`)]),
    used !== null && tile(`used, ${over}`, [by && el("small", "", {}, by), r.under !== undefined && el("small", "", {}, "under "), ...a(shown.perDay!.replace("under ", ""))]), used !== null && tile("renewed", a(perDay(r.renew))), used !== null && tile("would last the week", a(shown.lasts)));

  // ---- the pace: what's used a day, against the one mark at what lasts the week
  let gauge: Kid = null;
  if (used !== null) {
    const top = Math.max(used, r.lasts) * 1.18 || 1, bar = el("i", "pace-used"), tick = el("i", "pace-tick"), name = el("span", "pace-lasts", {}, "lasts the week"), at = (r.lasts / top) * 100;
    bar.style.width = `${(used / top) * 100}%`; tick.style.left = `${at}%`;
    // (what's used beyond the mark is drawn as such: not only longer)
    const over = used > r.lasts && el("i", "pace-over");
    if (over) { over.style.left = `${at}%`; over.style.width = `${((used - r.lasts) / top) * 100}%`; }
    // (over the bar's far end where the mark is too near its beginning)
    const scale = el("span", at < 25 ? "pace-far" : "", {}, "used a day");
    if (at < 25) scale.style.right = `${100 - (used / top) * 100}%`;
    // (its name ends at the mark where there's no room after it)
    if (at > 50) name.style.right = `${100 - at}%`; else name.style.left = `${at}%`;
    const says = `Used a day: ${by}${shown.perDay}. What would last the week: ${shown.lasts} a day.`;
    gauge = el("div", "pace-gauge", { role: "img", "aria-label": says, title: says }, el("div", "pace-scale", {}, scale, name), el("div", "pace-track", {}, bar, over, tick));
  }

  // ---- each subscription, by its next reset; those that said nothing yet last
  const subs = [...r.subs].sort((x, y) => (x.left === undefined ? 1 : 0) - (y.left === undefined ? 1 : 0) || (x.resets ?? Infinity) - (y.resets ?? Infinity));
  const upTo = r.old ? "about " : r.least ? "up to " : "";
  const row = (s: SubNow) => {
    const known = s.left !== undefined, fill = el("i", ""), lost = told && known && !s.old && s.lost !== undefined && s.lost >= LOST ? `${percent(s.lost)}%` : "", waits = known && s.left! > 0 && s.limited !== undefined && s.limited > now;
    if (known) fill.style.width = `${percent(s.left!)}%`;
    const reset = s.resets === undefined ? "" : `resets ${soon(s.resets, now)}`;
    return el("li", "pace-sub", {}, el("span", "pace-name", { title: s.name }, s.name), el("span", `pace-bar${known ? "" : " unknown"}`, { "aria-hidden": "true" }, known && fill),
      el("span", "pace-left", {}, known ? (s.left! <= 0 ? "used up" : `${percent(s.left!)}% left`) : "not reported yet"), el("span", "pace-reset", {}, reset),
      // (its 5 hours are used up, say: no turn on it until then. An end that's its host's guess isn't told)
      waits ? el("span", "pace-lost", {}, icon("measuring"), s.unsaid ? "limited" : `limited until ${soon(s.limited!, now)}`) : lost && el("span", "pace-lost", { title: `At this pace, ${upTo}${lost} of it is still unused when it resets` }, icon("lost"), `${upTo}${lost} unused then`)
      // (an old number says so, and why where that's known; its 5 hours only say that it's in use)
        || (s.old && s.failing !== undefined && now - s.failing > HOUR ? el("span", "pace-lost", { title: `Its program was asked how much is used, and didn't say${s.at ? `. This number is from ${soon(s.at, now)}` : ""}` }, icon("measuring"), `no answer for ${ago(now - s.failing)}`)
          : s.old && known ? el("span", "pace-lost", {}, icon("measuring"), `from ${ago(now - s.at!)} ago`) : s.busy && el("span", "pace-lost", {}, icon("more"), "in use now")));
  };
  const more = el("button", "btn", { type: "button", "data-key": `pace all ${key}`, "aria-expanded": String(!!open.all) }, open.all ? "Show fewer" : `Show all ${subs.length}`);
  more.onclick = () => { open.all = !open.all; redraw(); };
  const how = el("button", "pace-how", { type: "button", "data-key": `pace how ${key}`, "aria-label": `How ${program}'s numbers are counted`, "aria-expanded": String(!!open.how) }, "?");
  how.onclick = () => { open.how = !open.how; redraw(); };

  return el("section", `pace ${r.state}`, { "aria-label": `${program} subscriptions` },
    el("header", "pace-head", {}, el("h4", "", {}, program), el("p", "pace-state", {}, icon(r.state), headline(r, now)), r.known > 0 && how),
    open.how && r.known > 0 && el("p", "pace-note", {}, `1 is one subscription's whole week. Used is counted since ${soon(r.since, now)}${r.at ? `; the oldest number here is from ${soon(r.at, now)}` : ""}. “Renewed” is what resets in a week, by the day. “Would last the week” is the most that can be used a day without running out.${r.least ? " “At least”: some of the use isn't known, as a subscription has only just begun to be noted, or gave no number before its reset." : ""}${r.old ? " “About”: a number here is over an hour old, and the time since isn't counted." : ""}${told ? "" : " The numbers come in whole percents: until more is noted, that leaves open whether it lasts."}`),
    tiles, gauge,
    subs.length > 0 && el("ul", "pace-subs", {}, ...(open.all ? subs : subs.slice(0, FEW)).map(row)), subs.length > FEW && more);
}
