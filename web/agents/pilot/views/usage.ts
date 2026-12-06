// ---- usage (usage.ts): tokens by agent, model, host or subscription over time; the subscriptions' weekly limits
import { B, esc, ta, href, route, agentByName, regions, DAY, HOUR, type Route, type Range, type By } from "../shell";
import { Usage, METRIC, fmt, type Metric, type Provider, type UsageRow } from "../usage";
const RANGE: Record<Range, { ms: number; bucket: number; label: string; per: string }> = {
  "24h": { ms: DAY, bucket: HOUR, label: "24 hours", per: "per hour" }, "7d": { ms: 7 * DAY, bucket: 6 * HOUR, label: "7 days", per: "per 6 hours" }, "30d": { ms: 30 * DAY, bucket: DAY, label: "30 days", per: "per day" } };
const BY: Record<By, string> = { agent: "Agent", model: "Model", host: "Host", subscription: "Subscription" };
const COLORS = ["#2f5d50", "#c9772e", "#5b7fb8", "#a4508b", "#7a9a3a", "#b9b2a4"];
const when = (t: number) => `<span title="${new Date(t).toLocaleString()}">${new Date(t).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}</span>`;
export const kpi = (v: string | number, label: string) => `<div class="kpi"><b>${v}</b><span>${label}</span></div>`;
const rowName = (r: UsageRow) => (B.isGone(r.agent) ? r.name : B.nameOf(r.agent));
const groupOf = (by: By) => (r: UsageRow) => by === "agent" ? rowName(r) : by === "model" ? r.model : by === "host" ? r.host : `${r.provider}: ${B.pool(r.sub)?.plan ?? r.sub}`;
export function outlookLine(provider: Provider) {
  const o = B.usageNow().outlook(provider, B.now); if (!o) return "";
  return `<div class="outl"><b>${o.left.toFixed(1)}</b> of ${o.n} weekly limits left · ${o.out ? `<span class="warn">all reached ${when(o.out)}</span> at the last day's rate` : "lasts the week at the last day's rate"} · <a href="${href({ view: "usage" })}#subs" data-nav>outlook</a></div>`;
}
/** stacked bars: the busiest 5 groups and the rest, one bar per bucket (each part's title has its number) */
export function stackChart(rows: UsageRow[], ms: number, bucket: number, group: (r: UsageRow) => string, m: Metric, h = 140) {
  const n = Math.round(ms / bucket), t0 = B.now - ms, tot = new Map<string, number>();
  for (const r of rows) tot.set(group(r), (tot.get(group(r)) ?? 0) + (m === "turns" ? 1 : r[m]));
  const ranked = [...tot.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k), top = ranked.slice(0, 5), key = (g: string) => (top.includes(g) ? g : "others");
  const keys = ranked.length > 5 ? [...top, "others"] : top, cells = Array.from({ length: n }, () => new Map<string, number>());
  for (const r of rows) { const i = Math.floor((r.t - t0) / bucket); if (i >= 0 && i < n) { const c = cells[i]; c.set(key(group(r)), (c.get(key(group(r))) ?? 0) + (m === "turns" ? 1 : r[m])); } }
  const max = Math.max(1, ...cells.map((c) => [...c.values()].reduce((s, x) => s + x, 0))), W = 1000, bw = W / n;
  const span = (i: number) => { const a = new Date(t0 + i * bucket), b = new Date(t0 + (i + 1) * bucket); const f = (d: Date) => bucket >= DAY ? d.toLocaleDateString([], { month: "short", day: "numeric" }) : d.toLocaleString([], { weekday: "short", hour: "numeric" }); return bucket >= DAY ? f(a) : `${f(a)} to ${f(b)}`; };
  const bars = cells.map((c, i) => { let y = h; return keys.map((k, j) => { const v = c.get(k) ?? 0; if (!v) return ""; const bh = (v / max) * (h - 4); y -= bh; return `<rect x="${(i * bw + bw * 0.12).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.76).toFixed(1)}" height="${bh.toFixed(1)}" fill="${COLORS[j]}"><title>${esc(k)}, ${span(i)}: ${fmt(v)} ${METRIC[m].toLowerCase()}</title></rect>`; }).join(""); }).join("");
  const ticks = [0, Math.floor(n / 2), n - 1].map((i) => `<span>${span(i).split(" to ")[0]}</span>`).join("");
  return `<div class="chart"><div class="ymax muted small">${fmt(max)}</div><svg viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" role="img" aria-label="${METRIC[m]} over time">${bars}<line x1="0" x2="${W}" y1="${h - 0.5}" y2="${h - 0.5}" stroke="#e2dfd6"/></svg>
    <div class="xt muted small">${ticks}</div>${keys.length > 1 ? `<div class="legend">${keys.map((k, j) => `<span><i style="background:${COLORS[j]}"></i>${esc(k)}</span>`).join("")}</div>` : ""}</div>`;
}
export function usageView() {
  const seg = <T extends string>(cur: T, opts: Record<T, string>, at: (v: T) => Partial<Route>) => `<div class="seg">${(Object.keys(opts) as T[]).map((v) => `<a href="${href({ view: "usage", range: route.range, by: route.by, m: route.m, ...at(v) })}" data-nav class="${cur === v ? "on" : ""}">${opts[v]}</a>`).join("")}</div>`;
  return `<main class="page wide"><h1>Usage</h1>
    <div class="row controls">${seg(route.range!, { "24h": "24 hours", "7d": "7 days", "30d": "30 days" }, (v) => ({ range: v }))}<span class="muted">by</span>${seg(route.by!, BY, (v) => ({ by: v }))}<span class="muted">showing</span>${seg(route.m!, METRIC, (v) => ({ m: v }))}</div>
    <div data-region="usagebody"></div></main>`;
}
// (30 days of 70 agents is ~50,000 turns: the page is computed again at most every 2 seconds)
let usageMemo = { key: "", html: "" };
function usageBody() {
  const key = `${route.range}|${route.by}|${route.m}|${Math.floor(Date.now() / 2000)}`;
  if (usageMemo.key !== key) usageMemo = { key, html: usageBodyNow() };
  return usageMemo.html;
}
function usageBodyNow() {
  const U = B.usageNow(), R = RANGE[route.range!], rows = U.rowsIn(B.now, R.ms), by = route.by!, m = route.m!, g = groupOf(by);
  const line = (label: string, t: ReturnType<typeof Usage.total>, cls = "") => `<tr class="${cls}"><td>${label}</td><td class="num">${t.turns.toLocaleString()}</td><td class="num">${fmt(t.output)}</td><td class="num">${fmt(t.input)}</td><td class="num">${fmt(t.cacheRead)}</td><td class="num">${fmt(t.cacheWrite)}</td></tr>`;
  const head = (first: string, extra = "") => `<tr><th>${first}</th>${extra}${(["turns", "output", "input", "cacheRead", "cacheWrite"] as Metric[]).map((k) => `<th class="num ${k === m ? "on" : ""}"><a href="${href({ view: "usage", range: route.range, by, m: k })}" data-nav title="Sort and chart by ${METRIC[k].toLowerCase()}">${METRIC[k]}</a></th>`).join("")}</tr>`;
  const providers = (["Claude", "Codex"] as Provider[]).filter((p) => rows.some((r) => r.provider === p));
  const groups = new Map<string, UsageRow[]>(); for (const r of rows) { const k = g(r); groups.set(k, [...(groups.get(k) ?? []), r]); }
  const ranked = [...groups.entries()].sort((a, b) => Usage.value(b[1], m) - Usage.value(a[1], m));
  const models = (rs: UsageRow[]) => [...new Set(rs.map((r) => r.model))].join(", ");
  const grow = ([k, rs]: [string, UsageRow[]]) => {
    const t = Usage.total(rs), ag = by === "agent" ? agentByName(k) : undefined, gone = by === "agent" && !ag;
    return `<tr ${ag ? `data-go="${href({ view: "hosts", agent: ag.name, tab: "usage" })}" title="Open ${esc(k)}'s usage"` : ""}><td>${by === "agent" ? `<span class="dot ${ag?.status ?? "archived"}"></span>` : ""}${esc(k)}${gone ? ` <span class="muted">(archived)</span>` : ""}</td>${by === "agent" ? `<td class="muted">${esc(models(rs))}</td>` : ""}<td class="num">${t.turns.toLocaleString()}</td><td class="num">${fmt(t.output)}</td><td class="num">${fmt(t.input)}</td><td class="num">${fmt(t.cacheRead)}</td><td class="num">${fmt(t.cacheWrite)}</td></tr>`;
  };
  return `<section class="card"><table class="sum"><thead>${head("")}</thead><tbody>${providers.map((p) => line(p, Usage.total(rows.filter((r) => r.provider === p)))).join("")}${providers.length > 1 ? line("All", Usage.total(rows), "all") : ""}</tbody></table>
      <div class="muted small">The last ${R.label}: tokens from each turn's own report, for the agents of this account. Tokens aren't shares of a subscription's limit: cache reads cost far less than new input or output, and the limits also count use elsewhere (claude.ai, other apps).</div></section>
    <section class="card"><div class="row"><b>${METRIC[m]} by ${BY[by].toLowerCase()}, ${R.per}</b></div>${stackChart(rows, R.ms, R.bucket, g, m)}</section>
    <table class="agents ${by === "agent" ? "clickable" : ""}"><thead>${head(BY[by], by === "agent" ? "<th>Model</th>" : "")}</thead><tbody>${ranked.map(grow).join("") || `<tr><td colspan=7 class="muted">No turns in the last ${R.label}.</td></tr>`}</tbody></table>
    <div class="sechead" id="subs"><h2>Subscriptions: weekly limits</h2></div>
    ${(["Claude", "Codex"] as Provider[]).map(outlookCard).join("")}`;
}
function outlookCard(p: Provider) {
  const U = B.usageNow(), o = U.outlook(p, B.now); if (!o) return "";
  const n1 = (x: number) => x.toFixed(x < 1 ? 2 : 1), fits = o.rate <= o.sustainable;
  const W = 1000, Hh = 110, t0 = B.now, span = 7 * DAY, X = (t: number) => (((t - t0) / span) * W).toFixed(1), Y = (v: number) => (Hh - 4 - (v / o.n) * (Hh - 10)).toFixed(1);
  const path = (s: [number, number][]) => s.map(([t, v], i) => `${i ? "L" : "M"}${X(t)},${Y(v)}`).join("");
  const resets = U.logins.filter((l) => l.provider === p).flatMap((l) => [0, 1].map((k) => l.week.resetsAt + k * span)).filter((t) => t < t0 + span);
  const days = Array.from({ length: 8 }, (_, i) => `<span>${new Date(t0 + i * DAY).toLocaleDateString([], { weekday: "short" })}</span>`).join("");
  const logins = U.logins.filter((l) => l.provider === p);
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const meter = (x: number) => `<div class="bar ${x >= 0.95 ? "full" : ""}"><span style="width:${pct(x)}"></span></div>`;
  const day = (l: (typeof logins)[number]) => { let s = 0; const pts = l.samples.filter(([t]) => t >= t0 - DAY); for (let i = 1; i < pts.length; i++) s += Math.max(0, pts[i][1] - pts[i - 1][1]); return s; };
  return `<section class="card outlook"><div class="row"><b>${p}</b><span class="muted">${o.n} login${o.n === 1 ? "" : "s"} · ${o.withRoom} with room now</span></div>
    <div class="usage">${kpi(`${n1(o.left)} <small>of ${o.n}</small>`, "weekly limits left")}${kpi(n1(o.rate), "used a day (last 24 h)")}${kpi(n1(o.renew), "renewed a day")}${kpi(n1(o.sustainable), "a day lasts the week")}
      ${kpi(o.out ? `<span class="warn">${new Date(o.out).toLocaleString([], { weekday: "short", hour: "numeric" })}</span>` : "the week", o.out ? "every limit reached, at this rate" : "lasts, at this rate")}${kpi(o.needed, `logins this rate needs; you have ${o.n}`)}</div>
    <div class="chart"><svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Weekly limits left over the coming week">
      ${resets.map((t) => `<line x1="${X(t)}" x2="${X(t)}" y1="0" y2="${Hh}" stroke="#e2dfd6" stroke-dasharray="3 3"><title>a login resets ${new Date(t).toLocaleString()}</title></line>`).join("")}
      <path d="${path(o.seriesSustainable)}" fill="none" stroke="#b9b2a4" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>
      <path d="${path(o.series)}" fill="none" stroke="${fits ? "#2f5d50" : "#b3261e"}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
      <div class="xt muted small">${days}</div>
      <div class="legend"><span><i style="background:${fits ? "#2f5d50" : "#b3261e"}"></i>weekly limits left at the last day's rate (${n1(o.rate)} a day)</span><span><i style="background:#b9b2a4"></i>at ${n1(o.sustainable)} a day, the most that lasts the week</span><span class="muted">dashed lines: a login resets</span></div></div>
    <div class="muted small">Next reset: ${esc(o.next.label)} ${ta(o.next.at)}, with ${pct(o.next.left)} left${o.next.left > 0.005 ? ", which is lost unused" : ""}. Work goes to the login that resets soonest first.</div>
    <table class="agents"><thead><tr><th>Login</th><th>Weekly limit</th><th>Resets</th><th>5-hour limit</th><th>Resets</th><th class="num">Used, last 24 h</th></tr></thead><tbody>
      ${logins.map((l) => `<tr><td><b>${esc(l.label)}</b><div class="muted">${esc(l.plan)}</div></td><td>${pct(l.week.used)}${meter(l.week.used)}</td><td>${ta(l.week.resetsAt)}</td><td>${pct(l.five.used)}${meter(l.five.used)}</td><td>${ta(l.five.resetsAt)}</td><td class="num">${pct(day(l))}</td></tr>`).join("")}</tbody></table>
    <div class="muted small">Limits are what ${p === "Claude" ? "Anthropic" : "OpenAI"} reports for each login after every turn. They count use outside these agents too, so they can't be split into turns or agents; the outlook uses only them.</div></section>`;
}
regions({ usagebody: () => usageBody() });
