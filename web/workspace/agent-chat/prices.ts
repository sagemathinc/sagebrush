// What a model's tokens cost through its provider's API: the one table of prices, each copied from the provider's own
// public price page on the date beside it, never from anywhere else. A model that isn't here has no known price, and
// nothing is made up for it. To update: open the pages, change the numbers and their dates, and VERSION (kept with each
// cost worked out by it).
import type { Counts, ModelUse } from "./usage";

export const PRICES_VERSION = "2026-12-24";
/** The pages, and when they were read. */
export const PRICE_PAGES = {
  anthropic: { url: "https://platform.claude.com/docs/en/about-claude/pricing", read: "2026-12-24" },
  openai: { url: "https://developers.openai.com/api/docs/pricing", read: "2026-12-24" },
} as const;

/** US dollars per million tokens: new input, read from the cache, written to it (5 minutes at Anthropic, 30 at OpenAI,
 *  whose default that is), written for an hour, output. null: the page has none. */
type Rates = readonly [input: number, read: number | null, write: number | null, write1h: number | null, output: number];
export type Price = { page: keyof typeof PRICE_PAGES; rates: Rates; /** a request whose whole prompt is longer than `over` tokens costs these */ long?: { over: number; rates: Rates } };

const claude = (input: number, read: number, write: number, write1h: number, output: number, long?: Price["long"]): Price => ({ page: "anthropic", rates: [input, read, write, write1h, output], ...(long ? { long } : {}) });
/** (OpenAI: over 272,000 tokens of input, the page's Long rates for the whole request) */
const gpt = (input: number, read: number | null, write: number | null, output: number, long?: [number, number | null, number | null, number]): Price =>
  ({ page: "openai", rates: [input, read, write, null, output], ...(long ? { long: { over: 272_000, rates: [long[0], long[1], long[2], null, long[3]] } } : {}) });

export const PRICES: Readonly<Record<string, Price>> = {
  // ---- Anthropic: input, cache read, 5m write, 1h write, output
  "claude-fable-5-2": claude(8, 0.2, 10, 16, 40),
  "claude-mythos-5-2": claude(8, 0.2, 10, 16, 40),
  "claude-fable-5-1": claude(10, 0.25, 12.5, 20, 50),
  "claude-mythos-5-1": claude(10, 0.25, 12.5, 20, 50),
  "claude-fable-5": claude(10, 1, 12.5, 20, 50),
  "claude-mythos-5": claude(10, 1, 12.5, 20, 50),
  "claude-opus-5-6": claude(4, 0.2, 5, 8, 20),
  "claude-opus-5-5": claude(4, 0.2, 5, 8, 20),
  "claude-opus-5": claude(5, 0.5, 6.25, 10, 25),
  "claude-opus-4-8": claude(5, 0.5, 6.25, 10, 25),
  "claude-opus-4-7": claude(5, 0.5, 6.25, 10, 25),
  "claude-opus-4-6": claude(5, 0.5, 6.25, 10, 25),
  "claude-opus-4-5": claude(5, 0.5, 6.25, 10, 25),
  "claude-opus-4-1": claude(15, 1.5, 18.75, 30, 75),
  "claude-opus-4": claude(15, 1.5, 18.75, 30, 75),
  "claude-sonnet-5-6": claude(2, 0.1, 2.5, 4, 10),
  "claude-sonnet-5-5": claude(2, 0.1, 2.5, 4, 10),
  "claude-sonnet-5": claude(2, 0.2, 2.5, 4, 10),
  "claude-sonnet-4-6": claude(3, 0.3, 3.75, 6, 15),
  "claude-sonnet-4-5": claude(3, 0.3, 3.75, 6, 15),
  "claude-sonnet-4": claude(3, 0.3, 3.75, 6, 15),
  "claude-haiku-5-5": claude(0.1, 0.01, 0.125, 0.2, 0.5, { over: 100_000, rates: [0.5, 0.05, 0.625, 1, 2.5] }),
  "claude-haiku-4-5": claude(1, 0.1, 1.25, 2, 5),
  // ---- OpenAI, Standard: input, cached input, 30m write, output; then the same over 272,000 tokens
  "gpt-6.3-astra": gpt(8, 0.4, 10, 40, [16, 0.8, 20, 60]),
  "gpt-6.2-sol": gpt(2, 0.1, 2.5, 10, [4, 0.2, 5, 15]),
  "gpt-6.1-terra": gpt(1, 0.05, 1.25, 5, [2, 0.1, 2.5, 7.5]),
  "gpt-6-luna": gpt(0.1, 0.01, 0.125, 0.5, [0.2, 0.02, 0.25, 0.75]),
  "gpt-6.2-astra": gpt(8, 0.4, 10, 40, [16, 0.8, 20, 60]),
  "gpt-6-astra": gpt(10, 1, 12.5, 50, [20, 2, 25, 75]),
  "gpt-6.1-sol": gpt(2, 0.1, 2.5, 10, [4, 0.2, 5, 15]),
  "gpt-6-sol": gpt(2, 0.2, 2.5, 10, [4, 0.4, 5, 15]),
  "gpt-5.6-sol": gpt(5, 0.5, 6.25, 30, [10, 1, 12.5, 45]),
  "gpt-5.6-terra": gpt(2, 0.2, 2.5, 12, [4, 0.4, 5, 18]),
  "gpt-5.6-luna": gpt(0.2, 0.02, 0.25, 1.2, [0.4, 0.04, 0.5, 1.8]),
  "gpt-5.5": gpt(5, 0.5, null, 30, [10, 1, null, 45]),
  "gpt-5.5-pro": gpt(30, null, null, 180, [60, null, null, 270]),
  "gpt-5.4": gpt(2.5, 0.25, null, 15, [5, 0.5, null, 22.5]),
  "gpt-5.4-pro": gpt(30, null, null, 180, [60, null, null, 270]),
  "gpt-5.4-mini": gpt(0.75, 0.075, null, 4.5),
  "gpt-5.4-nano": gpt(0.2, 0.02, null, 1.25),
  "gpt-5.3-codex": gpt(1.75, 0.175, null, 14),
  "gpt-5.2": gpt(1.75, 0.175, null, 14),
  "gpt-5.2-pro": gpt(21, null, null, 168),
  "gpt-5.1": gpt(1.25, 0.125, null, 10),
};

