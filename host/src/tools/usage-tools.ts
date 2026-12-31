// The tool by which an agent that plans work for others sees how fast the person's subscriptions are used, and whether they
// last (web/workspace/agent-chat/week-rate.ts; the page has the same). Names and numbers only, and nothing to choose with it.
//   usage_rate {}   the Claude and Codex subscriptions signed in to on this computer, a few sentences for each
import { rateLines, weekRate } from "../../../web/workspace/agent-chat/week-rate.ts";
import type { WeekOf } from "../agents/accounts.ts";
import { sampleOf } from "../agents/week-book.ts";
import type { ToolTable } from "./table.ts";

const clock = (at: number) => `${new Date(at).toLocaleString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} UTC`;
export function usageText(w: { now: number; since: number; subs: WeekOf[] }): string {
  return (["claude", "codex"] as const).map((k) => {
    const l = w.subs.filter((s) => s.agent === k).map((s) => ({ name: s.id === "default" ? "this computer's own sign-in" : s.id, ...(s.of ? { who: s.of } : {}), since: w.since, ...(s.limited ? { limited: s.limited } : {}), ...(s.gone ? { gone: true as const } : {}), ...(s.failing ? { failing: s.failing } : {}), ...(s.rose ? { rose: s.rose } : {}), samples: s.samples.map(sampleOf) }));
    return `${k === "claude" ? "Claude" : "Codex"}: ${rateLines(weekRate(l, w.now), w.now, clock).join(" ")}`;
  }).join("\n");
}
export function registerUsageTools(t: Pick<ToolTable, "register">, weeks: () => { now: number; since: number; subs: WeekOf[] }) {
  t.register({
    name: "usage_rate",
    description: "How much is left of the weekly limits of the person's Claude and Codex subscriptions signed in to on this computer, how fast they're used, whether they last the coming week at that rate, and the most that would. For planning how much work to start. It counts all use of these subscriptions, wherever it was; one signed in to only on another computer isn't in it.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => usageText(weeks()),
  });
}
