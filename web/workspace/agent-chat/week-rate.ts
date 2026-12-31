// How fast the weekly limits of the person's subscriptions are used, and whether they last: sums over what their hosts
// noted (host/src/agents/week-book.ts), for one program at a time. The page (web/agents/usage) and the line the host gives
// agents say the same, by the same function and the same words. Nothing here asks anything, or knows the time by itself.
//   - A subscription counts once, whatever hosts it's signed in on. One whose program has said no number is unknown: it's
//     named, and in no sum.
//   - Use is what the number rose by within one week of the subscription's. What isn't known isn't guessed: a subscription's rate is over the time from its first number of the last
//     day, or from the first after a gap in them that began earlier; and where some use can't be known (between the last
//     number and a reset; one that's just begun to be noted) the rate is told as "at least" (`least`).
//   - The time since a number was heard, if that's over an hour, counts neither as used nor as unused: that subscription's rate
//     is over the time up to when it was heard, and what's said is "about" (`old`).
//   - The programs say whole percents, so the rate is only known to lie between two bounds (Rate.low, high), and each thing
//     said holds for all between them: that they last, that they run out, "at least", "under" where no number rose. Where the
//     bounds disagree on whether it lasts, nothing is said of it (`state` measuring). One subscription with no measured time
//     yet has no upper bound, nor has the sum.
//   - A number whose week is over, and that's over an hour old, is no number any more: nobody said what was used since. Its
//     subscription is as one that never said any (`over`).
//   - One percent less in the same week is the same number, by another rounding. More less is the truth from then on (a limit
//     was raised, say), and that subscription is measured anew from there.
//   - The forecast uses first what resets soonest, as the hosts choose (host/src/pool.ts); what's left at a reset is lost.
export const HOUR = 3_600_000, DAY = 24 * HOUR, WEEK = 7 * DAY;
/** no rate is told of less than this; the steps the numbers come in */
const LEAST = 3 * HOUR, STEP = 0.01;
/** its 5 hours rose within this: it's in use now */
const BUSY = 15 * 60_000;
/** two numbers no further apart than this: use between them is taken as even */
const GAP = HOUR;

/** `t`: when it was heard; `used`: 0 to 1; `resets`: when that week ends. Times in ms. */
export type Sample = { t: number; used: number; resets: number };
/** A sign-in on a host. who: the same for the same subscription, on whatever host; since: when its host began to note;
 *  limited: it takes no turn until then (unsaid: which its host only guesses); gone: signed out since, so only what it used counts; samples: the oldest first. */
export type Sub = { name: string; who?: string; since: number; limited?: number; unsaid?: true; gone?: true; samples: Sample[];
  /** since when its program was asked for its number in vain; when its 5-hour number last rose, which says that it's in use and nothing of how much of the week is */
  failing?: number; rose?: number };
/** One subscription now. i: where its first sign-in is in the list given; left, resets, at (when that was heard): not there
 *  while its program has said nothing; lost: what will be left at its reset at this rate; limited: no turn until then (unsaid: a guess). */
export type SubNow = { i: number; name: string; left?: number; resets?: number; at?: number; lost?: number; limited?: number; unsaid?: true;
  /** its number is over an hour old, or there's none; since when it was asked for in vain; in use now */
  old?: true; failing?: number; busy?: true;
  /** its number was of a week that's over, and it wasn't heard of since: not known, as if it had never said any */
  over?: true;
  /** from when on its use is counted */
  from?: number };
/** none: no number is known. measuring: too little is noted for a rate. out: all are used up within a week, or are now.
 *  more: at least a quarter more a day would last too. right: it lasts. While it's measuring, `out`, `times` and each `lost` are
 *  only what they'd be if the numbers weren't in whole percents: not to be told. */
