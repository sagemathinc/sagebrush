// ci: web-runner order=373 runner=bun
// What a turn costs through the API (prices.ts): turns worked out by hand from the providers' price pages, and what
// Claude Code itself said the same tokens cost; long prompts, unknown models, and what is kept with a turn's record.
//   bun web/workspace/agent-chat/test-prices.mjs
import { atOpenPrice, chargedOf, costOf, estimate, isCharged, keepOpenPrices, OPEN_PRICES_KEY, openPriceOf, priced, priceOf, PRICE_PAGES, PRICES, PRICES_VERSION, turnCost, missingSearchPrice, openPriceIn } from "./prices.ts";
import { newThread } from "./events.ts";
import { modelsOf } from "./usage.ts";
import { PROMPT_TIERS } from "./meters.mjs";
import { CLAUDE_MODELS } from "../../../host/src/agents/claude-models.ts";

let fails = 0, n = 0;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const is = (got, want, what) => { n++; if (!same(got, want)) { fails++; console.log("FAIL", what, JSON.stringify(got), "not", JSON.stringify(want)); } };

// ---- against Claude Code's own total_cost_usd for these counts (2.1.354)
const T = { input_tokens: 1000, output_tokens: 500, cache_read_tokens: 2000, cache_write_tokens: 300, cache_write_1h_tokens: 200 };
is(estimate({ model: "claude-opus-5-6", ...T }), 0.0165, "Opus 5.6: 1000 at $4, 2000 at $0.20, 100 at $5, 200 at $8, 500 at $20 a million");
is(estimate({ model: "claude-sonnet-5-6", ...T }), 0.00825, "Sonnet 5.6");
is(estimate({ model: "claude-haiku-5-5", ...T }), 0.0004225, "Haiku 5.5");
is(estimate({ model: "claude-opus-5-6", ...T, searches: 3 }), 0.0465, "…and three web searches, a cent each");

// ---- by hand, from OpenAI's page
const G = { input_tokens: 10_000, cache_read_tokens: 50_000, cache_write_tokens: 2_000, output_tokens: 3_000 };
is(estimate({ model: "gpt-6.3-astra", ...G }), 0.24, "GPT-6.3-Astra: 10,000 at $8, 50,000 at $0.40, 2,000 at $10, 3,000 at $40 a million");
is(estimate({ model: "gpt-5.3-codex", input_tokens: 1e6, cache_read_tokens: 1e6, output_tokens: 1e5 }), 3.325, "GPT-5.3-Codex: $1.75, $0.175 and a tenth of $14");
// (a request with a long prompt: 20,000 + 280,000 of input, 1,000 out, at $16, $0.80 and $60; the turn's rest as before)
const long = { input_tokens: 20_000, cache_read_tokens: 280_000, output_tokens: 1_000 };
is(estimate({ model: "gpt-6.3-astra", input_tokens: 30_000, cache_read_tokens: 330_000, cache_write_tokens: 2_000, output_tokens: 4_000, big: { 100000: long, 200000: long, 272000: long } }), 0.844, "a request over 272,000 tokens costs the long rates, the turn's others don't");
is(estimate({ model: "claude-haiku-5-5", input_tokens: 150_000, output_tokens: 1_000, big: { 100000: { input_tokens: 150_000, output_tokens: 1_000 } } }), 0.0775, "Haiku 5.5 over 100,000 tokens: $0.50 and $2.50");
is(estimate({ model: "claude-opus-5-6", input_tokens: 150_000, output_tokens: 1_000, big: { 100000: { input_tokens: 150_000, output_tokens: 1_000 } } }), 0.62, "…a model with one rate for any length: that");

// ---- no price known: said, never guessed
is([undefined, "", "gpt-stub", "claude-opus-9", "constructor", "z-ai/glm"].map((m) => estimate({ model: m, ...T })), Array(6).fill(undefined), "a model that isn't in the table has no cost");
is(estimate({ model: "gpt-5.5-pro", input_tokens: 10, cache_read_tokens: 10, output_tokens: 1 }), undefined, "…nor has a kind of token its page has no price for");
is(estimate({ model: "claude-opus-5-6", from: "openrouter", ...T }), undefined, "…nor an open model's, whatever it's called, with no list of its provider's kept");
is([priceOf("claude-haiku-4-5-20251001"), priceOf("claude-opus-5-6[1m]"), priceOf("gpt-5.4-2026-03-05")], [PRICES["claude-haiku-4-5"], PRICES["claude-opus-5-6"], PRICES["gpt-5.4"]], "a dated id, or one with its context size, is its model");
is(turnCost([{ model: "claude-opus-5-6", ...T }, { model: "a", input_tokens: 1 }, { model: "a", input_tokens: 2 }, { input_tokens: 1 }]), { usd: 0.0165, unknown: ["a", ""] }, "a turn's cost: what's known, and which models it isn't of");
is(turnCost([]), { unknown: [] }, "…of nothing: none");

