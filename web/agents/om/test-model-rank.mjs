// ci: web-runner order=608 runner=bun
// The open-model picker's order (model-rank.ts), over a catalogue made of OpenRouter's rows (Dec 2026, trimmed to what
// the order reads) and a small evidence table: what can't be a chat agent's model is dropped (":batch", retired, no
// tools); ":tee", ":free" and "~…-latest" fold into their model; each line's newest version heads it and the rest are
// its older versions; a family's query ("deepseek", "qwen", "llama", "gpt-oss", "mistral", "gemma", "kimi", "glm")
// puts its current flagships first; the default order is the best agent models for the price; every entry says why.
//   bun web/agents/om/test-model-rank.mjs
//   bun web/agents/om/test-model-rank.mjs --live models.json   (also OpenRouter's live catalogue, fetched to a file)
import { readFileSync } from "node:fs";
import { parseId, rankModels, signalSources, stepCostOf } from "./model-rank.ts";
import BAKED from "./model-signals.json";

let failures = 0;
const ok = (c, msg, extra) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && extra !== undefined ? " " + JSON.stringify(extra).slice(0, 600) : "")); if (!c) failures++; };

const NOW = Date.parse("2026-12-20T12:00:00Z");
const day = (s) => Date.parse(`${s}T12:00:00Z`) / 1000;
const CHAT = ["/api/v1/chat/completions", "/api/v1/completions", "/api/v1/messages", "/api/v1/responses"];
const TOOLS = ["tools", "tool_choice", "reasoning", "structured_outputs", "max_tokens"];
// (a row as OpenRouter gives it: prices per token, as strings)
const row = (id, name, created, inM, outM, o = {}) => {
  const base = id.replace(/:.*$/, "");
  const slug = o.slug ?? `${base.replace(/^~/, "~")}-${created.replace(/-/g, "")}`;
  return {
    id, name, canonical_slug: slug, created: day(created), expiration_date: o.exp ?? null, hugging_face_id: o.hf ?? null,
    is_open_weight: o.open ?? !id.startsWith("~"), supported_parameters: o.params ?? TOOLS, context_length: o.ctx ?? 1048576,
    pricing: { prompt: String(inM / 1e6), completion: String(outM / 1e6), ...(o.cache != null ? { input_cache_read: String(o.cache / 1e6) } : {}) },
    endpoints: /:batch$/.test(id) ? ["/api/v1/batches"] : CHAT, architecture: { output_modalities: ["text"] },
  };
};
const ds = (v, created, inM, outM, o) => row(`deepseek/deepseek-${v}`, `DeepSeek: DeepSeek ${v}`, created, inM, outM, o);
const CAT = [
  // DeepSeek: the V4.1 Flash snapshots, the V4 Flash ones (retired upstream), V4 Pro, V3, their :batch and :tee twins
  ds("v4.1-flash-1214", "2026-12-14", 0.034, 0.6, { cache: 0.0165, slug: "deepseek/deepseek-v4.1-flash-20261214" }),
  ds("v4.1-flash-1214:batch", "2026-12-14", 0.045, 0.1, { slug: "deepseek/deepseek-v4.1-flash-20261214" }),
  ds("v4.1-flash-1214:tee", "2026-12-14", 0.55, 1.4, { slug: "deepseek/deepseek-v4.1-flash-20261214" }),
  ds("v4.1-flash-1017", "2026-10-17", 0.098, 0.294, { slug: "deepseek/deepseek-v4.1-flash-20261017" }),
  ds("v4.1-flash-1017:batch", "2026-10-17", 0.035, 0.149, { slug: "deepseek/deepseek-v4.1-flash-20261017" }),
  ds("v4.1-flash", "2026-09-10", 0.05, 0.48),
  ds("v4-flash-0731", "2026-07-31", 0.06, 0.18),
  ds("v4-flash-0731:batch", "2026-07-31", 0.048, 0.144),
  ds("v4-flash", "2026-04-24", 0.09, 0.18),
  ds("v4-pro-0813", "2026-08-12", 0.66, 1.98),
  ds("v4-pro", "2026-04-24", 0.881, 1.508),
  ds("v3.2", "2025-12-01", 0.26, 0.38),
  ds("chat", "2024-12-26", 0.257, 1.029, { hf: "deepseek-ai/DeepSeek-V3" }),
  row("~deepseek/deepseek-flash-latest", "DeepSeek: DeepSeek Flash Latest", "2026-09-14", 0.034, 0.6, { open: false }),
  // Qwen
  row("qwen/qwen4-35b-a3b", "Qwen: Qwen4 35B A3B", "2026-12-04", 0.02, 0.15, { slug: "qwen/qwen4-35b-a3b-20261203" }),
  row("qwen/qwen3.6-35b-a3b", "Qwen: Qwen3.6 35B A3B", "2026-04-27", 0.12, 0.9),
  row("qwen/qwen3.5-35b-a3b", "Qwen: Qwen3.5 35B A3B", "2026-02-25", 0.065, 0.75),
  row("qwen/qwen3.8-27b", "Qwen: Qwen3.8 27B", "2026-08-14", 0.06, 1.96),
  row("qwen/qwen3-coder", "Qwen: Qwen3 Coder 480B A35B", "2025-07-23", 0.3, 1.0, { ctx: 262144 }),
  // Llama, and a fine-tune of it
  row("meta-llama/llama-4-maverick", "Meta: Llama 4 Maverick", "2025-04-05", 0.35, 1.0, { ctx: 524288 }),
  row("meta-llama/llama-3.3-70b-instruct", "Meta: Llama 3.3 70B Instruct", "2024-12-06", 0.59, 0.79, { ctx: 131072 }),
  row("meta-llama/llama-3.1-70b-instruct", "Meta: Llama 3.1 70B Instruct", "2024-07-23", 0.72, 0.72, { ctx: 131072 }),
  row("meta-llama/llama-3.2-3b-instruct", "Meta: Llama 3.2 3B Instruct", "2024-09-25", 0.05, 0.33, { params: ["max_tokens", "temperature"] }),
  row("meta-llama/llama-guard-4-12b", "Meta: Llama Guard 4 12B", "2025-04-30", 0.18, 0.18),
  row("aion-labs/aion-rp-llama-3.1-8b", "AionLabs: Aion-RP 1.0 (8B)", "2025-02-04", 0.8, 1.6, { ctx: 32768 }),
  // gpt-oss
  row("openai/gpt-oss-120b", "OpenAI: gpt-oss-120b", "2025-08-05", 0.037, 0.17, { ctx: 131072, cache: 0.0185, slug: "openai/gpt-oss-120b" }),
  row("openai/gpt-oss-20b", "OpenAI: gpt-oss-20b", "2025-08-05", 0.03, 0.13, { ctx: 131072, slug: "openai/gpt-oss-20b" }),
  row("openai/gpt-oss-20b:batch", "OpenAI: gpt-oss-20b", "2025-08-05", 0.02, 0.1, { ctx: 131072, slug: "openai/gpt-oss-20b" }),
  row("openai/gpt-oss-safeguard-20b", "OpenAI: gpt-oss-safeguard-20b", "2025-10-29", 0.17, 0.36, { ctx: 131072 }),
  // Mistral
  row("mistralai/mistral-5-flash", "Mistral: Mistral 5 Flash", "2026-12-17", 0.084, 0.24, { cache: 0.01, slug: "mistralai/mistral-5-flash-20261217" }),
  row("mistralai/mistral-large-4-0", "Mistral: Mistral Large 4", "2026-10-06", 0.7, 2.1),
  row("mistralai/mistral-large-2512", "Mistral: Mistral Large 3", "2025-12-01", 0.5, 1.5, { hf: "mistralai/Mistral-Large-3-675B-Instruct-2512", ctx: 262144 }),
  row("mistralai/mistral-nemo", "Mistral: Mistral Nemo", "2024-07-19", 0.029, 0.03, { ctx: 131072 }),
  // Gemma
  row("google/gemma-4-31b-it", "Google: Gemma 4 31B", "2026-04-02", 0.2, 0.4, { ctx: 262144 }),
  row("google/gemma-4-31b-it:free", "Google: Gemma 4 31B (free)", "2026-04-02", 0, 0, { ctx: 262144 }),
  row("google/gemma-3-27b-it", "Google: Gemma 3 27B", "2025-03-12", 0.08, 0.45, { ctx: 131072 }),
  // Kimi
  row("moonshotai/kimi-k3.1-pro", "MoonshotAI: Kimi K3.1 Pro", "2026-10-23", 0.207, 8.1, { cache: 0.155, slug: "moonshotai/kimi-k3.1-pro-20261023" }),
  row("moonshotai/kimi-k3", "MoonshotAI: Kimi K3", "2026-07-16", 0.192, 15.9, { slug: "moonshotai/kimi-k3-20260715" }),
  row("moonshotai/kimi-k2.6", "MoonshotAI: Kimi K2.6", "2026-04-20", 0.65, 3.41, { ctx: 262144 }),
  row("moonshotai/kimi-k2.5", "MoonshotAI: Kimi K2.5", "2026-01-27", 0.5, 2.5, { ctx: 262144 }),
  // GLM
  row("z-ai/glm-5.4", "Z.ai: GLM 5.4", "2026-12-02", 1.4, 4.4, { cache: 0.26, slug: "z-ai/glm-5.4-20261202" }),
  row("z-ai/glm-5.3", "Z.ai: GLM 5.3", "2026-08-18", 0.07, 1.4),
  row("z-ai/glm-4.7", "Z.ai: GLM 4.7", "2025-12-22", 0.4, 1.75, { ctx: 202752 }),
  row("z-ai/glm-5.3-flash", "Z.ai: GLM 5.3 Flash", "2026-08-26", 0.042, 0.184, { slug: "z-ai/glm-5.3-flash-20260826" }),
  row("z-ai/glm-4.7-flash", "Z.ai: GLM 4.7 Flash", "2026-01-19", 0.061, 0.4, { ctx: 131072 }),
  row("z-ai/glm-4.5-air", "Z.ai: GLM 4.5 Air", "2025-07-25", 0.2, 1.1, { ctx: 131072 }),
  // retired, retiring, and a cheap unknown
  row("microsoft/phi-4", "Microsoft: Phi 4", "2025-01-10", 0.07, 0.14, { exp: "2026-12-01", ctx: 16384 }),
  row("mistralai/codestral-2508", "Mistral: Codestral 2508", "2025-08-01", 0.3, 0.9, { exp: "2026-12-31", ctx: 256000 }),
  row("acme/tiny-chat-1", "Acme: Tiny Chat 1", "2026-11-01", 0.01, 0.02, { ctx: 131072 }),
];
const SIG = {
  generated: "2026-12-20", sources: [{ key: "arena", name: "test", url: "https://example.org", licence: "CC BY 4.0", citation: "test", as_of: "2026-12-18" }],
  models: {
    "anthropic/claude-fable-5.2-20261109": { arena: { score: 0.346, rank: 1, of: 9 }, aa: { ii: 62, cai: 58 } },
    "openai/gpt-6.3-astra-20261211": { arena: { score: 0.294, rank: 2, of: 9 }, aa: { ii: 61, cai: 55 } },
    "mistralai/mistral-5-flash-20261217": { arena: { score: 0.0599, rank: 3, of: 9 }, aa: { ii: 37, cai: 43 } },
    "moonshotai/kimi-k3.1-pro-20261023": { arena: { score: 0.0547, rank: 4, of: 9 }, aa: { ii: 43, cai: 49 }, use: { tokens14d: 1.3e13, agentShare: 0.015 } },
    "deepseek/deepseek-v4.1-flash-20261214": { arena: { score: 0.0535, rank: 5, of: 9 }, aa: { ii: 38, cai: 49 }, use: { tokens14d: 9.8e13, agentShare: 0.2 } },
    "z-ai/glm-5.4-20261202": { arena: { score: 0.0336, rank: 6, of: 9 }, aa: { ii: 37 } },
    "deepseek/deepseek-v4.1-flash-20261017": { arena: { score: 0.0005, rank: 7, of: 9 }, aa: { ii: 31, cai: 37 }, use: { tokens14d: 1.4e14, agentShare: 0.14 } },
    "moonshotai/kimi-k3-20260715": { arena: { score: -0.003, rank: 8, of: 9 } },
    "qwen/qwen4-35b-a3b-20261203": { arena: { score: -0.0124, rank: 9, of: 9 }, aa: { ii: 24 } },
    "z-ai/glm-5.3-flash-20260826": { aa: { ii: 26, cai: 37 } },
    "openai/gpt-oss-120b": { use: { tokens14d: 4.1e11 } },
  },
};
const rank = (q, o = {}) => rankModels(CAT, q, { signals: SIG, now: NOW, ...o });
const ids = (r) => r.entries.map((e) => e.id);
const flat = (r) => r.entries.flatMap((e) => [e.id, ...e.older.map((o) => o.id), ...e.variants.map((v) => v.id)]);
const entry = (r, id) => r.entries.find((e) => e.id === id);

