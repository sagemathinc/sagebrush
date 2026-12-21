// The order of the open-model picker's OpenRouter list: the best models for an agent, for the price, first; one entry
// per model line (its newest version), the line's older versions under it; each with a short reason, for a tooltip.
// Plain functions over OpenRouter's catalogue rows (https://openrouter.ai/api/v1/models, as they come) and the evidence
// baked into model-signals.json (scripts/gen-model-signals.mjs: Agent Arena, Artificial Analysis's names only, and
// OpenRouter's usage); no DOM, no fetches.
//
//   rankModels(rows, query, { signals?, requireTools?, keep?, now? }) → { entries, dropped }
//
// What it does, in order:
//   1. drops what can't be a chat agent's model: Batch-API-only ids (":batch", or no /chat/completions in the row's
//      endpoints), past their expiration_date, no tool calling (unless requireTools is false), no text out;
//   2. folds duplicates into their model: ":tee" (the same weights on a TEE provider), ":free" (rate-limited) and the
//      router's "~author/…-latest" aliases (matched by author, prices and context) become the model's variants;
//   3. groups the rest into lines (author, family, tier and size: "deepseek flash", "qwen 35b a3b") by parsing ids, and
//      in each line the newest version (version number, then release date) heads it; the others are its `older`, except
//      that a version the newer head costs over three times as much as (a step) heads an entry of its own, a cheaper
//      earlier version (GLM 5.3 beside GLM 5.4). A line whose newest is of an older major version than its family's
//      newest, and six months older, is "older generation", shown below the current ones;
//   4. scores each: an agent quality from 0 to 1 (the evidence's percentiles; with none, its line's or family's rated
//      models, else a modest prior from the catalogue), up to 0.1 more for its use on OpenRouter (agent and coding
//      tasks most), minus 0.1 per tenfold of an agent step's cost over $0.002 (plus as much for cheaper, down to
//      $0.0002; for an unrated model, only the minus), minus the demotions (older generation, superseded, preview,
//      retiring within 45 days, a safety classifier);
//   5. with a query: every word must be in the id or name (as before); then the family's own models first ("deepseek":
//      DeepSeek's lines), then whole-word matches, then the rest; within each, current lines before older generations,
//      by score. An older version the query matches but whose line's head doesn't is listed on its own.
import BAKED from "./model-signals.json";

/** A row of OpenRouter's catalogue, as /api/v1/models gives it (only what the order reads). */
export type RawModel = {
  id: string; name?: string; canonical_slug?: string; created?: number; expiration_date?: string | null;
  hugging_face_id?: string | null; is_open_weight?: boolean; supported_parameters?: string[];
  reasoning?: { mandatory?: boolean; supported_efforts?: string[] } | null; context_length?: number;
  pricing?: { prompt?: string | number; completion?: string | number; input_cache_read?: string | number };
  endpoints?: string[]; architecture?: { output_modalities?: string[] };
};
type Pct = { score: number; rank: number; of: number };
/** One model's evidence in model-signals.json, by canonical_slug. */
export type SignalRow = {
  arena?: Pct & { sessions?: number; costTask?: number; name?: string };
  tools?: Pct; aa?: { ii?: number; cai?: number; harness?: string | null };
  use?: { tokens14d?: number; agentShare?: number };
};
export type Signals = { generated: string; sources: { key: string; name: string; url: string; licence: string; citation: string; as_of: string | null }[]; models: Record<string, SignalRow> };
export type Variant = { id: string; kind: "tee" | "free" | "latest" };
export type Ranked = {
  id: string; label: string; row: RawModel;
  /** "deepseek" (the brand a query matches), and the line: "deepseek/deepseek|flash" */
  family: string; line: string; version: number[];
  /** the order's number (higher first); the agent quality behind it, 0..1; an agent step's estimated cost in $ */
  score: number; quality: number; stepCost: number;
  /** "rated" (evidence of its own), "line" (its line's), "family" (its family's), or "prior" (the catalogue's only) */
  basis: "rated" | "line" | "family" | "prior";
  /** one line for a tooltip */
  reason: string;
  /** the head of a current line; false: an older version or an older generation's line */
  current: boolean; olderGeneration: boolean; supersededBy?: string;
  /** a cheaper earlier version heading its own entry: its line's newest, which costs PRICIER_SPLIT times as much */
  newerVersion?: string;
  older: Ranked[]; variants: Variant[];
  flags: string[];
};
export type RankOptions = {
  signals?: Signals | null; requireTools?: boolean; keep?: (m: RawModel) => boolean; now?: number;
};
export type RankResult = { entries: Ranked[]; dropped: { id: string; why: string }[] };

