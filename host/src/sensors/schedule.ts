// When a sensor runs (P7): a schedule, as data. Ported from the prototype's schedule.ts (cocalc-ai's sensors' format).
//   {kind: "interval", minutes, timezone?, days?, window?: {start, end}}   every N minutes, on a fixed grid from the
//        epoch (a restart never drifts it); with days or a window, from the window's start each allowed day
//   {kind: "daily", times: ["07:00", ...], timezone, days?}               local times of day
//   {kind: "monthly", dates: [1, 15], months?, times, timezone}            days of the month (31 is a month's last day)
// days are weekdays, 0 = Sunday; times "HH:MM" in the IANA timezone given (interval: UTC unless one is given).
// checkSchedule normalizes one (or says why not); nextRun gives the first run strictly after a time.
export type Schedule =
  | { kind: "interval"; minutes: number; timezone?: string; days?: number[]; window?: { start: string; end: string } }
  | { kind: "daily"; times: string[]; timezone: string; days?: number[] }
  | { kind: "monthly"; dates: number[]; months?: number[]; times: string[]; timezone: string };

/** A scheduled prompt (a paid turn each time) runs at most every 5 minutes; a script, every minute (the wake budget, not
 *  the interval, bounds what it costs). */
export const MIN_MINUTES = 5, MIN_SCRIPT_MINUTES = 1;
const MAX_MINUTES = 7 * 24 * 60, MAX_TIMES = 24;
type R<T> = { ok: true; value: T } | { ok: false; why: string };
const no = (why: string) => ({ ok: false as const, why });

function hhmm(v: unknown): string | null {
  const m = typeof v === "string" ? /^(\d{1,2}):(\d{2})$/.exec(v.trim()) : null;
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}
const minuteOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
function zone(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim() || v.length > 64) return null;
  try { new Intl.DateTimeFormat("en-US", { timeZone: v.trim() }); return v.trim(); } catch { return null; }
}
function ints(v: unknown, lo: number, hi: number): number[] | null {
  if (!Array.isArray(v) || !v.length || v.length > 40 || v.some((x) => !Number.isInteger(x) || x < lo || x > hi)) return null;
  return [...new Set(v as number[])].sort((a, b) => a - b);
}
function times(v: unknown, min = MIN_MINUTES): R<string[]> {
  if (!Array.isArray(v) || !v.length || v.length > MAX_TIMES) return no(`times is a list of 1 to ${MAX_TIMES} local times like "07:30"`);
  const t = v.map(hhmm);
  if (t.some((x) => !x)) return no(`times are local times like "07:30"`);
  const s = [...new Set(t as string[])].sort();
  // (no two runs closer than an interval may be: across midnight too)
  for (let i = 0; i < s.length && s.length > 1; i++) {
    const gap = (minuteOf(s[(i + 1) % s.length]) - minuteOf(s[i]) + 1440) % 1440;
    if (gap < min) return no(`times must be at least ${min} minute${min === 1 ? "" : "s"} apart`);
  }
  return { ok: true, value: s };
}

