// What the person's agents used, over all their computers and this browser, for the Usage window (view.ts). Each computer
// adds up its own chats (usage.get, host/src/verbs/usage.ts); this browser's are added up here, by the same lines
// (use-sums.ts). Numbers and ids only: a chat's title comes from the page. Nothing of it is kept.
import { atOpenPrice, isCharged, openPriceOf, type OpenPrice } from "../../workspace/agent-chat/prices";
import { SUMS, type Kind, type Sums as Counts, usesOf, zero as none0 } from "../../workspace/agent-chat/use-sums";
import { asker, type Computers } from "../window/computers";

/** This browser, among the places. */
export const HERE = "";
/** Of `usd`, `spent` was charged by the token, `apart` has no known payment method or split, and the rest is
 *  the API price of subscription usage. Split unpriced tokens the same way, independently of dollar amounts. */
export type Sums = Counts & { spent: number; apart: number; paidNone: number; apartNone: number };
export const zero = (): Sums => ({ ...none0(), spent: 0, apart: 0, paidNone: 0, apartNone: 0 });
export const apiOf = (s: Partial<Sums>) => Math.max(0, Math.round(((s.usd ?? 0) - (s.spent ?? 0) - (s.apart ?? 0)) * 1e9) / 1e9);
export const apiNone = (s: Sums) => s.none - s.paidNone - s.apartNone;
export type Range = "today" | "7" | "30" | "month" | "all";
export type DayUse = { day: string } & Kind & Partial<Sums>;
export type ChatUse = { chat: string; unpriced?: ({ model: string } & Partial<Counts>)[]; gone?: true; maybeGuess?: true; unclear?: true } & Partial<Sums>;
export type Answer = { days: DayUse[]; chats: ChatUse[]; more: number; first: number | null; reading?: { done: number; total: number }; /** chats whose log couldn't be read there */ unread?: string[]; /** its chats' `spent` is said */ split?: true; /** and apart, paidNone and apartNone */ byPayment?: true };
/** One place's: what it said, or why there's nothing of it. `old`: its host program is too old to say. */
type Rates = Map<string, OpenPrice>;
export type Place = { rates?: Rates; id: string; name: string; asking: boolean; answer?: Answer; no?: string; old?: true };
/** This browser's own chats' turns that used something. */
export type Turn = { chat: string; agent: string; at: number; event: Record<string, any>; model?: string };
export type Row = DayUse & { chat: string };

const two = (n: number) => String(n).padStart(2, "0");
/** The day a time is in, here ("2026-12-24"). */
export const dayOf = (at: number) => { const d = new Date(at); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
/** A day's start, `by` days on: by the calendar, as a day isn't always 24 hours. */
export const dayAt = (day: string, by = 0) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d + by).getTime(); };
/** A range's days: its start, and its end after today's. */
export function stretch(range: Range, now = Date.now()): { from: number; to: number } {
  const today = dayOf(now), to = dayAt(today, 1);
  if (range === "month") return { from: dayAt(`${today.slice(0, 8)}01`), to };
  return { from: dayAt(today, range === "today" ? 0 : range === "all" ? -3650 : 1 - Number(range)), to };
}
const ALL = [...SUMS, "spent", "apart", "paidNone", "apartNone"] as const;
export const add = (x: Sums, y: Partial<Sums>) => { for (const k of ALL) x[k] += y[k] ?? 0; return x; };
/** Day and CSV rows each have a single payment method. Older hosts omit `guess` for API keys and extra usage. */
function parted<T extends Kind & Partial<Sums>>(d: T): T {
  if (isCharged(d.src, d.paid)) return { ...d, spent: d.usd ?? 0, paidNone: d.none ?? 0, guess: d.guess ?? (d.src ? 0 : d.usd ?? 0) };
  if (!d.src && d.paid !== "plan") return { ...d, apart: d.usd ?? 0, apartNone: d.none ?? 0 };
  return d;
}
/** For old hosts, infer a chat's missing breakdown only if the corresponding day rows are all of one kind.
 *  With `split` we know the charged portion, but the remainder can still include an unknown payment method. */
export function partedAnswer(a: Answer): Answer {
  const days = a.days.map(parted);
  if (a.byPayment) return { ...a, days };
  const usd = days.filter((d) => d.usd), estimated = usd.some((d) => d.guess), entirely = usd.every((d) => d.guess === d.usd);
  const paid = !a.split && usd.some((d) => d.spent), plan = usd.some((d) => apiOf(d)), unknown = usd.some((d) => d.apart);
  const unpriced = days.filter((d) => d.none), paidOnly = unpriced.length && unpriced.every((d) => d.paidNone);
  const planOnly = unpriced.length && unpriced.every((d) => !d.paidNone && !d.apartNone);
  const unknownOnly = unpriced.every((d) => d.apartNone);
  return { ...a, days, chats: a.chats.map((chat): ChatUse => {
    const c = { ...chat }, rest = apiOf(c);
    if (rest && paid && !plan && !unknown) {
      c.spent = rest;
      if (entirely) c.guess = rest;
      else if (estimated) c.maybeGuess = true;
    } else if (rest && (paid || unknown)) {
      c.apart = rest;
      if (paid || plan) c.unclear = true;
    }
    if (c.none && paidOnly) c.paidNone = c.none;
    else if (c.none && !planOnly) {
      c.apartNone = c.none;
      if (!unknownOnly) c.unclear = true;
    }
    return c;
  }) };
}
export const tokens = (x: Partial<Sums>) => (x.input ?? 0) + (x.read ?? 0) + (x.write ?? 0) + (x.output ?? 0);
export const summed = (all: Iterable<Partial<Sums>>) => { const x = zero(); for (const y of all) add(x, y); return x; };

