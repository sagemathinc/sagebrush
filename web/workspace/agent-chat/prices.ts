// What a model's tokens cost through its provider's API: the one table of prices, each copied from the provider's own
// public price page on the date beside it, never from anywhere else. A model that isn't here has no known price, and
// nothing is made up for it (an open model's are OpenRouter's own list: below). To update: open the pages, change the numbers and their dates, and VERSION (kept with each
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

// ---- open models: what OpenRouter says it charged is the cost. Where it didn't say, an estimate, called one, by its own
//      public list, the prices the model's picker shows (om/open-model.ts reads it), of the day the turn was
/** OpenRouter's prices of a model, in dollars per million tokens (read, write: the cache's, where it has them), and the
 *  day they were read. */
export type OpenPrice = { in: number; out: number; read?: number; write?: number; perPicture?: number; at: string };
/** The list as last read, kept in this browser (nothing in it is the person's): {at, of: {id: [in, out, read, write, null, date, picture?]}}. */
export const OPEN_PRICES_KEY = "sb-open-model-prices-v1";
type Kept = { at: string; of: Record<string, (number | string | null)[]> };
let had: { raw: string; list: Kept } | null = null;
function kept(): Kept | null {
  let raw: string | null = null;
  try { raw = typeof localStorage === "undefined" ? null : localStorage.getItem(OPEN_PRICES_KEY); } catch {}
  if (!raw) return null;
  if (had?.raw !== raw) try { const j = JSON.parse(raw); had = j?.of && typeof j.of === "object" && /^\d{4}-\d{2}-\d{2}$/.test(j.at) ? { raw, list: j } : null; } catch { had = null; }
  return had?.list ?? null;
}
const okPrice = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
/** Keep the list just read. A model that's gone from it keeps the price it had: old turns ran on it. */
export function keepOpenPrices(all: Iterable<[id: string, p: OpenPrice]>, at: string) {
  const old = kept(), of: Kept["of"] = { ...(old?.of ?? {}) };
  // A rate absent from the new list must keep its original date, including on the first update of an older list.
  const previous = old?.at;
  if (previous) for (const [id, row] of Object.entries(of)) if (Array.isArray(row) && !row[5]) of[id] = [row[0], row[1], row[2] ?? null, row[3] ?? null, row[4] ?? null, previous];
  for (const [id, p] of all) of[id] = [p.in, p.out, p.read ?? null, p.write ?? null, null, p.at, ...(p.perPicture ? [p.perPicture] : [])];
  try { localStorage.setItem(OPEN_PRICES_KEY, JSON.stringify({ at, of })); } catch {}
}
export function openPriceOf(id: string | undefined): OpenPrice | undefined {
  const k = kept(), p = k && id && Object.hasOwn(k.of, id) ? k.of[id] : undefined;
  if (!Array.isArray(p) || !okPrice(p[0]) || !okPrice(p[1])) return undefined;
  return { in: p[0], out: p[1], ...(okPrice(p[2]) ? { read: p[2] } : {}), ...(okPrice(p[3]) ? { write: p[3] } : {}), ...(okPrice(p[6]) ? { perPicture: p[6] } : {}), at: typeof p[5] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p[5]) ? p[5] : k!.at };
}
/** A row of OpenRouter's catalogue as prices, read on the day `at`; undefined: the list has no fixed price of it (-1 there).
 *  Its `web_search` is what the model's own search costs, which we never ask for. */
export function openPriceIn(row: any, at: string): OpenPrice | undefined {
  const of = (x: unknown) => { const n = Number(x); return x === undefined || x === null || x === "" || !Number.isFinite(n) || n < 0 ? undefined : Math.round(n * 1e12) / 1e6; };
  const p = row?.pricing ?? {}, i = of(p.prompt), o = of(p.completion), read = of(p.input_cache_read), write = of(p.input_cache_write), image = Number(p.image);
  return i === undefined || o === undefined ? undefined : { in: i, out: o, ...(Number.isFinite(image) && image > 0 ? { perPicture: image } : {}), ...(read !== undefined ? { read } : {}), ...(write !== undefined ? { write } : {}), at };
}
/** A web search in an open model's turn, beside its tokens: every one is asked of Exa (WEB_TOOL, here and on a host, with 5
 *  results), whatever the model. OpenRouter's page on it, read 2026-12-29: $0.007 a request, up to 10 results. */