/** A schedule, checked and normalized; or why not. */
export function checkSchedule(v: unknown, min = MIN_MINUTES): R<Schedule> {
  const s = v as Record<string, unknown>;
  if (!s || typeof s !== "object" || Array.isArray(s)) return no('schedule is {kind: "interval", minutes} or {kind: "daily", times, timezone} or {kind: "monthly", dates, times, timezone}');
  const extra = (keys: string[]) => Object.keys(s).find((k) => !keys.includes(k));
  const days = s.days === undefined || s.days === null ? undefined : ints(s.days, 0, 6);
  if (days === null) return no("days are weekdays, 0 (Sunday) to 6");
  const d = days && days.length < 7 ? { days } : {};
  if (s.kind === "interval") {
    const x = extra(["kind", "minutes", "timezone", "days", "window"]); if (x) return no(`unknown schedule field "${x}"`);
    if (typeof s.minutes !== "number" || !Number.isInteger(s.minutes) || s.minutes < min || s.minutes > MAX_MINUTES) return no(`minutes is a whole number from ${min} to ${MAX_MINUTES}`);
    const tz = s.timezone === undefined ? "UTC" : zone(s.timezone);
    if (!tz) return no("timezone is an IANA time zone, e.g. Europe/Berlin");
    let window: { start: string; end: string } | undefined;
    if (s.window !== undefined && s.window !== null) {
      const w = s.window as Record<string, unknown>, a = hhmm(w?.start), b = hhmm(w?.end);
      if (!a || !b || minuteOf(b) <= minuteOf(a)) return no('window is {start: "09:00", end: "17:00"}, ending after it starts');
      window = { start: a, end: b };
    }
    return { ok: true, value: { kind: "interval", minutes: s.minutes, timezone: tz, ...d, ...(window ? { window } : {}) } };
  }
  if (s.kind === "daily" || s.kind === "monthly") {
    const x = extra(s.kind === "daily" ? ["kind", "times", "timezone", "days"] : ["kind", "dates", "months", "times", "timezone"]); if (x) return no(`unknown schedule field "${x}"`);
    const t = times(s.times, min); if (!t.ok) return t;
    const tz = zone(s.timezone); if (!tz) return no(`a ${s.kind} schedule needs timezone, an IANA time zone, e.g. America/Los_Angeles`);
    if (s.kind === "daily") return { ok: true, value: { kind: "daily", times: t.value, timezone: tz, ...d } };
    const dates = ints(s.dates, 1, 31); if (!dates) return no("dates are days of the month, 1 to 31");
    const months = s.months === undefined || s.months === null ? undefined : ints(s.months, 1, 12);
    if (months === null) return no("months are 1 (January) to 12");
    return { ok: true, value: { kind: "monthly", dates, ...(months && months.length < 12 ? { months } : {}), times: t.value, timezone: tz } };
  }
  return no('schedule kind is "interval", "daily" or "monthly"');
}

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const nth = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
/** A schedule in words: "every 30 minutes", "daily at 07:00 (Europe/Berlin)". */
export function describeSchedule(s: Schedule): string {
  const on = "days" in s && s.days ? ` on ${s.days.map((x) => DAY[x]).join(", ")}` : "";
  if (s.kind === "interval") {
    const every = s.minutes % 60 === 0 ? (s.minutes === 60 ? "hour" : `${s.minutes / 60} hours`) : s.minutes === 1 ? "minute" : `${s.minutes} minutes`;
    return `every ${every}${s.window ? ` between ${s.window.start} and ${s.window.end}` : ""}${on}${s.window || s.days ? ` (${s.timezone ?? "UTC"})` : ""}`;
  }
  if (s.kind === "daily") return `daily at ${s.times.join(", ")}${on} (${s.timezone})`;
  const which = s.months ? (s.months.join() === "1,4,7,10" ? "quarterly" : `in ${s.months.map((m) => MON[m - 1]).join(", ")}`) : "monthly";
  return `${which} on the ${s.dates.map(nth).join(", ")} at ${s.times.join(", ")} (${s.timezone})`;
}

// ---- local wall time ⇄ UTC, in a zone (DST settled with Intl)
// (one formatter per zone, made once: making one is most of the cost of a look)
const formats = new Map<string, Intl.DateTimeFormat>();
function formatOf(tz: string) {
  let f = formats.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }); formats.set(tz, f); }
  return f;
}
function wall(t: number, tz: string) {
  const p = formatOf(tz).formatToParts(new Date(t));
  const g = (k: string) => Number(p.find((x) => x.type === k)?.value ?? 0);
  return { y: g("year"), mo: g("month"), d: g("day"), h: g("hour"), mi: g("minute"), s: g("second") };
}
const asUtc = (w: { y: number; mo: number; d: number; h: number; mi: number; s: number }) => Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
/** The instant of a local date's minute in a zone. A time skipped when clocks spring forward runs as the gap ends
 *  (the first instant whose local time is past it); a time that happens twice runs the first time. */