/** This browser's turns, per day and per chat, as a computer says its own. */
export function mineOf(turns: Iterable<Turn>, from: number, to: number): { answer: Answer; rows: Row[] } {
  const rows = new Map<string, { row: Kind & { day: string; chat: string }; sums: Sums }>();
  let first: number | null = null;
  for (const t of turns) {
    const uses = usesOf(t.agent, t.event, t.model);
    if (!uses.length || !Number.isFinite(t.at)) continue;
    if (first === null || t.at < first) first = t.at;
    if (t.at < from || t.at >= to) continue;
    const day = dayOf(t.at);
    for (const { agent, model, src, paid, ...s } of uses) {
      const row = { day, chat: t.chat, agent, model, src, paid }, key = JSON.stringify(Object.values(row)), x = rows.get(key) ?? { row, sums: zero() };
      add(x.sums, s); rows.set(key, x);
    }
  }
  const all: Row[] = [...rows.values()].map(({ row, sums }) => parted({ ...row, ...sums })), chats = new Map<string, Sums>();
  for (const r of all) chats.set(r.chat, add(chats.get(r.chat) ?? zero(), r));
  return { rows: all, answer: { days: all, chats: [...chats].map(([chat, s]) => ({ chat, ...s })), more: 0, first, split: true, byPayment: true } };
}

/** A host never fetches the public price list. It keeps unpriced OpenRouter turns apart by model, including
 *  in the per-chat breakdown. Use this browser's list for those counts only, never for any reported charge. */
function withPrice<T extends Partial<Sums>>(s: T, items: ({ model: string } & Partial<Counts>)[], rates: Rates): T {
  let out = s;
  for (const r of items) {
    const none = r.none ?? 0;
    if (r.usd || (!none && !r.missingSearches) || none !== tokens(r)) continue;
    const p = rates.get(r.model);
    if (!p) continue;
    const usd = atOpenPrice({ input_tokens: r.input, output_tokens: r.output, cache_read_tokens: r.read, cache_write_tokens: r.write, searches: r.missingSearches }, p);
    out = { ...out, usd: (out.usd ?? 0) + usd, spent: (out.spent ?? 0) + usd, guess: (out.guess ?? 0) + usd,
      none: (out.none ?? 0) - none, paidNone: (out.paidNone ?? 0) - none,
      missingSearches: (out.missingSearches ?? 0) - (p.search === undefined ? 0 : r.missingSearches ?? 0) };
  }
  return out;
}
const hostRow = <T extends DayUse>(d: T, rates?: Rates): T => d.src === "openrouter" && rates ? withPrice(d, [d], rates) : d;
export function hostAnswer(a: Answer, rates: Rates = new Map()): Answer {
  const x = partedAnswer(a);
  if (!x.byPayment) return x;
  // A download uses the rates shown in this answer, even if the list changes meanwhile.
  for (const d of x.days) if (d.src === "openrouter" && (d.none || d.missingSearches)) {
    const p = openPriceOf(d.model);
    if (p) rates.set(d.model, p);
  }
  return { ...x, days: x.days.map((d) => hostRow(d, rates)), chats: x.chats.map((c) => c.unpriced ? withPrice(c, c.unpriced, rates) : c) };
}