// (an agent step, as Pi sends it: the conversation again, most of it a cached prefix where the provider prices one)
export const STEP_IN = 20_000, STEP_OUT = 1_500, CACHE_HIT = 0.7;
const num = (x: unknown) => { const v = Number(x); return Number.isFinite(v) && v >= 0 ? v : 0; };
/** An agent step's estimated cost, $: STEP_IN tokens in (CACHE_HIT of them at the cache-read price, if any), STEP_OUT out. */
export function stepCostOf(m: RawModel): number {
  const p = num(m.pricing?.prompt), c = num(m.pricing?.completion), r = m.pricing?.input_cache_read != null ? num(m.pricing.input_cache_read) : p;
  return STEP_IN * (CACHE_HIT * r + (1 - CACHE_HIT) * p) + STEP_OUT * c;
}
const COST_REF = 0.002, COST_FLOOR = 0.0002, COST_WEIGHT = 0.1;
/** A newer version costing this many times as much a step doesn't hide an older one: both are entries. */
export const PRICIER_SPLIT = 3;

// ---- ids into family, version and line ----
const TIER_BIG = new Set(["pro", "max", "large", "ultra", "plus", "maverick"]);
const TIER_SMALL = new Set(["mini", "nano", "small", "lite", "tiny", "micro", "edge", "scout"]);
const NOISE = new Set(["instruct", "it", "chat", "latest", "exp", "preview", "terminus", "base", "hf", "fp8", "bf16"]);
const PREVIEW = /(^|-)(exp|preview|beta|alpha)(-|$)/;
export type Parsed = { author: string; family: string; version: number[]; tags: string[]; sizeB: number | null; preview: boolean; guard: boolean };
const verOf = (s: string) => s.split(".").map((x) => Number(x));
/** An id (and its Hugging Face id, for a version the id leaves out) into family, version and line tags. */
export function parseId(id: string, hf?: string | null): Parsed {
  const [author0, rest = ""] = id.replace(/:.*$/, "").split("/");
  const author = author0.replace(/^~/, "");
  const toks = rest.toLowerCase().split("-").filter(Boolean);
  const first = toks.shift() ?? "";
  const fm = /^([a-z]+?)(v?\d[\d.]*[a-z]?)?$/.exec(first);
  let family = fm ? fm[1] : first;
  if (fm?.[2]) toks.unshift(fm[2]);
  if (family === "gpt" && toks[0] === "oss") { family = "gpt-oss"; toks.shift(); }
  let version: number[] = [];
  const tags: string[] = [];
  let sizeB: number | null = null;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (NOISE.has(t)) continue;
    if (/^\d{8}$/.test(t) || (/^\d{4}$/.test(t) && !/^\d\.?$/.test(t))) continue; // (a snapshot's date)
    if (/^\d{2}$/.test(t) && /^\d{4}$/.test(toks[i + 1] ?? "")) { i++; continue; } // ("08-2024")
    let m: RegExpExecArray | null;
    if ((m = /^(\d+(?:\.\d+)?)([bt])$/.exec(t))) { const b = Number(m[1]) * (m[2] === "t" ? 1000 : 1); sizeB ??= b; tags.push(t); continue; }
    if (/^[ae]\d+(\.\d+)?b$/.test(t)) { tags.push(t); continue; } // (active parameters)
    if ((m = /^([a-z])(\d+(?:\.\d+)?)b$/.exec(t))) { tags.push(m[1]); sizeB ??= Number(m[2]); tags.push(`${m[2]}b`); continue; } // ("r7b")
    if ((m = /^(v|[a-z])?(\d+(?:\.\d+)?)(v)?$/.exec(t))) {
      if (!version.length) {
        version = verOf(m[2]);
        if (m[1] && m[1] !== "v") tags.push(m[1]); // (kimi's k, minimax's m, deepseek's r: their lines' names)
        if (m[3]) tags.push("vl");
        if (version.length === 1 && /^\d$/.test(toks[i + 1] ?? "")) version.push(Number(toks[++i])); // ("large-4-0")
      }
      continue;
    }
    tags.push(t === "vision" || t === "v" ? "vl" : t === "coder" ? "code" : t);
  }
  if (!version.length && hf) {
    const hm = /(?:^|[-_\s])v?(\d+(?:\.\d+)?)(?:[-_\s]|$)/i.exec((hf.split("/").pop() ?? "").replace(/^[a-z]+(?=\d)/i, (x) => `${x}-`));
    if (hm && Number(hm[1]) < 100) version = verOf(hm[1]);
  }
  return { author, family, version, tags, sizeB, preview: PREVIEW.test(id.toLowerCase()), guard: tags.some((t) => /guard/.test(t)) };
}
const cmpVer = (a: number[], b: number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; } return 0; };
const tierOf = (p: Parsed): "big" | "mid" | "small" => (p.tags.some((t) => TIER_SMALL.has(t)) || (p.sizeB !== null && p.sizeB <= 12) ? "small" : p.tags.some((t) => TIER_BIG.has(t)) ? "big" : "mid");
const label = (m: RawModel) => ((m.name ?? "").replace(/^[^:]{1,40}:\s*/, "").replace(/\s*\(free\)\s*$/i, "").trim() || m.id.split("/").pop() || m.id).slice(0, 60);

