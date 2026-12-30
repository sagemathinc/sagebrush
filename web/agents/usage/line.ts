// How much is left of the sign-in a chat uses, as one line (the menu under the message box, page/usage.ts): "Claude: 24% of
// this week left, resets Fri 9 PM"; an open model's: what was paid for it in the last 7 days. From what the chat's own
// computer says, and others that have the same sign-in (usage.weeks, usage.get). null: not known, and never a guess; an older number says how old it is.
import type { SubNow } from "../../workspace/agent-chat/week-rate";
import { modelWords, usdWords } from "../../workspace/agent-chat/use-box";
import { ago, percent, soon } from "./times";

const OLD = 10 * 60_000, WEEK = 7 * 86_400_000;
/** `s`: the sign-in as the window has it (numberOf, weeks.ts). */
export function leftLine(program: string, s: SubNow | undefined, now = Date.now()): string | null {
  // (its week is over: how much of the new one is used isn't known)
  if (s?.left === undefined || s.resets! - WEEK >= s.at!) return null;
  // (the time stays on one line)
  const old = now - s.at! < OLD ? "" : ` (${ago(now - s.at!)} ago)`;
  return `${program}: ${s.left <= 0 ? "this week is used up" : `${percent(s.left)}% of this week left`}${old}, resets ${soon(s.resets!, now).replaceAll(" ", "\u00a0")}`;
}
/** `a`: a computer's usage.get of 7 days; `model`: as OpenRouter has it. */
export function paidLine(name: string, a: any, model: string): string | null {
  // (its older chats aren't all added up yet, or couldn't be read)
  if (!a || !Array.isArray(a.days) || a.reading || a.unread?.length) return null;
  let usd = 0, guess = 0, none = 0;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
  for (const d of a.days) if (d && d.src === "openrouter" && d.model === model) { usd += n(d.usd); guess += n(d.guess); none += n(d.none) + n(d.missingSearches); }
  return usd ? `${modelWords(name)}: ${none ? "at least " : guess ? "about " : ""}${usdWords(usd)} paid in 7 days` : null;
}
