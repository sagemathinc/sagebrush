// The verbs that carry the global records between this host and the person's open page (docs/global.md; global/records.ts
// has what a record is). A page gives this host what it lacks and takes what the page lacks; hosts never call each other
// for them. Who carries a record says nothing about whose word it is: that's the record's signature.
//   global.hello {key}                -> {host: {id, name}, count, digest}   (key: this browser's signing key, kept with its
//                                         device as the channel knows it: what it signs is the person's here from now on.
//                                         digest: over all ids, sorted, so that two equal copies ask no more)
//   global.have {after?, max?}        -> {ids, more}        (sorted)
//   global.take {ids}                 -> {records, ages, left}    (left: how many didn't fit: ask again)
//   global.give {records, ages?}      -> {took: [ids], had, refused: [{at, id?, why}]}
// ages: how long whoever gives them has had each, in ms: no two clocks are ever compared.
// Notification to every paired client: global.new {ids} (records this host has now; at most 200 ids, else none: ask).
import { ERR } from "../protocol.ts";
import { bytesOf, CALL_BYTES, CALL_MAX, HAVE_MAX, KEY, REC_ID } from "../global/records.ts";
import type { Gave, Global } from "../global/store.ts";
import type { Sessions } from "../sessions.ts";
import { type CallContext, int, obj, str, VerbError, type VerbTable } from "../verbs.ts";

/** records a device gives in an hour, at most */
export const GIVE_HOUR = 20_000;
/** …and how many of a call are kept before the host does its other work for a moment */
const PART = 10;
const refused = (why: string, code: number = ERR.BAD_PARAMS): never => { throw new VerbError(code, why); };
const only = (raw: unknown, keys: string[]) => { const o = obj(raw); for (const k of Object.keys(o)) if (!keys.includes(k)) refused(`there's no field ${k.slice(0, 40)}`); return o; };
const deviceOf = (ctx: CallContext | undefined) => { const c = ctx?.conn; if (!c?.paired || !c.key || c.key !== ctx!.peer.id) refused("only a device you paired with this host can do that", ERR.NOT_ALLOWED); return c!.key; };

export function registerGlobalVerbs(t: VerbTable, w: { global: Global; sessions: () => Pick<Sessions, "setSigner">; host: () => { id: string; name: string }; now?: () => number }) {
  const now = w.now ?? Date.now, given = new Map<string, { since: number; n: number }>();
  t.register({
    name: "global.hello",
    params: (raw) => { const o = only(raw, ["key"]), key = o.key === undefined ? undefined : str(o, "key", { max: 100 }); if (key !== undefined && !KEY.test(key)) refused("key: a browser's signing key"); return { key }; },
    handler: (p, ctx) => {
      const dev = deviceOf(ctx);
      if (p.key && w.sessions().setSigner(dev, p.key)) w.global.settle();
      return { host: w.host(), count: w.global.count(), digest: w.global.digest() };
    },
  });
  t.register({
    name: "global.have",
    params: (raw) => { const o = only(raw, ["after", "max"]), after = str(o, "after", { max: 40, def: "" }); if (after && !REC_ID.test(after)) refused("after: a record's id"); return { after, max: int(o, "max", { min: 1, max: HAVE_MAX, def: HAVE_MAX }) }; },
    handler: (p) => { const l = w.global.ids().filter((id) => id > p.after); return { ids: l.slice(0, p.max), more: l.length > p.max }; },
  });
  t.register({
    name: "global.take",
    params: (raw) => { const o = only(raw, ["ids"]); if (!Array.isArray(o.ids) || o.ids.length > CALL_MAX || !o.ids.every((x) => typeof x === "string" && REC_ID.test(x))) refused(`ids: at most ${CALL_MAX} records' ids`); return { ids: o.ids as string[] }; },
    handler: (p) => {
      const records = [], ages: number[] = [];
      let bytes = 0, left = 0;
      for (const id of p.ids) {
        const k = w.global.get(id);
        if (!k) continue;
        const n = bytesOf(JSON.stringify(k.rec));
        if (left || (records.length && bytes + n > CALL_BYTES)) { left++; continue; }
        records.push(k.rec); ages.push(w.global.age(k)); bytes += n;
      }
      return { records, ages, left };
    },
  });
  t.register({
    name: "global.give",
    params: (raw) => { const o = only(raw, ["records", "ages"]); if (!Array.isArray(o.records) || o.records.length > CALL_MAX) refused(`records: at most ${CALL_MAX} at a time`); return { records: o.records as unknown[], ages: Array.isArray(o.ages) ? (o.ages as unknown[]) : [] }; },
    handler: async (p, ctx) => {
      const dev = deviceOf(ctx), was = given.get(dev), g = was && now() - was.since < 3_600_000 ? was : { since: now(), n: 0 };
      given.set(dev, g);
      if (g.n + p.records.length > GIVE_HOUR) refused(`this device gave ${g.n.toLocaleString("en-US")} records in the last hour: later`, ERR.NOT_ALLOWED);
      g.n += p.records.length;
      // (what they say of other browsers first, all of it: whose word the rest is hangs on that)
      const vouches = (x: unknown) => (x as { kind?: unknown } | null)?.kind === "browser", l = p.records.map((x, at) => ({ x, at })), rest = l.filter((r) => !vouches(r.x)), first = l.filter((r) => vouches(r.x));
      const got: Gave = { took: [], had: 0, refused: [] };
      for (let part = [...first, ...rest.splice(0, PART)]; part.length && !ctx.signal.aborted; part = rest.splice(0, PART)) {
        const g = w.global.add(part.map((r) => r.x), "page", part.map((r) => p.ages[r.at]));
        got.took.push(...g.took); got.had += g.had; got.refused.push(...g.refused.map((r) => ({ ...r, at: part[r.at].at })));
        if (rest.length) await new Promise<void>((r) => setImmediate(r));
      }
      return got;
    },
  });
}