// ---- the evidence's percentiles ----
type Ev = { q: number | null; use: number; parts: string[] };
function evidence(sig: Signals | null | undefined) {
  const rows = Object.values(sig?.models ?? {});
  const col = (f: (r: SignalRow) => number | undefined) => rows.map(f).filter((x): x is number => typeof x === "number").sort((a, b) => a - b);
  const cols = { arena: col((r) => r.arena?.score), tools: col((r) => r.tools?.score), cai: col((r) => r.aa?.cai), ii: col((r) => r.aa?.ii), use: col((r) => (r.use?.tokens14d ? Math.log10(r.use.tokens14d) : undefined)) };
  const pct = (xs: number[], x: number) => { if (!xs.length) return 0.5; let lo = 0, eq = 0; for (const v of xs) { if (v < x) lo++; else if (v === x) eq++; } return (lo + eq / 2) / xs.length; };
  return (slug: string | undefined): Ev => {
    const r = slug ? sig?.models?.[slug] : undefined;
    if (!r) return { q: null, use: 0, parts: [] };
    let w = 0, s = 0;
    const parts: string[] = [];
    const add = (weight: number, x: number | undefined, xs: number[]) => { if (typeof x === "number") { w += weight; s += weight * pct(xs, x); } };
    add(0.45, r.arena?.score, cols.arena); add(0.25, r.aa?.cai, cols.cai); add(0.15, r.aa?.ii, cols.ii); add(0.15, r.tools?.score, cols.tools);
    if (r.arena) parts.push(`Agent Arena #${r.arena.rank} of ${r.arena.of}`);
    if (r.aa?.cai != null) parts.push(`coding-agent index ${r.aa.cai}`); else if (r.aa?.ii != null) parts.push(`intelligence index ${r.aa.ii}`);
    const use = (r.use?.tokens14d ? 0.06 * pct(cols.use, Math.log10(r.use.tokens14d)) : 0) + 0.04 * Math.min(1, (r.use?.agentShare ?? 0) / 0.05);
    return { q: w ? s / w : null, use, parts };
  };
}

const usd = (x: number) => (x <= 0 ? "free" : x < 0.0001 ? "<$0.0001" : `$${Number(x.toPrecision(2))}`);
const dateWords = (s: string) => { const d = new Date(`${s.slice(0, 10)}T13:00:00Z`); return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : s; };

