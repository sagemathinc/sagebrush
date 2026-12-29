// What a turn used, as its record says (meters.mjs writes it: the words for each count are there), read back: from an
// agent, a host's log, or a chat kept in this browser, so every field is checked, and one that isn't what it should be is
// left out. No DOM: the host reads it too.
import { PROMPT_TIERS } from "./meters.mjs";

/** The counts of one model, or of the part of them that went with long prompts. */
export type Counts = { input_tokens?: number; output_tokens?: number; cache_read_tokens?: number; cache_write_tokens?: number; cache_write_1h_tokens?: number };
export type ModelUse = Counts & { model?: string; effort?: string; by?: "subagent"; from?: UseFrom; thinking_tokens?: number; searches?: number; pictures?: number; missingSearchPrice?: true; cost_usd?: number; /** what it came to by the prices of the day, and which those were (prices.ts) */ est_usd?: number; prices?: string; big?: Record<string, Counts> };
/** Where an open model ran: OpenRouter, an endpoint of the person's own, or this browser. None: the agent's own service. */
export type UseFrom = "openrouter" | "own" | "browser";
/** How a turn was paid for, where its program says: "plan", the person's subscription; "extra", its paid extra usage; "key",
 *  a key of theirs, by the token. */
export type Paid = "plan" | "extra" | "key";

export const MODEL_RE = /^[A-Za-z0-9._:\/@[\]-]{1,128}$/, EFFORT_RE = /^[a-z0-9]{1,16}$/;
/** more models than any one turn runs: the rest of a record that names more isn't read */
const MOST = 32;
const FROM: readonly unknown[] = ["openrouter", "own", "browser"], PAID: readonly unknown[] = ["plan", "extra", "key"];
const COUNTS = ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "cache_write_1h_tokens"] as const;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e13;
const counts = (v: Record<string, unknown>): Counts => Object.fromEntries(COUNTS.filter((k) => count(v[k])).map((k) => [k, v[k]]));

/** A record's models, each field checked; [] for a record from before there were any. */
export function modelsOf(v: unknown): ModelUse[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, MOST).filter(isObj).map((x) => {
    const big = isObj(x.big) ? Object.fromEntries(PROMPT_TIERS.map(String).filter((t) => isObj((x.big as any)[t])).map((t) => [t, counts((x.big as any)[t])])) : {};
    return {
      ...(typeof x.model === "string" && MODEL_RE.test(x.model) ? { model: x.model } : {}), ...(typeof x.effort === "string" && EFFORT_RE.test(x.effort) ? { effort: x.effort } : {}),
      ...(x.by === "subagent" ? { by: x.by } : {}), ...(FROM.includes(x.from) ? { from: x.from as UseFrom } : {}), ...counts(x),
      ...(count(x.thinking_tokens) ? { thinking_tokens: x.thinking_tokens } : {}), ...(count(x.pictures) ? { pictures: x.pictures } : {}), ...(count(x.searches) ? { searches: x.searches } : {}), ...(x.missingSearchPrice === true ? { missingSearchPrice: true as const } : {}), ...(count(x.cost_usd) && x.cost_usd < 1e6 ? { cost_usd: x.cost_usd } : {}),
      ...(count(x.est_usd) && x.est_usd < 1e6 && typeof x.prices === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.prices) ? { est_usd: x.est_usd, prices: x.prices } : {}),
      ...(Object.keys(big).length ? { big } : {}),
    };
  });
}
export const paidOf = (v: unknown): Paid | undefined => (PAID.includes(v) ? (v as Paid) : undefined);
/** What the turn's program or provider says it cost, when it says so of every model it used. */
export const reportedCost = (all: readonly ModelUse[]): number | undefined => (all.length && all.every((m) => m.cost_usd !== undefined) ? all.reduce((s, m) => s + m.cost_usd!, 0) : undefined);
/** Every token of it, once. */
export const tokensOf = (u: Counts): number => (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_read_tokens ?? 0) + (u.cache_write_tokens ?? 0);
