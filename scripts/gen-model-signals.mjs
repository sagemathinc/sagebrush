// web/agents/om/model-signals.json: the evidence the open-model picker's order (web/agents/om/model-rank.ts) uses, baked in
// at build time, keyed by OpenRouter's canonical_slug (its "permaslug": one per model version, shared by its :free,
// :tee and :batch ids). Re-run it to refresh; the page's order never fetches any of this itself.
//   node scripts/gen-model-signals.mjs                         write it (the keyless sources only)
//   node scripts/gen-model-signals.mjs --key-file PATH         also OpenRouter's Data API (an OpenRouter key; free)
//   node scripts/gen-model-signals.mjs --dry-run               print the joins, write nothing
// (OPENROUTER_API_KEY in the environment works as --key-file does. The key is read here only, sent only to
//  openrouter.ai, never printed or written.)
//
// The sources, each with its licence and how fresh it is (see also the "sources" block the script writes):
//   - Agent Arena (LMArena, now Arena.ai): people's head-to-head votes on coding-agent sessions, "agent" and
//     "agent_tool_hallucination" subsets of huggingface.co/datasets/lmarena-ai/leaderboard-dataset, split "latest",
//     read through Hugging Face's public datasets-server rows API. CC BY 4.0. No key. Updated every few days.
//   - Artificial Analysis's display names only (never its scores: their free terms say internal use only, and the
//     picker is public), as OpenRouter's Data API lists them with slugs, to help Arena's join. Needs an OpenRouter key.
//   - OpenRouter's usage: GET /api/v1/datasets/rankings-daily (the top 50 models' tokens per day; 14 days summed) and
//     GET /api/v1/classifications/task (the share of agent and coding tasks each model serves, 7 days). CC BY 4.0,
//     "Source: OpenRouter (openrouter.ai/rankings)". Needs a key.
// Each source joins to the catalogue (https://openrouter.ai/api/v1/models, public) by canonical_slug: OpenRouter's
// own data carries it; Arena's rows carry only a display name, matched to the catalogue's names (and Artificial
// Analysis's display names, which carry slugs) after normalizing, with NAME_FIX for the few that don't match.
// How stale it gets: as old as its last run (its "generated" date and each source's as_of are in the file). Agent Arena
// moves every few days and new open models arrive weekly; a model newer than the table isn't lost, it is estimated from
// its line's or family's rated models (model-rank.ts), and a family with none rated falls back to the catalogue's prior.
// Re-run it about weekly, and always before a release; the run prints the Arena names it couldn't join.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dest = join(root, "web", "agents", "om", "model-signals.json");
const args = process.argv.slice(2);
const dry = args.includes("--dry-run");
const keyFile = args.includes("--key-file") ? args[args.indexOf("--key-file") + 1] : null;
const KEY = (() => { try { return keyFile ? readFileSync(keyFile, "utf8").trim() : (process.env.OPENROUTER_API_KEY ?? "").trim(); } catch { return ""; } })();
const OR = "https://openrouter.ai/api/v1";
const ARENA = "https://datasets-server.huggingface.co/rows?dataset=lmarena-ai/leaderboard-dataset";

async function json(url, auth = false) {
  const r = await fetch(url, { headers: { "User-Agent": "sagebrush-model-signals", ...(auth ? { Authorization: `Bearer ${KEY}` } : {}) } });
  if (!r.ok) throw new Error(`${url.replace(/\?.*/, "")}: HTTP ${r.status}`);
  return r.json();
}
async function arenaRows(config) {
  const rows = [];
  for (let off = 0; ; off += 100) {
    const j = await json(`${ARENA}&config=${config}&split=latest&offset=${off}&length=100`);
    rows.push(...j.rows.map((r) => r.row));
    if (rows.length >= j.num_rows_total || !j.rows.length) return rows;
  }
}
const day = (d = new Date()) => d.toISOString().slice(0, 10);

// (names to tokens: lower case, an 8-digit date to its MMDD as the catalogue writes snapshots, the reasoning effort in
//  parentheses and an "Author: " prefix dropped, separators to spaces)
const DROP = new Set(["instruct", "it", "the"]);
function nameTokens(s) {
  let t = String(s).toLowerCase();
  const dates = [...t.matchAll(/\b20\d\d(\d{4})\b/g)].map((m) => m[1]);
  t = t.replace(/\([^)]*\)/g, " ").replace(/\b20\d\d(\d{4})\b/g, " ").replace(/^[^:]{1,40}:\s*/, "");
  const toks = t.split(/[\s\-_/,]+/).filter((x) => x && !DROP.has(x));
  for (const d of dates) if (!toks.includes(d)) toks.push(d);
  return toks;
}
const key = (toks) => [...toks].sort().join(" ");
// Arena's names the normalizing doesn't reach (checked by hand against the catalogue, Dec 2026)
const NAME_FIX = {
  "NVIDIA-Nemotron-3.5-Super-VL-120B-A12B (NVFP4)": "nvidia/nemotron-3.5-super-vl-20261015",
  "Nemotron 3 Ultra": "nvidia/nemotron-3-ultra-550b-a55b-20260604",
  "Ergo": "amazon/ergo-1.0-20261201",
  "Muse Ember 1.0 (Max)": "meta/muse-ember-20261109",
  "Qwen3.8-Flash-Next": "qwen/qwen3.8-flash-20260826",
  "Inkling-Small": "thinkingmachines/inkling-small-20260730",
};

