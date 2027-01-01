// The verbs of what can wake the person's agents (P7; watches/watches.ts, and sensors and schedules as they register),
// for the person's clients.
//   sensor.list {}                          -> {items, paused, held, budget}   (one list: watches, sensors, schedules)
//   sensor.end {id}                         -> {ended}                          (any watch on this host)
//   sensor.pause {paused}                   -> {paused}                         (every wake held, or sent again)
//   sensor.budget {daily?: n|null, paidDaily?: n, raise?}  -> {budget}          (the person's number, or +1,000 today)
//   sensor.pending {}                       -> {proposals}   (each with its whole spec and sha: what the person approves;
//                                                             invisible characters in it counted and marked)
//   sensor.approve {id, sha, fresh?}        -> {approved}    (only the proposal with that sha: the one they saw; fresh:
//                                                             true, its instructions for new sessions were shown too:
//                                                             one that has them is refused without)
//   sensor.reject {id}, sensor.resume {id}, sensor.run {id}
//   sensor.suspend {id}                     -> {suspended}   (one sensor's or schedule's own pause; sensor.resume ends it)
//   sensor.runs {id}                        -> {runs}        (its runs kept, the last first)
//   sensor.approved {id}                    -> {sha, at, spec, invisible}   (what the person approved, whole, from the
//                                                             copy that runs, checked as before a run)
import { ERR } from "../protocol.ts";
import { obj, VerbError, type VerbTable } from "../verbs.ts";
import type { WakeBudget } from "../watches/budget.ts";
import type { Watches } from "../watches/watches.ts";
import { invisibleIn, type Sensors } from "../sensors/sensors.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
type HeldWakes = ReturnType<Watches["held"]>[number];
const only = (o: Record<string, unknown>, keys: string[]) => { for (const k of Object.keys(o)) if (!keys.includes(k)) refused(`there's no field ${k.slice(0, 40)}`); };

export function registerSensorVerbs(t: VerbTable, ws: Watches, budget: WakeBudget, ends: ((id: string) => boolean)[] = [], changed = () => {}, /** what waits outside of `ws`, by agent (messages/program-queue.ts) */ more: () => { conversation: string; n: number; oldest: number }[] = () => []) {
  /** What's held, with what waits before it can be: one entry for an agent. */
  function held(): HeldWakes[] {
    const l = ws.held(), also = more();
    return [...l.map((h) => { const x = also.find((x) => x.conversation === h.conversation); return x ? { ...h, n: h.n + x.n, oldest: Math.min(h.oldest, x.oldest) } : h; }),
      ...also.filter((x) => !l.some((h) => h.conversation === x.conversation)).map((x): HeldWakes => (ws.isPaused() ? { ...x, why: "wake-ups are paused", reason: "paused" } : { ...x, why: "waiting to be sent", reason: "soon" }))];
  }
  t.register({
    name: "sensor.list",
    params: (raw) => { only(obj(raw), []); return {}; },
    handler: () => ({ items: ws.overview(), paused: ws.isPaused(), held: held(), budget: budget.view(), wakes: budget.times() }),
  });
  t.register({
    name: "sensor.end",
    params: (raw) => {
      const o = obj(raw); only(o, ["id"]);
      if (typeof o.id !== "string" || !/^[ws][0-9a-f]{8}$/.test(o.id)) refused("id is a watch's or a sensor's id");
      return { id: o.id as string };
    },
    handler: (p) => {
      // (a watch, or a sensor's or a schedule's: the source that has it ends it)
      if (ws.cancel(null, p.id)) return { ended: true };
      for (const end of ends) if (end(p.id)) return { ended: true };
      return { ended: false };
    },
  });
  t.register({
    name: "sensor.pause",
    params: (raw) => { const o = obj(raw); only(o, ["paused"]); if (typeof o.paused !== "boolean") refused("paused is true or false"); return { paused: o.paused as boolean }; },
    handler: (p) => { ws.setPaused(p.paused); return { paused: ws.isPaused() }; },
  });
  t.register({
    name: "sensor.budget",
    params: (raw) => {
      const o = obj(raw); only(o, ["daily", "paidDaily", "raise"]);
      if (o.paidDaily !== undefined && !Number.isSafeInteger(o.paidDaily)) refused("paidDaily is a whole number");
      if (o.daily !== undefined && o.daily !== null && !Number.isSafeInteger(o.daily)) refused("daily is a whole number, or null for the formula");
      if (o.raise !== undefined && typeof o.raise !== "boolean") refused("raise is true or false");
      if (o.daily === undefined && o.paidDaily === undefined && !o.raise) refused("give daily, paidDaily or raise: true");
      return { paidDaily: o.paidDaily as number | undefined, daily: o.daily as number | null | undefined, raise: o.raise === true };
    },
    handler: (p) => { try { budget.set(p); } catch (e) { refused((e as Error).message); } changed(); return { budget: budget.view() }; },
  });
}

const idParam = (raw: unknown) => {
  const o = obj(raw); only(o, ["id"]);
  if (typeof o.id !== "string" || !/^s[0-9a-f]{8}$/.test(o.id)) refused("id is a sensor's id");
  return { id: o.id as string };
};
/** The person's side of sensors: what waits for approval, approving the exact proposal they saw, and the rest. */
export function registerSensorApprovalVerbs(t: VerbTable, ss: Sensors) {
  t.register({ name: "sensor.pending", params: (raw) => { only(obj(raw), []); return {}; }, handler: () => ({ proposals: ss.pending() }) });
  t.register({
    name: "sensor.approve",
    params: (raw) => {
      const o = obj(raw); only(o, ["id", "sha", "fresh"]);
      if (typeof o.id !== "string" || !/^s[0-9a-f]{8}$/.test(o.id)) refused("id is a sensor's id");
      if (typeof o.sha !== "string" || !/^[0-9a-f]{64}$/.test(o.sha)) refused("sha is the proposal's sha256, as sensor.pending gave it");
      if (o.fresh !== undefined && o.fresh !== true) refused("fresh is true, or left out");
      return { id: o.id as string, sha: o.sha as string, fresh: o.fresh === true };
    },
    handler: (p) => {
      if (!p.fresh && ss.pending().some((x) => x.id === p.id && x.sha === p.sha && x.spec.fresh)) refused("reload the page to read all of it, then approve it");
      const r = ss.approve(p.id, p.sha);
      return r.ok ? { approved: true } : refused(r.why);
    },
  });
  t.register({ name: "sensor.reject", params: idParam, handler: (p) => ({ rejected: ss.reject(p.id) }) });
  t.register({ name: "sensor.resume", params: idParam, handler: (p) => { const r = ss.resume(p.id); return r.ok ? { resumed: true } : refused(r.why); } });
  t.register({ name: "sensor.suspend", params: idParam, handler: (p) => ({ suspended: ss.suspend(p.id) }) });
  t.register({ name: "sensor.runs", params: idParam, handler: (p) => ({ runs: ss.runs(p.id) ?? refused("no sensor with that id") }) });
  t.register({ name: "sensor.approved", params: idParam, handler: (p) => { const r = ss.approved(p.id); return r.ok ? { sha: r.sha, at: r.at, spec: r.spec, invisible: invisibleIn(r.spec.kind === "script" ? r.spec.script : r.spec.prompt) } : refused(r.why); } });
  t.register({ name: "sensor.run", params: idParam, handler: (p) => { const r = ss.runNow(p.id); return { started: r === "started", ...(r === "queued" ? { queued: true } : {}) }; } });
}
