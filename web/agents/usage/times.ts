// Times and shares, as the Usage window and the line that opens it (line.ts) say them.
const DAY = 86_400_000;
export const clock = (at: number, day: boolean) => new Date(at).toLocaleString("en-US", { ...(day ? { weekday: "short" } : {}), hour: "numeric", ...(new Date(at).getMinutes() ? { minute: "2-digit" } : {}) });
/** A time within a week: "9 PM" today, "Thu 9 PM" after; with its date six days or more from
 *  now, before or after, where the weekday would say another week's. (A moment before the hour is that hour, and its day) */
export const soon = (t: number, now: number, at = Math.round(t / 60_000) * 60_000) => (Math.abs(at - now) >= 6 * DAY ? `${new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${clock(at, false)}` : clock(at, new Date(at).toDateString() !== new Date(now).toDateString()));
/** Never 0% while something is left, nor 100% once something is used. */
export const percent = (x: number) => (x <= 0 ? 0 : x >= 1 ? 100 : Math.min(99, Math.max(1, Math.round(x * 100))));
/** How long, short: "5 h". */
export const ago = (ms: number) => { const m = Math.max(1, Math.round(ms / 60_000)); return m < 60 ? `${m} min` : ms < 47.5 * 3_600_000 ? `${Math.round(ms / 3_600_000)} h` : `${Math.round(ms / 3_600_000 / 24)} days`; };
