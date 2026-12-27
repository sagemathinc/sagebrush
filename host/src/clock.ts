// One elapsed clock per host. Only civil schedules and the dates people see follow the wall.
// n orders writes in the same millisecond (including a clock correction); gap survives another
// crash before the queues have been reconciled. Never infer a time from a future deadline.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readState, type StateFormat, writeState } from "./state-file.ts";

export type Stamp = { h: number; w: number; n: number; gap?: number };
export type Clock = ReturnType<typeof openClock>;
const valid = (s: any): s is Stamp => !!s && [s.h, s.w, s.n].every(Number.isSafeInteger) && s.n > 0;
const format: StateFormat<{ clock?: Stamp }> = {
  name: "host clock", version: 1, initial: () => ({}),
  check(d: any) { if (!valid(d?.clock)) throw new Error("invalid host clock"); return d; },
};

export function openClock(dir: string, { wall = Date.now, steady = () => performance.now(), log = (_: string) => {} } = {}) {
  const start = steady(), initial = wall(), file = join(dir, "state/clock.json");
  let last = readState(file, format).clock;
  function restore(s?: Stamp) { if (valid(s) && (!last || s.h > last.h || s.h === last.h && s.n > last.n)) last = s; }
  // The owners read and validate their files as usual, including their own recovery on error.
  for (const name of ["messages/agents", "messages/rates", "jobs/jobs", "watches/watches", "watches/budget", "sensors/sensors"]) {
    try { restore(JSON.parse(readFileSync(join(dir, name + ".json"), "utf8")).data?.clock); } catch {}
  }
  // Each chat contributes its last complete event before the first read, ahead of any repairs.
  let base: number | undefined, offset = 0, change = { at: initial }, n = 0, gap = 0, fixed: { h: number; w: number } | undefined;
  function read() {
    if (fixed) return fixed;
    const w = wall(), t = steady();
    if (base === undefined) {
      base = last ? last.h + Math.max(0, initial - last.w) : initial;
      n = last?.n ?? 0;
      gap = last && initial < last.w ? n : last?.gap ?? 0;
      offset = initial - base;
      if (last && initial < last.w) log(`[clock] wall clock is ${last.w - initial} ms behind its last reading. Timers may be late. Messages of unknown age with deadlines won't be sent.`);
    }
    const h = base + Math.floor(t - start);
    if (Math.abs(w - h - offset) >= 1000) {
      log(`[clock] wall clock changed by ${w - h - offset} ms. Timers continue by elapsed time. Calendar schedules follow the wall and may be delayed.`);
      offset = w - h; change = { at: w };
    }
    return { h, w };
  }
  const sample = (): Stamp => ({ ...read(), n: ++n, ...(gap ? { gap } : {}) });
  return {
    restore, sample, steady, now: () => read().h, wall: () => read().w,
    checkpoint() {
      try { writeState(file, format, { clock: sample() }); }
      catch (e) { log(`[clock] couldn't save the time: ${(e as Error).message}`); }
    },
    // Identity distinguishes two corrections to the same wall time.
    wallChange() { read(); return change; },
    date(t: number) { const { h, w } = read(); return t + (w - h); },
    uncertain(state: object) { read(); return gap > 0 && ((state as { clock?: Stamp }).clock?.n ?? 0) <= gap; },
    // A durable edit is applied to a copy and then to objects held by live polls.
    once(edit: () => void) { const old = fixed; fixed = read(); try { edit(); } finally { fixed = old; } },
  };
}