export type State = "none" | "measuring" | "more" | "right" | "out";
/** Shares of a week's limit are in weekly limits: 0.5 is half of one subscription's week. */
export type Rate = {
  state: State; subs: SubNow[];
  all: number; known: number; unknown: string[];
  /** in no sum: whose week is over, and that nothing was heard of since (one signed out since too) */
  expired?: string[];
  room: number; left: number;
  /** the time of the oldest of the numbers this goes by */
  at?: number;
  /** the time the rate is taken over (24 hours at most), and the limits used a day; null: under three hours is noted.
   *  least: it's at least that, some of the use isn't known */
  recorded: number; perDay: number | null; least?: true;
  /** old: some of the numbers are over an hour old, and the rate is over the time before; since: when the time it's over began;
   *  under: it's less than this a day, where no number rose */
  old?: true; since: number; under?: number;
  /** the least and the most it can be; high: Infinity where nothing bounds it */
  low: number; high: number;
  /** how many renew a day, and how many subscriptions that rate needs */
  renew: number; needs: number | null;
  /** when all of the known are used up at that rate, within a week from now (now, if they are) */
  out: number | null;
  /** the highest rate a day that lasts the coming week, and how many times the present one it is */
  lasts: number; times: number | null;
  /** the next to reset: `left` of it is lost then */
  next?: { name: string; left: number; at: number };
};

type Bucket = { i: number; left: number; until: number };

/** The sign-ins of one subscription together. */
function together(subs: readonly Sub[]): (Sub & { i: number })[] {
  const by = new Map<string, (Sub & { i: number })[]>();
  for (const [i, x] of subs.entries()) { const s = { ...x, i }; const k = s.who === undefined ? `#${i}` : `=${s.who}`; by.set(k, [...(by.get(k) ?? []), s]); }
  return [...by.values()].map((l) => {
    const here = l.filter((s) => !s.gone), limited = Math.max(0, ...here.map((s) => s.limited ?? 0)), unsaid = here.every((s) => s.limited !== limited || s.unsaid);
    return { i: (here[0] ?? l[0]).i, name: (here[0] ?? l[0]).name, since: Math.min(...l.map((s) => s.since)), samples: l.flatMap((s) => s.samples).sort((a, b) => a.t - b.t), ...(limited ? { limited, ...(unsaid ? { unsaid: true as const } : {}) } : {}), ...(here.length ? {} : { gone: true as const }),
      ...(here.length && here.every((s) => s.failing !== undefined) ? { failing: Math.max(...here.map((s) => s.failing!)) } : {}), ...(l.some((s) => s.rose !== undefined) ? { rose: Math.max(...l.map((s) => s.rose ?? 0)) } : {}) };
  });
}

/** The number that holds now, of these (the oldest first). */
export const latest = (samples: readonly Sample[]): Sample | undefined => followed(samples, 0).now;
type Followed = { now?: Sample; used: number; start: number;
  /** by how much less, or more, it can have been, for the percents; `hidden`: and what else no number tells, before a reset (missed) */
  less: number; more: number; hidden: number; missed: boolean;
  /** the time before resets, under an hour each, whose use no number tells: in no bound */
  gap: number };
/** The number that holds now, and what was used after `start`: `from` is given, or later if it's only known from then on. */
function followed(samples: readonly Sample[], from: number): Followed {
  let now: Sample | undefined;
  const anew = (start: number) => ({ used: 0, start, less: STEP, more: STEP, hidden: 0, missed: false, gap: 0 });
  let f = anew(Math.max(from, samples[0]?.t ?? from));
  for (const s of samples) {
    let more = 0, since = now?.t ?? 0;
    // (a later reset is another week's if the last one's has come, or less is used: else the same week's was moved)
    if (now && s.resets > now.resets + HOUR && (now.resets <= s.t || s.used < now.used)) {
      const end = Math.min(now.resets, s.t);
      more = s.used;
      if (end > from) {
        f.less += STEP / 2; f.more += STEP / 2;
        if (now.used < 1 && end - now.t > GAP) { f.missed = true; f.hidden += Math.min(1, 1 - now.used + STEP); }
        else if (now.used < 1) f.gap += end - Math.max(now.t, from);
      }
      if (now.resets <= s.t) since = Math.max(since, now.resets);
    }
    // (heard late: of a week that's over)
    else if (now && s.resets < now.resets - HOUR && s.resets <= s.t) continue;
    else if (now && s.used < now.used && s.used > now.used - STEP - 1e-9 && s.resets >= now.resets - HOUR) { now = { ...now, t: s.t }; continue; }
    else if (now && (s.used < now.used || s.resets < now.resets - HOUR)) { now = s; f = anew(Math.max(from, s.t)); continue; }
    else if (now) {
      more = s.used - now.used;
      // (its reset moved to later: or another week began early, and all of this is its use)
      if (s.resets > now.resets + HOUR && s.t > from) f.more += now.used + STEP / 2;
    }
    now = s;
    if (s.t <= from || !more) continue;
    if (since >= from) f.used += more;
    // (how much of it was before `from` isn't known: taken as even over an hour at most, else counted from this number on)
    else if (s.t - since <= GAP) { const x = (more * (s.t - from)) / (s.t - since); f.used += x; f.less += x; f.more += more - x; }
    else f = anew(s.t);
  }
  return { now, ...f };
}