/** The catalogue, ordered for `query` (see the top of this file). */
export function rankModels(rows: RawModel[], query = "", opts: RankOptions = {}): RankResult {
  const now = opts.now ?? Date.now(), requireTools = opts.requireTools ?? true;
  const sig = opts.signals === undefined ? (BAKED as unknown as Signals) : opts.signals;
  const ev = evidence(sig);
  const dropped: RankResult["dropped"] = [];
  // 1. usable for a chat agent
  const usable: RawModel[] = [];
  for (const m of rows) {
    if (!m || typeof m.id !== "string") continue;
    if (opts.keep && !opts.keep(m)) continue;
    const exp = m.expiration_date ? Date.parse(`${m.expiration_date.slice(0, 10)}T13:00:00Z`) : NaN;
    const why = /:batch$/.test(m.id) || (Array.isArray(m.endpoints) && m.endpoints.length && !m.endpoints.includes("/api/v1/chat/completions")) ? "Batch API only: no chat"
      : Number.isFinite(exp) && exp <= now ? `retired ${m.expiration_date}`
      : requireTools && Array.isArray(m.supported_parameters) && !m.supported_parameters.includes("tools") ? "no tool calling"
      : Array.isArray(m.architecture?.output_modalities) && !m.architecture.output_modalities.includes("text") ? "no text out" : null;
    if (why) dropped.push({ id: m.id, why }); else usable.push(m);
  }
  // 2. variants folded into their model
  const byId = new Map(usable.map((m) => [m.id, m]));
  const variantsOf = new Map<string, Variant[]>();
  const addVar = (base: string, ...v: Variant[]) => { const a = variantsOf.get(base) ?? []; a.push(...v); variantsOf.set(base, a); };
  const aliasTo = new Map<string, string>();
  const bases: RawModel[] = [];
  for (const m of usable) {
    const suf = /:(tee|free)$/.exec(m.id)?.[1] as "tee" | "free" | undefined;
    if (suf && byId.has(m.id.replace(/:.*$/, ""))) { addVar(m.id.replace(/:.*$/, ""), { id: m.id, kind: suf }); continue; }
    if (m.id.startsWith("~") && !suf) {
      const author = m.id.slice(1).split("/")[0];
      const same = usable.filter((x) => !x.id.startsWith("~") && !x.id.includes(":") && x.id.split("/")[0] === author && num(x.pricing?.prompt) === num(m.pricing?.prompt) && num(x.pricing?.completion) === num(m.pricing?.completion) && (x.context_length ?? 0) === (m.context_length ?? 0)).sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
      if (same.length) { aliasTo.set(m.id, same[0].id); addVar(same[0].id, { id: m.id, kind: "latest" }); continue; }
    }
    bases.push(m);
  }
  // (an alias's own variants, "~…-latest:tee", go with it)
  for (const [alias, to] of aliasTo) { const v = variantsOf.get(alias); if (v) { addVar(to, ...v); variantsOf.delete(alias); } }
  // 3. lines
  type Item = { m: RawModel; p: Parsed; line: string; brand: string };
  const items: Item[] = bases.map((m) => { const p = parseId(m.id, m.hugging_face_id); return { m, p, line: `${p.author}/${p.family}|${p.tags.join(" ")}`, brand: p.family }; });
  const lines = new Map<string, Item[]>();
  for (const it of items) { const a = lines.get(it.line) ?? []; a.push(it); lines.set(it.line, a); }
  for (const a of lines.values()) a.sort((x, y) => cmpVer(y.p.version, x.p.version) || (y.m.created ?? 0) - (x.m.created ?? 0));
  const famKey = (it: Item) => `${it.p.author}/${it.p.family}`;
  const famNewest = new Map<string, { ver: number[]; created: number }>();
  for (const it of items) { const k = famKey(it), f = famNewest.get(k); if (!f || cmpVer(it.p.version, f.ver) > 0) famNewest.set(k, { ver: it.p.version, created: Math.max(f?.created ?? 0, it.m.created ?? 0) }); else f.created = Math.max(f.created, it.m.created ?? 0); }
  const olderGen = (head: Item) => { const f = famNewest.get(famKey(head))!; return (head.p.version[0] ?? 0) < (f.ver[0] ?? 0) && f.created - (head.m.created ?? 0) >= 180 * 86400; };
  // 4. quality and score
  const rated = new Map<string, number>(); // (id → its evidence's quality)
  for (const it of items) { const e = ev(it.m.canonical_slug); if (e.q !== null) rated.set(it.m.id, e.q); }
  // (a family's rated current lines' heads: the best and the worst, and the best one's name for the reason)
  const fam = new Map<string, { best: number; worst: number; name: string }>();
  for (const it of items) {
    const q = rated.get(it.m.id);
    if (q === undefined || lines.get(it.line)![0] !== it || olderGen(it)) continue;
    const f = fam.get(famKey(it));
    if (!f) fam.set(famKey(it), { best: q, worst: q, name: label(it.m) });
    else { if (q > f.best) { f.best = q; f.name = label(it.m); } f.worst = Math.min(f.worst, q); }
  }
  const TIER_F = { big: 0.92, mid: 0.85, small: 0.65 };
  const make = (it: Item, head: Item, newest?: Item): Ranked => {
    const { m, p } = it, e = ev(m.canonical_slug), line = lines.get(it.line)!;
    const og = olderGen(head), superseded = it !== head;
    const ageDays = (now / 1000 - (m.created ?? now / 1000)) / 86400;
    let q: number, basis: Ranked["basis"], basisWords: string;
    const lineRated = line.find((x) => rated.has(x.m.id));
    if (e.q !== null) { q = e.q; basis = "rated"; basisWords = e.parts.join(" · "); }
    else if (lineRated) {
      const newer = line.indexOf(it) < line.indexOf(lineRated);
      q = rated.get(lineRated.m.id)! + (newer ? 0.02 : -0.05); basis = "line"; basisWords = `not rated; estimated from ${label(lineRated.m)}, ${newer ? "an earlier" : "a later"} version`;
    } else if (fam.has(famKey(it))) {
      // (no better than the family's weakest rated current model; less for a smaller tier, an older major version, an
      //  older generation)
      const f = fam.get(famKey(it))!;
      q = Math.min(f.best * TIER_F[tierOf(p)], f.worst - 0.02) * ((p.version[0] ?? 0) < (famNewest.get(famKey(it))!.ver[0] ?? 0) ? 0.85 : 1) * (og ? 0.8 : 1);
      basis = "family"; basisWords = `not rated; estimated from ${f.name}`;
    } else {
      q = 0.22 + (ageDays < 180 ? 0.05 : ageDays > 540 ? -0.1 : 0) + (m.supported_parameters?.includes("reasoning") ? 0.03 : 0) + (m.supported_parameters?.includes("structured_outputs") ? 0.02 : 0) - (tierOf(p) === "small" ? 0.1 : 0)
        + (p.sizeB ? Math.max(-0.06, Math.min(0.06, 0.04 * Math.log10(p.sizeB / 30))) : 0);
      basis = "prior"; basisWords = "not rated";
    }
    if (basis !== "rated" && ageDays > 540) q -= 0.05;
    const ctx = m.context_length ?? 0;
    if (ctx && ctx < 64_000) q -= 0.1; else if (ctx && ctx < 128_000) q -= 0.03;
    q = Math.max(0, Math.min(1, q));
    const cost = stepCostOf(m);
    const flags: string[] = [];
    // (cheapness counts for what's rated, or estimated from what's rated: an unknown model's low price isn't value)
    const costTerm = -COST_WEIGHT * Math.log10(Math.max(cost, COST_FLOOR) / COST_REF);
    let score = q + e.use + (basis === "prior" ? Math.min(0, costTerm) : costTerm);
    if (og) { score -= 0.12; flags.push("older generation"); }
    if (superseded) { score -= 0.2; flags.push("superseded"); }
    if (newest) { score -= 0.05; flags.push("earlier version"); }
    if (p.preview) { score -= 0.04; flags.push("preview"); }
    if (p.guard) { score -= 0.4; flags.push("safety classifier"); }
    if (/:free$/.test(m.id)) { score -= 0.05; flags.push("free (rate-limited)"); }
    const exp = m.expiration_date ? Date.parse(`${m.expiration_date.slice(0, 10)}T13:00:00Z`) : NaN;
    if (Number.isFinite(exp) && exp - now < 45 * 864e5 && exp < Date.parse("2090-01-01")) { score -= 0.25; flags.push(`retires ${dateWords(m.expiration_date!)}`); }
    const status = superseded ? `superseded by ${label(head.m)}` : og ? "an older generation" : newest ? `newer: ${label(newest.m)}, ${Math.round(stepCostOf(newest.m) / cost)}× the price` : line.length > 1 ? `the newest of ${line.length} versions` : "";
    const reason = [basisWords, `≈${usd(cost)} a step`, ...flags.filter((f) => f !== "superseded" && f !== "older generation" && f !== "earlier version"), status].filter(Boolean).join(" · ");
    const r: Ranked = { id: m.id, label: label(m), row: m, family: it.brand, line: it.line, version: p.version, score: +score.toFixed(4), quality: +q.toFixed(4), stepCost: cost, basis, reason, current: !superseded && !og, olderGeneration: og, ...(superseded ? { supersededBy: head.m.id } : {}), ...(newest ? { newerVersion: newest.m.id } : {}), older: [], variants: variantsOf.get(m.id) ?? [], flags };
    return r;
  };
  // (newest first, each version under the nearest newer head, unless that head costs PRICIER_SPLIT times as much a
  //  step: then it heads its own entry, a cheaper earlier version, with the newest named in its reason)
  const heads: Ranked[] = [];
  for (const line of lines.values()) {
    let head = line[0], h = make(head, head);
    heads.push(h);
    for (const x of line.slice(1)) {
      if (stepCostOf(head.m) > PRICIER_SPLIT * stepCostOf(x.m)) { head = x; h = make(x, x, line[0]); heads.push(h); }
      else h.older.push(make(x, head));
    }
  }
  const byScore = (a: Ranked, b: Ranked) => Number(b.current) - Number(a.current) || b.score - a.score || a.id.localeCompare(b.id);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) { heads.sort(byScore); return { entries: heads, dropped }; }
  // 5. a query: the brand's own first, whole words next, then any match
  const text = (r: Ranked) => `${r.id} ${r.row.name ?? ""}`.toLowerCase();
  const matches = (r: Ranked) => words.every((w) => text(r).includes(w));
  const tier = (r: Ranked) => {
    const q = words.join(" ");
    if (q === r.id.toLowerCase() || q === r.id.toLowerCase().split("/")[1]) return 4;
    const toks = new Set(text(r).split(/[^a-z0-9.]+/));
    const author = r.id.replace(/^~/, "").split("/")[0].toLowerCase();
    return Math.min(...words.map((w) => (w === r.family || w === author || w === author.replace(/-?ai$|-llama$|-org$/, "") || author.split("-").includes(w) ? 3 : toks.has(w) ? 2 : 1)));
  };
  const out: Ranked[] = [];
  for (const h of heads) {
    if (matches(h)) { out.push({ ...h, older: h.older.filter(matches) }); continue; }
    for (const o of h.older) if (matches(o)) out.push(o); // (its line's head doesn't match: on its own)
  }
  const t = new Map(out.map((r) => [r.id, tier(r)]));
  out.sort((a, b) => t.get(b.id)! - t.get(a.id)! || byScore(a, b));
  return { entries: out, dropped };
}

/** The sources behind the order, for the picker's Details: each one's name, licence and date, and its citation. */
export function signalSources(signals: Signals | null = BAKED as unknown as Signals): { generated: string; lines: string[] } {
  return { generated: signals?.generated ?? "", lines: (signals?.sources ?? []).map((s) => `${s.citation}${s.as_of ? ` (${s.as_of.slice(0, 10)})` : ""}`) };
}