// ---- the ids ----
{
  const p = (id, hf) => { const x = parseId(id, hf); return `${x.family} ${x.version.join(".")} [${x.tags.join(" ")}]`; };
  const rows = [
    ["deepseek/deepseek-v4.1-flash-1214", null, "deepseek 4.1 [flash]"],
    ["deepseek/deepseek-v4-flash-0731:batch", null, "deepseek 4 [flash]"],
    ["deepseek/deepseek-chat", "deepseek-ai/DeepSeek-V3", "deepseek 3 []"],
    ["deepseek/deepseek-r1-0528", null, "deepseek 1 [r]"],
    ["qwen/qwen4-35b-a3b", null, "qwen 4 [35b a3b]"],
    ["qwen/qwen3.6-35b-a3b", null, "qwen 3.6 [35b a3b]"],
    ["moonshotai/kimi-k3.1-pro", null, "kimi 3.1 [k pro]"],
    ["z-ai/glm-4.6v", null, "glm 4.6 [vl]"],
    ["mistralai/mistral-large-4-0", null, "mistral 4.0 [large]"],
    ["mistralai/mistral-large-2512", "mistralai/Mistral-Large-3-675B-Instruct-2512", "mistral 3 [large]"],
    ["openai/gpt-oss-120b", null, "gpt-oss  [120b]"],
    ["google/gemma-4-26b-a4b-it", null, "gemma 4 [26b a4b]"],
    ["meta-llama/llama-3.3-70b-instruct", null, "llama 3.3 [70b]"],
    ["cohere/command-r-08-2024", null, "command  [r]"],
    ["~deepseek/deepseek-flash-latest", null, "deepseek  [flash]"],
  ];
  for (const [id, hf, want] of rows) ok(p(id, hf) === want, `parseId ${id} → ${want}`, p(id, hf));
}
ok(Math.abs(stepCostOf(CAT[0]) - (20000 * (0.7 * 0.0165e-6 + 0.3 * 0.034e-6) + 1500 * 0.6e-6)) < 1e-12, "a step's cost: 20k in (70% at the cache-read price), 1.5k out");
ok(Math.abs(stepCostOf(entry(rank("glm-5.3"), "z-ai/glm-5.3").row) - (20000 * 0.07e-6 + 1500 * 1.4e-6)) < 1e-12, "a step's cost with no cache-read price: all input at the prompt price");