const t0 = Date.now();
const cat = (await json(`${OR}/models`)).data.filter((m) => m && typeof m.id === "string" && typeof m.canonical_slug === "string");
const slugs = new Set(cat.map((m) => m.canonical_slug));
// (names → slug: each base id's name, its id's last part and its Hugging Face name, with and without the author word)
const byName = new Map();
const addName = (n, slug) => { if (!n) return; const t = nameTokens(n); for (const k of [key(t), key(t.slice(1))]) if (k && !byName.has(k)) byName.set(k, slug); };
for (const m of cat.filter((m) => !m.id.includes(":") && !m.id.startsWith("~"))) { addName(m.name, m.canonical_slug); addName(m.id.split("/")[1], m.canonical_slug); addName(m.hugging_face_id?.split("/")[1], m.canonical_slug); }

const models = {};
const at = (slug) => (models[slug] ??= {});
const sources = [];
const misses = [];

// Artificial Analysis's display names via OpenRouter (first: they carry slugs, which helps Arena's join); never its scores
if (KEY) {
  const aa = await json(`${OR}/benchmarks?source=artificial-analysis&max_results=100`, true);
  for (const r of aa.data) {
    if (!slugs.has(r.model_permaslug)) continue;
    addName(r.display_name, r.model_permaslug);
  }
  // (usage: the last 14 complete days, the top 50 models each day)
  const end = new Date(Date.now() - 864e5), start = new Date(end.getTime() - 13 * 864e5);
  const rk = await json(`${OR}/datasets/rankings-daily?start_date=${day(start)}&end_date=${day(end)}`, true);
  for (const r of rk.data) if (slugs.has(r.model_permaslug)) { const u = (at(r.model_permaslug).use ??= {}); u.tokens14d = (u.tokens14d ?? 0) + Number(r.total_tokens); }
  const tk = await json(`${OR}/classifications/task?window=7d`, true);
  for (const c of tk.data.classifications) {
    if (!["agent", "code"].includes(c.macro_category)) continue;
    for (const m of c.models) { const s = m.id.replace(/:.*$/, ""); if (!slugs.has(s)) continue; const u = (at(s).use ??= {}); u.agentShare = +((u.agentShare ?? 0) + c.token_share * m.tag_token_share).toFixed(5); }
  }
  sources.push({ key: "use", name: "OpenRouter rankings (tokens per day, top 50, 14 days) and task classifications (agent and coding tasks, 7 days)", url: "https://openrouter.ai/docs/cookbook/administration/data-api", licence: "CC BY 4.0", citation: `Source: OpenRouter (openrouter.ai/rankings), as of ${rk.meta?.as_of ?? day()}. Licensed under CC BY 4.0.`, as_of: rk.meta?.as_of ?? null });
} else console.error("(no OpenRouter key: OpenRouter's usage left out; pass --key-file to include it)");

// Agent Arena: the overall agent leaderboard, and tool hallucination (how rarely it calls tools that aren't there)
const arenaSlug = (name) => NAME_FIX[name] ?? byName.get(key(nameTokens(name))) ?? byName.get(key(nameTokens(name).slice(1)));
let arenaDate = null;
for (const [config, field] of [["agent", "arena"], ["agent_tool_hallucination", "tools"]]) {
  const rows = (await arenaRows(config)).filter((r) => (r.category ?? "overall") === "overall" && typeof r.score === "number");
  const of = rows.length;
  for (const r of rows) {
    arenaDate ??= r.leaderboard_publish_date ?? null;
    const s = arenaSlug(r.model_name);
    if (!s) { if (config === "agent") misses.push(r.model_name); continue; }
    const was = at(s)[field];
    if (was && was.score >= r.score) continue; // (a model's best configuration: its effort settings are rows of their own)
    at(s)[field] = { score: +r.score.toFixed(4), rank: r.rank, of, ...(field === "arena" ? { sessions: r.session_count, ...(r.cost_per_task_p50 != null ? { costTask: +r.cost_per_task_p50.toFixed(4) } : {}), name: r.model_name } : {}) };
  }
}
sources.unshift({ key: "arena", name: "Agent Arena (LMArena): the agent leaderboard and its tool-hallucination leaderboard", url: "https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset", licence: "CC BY 4.0", citation: "Source: LMArena (arena.ai) leaderboard dataset, CC BY 4.0.", as_of: arenaDate });

const out = { generated: day(), by: "scripts/gen-model-signals.mjs", sources, models: Object.fromEntries(Object.entries(models).sort(([a], [b]) => a.localeCompare(b))) };
if (dry) {
  for (const [s, v] of Object.entries(out.models)) console.log(s.padEnd(52), JSON.stringify(v));
} else {
  // (one source and one model a line: small, and a refresh's diff reads model by model)
  const lines = (o) => Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n");
  writeFileSync(dest, `{\n "generated": ${JSON.stringify(out.generated)},\n "by": ${JSON.stringify(out.by)},\n "sources": [\n${out.sources.map((x) => `  ${JSON.stringify(x)}`).join(",\n")}\n ],\n "models": {\n${lines(out.models)}\n }\n}\n`);
  console.log(`wrote ${dest}: ${Object.keys(out.models).length} models, ${sources.length} sources, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
if (misses.length) console.log(`Arena names not in OpenRouter's catalogue (left out): ${misses.join("; ")}`);