// ---- open models: OpenRouter's own word for what it charged, else an estimate by its list
is([{ cost: 0.0012 }, { cost: 0 }, { cost: 0.0012, is_byok: false, cost_details: { upstream_inference_cost: 0.0011 } }, { cost: 0.0012, cost_details: { upstream_inference_cost: 0.0011 } }, { cost: 0.0012, cost_details: { upstream_inference_cost: null } }].map(chargedOf), [0.0012, 0, 0.0012, 0.0012, 0.0012], "what OpenRouter charged: its cost, whether it says whose key it was or not");
is([{ cost: 0.05, is_byok: true, cost_details: { upstream_inference_cost: 1 } }, { cost: 0, cost_details: { upstream_inference_cost: 1 } }].map(chargedOf), [1.05, 1], "…on a provider's key of the person's own: that provider's part too");
is([undefined, {}, { cost: null }, { cost: "0.1" }, { cost: -1 }, { cost: NaN }].map(chargedOf), Array(6).fill(undefined), "…nothing said: nothing, never 0");
{
  const store = new Map(), was = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k), key: () => null, length: 0 };
  const GLM = { model: "z-ai/glm", from: "openrouter", input_tokens: 1e6, cache_read_tokens: 1e6, output_tokens: 1e5 };
  keepOpenPrices([["z-ai/glm", { in: 0.1, out: 0.4, read: 0.01, at: "2026-12-26" }], ["a/gone", { in: 1, out: 2, at: "2026-12-26" }]], "2026-12-26");
  is(estimate(GLM), 0.15, "with OpenRouter's list kept: a turn of before is estimated by it, the cache at its own price");
  is(atOpenPrice({ ...GLM, searches: 2 }, { in: 0.1, out: 0.4, at: "2026-12-26" }), 0.254, "…at the input's where it has none, a web search what Exa's costs");
  is(openPriceIn({ pricing: { prompt: "0.000004", completion: "0.00002", input_cache_read: "", web_search: "0.01", image: "0.002" } }, "2026-12-29"), { in: 4, out: 20, perPicture: 0.002, at: "2026-12-29" }, "a row of the list: the model's own search rate isn't taken, as it's never used");
  is([{ prompt: "-1", completion: "-1" }, { prompt: "0.1" }, undefined].map((pricing) => openPriceIn({ pricing }, "2026-12-29")), [undefined, undefined, undefined], "…none where the list has no fixed price");
  is([estimate({ ...GLM, from: "own" }), estimate({ ...GLM, from: "browser" })], [undefined, undefined], "…only what ran there");
  is(priced({ models: [GLM] }).models[0], { ...GLM, est_usd: 0.15, prices: "2026-12-26" }, "…kept with the turn, with the list's day");
  is(priced({ models: [{ ...GLM, est_usd: 9, prices: "2026-01-01" }] }).models[0].est_usd, 9, "…an estimate that came with the turn stays as it was made");
  is(priced({ models: [{ ...GLM, cost_usd: 0.2, est_usd: 9, prices: "2026-01-01" }] }).models[0], { ...GLM, cost_usd: 0.2 }, "…and none beside what was really charged");
  keepOpenPrices([["z-ai/glm", { in: 0.2, out: 0.8, at: "2027-01-01" }]], "2027-01-01");
  is([openPriceOf("z-ai/glm").in, openPriceOf("a/gone").in, openPriceOf("constructor")], [0.2, 1, undefined], "a newer list: its prices, and those of a model that's gone from it");
  is(openPriceOf("a/gone").at, "2026-12-26", "a model absent from the new list keeps its price date");
  { const m = priced({ models: [{ ...GLM, searches: 2 }] }).models[0]; is([m.est_usd, missingSearchPrice(m)], [0.494, false], "searches of a model whose row has no search rate: Exa's all the same, no lower bound"); }
  is(missingSearchPrice({ model: "a/new", from: "openrouter", searches: 2 }), true, "…of a model with no price at all: not in the cost, and said");
  store.set(OPEN_PRICES_KEY, "{bad"); is(openPriceOf("z-ai/glm"), undefined, "a list that can't be read: none");
  if (was) globalThis.localStorage = was; else delete globalThis.localStorage;
}
is([["openrouter", ""], ["own", ""], ["", "key"], ["", "extra"], ["", "plan"], ["", ""], ["browser", ""]].map(([s, p]) => isCharged(s, p)), [true, true, true, true, false, false, false], "what's charged by the token: open models, a key, extra usage; not a subscription's, nor what's not known");