/** When nothing is left at this rate, before `end`; null: it lasts. `lost`: given what each has left at its next reset. */
function runsOut(start: readonly Bucket[], rate: number, now: number, end: number, lost?: Map<number, number>): number | null {
  const l = start.map((b) => ({ ...b }));
  for (let t = now; t < end;) {
    l.sort((a, b) => a.until - b.until);
    const to = Math.min(end, l[0]?.until ?? end), left = l.reduce((n, b) => n + b.left, 0);
    let need = (rate * (to - t)) / DAY;
    if (need > left + 1e-9) return t + (left / rate) * DAY;
    for (const b of l) { const x = Math.min(b.left, need); b.left -= x; need -= x; }
    for (const b of l) if (b.until <= to) { if (lost && !lost.has(b.i)) lost.set(b.i, b.left); b.left = 1; b.until += WEEK; }
    t = to;
  }
  return null;
}

export function weekRate(subs: readonly Sub[], now: number): Rate {
  const l = together(subs).map((s) => { const from = Math.max(now - DAY, s.since); return { ...s, from, ...followed(s.samples.filter((x) => x.t <= now), from) }; }), here = l.filter((s) => !s.gone);
  const full: (Bucket & { over: boolean })[] = [], shown: SubNow[] = [];
  // (not heard of since, or since its week was over if all of that was used)
  const heard = (s: Sample) => (s.used < 1 ? s.t : Math.max(s.t, Math.min(now, s.resets))), silent = (s: Sample) => now - heard(s) > GAP, past = (s: Sample) => s.resets <= now && now - s.t > GAP;
  for (const s of here) {
    const limited = { ...((s.limited ?? 0) > now ? { limited: s.limited!, ...(s.unsaid ? { unsaid: true as const } : {}) } : {}), ...(!s.now || silent(s.now) ? { old: true as const, ...(s.failing !== undefined ? { failing: s.failing } : {}) } : {}), ...(s.rose !== undefined && now - s.rose < BUSY ? { busy: true as const } : {}) };
    if (!s.now) { shown.push({ i: s.i, name: s.name, ...limited }); continue; }
    if (past(s.now)) { shown.push({ i: s.i, name: s.name, at: s.now.t, over: true, ...limited, old: true, ...(s.failing !== undefined ? { failing: s.failing } : {}) }); continue; }
    // (its reset was within the hour: all of it is there again, till a week later)
    const { t, used, resets } = s.now, over = resets <= now;
    const b = { i: s.i, over, left: over ? 1 : Math.min(1, Math.max(0, 1 - used)), until: over ? resets + WEEK * (Math.floor((now - resets) / WEEK) + 1) : resets };
    full.push(b); shown.push({ i: s.i, name: s.name, left: b.left, resets: b.until, at: t, from: s.start, ...limited });
  }
  // (in neither sum, signed in or not: signing out changes no rate by itself. One that's gone is told of for the day its use would count in)
  const expired = l.filter((s) => s.now && past(s.now) && (!s.gone || s.now.t > s.from)).map((s) => s.name);
  // (one that's gone goes on no longer: what it used is only a part of the day's)
  const noted = l.filter((s) => s.now && !past(s.now)).map((s) => {
    const start = s.gone ? s.from : s.start, to = s.gone ? now : heard(s.now!), old = !s.gone && silent(s.now!), ms = Math.max(0, (old ? to : now) - start), enough = ms >= LEAST, known = to - start - s.gap, late = !!s.gone && s.start > s.from;
    // (its rate a day; of one that's just begun to be noted, what it used)
    const a = (x: number, over: number) => (enough ? (Math.max(0, x) * DAY) / over : Math.max(0, x));
    return { start, ms, old, enough, some: s.missed || late, rate: a(s.used, ms), low: a(s.used - s.less, ms), high: enough && !late && known > 0 ? a(s.used + s.more + s.hidden, known) : Infinity };
  });
  const sum = (k: "rate" | "low" | "high") => noted.reduce((n, s) => n + s[k], 0), enough = noted.filter((s) => s.enough), recorded = enough.length ? Math.min(...enough.map((s) => s.ms)) : Math.max(0, ...noted.map((s) => s.ms));
  const low = sum("low"), high = sum("high"), least = enough.length > 0 && (enough.length < noted.length || noted.some((s) => s.some)), old = noted.some((s) => s.old);
  // ("at least" is the least it can be; and at least nothing is no rate)
  const perDay = !full.length || !enough.length || (least && low <= 0) ? null : least ? low : sum("rate"), under = perDay === 0 ? high : undefined;
  const left = full.reduce((n, b) => n + b.left, 0), end = now + WEEK, lost = new Map<number, number>();
  /** what's left, if it's so much more or less */
  const about = (by: number) => full.map((b) => (b.over ? b : { ...b, left: Math.min(1, Math.max(0, b.left + by)) }));
  let lasts = 0, most = (left + full.length) / 7;
  if (runsOut(full, most, now, end) === null) lasts = most;
  else for (let i = 0; i < 50; i++) { const mid = (lasts + most) / 2; if (runsOut(full, mid, now, end) === null) lasts = mid; else most = mid; }
  const lives = (rate: number) => rate < Infinity && runsOut(about(-STEP / 2), rate, now, end) === null;
  const at = perDay === null ? null : runsOut(least ? about(STEP / 2) : full, perDay, now, end, lost), out = full.length && left <= 0 ? now : at, times = perDay ? lasts / perDay : null;
  if (perDay !== null) for (const s of shown) if (s.left !== undefined) s.lost = lost.get(s.i) ?? 0;
  const state: State = !full.length ? "none" : left <= 0 ? "out" : perDay === null ? "measuring" : runsOut(about(STEP / 2), low, now, end) !== null ? "out" : !lives(high) ? "measuring" : lives(high * 1.25) ? "more" : "right";
  const known = shown.filter((s) => s.left !== undefined), next = known.reduce<SubNow | undefined>((a, b) => (a && a.resets! <= b.resets! ? a : b), undefined);
  return {
    state,
    subs: shown, ...(expired.length ? { expired } : {}), all: here.length, known: full.length, unknown: shown.filter((s) => s.left === undefined).map((s) => s.name),
    room: known.filter((s) => s.left! > 0 && !s.limited).length, left,
    ...(known.length ? { at: Math.min(...known.map((s) => s.at!)) } : {}),
    recorded, since: Math.min(now, ...(enough.length ? enough : noted).map((s) => s.start)), perDay, ...(least ? { least } : {}), ...(old ? { old: true as const } : {}), ...(under !== undefined ? { under } : {}), low, high, renew: full.length / 7, needs: perDay === null ? null : perDay * 7,
    out, lasts, times,
    ...(next ? { next: { name: next.name, left: next.left!, at: next.resets! } } : {}),
  };
}

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const long = (ms: number) => { const m = Math.max(1, Math.round(ms / 60_000)); return m < 60 ? many(m, "minute") : ms < 47.5 * HOUR ? many(Math.round(ms / HOUR), "hour") : many(Math.round(ms / DAY), "day"); };
/** (a small one isn't said as none) */
const num = (x: number) => (x > 0 && x < 0.05 ? "under 0.1" : String(Math.round(x * 10) / 10));
const rate = (x: number) => String(x < 1 ? Math.round(x * 100) / 100 : Math.round(x * 10) / 10);
/** (what's safe is never said to be more than it is) */
const atMost = (x: number) => { const n = x < 1 ? 100 : 10; return x > 0 && x < 0.01 ? "under 0.01" : String(Math.floor(x * n + 1e-6) / n); };
/** The two rates as they're shown, in as many places as it takes to say which is the higher: the one that lasts is never said
 *  to be more than it is, nor the present one to be on the other side of it; and one that's "at least" that isn't said to be more. */