function at(y: number, mo: number, d: number, minute: number, tz: string): number {
  const want = Date.UTC(y, mo - 1, d, Math.floor(minute / 60), minute % 60);
  let t = want;
  for (let i = 0; i < 3; i++) t += want - asUtc(wall(t, tz));
  if (asUtc(wall(t, tz)) === want) {
    // (the earlier of a repeated hour's two instants)
    for (const back of [3_600_000, 1_800_000, 7_200_000]) if (asUtc(wall(t - back, tz)) === want) return t - back;
    return t;
  }
  // (in a gap: the first minute, within the few hours around, whose local time is at or past the one asked for)
  let lo = want - 14 * 3_600_000, hi = want + 14 * 3_600_000;
  lo -= lo % 60_000; hi -= hi % 60_000;
  while (hi - lo > 60_000) { const mid = lo + Math.floor((hi - lo) / 120_000) * 60_000; if (asUtc(wall(mid, tz)) >= want) hi = mid; else lo = mid; }
  return hi;
}
/** A local date `k` days from the one at `t` in a zone: its y, mo, d and weekday. */
function dayFrom(t: number, tz: string, k: number) {
  const w = wall(t, tz), noon = new Date(Date.UTC(w.y, w.mo - 1, w.d + k, 12));
  return { y: noon.getUTCFullYear(), mo: noon.getUTCMonth() + 1, d: noon.getUTCDate(), wd: noon.getUTCDay() };
}

/** The run after `t` of a script's or a prompt's schedule, at least its kind's minimum after `slot`, the last time of a
 *  schedule of its that came (none: it never ran): what the host runs by, and what the page says before the person
 *  approves it. (A schedule's own times can fall closer than that, on either side of a clock change or a day's end; and a
 *  new version's to the last run of the one before.) */
export const nextAllowed = (x: { kind: "script" | "prompt"; schedule: Schedule }, slot: number | undefined, t: number): number | null =>
  nextRun(x.schedule, Number.isFinite(slot) ? Math.max(t, slot! + (x.kind === "prompt" ? MIN_MINUTES : MIN_SCRIPT_MINUTES) * 60_000 - 1) : t);
/** The first run strictly after `after` (ms), or null if none within 13 months. */
export function nextRun(s: Schedule, after: number): number | null {
  if (s.kind === "interval" && !s.window && !s.days) { const step = s.minutes * 60_000; return (Math.floor(after / step) + 1) * step; }
  const tz = s.timezone ?? "UTC";
  if (s.kind === "monthly") {
    const w = wall(after, tz), months = new Set(s.months ?? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (let k = 0; k <= 13; k++) {
      const first = new Date(Date.UTC(w.y, w.mo - 1 + k, 1, 12)), y = first.getUTCFullYear(), mo = first.getUTCMonth() + 1;
      if (!months.has(mo)) continue;
      const last = new Date(Date.UTC(y, mo, 0, 12)).getUTCDate();
      for (const d of [...new Set(s.dates.map((x) => Math.min(x, last)))].sort((a, b) => a - b)) {
        let best: number | null = null;
        for (const t of s.times) { const r = at(y, mo, d, minuteOf(t), tz); if (r > after && (best === null || r < best)) best = r; }
        if (best !== null) return best;
      }
    }
    return null;
  }
  const ok = new Set(s.days ?? [0, 1, 2, 3, 4, 5, 6]);
  // (today's slots well before the local time now are past whatever the clocks did: skipped without a look)
  const w0 = wall(after, tz), now0 = w0.h * 60 + w0.mi - 180;
  for (let k = 0; k <= 8; k++) {
    const day = dayFrom(after, tz, k);
    if (!ok.has(day.wd)) continue;
    let slots: number[];
    if (s.kind === "daily") slots = s.times.map(minuteOf);
    else { slots = []; const a = s.window ? minuteOf(s.window.start) : 0, b = s.window ? minuteOf(s.window.end) : 1439; for (let m = a; m <= b; m += s.minutes) slots.push(m); }
    // (the earliest of the day's slots after `after`: a slot moved by a clock change can come after a later one)
    let best: number | null = null;
    for (const m of slots) { if (k === 0 && m < now0) continue; const r = at(day.y, day.mo, day.d, m, tz); if (r > after && (best === null || r < best)) best = r; if (best !== null && r > best + 3 * 3_600_000) break; }
    if (best !== null) return best;
  }
  return null;
}
