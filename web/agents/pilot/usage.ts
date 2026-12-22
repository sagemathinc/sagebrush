// Usage monitoring (William, Nov 30: no per-agent budgets; what matters is knowing total usage, usage over time and
// usage by agent). Two measures, never mixed:
//   tokens   per turn, from the CLI's own report: output, new input, cache read, cache write; this account's agents only
//   limits   per login, the weekly and 5-hour utilization the provider reports (Claude's and Codex's rate-limit info);
//            it includes use elsewhere (claude.ai, other apps), so it isn't divisible into turns
// The subscription outlook (left now, using per day, renewing per day, when every limit is reached, what rate lasts the
// week) is computed from the limits alone. Page-side until the mock carries both (same field names: the contract).
export type Provider = "Claude" | "Codex";
export type UsageRow = { t: number; agent: string; name: string; model: string; provider: Provider; host: string; sub: string; output: number; input: number; cacheRead: number; cacheWrite: number; turn?: number };
type Base = Omit<UsageRow, "t" | "output" | "input" | "cacheRead" | "cacheWrite">;
export type Metric = "output" | "input" | "cacheRead" | "cacheWrite" | "turns";
export const METRIC: Record<Metric, string> = { output: "Output", input: "New input", cacheRead: "Cache read", cacheWrite: "Cache write", turns: "Turns" };
export type Login = { sub: string; label: string; provider: Provider; plan: string; extra?: boolean; week: { used: number; resetsAt: number }; five: { used: number; resetsAt: number }; samples: [number, number][] };

const H = 3_600_000, D = 24 * H, WEEK = 7 * D;
export const fmt = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : String(Math.round(n));