export function ratesShown(r: Pick<Rate, "perDay" | "lasts" | "least" | "under">): { perDay: string | null; lasts: string } {
  const down = (x: number, n: number) => Math.floor(x * n + 1e-6) / n, use = r.perDay;
  if (use === null) return { perDay: null, lasts: atMost(r.lasts) };
  // (rounded up: it's less than that)
  if (r.under !== undefined) return { perDay: `under ${Math.ceil(r.under * 100 - 1e-6) / 100}`, lasts: atMost(r.lasts) };
  for (let n = use < 1 || r.lasts < 1 ? 100 : 10; ; n *= 10) {
    const a = r.least ? down(use, n) : Math.round(use * n) / n, b = down(r.lasts, n);
    if ((use <= r.lasts ? a <= b : a > b) && (a > 0 || !use) || n >= 1e5) return { perDay: String(a), lasts: String(b) };
  }
}
/** (never all, or nothing, before it is) */
const percent = (x: number) => (x <= 0 ? "0%" : x >= 1 ? "100%" : `${Math.min(99, Math.max(1, Math.round(x * 100)))}%`);

/** What's said of it, a sentence or two for each of: what's left, the rate, whether it lasts, the most that does, the next
 *  reset, and what the numbers are from. `clock`: a time to come, as the reader has it. */
