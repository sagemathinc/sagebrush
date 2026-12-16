// /admin/activity (active-users plan r1 §4, r2 §4; the country addendum r2 §3): the daily, ISO-weekly and monthly
// active counts, with last year's beside them, or the country table.  Server-rendered, no script; under r1h's admin
// auth and audit (the caller).  Every parameter is matched against a closed grammar; anything else is 400.

import { periods } from "../../../share/periods.ts";
import { esc } from "./render.ts";

export type By = "day" | "week" | "month" | "country";
export interface ActivityView { view: "activity"; from: string; to: string; by: By; yoy: boolean }
type Row = Record<string, unknown>;

const DAY = 86_400;
/** the longest range, and the country view's (the country addendum r2 §3) */
export const MAX_DAYS = 3660, MAX_COUNTRY_DAYS = 366;
/** a cell under this shows "<5", and so does every value derived from it */
export const MASK = 5;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const secs = (d: string) => Date.parse(d + "T00:00:00Z") / 1000;
const ymd = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);

/** The view the query names, or the status to answer instead. */
export function activityRoute(q: URLSearchParams, now: number): ActivityView | number {
  for (const k of q.keys()) if (!["from", "to", "by", "yoy"].includes(k)) return 400;
  const today = periods(now).day;
  // (to is checked before from's default is derived from it: a malformed or empty to is 400, never a RangeError)
  const valid = (d: string) => DATE.test(d) && Number.isFinite(secs(d)) && ymd(secs(d)) === d;
  const to = q.get("to") ?? today;
  if (!valid(to)) return 400;
  const from = q.get("from") ?? ymd(secs(to) - 89 * DAY);
  const by = q.get("by") ?? "day", yoy = q.get("yoy") ?? "0";
  if (!valid(from)) return 400;
  if (!["day", "week", "month", "country"].includes(by) || !["0", "1"].includes(yoy)) return 400;
  const span = (secs(to) - secs(from)) / DAY + 1;
  if (span < 1 || span > (by === "country" ? MAX_COUNTRY_DAYS : MAX_DAYS)) return 400;
  if (by === "country" && yoy === "1") return 400;
  return { view: "activity", from, to, by: by as By, yoy: yoy === "1" };
}
export const activityDetail = (v: ActivityView) => `from=${v.from}&to=${v.to}&by=${v.by}&yoy=${v.yoy ? 1 : 0}`;

/** a day's ISO week, "YYYY-Www": the week's Thursday is in its ISO year */
function isoWeek(day: string): string {
  const th = periods(secs(day)).weekStart + 3 * DAY, y = new Date(th * 1000).getUTCFullYear();
  return `${y}-W${String(Math.floor((th - Date.UTC(y, 0, 1) / 1000) / (7 * DAY)) + 1).padStart(2, "0")}`;
}
const keyOf = (by: By, day: string) => (by === "day" ? day : by === "week" ? isoWeek(day) : day.slice(0, 7));
/** a prior-year key aligned to this year's: by day 364 days on (the same weekday), by week the same ISO week number
 * of the next ISO year, by month the same month */
function aligned(by: By, key: string): string {
  if (by === "day") return ymd(secs(key) + 364 * DAY);
  const [y, rest] = [Number(key.slice(0, 4)), key.slice(4)];
  return `${y + 1}${rest}`;
}
/** the prior range the query reads for yoy */
function priorRange(v: ActivityView): [string, string] {
  if (v.by === "day") return [ymd(secs(v.from) - 364 * DAY), ymd(secs(v.to) - 364 * DAY)];
  if (v.by === "week") return [ymd(secs(v.from) - 371 * DAY), ymd(secs(v.to) - 357 * DAY)];
  const [fy, fm] = [Number(v.from.slice(0, 4)), Number(v.from.slice(5, 7))], [ty, tm] = [Number(v.to.slice(0, 4)), Number(v.to.slice(5, 7))];
  return [ymd(Date.UTC(fy - 1, fm - 1, 1) / 1000), ymd(Date.UTC(ty - 1, tm, 1) / 1000 - DAY)];
}

/** a period's totals and its first and last day (seconds), for the partial mark */
interface Totals { acct: number; nw: number; brw: number; a: number; b: number }
/** the rows grouped by period: by day first_day, by week the days' first_week, by month the days' first_month */
function group(by: By, rows: Row[]): Map<string, Totals> {
  const f = by === "day" ? "first_day" : by === "week" ? "first_week" : "first_month";
  const out = new Map<string, Totals>();
  for (const r of rows) {
    const day = String(r.day), k = keyOf(by, day), p = periods(secs(day));
    const [a, b] = by === "day" ? [p.dayStart, p.dayStart] : by === "week" ? [p.weekStart, p.nextWeek - DAY] : [p.monthStart, p.nextMonth - DAY];
    const t = out.get(k) ?? { acct: 0, nw: 0, brw: 0, a, b };
    if (r.population === "account") { t.acct += Number(r[f] ?? 0); t.nw += Number(r.new_accounts ?? 0); } else t.brw += Number(r[f] ?? 0);
    out.set(k, t);
  }
  return out;
}