export type UsageOptions = Computers & { mine: () => Iterable<Turn>; changed: () => void };
export function openUsage(o: UsageOptions) {
  const call = asker(o), tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  let range: Range = "7", gen = 0, places = new Map<string, Place>(), mine: Answer | null = null, again: ReturnType<typeof setTimeout> | undefined;
  let span = stretch(range);
  async function ask(id: string, dial: boolean) {
    const p = places.get(id), g = gen, r = o.hosts()?.find((x) => x.id === id);
    if (!p || !r || p.asking) return;
    // (one that isn't connected is dialed as the window opens, and not again and again after)
    if (!dial && !o.link(r).client) { p.no = `${p.name} isn't connected`; return; }
    p.asking = true;
    const a = await call<Answer>(id, "usage.get", { ...span, tz }, 30_000);
    if (g !== gen || places.get(id) !== p) return;
    p.asking = false;
    // (what it last said stays while it can't be reached, and that it can't is said beside it)
    if ("ok" in a) { p.rates = new Map(); p.answer = hostAnswer(a.ok, p.rates); p.no = undefined; p.old = undefined; } else { p.no = a.no.replace(/\.$/, ""); p.old = a.old; }
    if ("ok" in a && a.ok.reading) { clearTimeout(again); again = setTimeout(() => refresh(), 1500); }
    o.changed();
  }
  /** The places there are now, each asked again. */
  function refresh(dial = false) {
    // The same choice can mean different days after local midnight. Don't keep
    // a previous total or accept a reply still on its way for those days.
    const next = stretch(range);
    if (span.from !== next.from || span.to !== next.to) { gen++; places.clear(); }
    span = next;
    const l = o.hosts() ?? [];
    for (const id of places.keys()) if (!l.some((r) => r.id === id)) places.delete(id);
    mine = mineOf(o.mine(), span.from, span.to).answer;
    for (const r of l) { const p = places.get(r.id); if (p) p.name = r.name; else places.set(r.id, { id: r.id, name: r.name, asking: false }); void ask(r.id, dial); }
    o.changed();
  }
  return {
    get range() { return range; },
    set(r: Range) { range = r; gen++; places = new Map(); refresh(true); },
    refresh, stop: () => clearTimeout(again),
    /** nothing of it stays */
    forget() { gen++; clearTimeout(again); places = new Map(); mine = null; },
    places: (): Place[] => [...places.values(), { id: HERE, name: "This browser", asking: false, ...(mine ? { answer: mine } : {}) }],
    /** Every row of the places given, for a file; and those it couldn't have. */
    async rows(ids: string[]): Promise<{ rows: (Row & { place: string; placeId: string })[]; not: string[] }> {
      // (two computers may have one name)
      const s = stretch(range), rows: (Row & { place: string; placeId: string })[] = [], not: string[] = [];
      for (const p of this.places().filter((x) => ids.includes(x.id))) {
        if (p.id === HERE) { rows.push(...mineOf(o.mine(), s.from, s.to).rows.map((r) => ({ ...r, place: p.name, placeId: p.id }))); continue; }
        const its: Row[] = [], rates = p.rates;
        for (let at: number | null = 0; at !== null;) {
          const a: Awaited<ReturnType<typeof call<{ rows: Row[]; next: number | null }>>> = await call(p.id, "usage.rows", { ...s, tz, at }, 30_000);
          if (!("ok" in a)) { not.push(p.name); its.length = 0; break; }
          its.push(...a.ok.rows.map((r) => hostRow(parted(r), rates))); at = a.ok.next;
        }
        rows.push(...its.map((r) => ({ ...r, place: p.name, placeId: p.id })));
      }
      return { rows, not };
    },
  };
}
export type Usage = ReturnType<typeof openUsage>;

/** The bars: a day each, a week or a month where there'd be too many. Those with nothing are there too. */
export function bars(days: Iterable<DayUse>, from: number, to: number): { from: string; to: string; sums: Sums }[] {
  const by = new Map<string, Sums>();
  for (const d of days) by.set(d.day, add(by.get(d.day) ?? zero(), d));
  const had = [...by.keys()].sort(), last = dayOf(to - 1);
  // (over all time: from the first day there was any)
  let day = dayOf(from);
  if (had.length && to - from > 366 * 86_400_000) day = had[0] > day ? had[0] : day; else if (to - from > 366 * 86_400_000) day = last;
  const n = Math.round((dayAt(last) - dayAt(day)) / 86_400_000) + 1, unit = n <= 45 ? "day" : n <= 7 * 40 ? "week" : "month", out: { from: string; to: string; sums: Sums }[] = [];
  if (unit === "month") day = `${day.slice(0, 8)}01`; else if (unit === "week") day = dayOf(dayAt(day, -new Date(dayAt(day)).getDay()));
  while (day <= last) {
    const d = new Date(dayAt(day)), next = unit === "month" ? dayOf(new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()) : dayOf(dayAt(day, unit === "week" ? 7 : 1)), end = dayOf(dayAt(next, -1)), sums = zero();
    for (const k of had) if (k >= day && k < next) add(sums, by.get(k)!);
    out.push({ from: day, to: end > last ? last : end, sums });
    day = next;
  }
  return out;
}
/** Round numbers up the side: the top is at or over `max`. */
export function ticks(max: number): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / 3, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw * 0.999999)!, out = [0];
  while (out[out.length - 1] < max * 0.999999) out.push(Number((out.length * step).toPrecision(6)));
  return out;
}
/** A file of rows, as spreadsheets read them. A text that would begin a formula there doesn't. */
export function csv(head: string[], rows: (string | number)[][]): string {
  const cell = (v: string | number) => { if (typeof v === "number") return String(v); const s = (/^[\s]*[=+\-@]/.test(v) ? "'" : "") + v; return /[",\r\n\t]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