export function rateLines(r: Rate, now: number, clock: (at: number) => string): string[] {
  const never = r.subs.filter((s) => s.left === undefined && !s.over).map((s) => s.name).join(", ");
  const names = [never && `No weekly number yet: ${never}.`, r.expired && `Not heard since its week was reset, so not counted: ${r.expired.join(", ")}.`].filter(Boolean).join(" ");
  if (!r.known) return [r.all ? names : "No subscription is signed in."];
  const when = (at: number) => `${clock(at)} (in ${long(at - now)})`, over = r.recorded >= DAY ? "over the last 24 hours" : `over the ${long(r.recorded)} noted so far`;
  const told = r.state !== "measuring", shown = ratesShown(r), lines = [`${r.room} of ${many(r.known, "subscription")} with room now. About ${num(r.left)} of ${many(r.known, "weekly limit")} left.${names && ` ${names}`}`];
  if (r.perDay === null) lines.push(`How fast they're used isn't known yet: ${r.recorded < 60_000 ? "it's only begun to be noted" : `noted for ${long(r.recorded)}`}. ${rate(r.renew)} a day renew.`);
  else {
    const by = r.under !== undefined ? "" : r.least ? "at least " : r.old ? "about " : "", s = `${by}${shown.perDay}`;
    lines.push(`${s[0].toUpperCase()}${s.slice(1)} weekly limits used a day ${over}; ${rate(r.renew)} a day renew.${r.perDay > 0 && told ? ` That rate needs ${by}${many(Math.ceil(r.needs! - 1e-6), "subscription")}.` : ""}`);
    if (!told) lines.push(`Whether that lasts can't be said: ${r.least ? "some of the use isn't known yet" : "the numbers come in whole percents, and one more or less decides it"}.`);
    else if (r.perDay > 0 && r.out === null) lines.push(`At that rate ${r.unknown.length ? "those with a known number" : "they"} last the coming week.`);
  }
  // (one without a number may have room)
  const all = r.unknown.length ? "all with a known number" : "all";
  if (r.out !== null && (told || r.out <= now)) lines.push(r.out <= now ? `${all[0].toUpperCase()}${all.slice(1)} are used up now.` : `At that rate ${all} are used up ${when(r.out)}.`);
  lines.push(`The most that lasts the coming week: ${shown.lasts} a day${r.times === null || !told ? "" : `, ${r.times >= 100 ? "over 100" : atMost(r.times)} times the rate now`}.`);
  if (r.next) lines.push(`Next to reset: ${r.next.name}, ${percent(r.next.left)} left, ${when(r.next.at)}${r.next.left > 0 ? "; what's left then is lost" : ""}.`);
  if (now - r.at! >= 60_000) lines.push(`The oldest of these numbers is from ${long(now - r.at!)} ago.`);
  return lines;
}