/** A web search, at either provider ("$10 per 1,000"), beside the tokens of what it found. */
const SEARCH = 10 / 1000;

/** The price of a model by its id, dated or not, or with its context size beside it; undefined: none known. */
export function priceOf(model: string | undefined): Price | undefined {
  const id = (model ?? "").replace(/\[[^\]]*\]$/, "").replace(/-\d{8}$/, "").replace(/-\d{4}-\d{2}-\d{2}$/, "");
  return Object.hasOwn(PRICES, id) ? PRICES[id] : undefined;
}

const KINDS = ["input_tokens", "cache_read_tokens", "cache_write_tokens", "cache_write_1h_tokens", "output_tokens"] as const;
/** Counts at `rates`; undefined when some of them have no price. */
function at(c: Counts, rates: Rates): number | undefined {
  let sum = 0;
  for (const [i, k] of KINDS.entries()) {
    // (those written for an hour are among those written: counted at their own rate where there is one)
    const n = k === "cache_write_tokens" ? Math.max(0, (c[k] ?? 0) - (rates[3] === null ? 0 : c.cache_write_1h_tokens ?? 0)) : k === "cache_write_1h_tokens" && rates[3] === null ? 0 : c[k] ?? 0;
    if (!n) continue;
    if (rates[i] === null) return undefined;
    sum += n * rates[i]! / 1e6;
  }
  return sum;
}
/** What one model's part of a turn comes to by the table. An open model's cost is only ever its provider's own word. */
export function estimate(m: ModelUse): number | undefined {
  const p = m.from ? undefined : priceOf(m.model);
  if (!p) return undefined;
  const big = p.long ? m.big?.[String(p.long.over)] : undefined, rest: Counts = {};
  for (const k of KINDS) rest[k] = Math.max(0, (m[k] ?? 0) - (big?.[k] ?? 0));
  const a = at(rest, p.rates), b = big ? at(big, p.long!.rates) : 0;
  return a === undefined || b === undefined ? undefined : Math.round((a + b + (m.searches ?? 0) * SEARCH) * 1e9) / 1e9;
}
/** What it costs through the API: what its program or provider said, else what it came to by the prices of its day, as
 *  the record has it (a turn doesn't get dearer with a new price), else by the table now. */
export const costOf = (m: ModelUse): number | undefined => m.cost_usd ?? m.est_usd ?? estimate(m);
/** What a turn costs: the sum of what's known, and the models no price is known of. `usd` undefined: none is. */
export function turnCost(all: readonly ModelUse[]): { usd?: number; unknown: string[] } {
  let usd: number | undefined;
  const unknown = new Set<string>();
  for (const m of all) {
    const c = costOf(m);
    if (c === undefined) unknown.add(m.model ?? ""); else usd = (usd ?? 0) + c;
  }
  return { ...(usd !== undefined ? { usd: Math.round(usd * 1e9) / 1e9 } : {}), unknown: [...unknown] };
}
/** A record as it's kept: beside each model whose cost its program didn't say, what it came to by the table of the day,
 *  and which table that was. */
export function priced<T extends { models?: ModelUse[] }>(e: T): T {
  if (!Array.isArray(e.models) || !e.models.length) return e;
  return { ...e, models: e.models.map(({ est_usd, prices, ...m }) => { const c = m.cost_usd === undefined ? estimate(m) : undefined; return c === undefined ? m : { ...m, est_usd: c, prices: PRICES_VERSION }; }) };
}