// ---- what's dropped ----
{
  const r = rank("");
  const why = Object.fromEntries(r.dropped.map((d) => [d.id, d.why]));
  ok(["deepseek/deepseek-v4.1-flash-1214:batch", "deepseek/deepseek-v4-flash-0731:batch", "openai/gpt-oss-20b:batch"].every((id) => /Batch API only/.test(why[id] ?? "")), "every :batch id dropped: Batch API only", why);
  ok(!flat(r).some((id) => id.endsWith(":batch")), "no :batch anywhere: entries, older versions or variants");
  ok(/retired 2026-12-01/.test(why["microsoft/phi-4"] ?? ""), "past its expiration_date: dropped, said so", why["microsoft/phi-4"]);
  ok(why["meta-llama/llama-3.2-3b-instruct"] === "no tool calling", "no tools: dropped");
  ok(rank("", { requireTools: false }).entries.some((e) => e.id === "meta-llama/llama-3.2-3b-instruct"), "requireTools false: kept");
  const cs = entry(r, "mistralai/codestral-2508");
  ok(cs && cs.flags.some((f) => /^retires Dec 31, 2026/.test(f)) && /retires Dec 31, 2026/.test(cs.reason), "retiring within 45 days: kept, flagged, in its reason", cs?.reason);
  // (the open-only filter, as the picker's checkbox does it)
  const kept = rank("", { keep: (m) => m.is_open_weight });
  ok(!flat(kept).includes("~deepseek/deepseek-flash-latest") && kept.entries.every((e) => e.row.is_open_weight), "keep (open weights only): the closed alias left out, everywhere");
}