function rng(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export class Usage {
  rows: UsageRow[] = [];
  logins: Login[] = [];

  /** 30 days of history for the demo: the fleet's agents and three archived ones, busier on weekdays and by day */
  seedHistory(now: number, agents: (Base & { perDay?: number })[], past: (Base & { from: number; to: number })[] = [], seed = 7) {
    const r = rng(seed);
    const gauss = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
    const logn = (median: number, s = 0.6) => median * Math.exp(s * gauss());
    const all = [...agents.map((a, i) => ({ ...a, from: 30, to: 0, perDay: a.perDay ?? [38, 24, 30][i % 3] })), ...past.map((a, i) => ({ ...a, perDay: [14, 55, 18][i % 3] }))];
    for (const a of all) for (let h = Math.round(a.from * 24); h > a.to * 24; h--) {
      const t = now - h * H, d = new Date(t), hr = d.getHours(), wd = d.getDay();
      const lam = (a.perDay / 24) * (hr >= 8 && hr < 23 ? 1.5 : 0.25) * (wd === 0 || wd === 6 ? 0.5 : 1.15);
      let n = 0; for (let k = 0; k < 6; k++) if (r() < lam / 6) n++;
      for (let k = 0; k < n; k++) {
        const claude = a.provider === "Claude";
        this.rows.push({ agent: a.agent, name: a.name, model: a.model, provider: a.provider, host: a.host, sub: a.sub, t: t + r() * H, output: Math.round(logn(claude ? 52_000 : 38_000)), input: Math.round(logn(claude ? 2_400 : 150_000)),
          cacheRead: Math.round(logn(claude ? 14e6 : 10e6, 0.5)), cacheWrite: claude ? Math.round(logn(300_000)) : 0 });
      }
    }
    this.rows.sort((x, y) => x.t - y.t);
    this.byAgent.clear();
    for (const x of this.rows) (this.byAgent.get(x.agent) ?? this.byAgent.set(x.agent, []).get(x.agent)!).push(x);
  }
  /** a live turn's report */
  add(row: UsageRow) { this.rows.push(row); (this.byAgent.get(row.agent) ?? this.byAgent.set(row.agent, []).get(row.agent)!).push(row); }

  // (each agent's rows in time order: an agent's window is a binary search, not a pass over every row; 70 agents)
  private byAgent = new Map<string, UsageRow[]>();
  rowsIn(now: number, ms: number, agent?: string) {
    const t0 = now - ms, list = agent ? this.byAgent.get(agent) ?? [] : this.rows;
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].t > t0) hi = mid; else lo = mid + 1; }
    const out: UsageRow[] = [];
    for (let i = lo; i < list.length && list[i].t <= now; i++) out.push(list[i]);
    return out;
  }
  /** an agent's last turn */
  lastTurn(agent: string) { return this.byAgent.get(agent)?.at(-1)?.t; }
  static total(rows: UsageRow[]) {
    const s = { turns: rows.length, output: 0, input: 0, cacheRead: 0, cacheWrite: 0 };
    for (const x of rows) { s.output += x.output; s.input += x.input; s.cacheRead += x.cacheRead; s.cacheWrite += x.cacheWrite; }
    return s;
  }
  static value(rows: UsageRow[], m: Metric) { return m === "turns" ? rows.length : rows.reduce((s, x) => s + x[m], 0); }

  // ---- limits
  /** resets that have come (the provider starts the window over), then the logins */
  tick(now: number) {
    for (const l of this.logins) {
      if (now >= l.week.resetsAt) { l.samples.push([l.week.resetsAt, l.week.used], [l.week.resetsAt, 0]); l.week.used = 0; while (l.week.resetsAt <= now) l.week.resetsAt += WEEK; }
      if (now >= l.five.resetsAt) { l.five.used = 0; while (l.five.resetsAt <= now) l.five.resetsAt += 5 * H; }
    }
  }
  /** a turn moved a login's limits (the CLI's next rate-limit report) */
  bump(sub: string, now: number, week: number, five: number) {
    const l = this.logins.filter((x) => x.sub === sub).sort((a, b) => a.week.used - b.week.used)[0]; if (!l) return;
    l.week.used = Math.min(1, l.week.used + week); l.five.used = Math.min(1, l.five.used + five);
    l.samples.push([now, l.week.used]);
    if (l.samples.length > 500) l.samples.splice(0, l.samples.length - 500);
  }
  /** weekly limits used in the last 24 hours: the rises in each login's reports (a reset's drop isn't use) */
  usedPerDay(provider: Provider, now: number) {
    let s = 0;
    for (const l of this.logins.filter((x) => x.provider === provider)) {
      const pts = l.samples.filter(([t]) => t >= now - D);
      const before = l.samples.filter(([t]) => t < now - D).at(-1);
      const seq = before ? [before, ...pts] : pts;
      for (let i = 1; i < seq.length; i++) s += Math.max(0, seq[i][1] - seq[i - 1][1]);
    }
    return s;
  }
  /** The outlook for one provider's logins at a given rate (weekly limits a day), hour by hour for a week: work goes to
   *  the login that resets soonest (so less is lost), a reset gives a full limit back and loses what was left. */
  static project(ls: { room: number; resetsAt: number }[], perDay: number, now: number, days = 7) {
    const st = ls.map((x) => ({ ...x })), series: [number, number][] = [];
    let out: number | null = null, lost = 0;
    for (let t = now; t <= now + days * D; t += H) {
      for (const x of st) if (t >= x.resetsAt) { lost += x.room; x.room = 1; x.resetsAt += WEEK; }
      let need = perDay / 24;
      for (const x of st.slice().sort((a, b) => a.resetsAt - b.resetsAt)) { const take = Math.min(need, x.room); x.room -= take; need -= take; if (need <= 1e-9) break; }
      if (need > 1e-9 && out === null) out = t;
      series.push([t, st.reduce((s, x) => s + x.room, 0)]);
    }
    return { out, lost, series };
  }
  outlook(provider: Provider, now: number) {
    const ls = this.logins.filter((x) => x.provider === provider); if (!ls.length) return null;
    const state = ls.map((l) => ({ room: 1 - l.week.used, resetsAt: l.week.resetsAt }));
    const rate = this.usedPerDay(provider, now), left = state.reduce((s, x) => s + x.room, 0);
    const at = Usage.project(state, rate, now);
    // (the highest rate that lasts the coming week: bisection)
    let lo = 0, hi = ls.length * 2;
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (Usage.project(state, mid, now).out === null) lo = mid; else hi = mid; }
    const next = ls.slice().sort((a, b) => a.week.resetsAt - b.week.resetsAt)[0];
    return { n: ls.length, left, rate, renew: ls.length / 7, out: at.out, series: at.series, sustainable: lo, seriesSustainable: Usage.project(state, lo, now).series,
      needed: Math.ceil(rate * 7 - 1e-9), next: { label: next.label, left: 1 - next.week.used, at: next.week.resetsAt }, withRoom: ls.filter((l) => l.week.used < 0.99 && l.five.used < 0.99).length };
  }
}
