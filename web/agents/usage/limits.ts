// How much of a subscription is used, as the program it's signed in to last said on its computer (host/src/pool.ts
// usedOf): a bar and a percentage for its 5 hours and its week, when each resets, and when that was heard. The same rows in
// a host's own window (page/host-accounts.ts) and in the Usage window (view.ts); their looks are in index.html (.lim).
//   - As tall whatever is known, and filled in place: nothing moves as the numbers come.
//   - What a bar shows is always said beside it in words.
/** `used`: 0 to 1; times in ms. {}: nothing said yet. */
export type Used = { five?: Window; week?: Window; /** at its limit until then */ limited?: number; /** …which is its host's guess: the program didn't say */ unsaid?: true; /** …and is one model's alone */ model?: string; /** when it was heard */ at?: number };
type Window = { used: number; resets: number };

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const time = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 8.64e15;
/** The host's answer, taken only as far as it has the shape expected; undefined: it says nothing of this (an older one). */
export function usedFrom(v: unknown): Used | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, any>, one = (w: any): Window | undefined => (w && typeof w.used === "number" && Number.isFinite(w.used) && time(w.resets) ? { used: Math.min(1, Math.max(0, w.used)), resets: w.resets } : undefined);
  const five = one(o.five), week = one(o.week);
  return { ...(five ? { five } : {}), ...(week ? { week } : {}), ...(time(o.limited) ? { limited: o.limited, ...(o.unsaid === true ? { unsaid: true as const } : {}), ...(typeof o.model === "string" && /^[a-z]{1,20}$/.test(o.model) ? { model: o.model } : {}) } : {}), ...(time(o.at) ? { at: o.at } : {}) };
}

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** "14 minutes", "3 hours", "2 days" */
export const long = (ms: number) => { const m = Math.max(1, Math.round(ms / MIN)); return m < 60 ? many(m, "minute") : ms < 47.5 * HOUR ? many(Math.round(ms / HOUR), "hour") : many(Math.round(ms / DAY), "day"); };
/** A time to come: only the hour today, the day too after. */
const until = (at: number, now: number) => new Date(at).toLocaleString("en-US", { ...(new Date(at).toDateString() === new Date(now).toDateString() ? {} : at - now < 6 * DAY ? { weekday: "short" } : { month: "short", day: "numeric" }), hour: "numeric", minute: "2-digit" });

export type Line = { name: string; /** 0 to 100; null: not known */ percent: number | null; text: string; when: string };
/** What's said of it, now. */
export function wordsOf(u: Used, now = Date.now()): { lines: Line[]; /** nothing reported yet */ none: boolean; limit: string; heard: string } {
  const limit = u.limited && u.limited > now ? `${u.model ? `${u.model[0].toUpperCase()}${u.model.slice(1)} at` : "At"} its limit${u.unsaid ? ", it didn't say until when" : ` until ${until(u.limited, now)}`}` : "";
  const line = (name: string, w: Window | undefined): Line => {
    if (!w) return { name, percent: null, text: "", when: "not known" };
    // (its reset has passed: a new window, of which nothing is used as far as is known. Never 100% before it's full)
    if (w.resets <= now) return { name, percent: 0, text: "0%", when: `reset ${long(now - w.resets)} ago` };
    const percent = w.used >= 1 ? 100 : Math.min(99, Math.round(w.used * 100));
    return { name, percent, text: `${percent}%`, when: `resets in ${long(w.resets - now)}` };
  };
  return {
    lines: [line("5-hour", u.five), line("Week", u.week)],
    none: !u.five && !u.week && !limit && !u.at,
    limit, heard: !u.five && !u.week && !limit && !u.at ? "Not known until its first message" : u.at ? (now - u.at < MIN ? "Updated just now" : `Updated ${long(now - u.at)} ago`) : "",
  };
}

export type Limits = { el: HTMLElement; set: (u: Used) => void };
/** `five`: its 5 hours alone, where its week is shown already. */
export function limits(first: Used, five = false): Limits {
  const el = (cls: string, ...kids: HTMLElement[]) => { const e = document.createElement("span"); e.className = cls; e.append(...kids); return e; };
  const put = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; };
  const rows = [0, 1].map(() => { const name = el("lim-k"), fill = el("lim-fill"), bar = el("lim-bar", fill), text = el("lim-n"), when = el("lim-when"); bar.setAttribute("aria-hidden", "true"); return { el: el("lim-row", name, bar, text, when), name, fill, bar, text, when }; });
  const limit = el("lim-full"), heard = el("lim-heard"), box = el(five ? "lim five" : "lim", ...(five ? rows.slice(0, 1) : rows).map((r) => r.el), el("lim-foot", limit, heard));
  const set = (u: Used) => {
    const w = wordsOf(u);
    put(limit, w.limit); put(heard, w.heard);
    for (const [i, l] of w.lines.entries()) {
      const r = rows[i];
      put(r.name, l.name); put(r.text, l.text); put(r.when, w.none ? "" : l.when);
      r.fill.style.width = `${l.percent ?? 0}%`;
      r.bar.classList.toggle("unknown", l.percent === null); r.bar.classList.toggle("high", (l.percent ?? 0) >= 90);
    }
  };
  set(first);
  return { el: box, set };
}