// ---- deepseek ----
{
  const r = rank("deepseek");
  const order = ids(r);
  const at = (id) => { const i = order.indexOf(id); return i >= 0 ? i : r.entries.findIndex((e) => e.older.some((o) => o.id === id)) + 0.5; };
  ok(["deepseek/deepseek-v4.1-flash-1214", "deepseek/deepseek-v4-pro-0813"].includes(order[0]), "deepseek: a current flagship first (V4.1 Flash 1214 or V4 Pro)", order);
  ok(order.slice(0, 2).sort().join() === "deepseek/deepseek-v4-pro-0813,deepseek/deepseek-v4.1-flash-1214", "deepseek: V4.1 Flash 1214 and V4 Pro 0813 are the first two", order);
  for (const old of ["deepseek/deepseek-v4-flash-0731", "deepseek/deepseek-v4-flash", "deepseek/deepseek-v4.1-flash-1017"])
    ok(!order.includes(old) && at(old) > at("deepseek/deepseek-v4.1-flash-1214"), `deepseek: ${old.split("/")[1]} not an entry of its own: under 1214, among its older versions`, order);
  const h = entry(r, "deepseek/deepseek-v4.1-flash-1214");
  ok(h.older.map((o) => o.id).join() === "deepseek/deepseek-v4.1-flash-1017,deepseek/deepseek-v4.1-flash,deepseek/deepseek-v4-flash-0731,deepseek/deepseek-v4-flash", "deepseek: 1214's older versions, newest first", h.older.map((o) => o.id));
  ok(h.older.every((o) => o.supersededBy === h.id && /superseded by DeepSeek v4\.1-flash-1214/.test(o.reason) && !o.current), "an older version says what supersedes it", h.older[2]?.reason);
  ok(h.variants.map((v) => `${v.kind} ${v.id}`).sort().join() === "latest ~deepseek/deepseek-flash-latest,tee deepseek/deepseek-v4.1-flash-1214:tee", "deepseek: 1214's :tee and the ~flash-latest alias are its variants", h.variants);
  ok(entry(r, "deepseek/deepseek-v4-pro-0813").older.map((o) => o.id).join() === "deepseek/deepseek-v4-pro", "deepseek: V4 Pro's older version");
  const v3 = entry(r, "deepseek/deepseek-v3.2");
  ok(v3 && v3.olderGeneration && !v3.current && order.indexOf(v3.id) > order.indexOf("deepseek/deepseek-v4-pro-0813") && v3.older.some((o) => o.id === "deepseek/deepseek-chat"), "deepseek: V3.2 an older generation, below V4, DeepSeek Chat (V3) under it", order);
  ok(/Agent Arena #5 of 9/.test(h.reason) && /coding-agent index 49/.test(h.reason) && /a step/.test(h.reason) && /newest of 5 versions/.test(h.reason), "deepseek: 1214's reason: its evidence, its step's cost, its versions", h.reason);
  ok(entry(r, "deepseek/deepseek-v4-pro-0813").basis === "family" && /estimated from DeepSeek v4\.1-flash-1214/.test(entry(r, "deepseek/deepseek-v4-pro-0813").reason), "deepseek: V4 Pro, unrated, estimated from its family's rated model, and says so", entry(r, "deepseek/deepseek-v4-pro-0813").reason);
  // (a query only an older version matches: that version, on its own, with what supersedes it)
  const o = rank("0731");
  ok(ids(o).join() === "deepseek/deepseek-v4-flash-0731" && o.entries[0].supersededBy === "deepseek/deepseek-v4.1-flash-1214", "0731: the old snapshot alone, superseded by 1214", ids(o));
  // (the exact id first)
  ok(ids(rank("deepseek/deepseek-v4-pro"))[0] === "deepseek/deepseek-v4-pro" || rank("deepseek/deepseek-v4-pro").entries[0].older.some((x) => x.id === "deepseek/deepseek-v4-pro"), "an exact id: that model first (or its line's head, with it under)");
}

// ---- the other families ----
{
  const r = rank("qwen"), order = ids(r);
  ok(order[0] === "qwen/qwen4-35b-a3b" && entry(r, order[0]).older.map((o) => o.id).join() === "qwen/qwen3.6-35b-a3b,qwen/qwen3.5-35b-a3b", "qwen: Qwen4 35B A3B first, its 3.6 and 3.5 under it", order);
  ok(order.at(-1) === "qwen/qwen3-coder" && entry(r, "qwen/qwen3-coder").olderGeneration, "qwen: Qwen3 Coder (2025) an older generation, last", order);
}
{
  const r = rank("llama"), order = ids(r);
  ok(order.slice(0, 2).sort().join() === "meta-llama/llama-3.3-70b-instruct,meta-llama/llama-4-maverick", "llama: Llama 4 Maverick and 3.3 70B first", order);
  ok(entry(r, "meta-llama/llama-3.3-70b-instruct").older.map((o) => o.id).join() === "meta-llama/llama-3.1-70b-instruct", "llama: 3.1 70B under 3.3 70B");
  ok(order.at(-1) === "aion-labs/aion-rp-llama-3.1-8b", "llama: a third party's fine-tune (llama in its name, not its family) after all of Meta's", order);
  ok(!order.includes("meta-llama/llama-3.2-3b-instruct"), "llama: no tools, not listed");
  ok(entry(r, "meta-llama/llama-guard-4-12b").flags.includes("safety classifier") && order.indexOf("meta-llama/llama-guard-4-12b") > order.indexOf("meta-llama/llama-4-maverick"), "llama: Llama Guard is a safety classifier, after the models", order);
}
{
  const r = rank("gpt-oss"), order = ids(r);
  ok(order.join() === "openai/gpt-oss-120b,openai/gpt-oss-20b,openai/gpt-oss-safeguard-20b", "gpt-oss: 120b, 20b, then the safeguard classifier; no :batch", order);
}
{
  const r = rank("mistral"), order = ids(r);
  ok(order[0] === "mistralai/mistral-5-flash", "mistral: Mistral 5 Flash first", order);
  ok(entry(r, "mistralai/mistral-large-4-0")?.older.map((o) => o.id).join() === "mistralai/mistral-large-2512", "mistral: Large 3 (2512, its version from Hugging Face) under Large 4", entry(r, "mistralai/mistral-large-4-0")?.older);
  ok(entry(r, "mistralai/mistral-nemo").olderGeneration && order.indexOf("mistralai/mistral-nemo") > order.indexOf("mistralai/mistral-large-4-0"), "mistral: Nemo (2024) an older generation, after the current ones", order);
}
{
  const r = rank("gemma"), order = ids(r);
  ok(order.join() === "google/gemma-4-31b-it,google/gemma-3-27b-it", "gemma: Gemma 4 before Gemma 3", order);
  ok(entry(r, "google/gemma-4-31b-it").variants.some((v) => v.kind === "free" && v.id === "google/gemma-4-31b-it:free"), "gemma: its :free twin is a variant, not an entry");
}
{
  const r = rank("kimi"), order = ids(r);
  ok(order[0] === "moonshotai/kimi-k3.1-pro", "kimi: K3.1 Pro first", order);
  ok(entry(r, "moonshotai/kimi-k3").older.map((o) => o.id).join() === "moonshotai/kimi-k2.6,moonshotai/kimi-k2.5", "kimi: K2.6 and K2.5 under K3", entry(r, "moonshotai/kimi-k3").older);
}
{
  const r = rank("glm"), order = ids(r);
  ok(order[0] === "z-ai/glm-5.4" && entry(r, "z-ai/glm-5.4").older.length === 0, "glm: GLM 5.4 first", order);
  const g53 = entry(r, "z-ai/glm-5.3");
  ok(g53 && g53.current && g53.newerVersion === "z-ai/glm-5.4" && /newer: GLM 5\.4, 5× the price/.test(g53.reason) && g53.older.map((o) => o.id).join() === "z-ai/glm-4.7", "glm: GLM 5.3, a fifth of 5.4's price a step, an entry of its own (5.4 named in its reason), 4.7 under it", g53 && { reason: g53.reason, older: g53.older.map((o) => o.id) });
  ok(entry(r, "z-ai/glm-5.3-flash").older.map((o) => o.id).join() === "z-ai/glm-4.7-flash", "glm: 4.7 Flash under 5.3 Flash");
  ok(order.at(-1) === "z-ai/glm-4.5-air" && entry(r, "z-ai/glm-4.5-air").olderGeneration, "glm: 4.5 Air an older generation, last", order);
}

// ---- the default order ----
{
  const r = rank(""), order = ids(r);
  ok(order[0] === "deepseek/deepseek-v4.1-flash-1214", "no query: DeepSeek V4.1 Flash 1214 first (rated, and cheap)", order.slice(0, 6));
  ok(r.entries.slice(0, 4).every((e) => e.basis !== "prior") && r.entries.slice(0, 3).every((e) => e.basis === "rated"), "no query: the first three rated, the fourth rated or estimated from a rated sibling", r.entries.slice(0, 4).map((e) => [e.id, e.basis]));
  ok(order.indexOf("mistralai/mistral-5-flash") < order.indexOf("acme/tiny-chat-1"), "no query: a cheap unrated model doesn't pass a rated one that costs about as much", order);
  const firstOld = r.entries.findIndex((e) => !e.current);
  ok(firstOld > 0 && r.entries.slice(firstOld).every((e) => !e.current), "no query: every older generation after every current line", order);
  ok(r.entries.every((e) => e.reason && e.reason.length < 160), "every entry has a short reason", r.entries.map((e) => e.reason.length));
  ok(!order.some((id) => /-0731$|v4-flash$|-1017$/.test(id)), "no query: superseded versions only under their line's head");
  ok(r.entries.every((e, i, a) => i === 0 || a[i - 1].current !== e.current || a[i - 1].score >= e.score), "no query: by score within current and older");
  const none = rankModels(CAT, "", { signals: null, now: NOW });
  ok(none.entries.length === r.entries.length && none.entries.every((e) => e.basis === "prior"), "no evidence table: the same entries, every one on the catalogue's prior");
}

// ---- the baked table ----
{
  ok(/^\d{4}-\d\d-\d\d$/.test(BAKED.generated) && BAKED.sources.length >= 1 && BAKED.sources.every((s) => s.licence && s.citation && s.url), "model-signals.json: a date, and each source's licence, citation and url", BAKED.sources);
  const vals = Object.values(BAKED.models);
  ok(vals.length > 10 && vals.every((v) => !v.arena || (Number.isFinite(v.arena.score) && v.arena.rank >= 1 && v.arena.rank <= v.arena.of)), "model-signals.json: arena rows sane", vals.length);
  ok(signalSources().lines.length === BAKED.sources.length, "signalSources: one line per source");
  ok(rankModels(CAT, "deepseek", { now: NOW }).entries[0].id === "deepseek/deepseek-v4.1-flash-1214", "with the baked table: deepseek still 1214 first");
}

// ---- optional: OpenRouter's live catalogue (a file you fetched: curl -o models.json https://openrouter.ai/api/v1/models)
const li = process.argv.indexOf("--live");
if (li > 0) {
  const live = JSON.parse(readFileSync(process.argv[li + 1], "utf8")).data;
  const open = (m) => m.is_open_weight;
  const r = rankModels(live, "deepseek", { keep: open });
  const order = ids(r);
  ok(["deepseek/deepseek-v4.1-flash-1214", "deepseek/deepseek-v4-pro-0813"].includes(order[0]) || /deepseek-v4\.\d+-|deepseek-v[5-9]/.test(order[0]), "live deepseek: a current V4.1+ or V4 Pro first", order.slice(0, 5));
  ok(!flat(r).some((id) => id.endsWith(":batch")), "live deepseek: no :batch");
  ok(order.indexOf("deepseek/deepseek-v4-flash-0731") === -1 && order.indexOf("deepseek/deepseek-v4-flash") === -1, "live deepseek: the V4 Flash snapshots only as older versions", order);
  for (const q of ["", "qwen", "llama", "gpt-oss", "mistral", "kimi", "glm", "gemma"]) {
    const x = rankModels(live, q, { keep: open });
    ok(x.entries.length > 0 && !flat(x).some((id) => id.endsWith(":batch")), `live "${q}": ${x.entries.length} entries, first ${x.entries[0]?.id}`);
  }
}

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
