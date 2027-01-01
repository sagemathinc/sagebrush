// How an agent that writes a great deal goes on: past so many in an hour, one every SLOW_MS. What comes too early is
// refused with the time the next one can go, so its agent does something else until then and never waits for the person.
export const SLOW_MS = 30_000;
const HOUR = 3_600_000;

/** What of `times` (oldest first) still counts at `at`. (One from a clock that was set back since counts as now.) */
export const lately = (times: readonly number[] | undefined, at: number): number[] => (times ?? []).map((t) => Math.min(t, at)).filter((t) => t > at - HOUR);
/** When the next one can go, past `most` in the hour; null: now. `times`: as `lately` gives them. */
export function nextAt(times: readonly number[], most: number, at: number): number | null {
  if (times.length < most) return null;
  const next = Math.min(times.at(-1)! + SLOW_MS, times[times.length - most] + HOUR);
  return next > at ? next : null;
}
/** That time, for the agent. */
export function when(next: number, at: number): string {
  const s = Math.ceil((next - at) / 1000), utc = new Date(Math.ceil(next / 1000) * 1000).toISOString();
  const [n, what] = s <= 120 ? [s, "second"] : s <= 7200 ? [Math.ceil(s / 60), "minute"] : s <= 172_800 ? [Math.ceil(s / 3600), "hour"] : [Math.ceil(s / 86_400), "day"];
  return `in ${n} ${what}${n === 1 ? "" : "s"}, at ${s <= 7200 ? utc.slice(11, 19) : utc.slice(0, 16).replace("T", " ")} UTC`;
}
export const MEANWHILE = "Go on with your other work until then";