// ---- which one counts, and what's kept
is(costOf({ model: "claude-opus-5-6", ...T, cost_usd: 1, est_usd: 2 }), 1, "what the program said goes first");
is(costOf({ model: "claude-opus-5-6", ...T, est_usd: 2 }), 2, "…then what it came to by the prices of its day");
is(costOf({ model: "claude-opus-5-6", ...T }), 0.0165, "…then the table now");
const e = priced({ type: "turn_usage", models: [{ model: "claude-opus-5-6", ...T }, { model: "claude-opus-5-6", ...T, cost_usd: 1 }, { model: "gpt-stub", ...T, est_usd: 5, prices: "2020-01-01" }] });
is(e.models.map((m) => [m.est_usd, m.prices]), [[0.0165, PRICES_VERSION], [undefined, undefined], [undefined, undefined]], "a record is kept with its cost and the table's version, but where the program said it or no price is known");
is(modelsOf(e.models), e.models, "…and read back the same");
is(modelsOf([{ model: "m", est_usd: 1 }, { model: "m", est_usd: -1, prices: "2026-12-24" }, { model: "m", est_usd: 1, prices: "<b>" }]), [{ model: "m" }, { model: "m" }, { model: "m" }], "…a cost without its table, or that is none, isn't read");
is(priced({ type: "turn_usage", usage: {} }), { type: "turn_usage", usage: {} }, "a record from before models were kept stays as it is");
{
  // (a chat in the browser keeps it as a host does)
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };
  const { ChatSession } = await import("./session.ts");
  const th = newThread("t", "T"), page = { local: new Map(), steeredEarly: new Map(), host: { emitted() {} }, save() {} };
  for (const d of [{ type: "turn_started" }, { type: "turn_usage", usage: { input_tokens: 1000, output_tokens: 500 }, models: [{ model: "claude-opus-5-6", ...T }] }]) ChatSession.prototype.emit.call(page, th, "u", d);
  is([th.entries.at(-1).models[0].est_usd, th.entries.at(-1).models[0].prices], [0.0165, PRICES_VERSION], "a chat in the browser keeps the cost with the turn");
}

// ---- the table itself
for (const m of CLAUDE_MODELS) is(!!priceOf(m.id), true, `a model the menu offers has its price: ${m.id}`);
is(Object.values(PRICE_PAGES).every((p) => /^https:\/\/(platform\.claude\.com|developers\.openai\.com)\//.test(p.url) && /^\d{4}-\d\d-\d\d$/.test(p.read) && p.read <= PRICES_VERSION), true, "each page has its address and when it was read");
for (const [id, p] of Object.entries(PRICES)) {
  const [i, r, w, h, o] = p.rates;
  // (what both pages say of every model: writing is 1.25 times the input, for an hour twice; reading is cheaper, output dearer)
  is([w === null || Math.abs(w - i * 1.25) < 1e-9, h === null || Math.abs(h - i * 2) < 1e-9, r === null || r <= i / 10 + 1e-9, o > i], [true, true, true, true], `${id}: its rates are of a kind`);
  if (p.long) is([PROMPT_TIERS.includes(p.long.over), p.long.rates.every((x, k) => (x === null) === (p.rates[k] === null) && (x === null || x > p.rates[k]))], [true, true], `${id}: its long rates are counted (meters.mjs), and dearer`);
}
console.log(fails ? `${fails} of ${n} failed` : `ok: what a turn costs, ${n} checks`);
process.exit(fails ? 1 : 0);