const EXA_SEARCH = 0.007;
/** An open model's part of a turn at `p` (a kind of token it has no price of its own for costs what new input does). */
export function atOpenPrice(m: ModelUse, p: OpenPrice): number {
  const sum = (m.input_tokens ?? 0) * p.in + (m.cache_read_tokens ?? 0) * (p.read ?? p.in) + (m.cache_write_tokens ?? 0) * (p.write ?? p.in) + (m.output_tokens ?? 0) * p.out;
  return Math.round((sum / 1e6 + (m.pictures ?? 0) * (p.perPicture ?? 0) + (m.searches ?? 0) * EXA_SEARCH) * 1e9) / 1e9;
}
export function estimatedOpen(m: ModelUse, p: OpenPrice): ModelUse {
  return { ...m, est_usd: atOpenPrice(m, p), prices: p.at };
}
export function missingSearchPrice(m: ModelUse): boolean {
  return m.from === "openrouter" && !!m.searches && m.cost_usd === undefined &&
    (m.est_usd !== undefined ? !!m.missingSearchPrice : !openPriceOf(m.model));
}
/** What a request cost the person, from OpenRouter's usage of it (its credits are dollars): what it took, and, on a
 *  provider's key of their own, what that provider took too. undefined: it didn't say. */
export function chargedOf(us: any): number | undefined {
  const c = us?.cost, up = us?.cost_details?.upstream_inference_cost;
  if (!okPrice(c)) return undefined;
  // (is_byok is often left out: then its own part is a small fee beside the provider's, or nothing)
  const own = okPrice(up) && (us.is_byok === true || (typeof us.is_byok !== "boolean" && c < up / 2));
  return own ? c + up : c;
}

/** What one model's part of a turn comes to by the table; an open model's, by OpenRouter's list. */
export function estimate(m: ModelUse): number | undefined {
  if (m.from) { const o = m.from === "openrouter" ? openPriceOf(m.model) : undefined; return o && atOpenPrice(m, o); }
  const p = priceOf(m.model);
  if (!p) return undefined;
  const big = p.long ? m.big?.[String(p.long.over)] : undefined, rest: Counts = {};
  for (const k of KINDS) rest[k] = Math.max(0, (m[k] ?? 0) - (big?.[k] ?? 0));
  const a = at(rest, p.rates), b = big ? at(big, p.long!.rates) : 0;
  return a === undefined || b === undefined ? undefined : Math.round((a + b + (m.searches ?? 0) * SEARCH) * 1e9) / 1e9;
}
/** Whether it was charged, by the token (else it's in a subscription, or how it was paid isn't known): an open model's, or
 *  a program's on a key of the person's or on their subscription's extra usage. The one thing that tells "Paid" from "API
 *  price": those two are never added. */
export const isCharged = (src: string | undefined, paid: string | undefined): boolean => src === "openrouter" || src === "own" || (!src && (paid === "key" || paid === "extra"));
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
 *  and which table that was (an open model's comes with its own: OpenRouter's list of the day). */
export function priced<T extends { models?: ModelUse[] }>(e: T): T {
  if (!Array.isArray(e.models) || !e.models.length) return e;
  return { ...e, models: e.models.map(({ est_usd, prices, ...m }) => {
    if (m.cost_usd !== undefined) return m;
    if (m.from && est_usd !== undefined && prices) return { ...m, est_usd, prices };
    if (m.from) {
      const p = m.from === "openrouter" && openPriceOf(m.model);
      return p && (!prices || prices === p.at) ? estimatedOpen(m, p) : m;
    }
    const c = estimate(m);
    return c === undefined ? m : { ...m, est_usd: c, prices: PRICES_VERSION };
  }) };
}
