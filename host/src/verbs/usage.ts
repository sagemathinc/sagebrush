// The verbs of what the host's agents used (chats/usage-book.ts), for the person's Usage window. Numbers and ids: no
// title and nothing of what was said.
//   usage.get {from, to, tz}       -> {days: [{day, agent, model, src, paid, ...}], chats: [{chat, gone?, ...}], more,
//                                     first, reading?, unread?}   (from, to: ms, the first and the end of a stretch of days where
//                                     the person is, tz that place's time zone ("America/Los_Angeles"). Of each: input
//                                     (new), read and write (the cache), write1h (of `write`: kept an hour), output,
//                                     thinking (of `output`), usd (its cost through the API) and none (tokens no price is
//                                     known of), without those that are 0. src: where an open model ran; paid: plan,
//                                     extra or key; "": not known. chats: the most used, at most 200, `gone` if it was
//                                     removed, with spent, the part of its usd that was charged by the token (an open
//                                     model's, a key's, extra usage), and guess, the part of that which is an estimate
//                                     (split: they're said). byPayment adds apart (payment unknown), paidNone and
//                                     apartNone (unpriced tokens), and unpriced OpenRouter counts by model, so a page
//                                     with the public list can estimate them. missingSearches have no known rate. more: how many others. first: when the first turn of all was. reading:
//                                     {done, total}, while the logs are still being read. unread: conversations whose
//                                     log couldn't be read, so not all they used is in this)
//   usage.rows {from, to, tz, at?} -> {rows: [{day, chat, agent, model, src, paid, ...}], next}   (the same whole, 2,000
//                                     at a time from `at`; next: where the next begin, or null)
//   usage.rows {…, subs: true}     -> {rows: [{…, sub?}], next, subs: {sub: {agent, of?, ids}}}   (also by the subscription
//                                     each turn ran on: `of` as in usage.weeks, not there if its program named no
//                                     organization (then it's known on this host only); ids: the sign-ins here that are it
//                                     now. No sub: not known, as of a turn from before, or a chat from elsewhere)
//   usage.weeks {days?}            -> {now, since, subs: [{agent, id, who?, of?, limited?, unsaid?, gone?, failing?, rose?, samples: [[t, used, resets], ...]}]}
//                                     (how the weekly limits of the subscriptions signed in to here were used in the last
//                                     day, or so many, 28 at most: used 0..1, times in ms by this host's clock, `now` too. of: the same on every
//                                     host for the same subscription; not there: its program didn't say. No samples: its
//                                     program has said no number. since: from when on this host has noted them. gone:
//                                     signed out, or removed, since. failing: since when its program was asked in vain; rose:
//                                     when its 5-hour number last rose. What they come to: web/workspace/agent-chat/week-rate.ts)
import type { WeekOf } from "../agents/accounts.ts";
import type { SubSaid } from "../agents/paid-by.ts";
import { WEEK_DAYS } from "../agents/week-book.ts";
import type { UsageBook } from "../chats/usage-book.ts";
import { ERR } from "../protocol.ts";
import { int, obj, str, VerbError, type VerbTable } from "../verbs.ts";

/** (a little over ten years) */
const MOST = 3700 * 86_400_000;
const askOf = (raw: unknown) => {
  const o = obj(raw), a = { from: int(o, "from"), to: int(o, "to", { max: 8.64e15 }), tz: str(o, "tz", { max: 64 }) };
  if (a.to < a.from || a.to - a.from > MOST) throw new VerbError(ERR.BAD_PARAMS, "from, to: a stretch of days, ten years at most");
  try { new Intl.DateTimeFormat("en-US", { timeZone: a.tz }); } catch { throw new VerbError(ERR.BAD_PARAMS, "tz: a time zone, like Europe/Berlin"); }
  return { o, a };
};
export function registerUsageVerbs(t: VerbTable, book: UsageBook, weeks: (days: number) => { now: number; since: number; subs: WeekOf[] }, /** what a subscription's number stands for */ subs: (numbers: string[]) => Record<string, SubSaid>) {
  t.register({ name: "usage.weeks", params: (raw) => ({ days: int(obj(raw), "days", { min: 1, max: WEEK_DAYS, def: 1 }) }), handler: ({ days }) => weeks(days) });
  t.register({ name: "usage.get", params: (raw) => askOf(raw).a, handler: (a) => book.get(a) });
  t.register({ name: "usage.rows", params: (raw) => { const { o, a } = askOf(raw); if (o.subs !== undefined && typeof o.subs !== "boolean") throw new VerbError(ERR.BAD_PARAMS, "subs: true or false"); return { a, at: int(o, "at", { def: 0, max: 1e9 }), split: o.subs === true }; },
    handler: ({ a, at, split }) => {
      const r = book.rows(a, at, split);
      if (!split) return r;
      // (a number that isn't this host's own came with a chat from elsewhere: it says nothing here)
      const own = subs(r.rows.flatMap((x) => x.sub ?? []));
      return { ...r, rows: r.rows.map(({ sub, ...x }) => (sub && own[sub] ? { ...x, sub } : x)), subs: own };
    } });
}
