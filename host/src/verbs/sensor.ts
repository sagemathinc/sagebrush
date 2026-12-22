// The verbs of what can wake the person's agents (P7; watches/watches.ts, and sensors and schedules as they register),
// for the person's clients.
//   sensor.list {}                          -> {items, paused, held, budget}   (one list: watches, sensors, schedules)
//   sensor.end {id}                         -> {ended}                          (any watch on this host)
//   sensor.pause {paused}                   -> {paused}                         (every wake held, or sent again)
//   sensor.budget {daily?: n|null, raise?}  -> {budget}                         (the person's number, or +50 today)
import { ERR } from "../protocol.ts";
import { obj, VerbError, type VerbTable } from "../verbs.ts";
import type { WakeBudget } from "../watches/budget.ts";
import type { Watches } from "../watches/watches.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
const only = (o: Record<string, unknown>, keys: string[]) => { for (const k of Object.keys(o)) if (!keys.includes(k)) refused(`there's no field ${k.slice(0, 40)}`); };

export function registerSensorVerbs(t: VerbTable, ws: Watches, budget: WakeBudget, ends: ((id: string) => boolean)[] = []) {
  t.register({
    name: "sensor.list",
    params: (raw) => { only(obj(raw), []); return {}; },
    handler: () => ({ items: ws.overview(), paused: ws.isPaused(), held: ws.held(), budget: budget.view() }),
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
      const o = obj(raw); only(o, ["daily", "raise"]);
      if (o.daily !== undefined && o.daily !== null && !Number.isSafeInteger(o.daily)) refused("daily is a whole number, or null for the formula");
      if (o.raise !== undefined && typeof o.raise !== "boolean") refused("raise is true or false");
      if (o.daily === undefined && !o.raise) refused("give daily, or raise: true");
      return { daily: o.daily as number | null | undefined, raise: o.raise === true };
    },
    handler: (p) => { try { budget.set(p); } catch (e) { refused((e as Error).message); } return { budget: budget.view() }; },
  });
}