/** inline bars, no script */
function bars(label: string, vals: number[]): string {
  const max = Math.max(1, ...vals), w = Math.max(2, Math.floor(600 / Math.max(1, vals.length)));
  return `<p>${esc(label)}</p><svg width="${w * vals.length}" height="60" role="img" aria-label="${esc(label)}">${vals.map((v, i) => `<rect x="${i * w}" y="${60 - Math.round((v / max) * 60)}" width="${w - 1}" height="${Math.round((v / max) * 60)}" fill="#4a7"></rect>`).join("")}</svg>`;
}
const ratio = (a: number, b: number | undefined) => (b ? (a / b).toFixed(2) : "–");

const NOTES = `<details><summary>What is counted</summary><ul>
<li>Accounts: each signed-in account once per UTC day, ISO week (from Monday 00:00 UTC) and calendar month, exact.</li>
<li>Browsers: signed-out notebook-app browser-days, approximate: browsers, not people. Cleared storage, private
windows and several browsers count separately; a lost answer after a counted request counts again. Browsers with
JavaScript blocked, no Web Locks or IndexedDB, consent off, Global Privacy Control, or over the rate limit aren't
counted.</li></ul></details>`;

/** The page body; `read` runs the named query of SQL (ACT1 or ACT2) and returns its rows (and counts its rows read). */
export async function activityBody(v: ActivityView, read: (q: "ACT1" | "ACT2", a: string, b: string) => Promise<Row[]>): Promise<string> {
  const nav = `<p>${(["day", "week", "month", "country"] as By[]).map((b) => `<a href="/admin/activity?from=${v.from}&amp;to=${v.to}&amp;by=${b}">${b}</a>`).join(" · ")} · ${v.from} to ${v.to}</p>`;
  if (v.by === "country") {
    const rows = await read("ACT2", v.from, v.to);
    const total = { account: 0, browser: 0 } as Record<string, number>;
    for (const r of rows) total[String(r.population)] = (total[String(r.population)] ?? 0) + Number(r.first_day ?? 0);
    // (a cell under MASK, and the share derived from it, is "<5": neither number appears in the page)
    const cell = (n: number) => (n < MASK ? "&lt;5" : esc(n.toLocaleString("en-US")));
    const share = (n: number, of: number) => (n < MASK ? "&lt;5" : of ? esc(((100 * n) / of).toFixed(1)) + "%" : "–");
    const body = rows.map((r) => { const n = Number(r.first_day ?? 0); return `<tr><td>${esc(r.country)}</td><td>${esc(r.population)}</td><td class="n" data-cell="day">${cell(n)}</td><td class="n" data-cell="share">${share(n, total[String(r.population)] ?? 0)}</td><td class="n" data-cell="week">${cell(Number(r.first_week ?? 0))}</td><td class="n" data-cell="month">${cell(Number(r.first_month ?? 0))}</td></tr>`; }).join("");
    return `${nav}<h2>By country, ${esc(v.from)} to ${esc(v.to)} (days summed)</h2><p>Country as Cloudflare determines it from the connection. Cells under ${MASK}, and shares derived from them, show &lt;5.</p>
<table><tr><th>country</th><th>population</th><th>active days</th><th>share</th><th>first in week</th><th>first in month</th></tr>${body}</table>${NOTES}`;
  }
  const cur = group(v.by, await read("ACT1", v.from, v.to));
  const prior = new Map<string, Totals>();
  if (v.yoy) {
    const [pf, pt] = priorRange(v);
    for (const [k, t] of group(v.by, await read("ACT1", pf, pt))) prior.set(aligned(v.by, k), t);
  }
  const keys = [...cur.keys()];
  const head = ["period", "accounts active", "new accounts", "browsers active (web)"].concat(v.yoy ? ["accounts, last year", "ratio", "browsers, last year", "ratio"] : []);
  const rows = keys.map((k) => {
    const t = cur.get(k)!, p = prior.get(k);
    const cut = t.a < secs(v.from) || t.b > secs(v.to);
    const cells = [esc(k) + (cut ? " <em>(partial)</em>" : ""), esc(t.acct), esc(t.nw), esc(t.brw)].concat(v.yoy ? [p ? esc(p.acct) : "–", ratio(t.acct, p?.acct), p ? esc(p.brw) : "–", ratio(t.brw, p?.brw)] : []);
    return `<tr>${cells.map((c, i) => `<td${i ? ' class="n"' : ""}>${c}</td>`).join("")}</tr>`;
  });
  return `${nav}<h2>Activity by ${esc(v.by)}</h2>
${bars("Signed-in accounts active (exact; UTC day / ISO week / month)", keys.map((k) => cur.get(k)!.acct))}
${bars("Signed-out notebook-app browser-days (approximate: browsers, not people; see notes)", keys.map((k) => cur.get(k)!.brw))}
<table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${rows.join("")}</table>${NOTES}`;
}
