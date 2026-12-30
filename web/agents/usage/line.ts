// How much is left of the sign-in a chat uses, as one line (the menu under the message box, page/usage.ts): "Claude: 24% of
// this week left, resets Fri 9 PM"; an open model's: what was paid for it in the last 7 days. From what the chat's own
// computer says (usage.weeks, usage.get). null: not known, and never a guess; an older number says how old it is.
import { latest } from "../../workspace/agent-chat/week-rate";
import { modelWords, usdWords } from "../../workspace/agent-chat/use-box";
import { ago, percent, soon } from "./times";

/** A number, by this browser's clock: when it was heard, how much was used (0 to 1), and when that week ends. */
export type Heard = { t: number; used: number; resets: number };
const OLD = 10 * 60_000;
const time = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 8.64e15;

/** The latest number of a sign-in in a computer's usage.weeks. */
export function heardOf(a: any, agent: string, id: string, now = Date.now()): Heard | null {
  if (!a || !time(a.now) || !Array.isArray(a.subs)) return null;
  const l = a.subs.find((s: any) => s && s.agent === agent && s.id === id && s.gone !== true)?.samples, by = now - a.now;
  // (the one the window goes by: not one heard late)
  return latest((Array.isArray(l) ? l : []).filter((x: any) => Array.isArray(x) && time(x[0]) && typeof x[1] === "number" && x[1] >= 0 && x[1] <= 1 && time(x[2])).map(([t, used, resets]: number[]) => ({ t: Math.min(now, t + by), used, resets: resets + by }))) ?? null;
}
export function leftLine(program: string, h: Heard | null, now = Date.now()): string | null {
  // (its week is over: how much of the new one is used isn't known)
  if (!h || h.resets <= now) return null;
  // (the time stays on one line)
  const old = now - h.t < OLD ? "" : ` (${ago(now - h.t)} ago)`;
  return `${program}: ${h.used >= 1 ? "this week is used up" : `${percent(1 - h.used)}% of this week left`}${old}, resets ${soon(h.resets, now).replaceAll(" ", "\u00a0")}`;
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
