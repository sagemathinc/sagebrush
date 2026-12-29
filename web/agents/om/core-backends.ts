// What the open models' requests need, anywhere (the browser, or Bun on a host): OpenRouter's base, what a model can do
// (Caps, from OpenRouter's catalogue or given), our words for a provider's failures, OpenRouter's privacy routing, and a
// key's limit. No DOM: fetch only.

// ---- OpenRouter, and any OpenAI-compatible endpoint (Ollama, LM Studio, vLLM, a fine-tune of one's own): one backend,
//      driven by what the model can do (Caps), as data: no per-model code. The key goes to that endpoint only, in its
//      Authorization header, and nowhere else.
export const OPENROUTER = "https://openrouter.ai/api/v1";
/** What a model takes: how a schema is given (json_schema, json_object, or none: plain text, the first valid object
 *  read from it), whether stop sequences are, how it thinks, how long its reply may be. */
export type Caps = { json: "json_schema" | "json_object" | "none"; stop: boolean;
  /** a model that thinks before it answers: whether it always does, and the levels it has (OpenRouter's words, as its catalogue lists them) */
  think?: { must: boolean; efforts: string[] };
  /** the longest reply it can give, thinking and all, and its context: tokens */
  room?: number; window?: number;
  /** kept from before models were let think, so how it thinks isn't known: asked of the catalogue at its next use */
  guess?: true;
  /** it takes pictures (unset: not looked up yet, a choice kept from before) */
  sees?: boolean };
/** OpenRouter's model metadata (GET /api/v1/models), as Caps. */
export function capsOf(m: { supported_parameters?: string[]; reasoning?: { mandatory?: boolean; supported_efforts?: string[] | null } | null; top_provider?: { max_completion_tokens?: number | null } | null; context_length?: number | null; architecture?: { input_modalities?: unknown } | null } | null | undefined): Caps {
  const sp = new Set(m?.supported_parameters ?? []), n = (x: unknown) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Math.floor(Number(x)) : 0);
  const json = sp.has("structured_outputs") ? "json_schema" : sp.has("response_format") ? "json_object" : "none";
  // (null: any level; none listed: only on or off)
  const e = m?.reasoning?.supported_efforts, efforts = e === null ? LEVELS : Array.isArray(e) ? e.filter((x) => LEVELS.includes(x)) : [];
  const room = n(m?.top_provider?.max_completion_tokens), window = n(m?.context_length);
  return { json, stop: sp.has("stop"), ...(sp.has("reasoning") && m?.reasoning ? { think: { must: !!m.reasoning.mandatory, efforts } } : {}), ...(room ? { room } : {}), ...(window ? { window } : {}), sees: Array.isArray(m?.architecture?.input_modalities) && m.architecture.input_modalities.includes("image") };
}
/** How much a model can be asked to think, least first. */
const LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
/** The levels a person can choose from, least first ("none": not at all; "on": it thinks, and has no levels); none: it doesn't think. */
export function levelsOf(c: Caps | undefined): string[] {
  if (!c?.think) return [];
  const has = LEVELS.filter((x) => x !== "none" && c.think!.efforts.includes(x));
  return [...(c.think.must ? [] : ["none"]), ...(has.length ? has : ["on"])];
}
/** The level of `levels` for the one wanted: that one, else the nearest that thinks, the higher of two. */
export function levelFor(levels: string[], want: string): string | null {
  if (!levels.length || levels.includes(want)) return levels.length ? want : null;
  const at = LEVELS.indexOf(want === "on" ? "high" : want), can = levels.filter((x) => x !== "none");
  if (can.includes("on")) return "on";
  return can.reduce((a, b) => (Math.abs(LEVELS.indexOf(b) - at) <= Math.abs(LEVELS.indexOf(a) - at) ? b : a));
}
/** A level as a request says it (OpenRouter's `reasoning`). */
export const reasoningOf = (c: Caps | undefined, level: string | null): Record<string, unknown> | undefined =>
  !c?.think || !level ? undefined : level === "on" ? { enabled: true } : level !== "none" ? { effort: level } : c.think.efforts.includes("none") ? { effort: "none" } : { enabled: false };
/** The longest reply asked for where the model's own isn't known: of OpenRouter, and of an endpoint of the person's own. */
export const ROOM = 32_000, ROOM_OWN = 8192;
/** …and at most, whatever a model says of itself: OpenRouter uses only the providers that allow the length asked for, and few
 *  allow the longest. */
export const ROOM_MOST = 65_536;
/** …and what is asked for next where a request is refused as too long. */
export const ROOMS = [65_536, 32_000, 16_384, 8192, 4096, 2048, 1024];
/** What an agent's step costs is estimated with: tokens in, tokens out, and as many again of thinking by its level. */
export const STEP = { in: 10_000, out: 1000, think: { minimal: 250, low: 500, medium: 1500, on: 3000, high: 3000, xhigh: 6000, max: 8000 } as Record<string, number> };
export const stepCostAt = (m: { inPerM: number; outPerM: number }, level: string | null) => (STEP.in * m.inPerM + (STEP.out + (STEP.think[level ?? ""] ?? 0)) * m.outPerM) / 1e6;
export const DEFAULT_CAPS: Caps = { json: "json_schema", stop: true };
/** The words for a key whose credit limit is used up (OpenRouter's 402, or 403, with limit_source openrouter_key_limit),
 *  and for an account out of credits (openrouter_credits): said in the chat instead of the raw error. */
export const CREDIT_LIMIT = "This key's credit limit is used up: raise it on OpenRouter, or add a new key";
export const NO_CREDITS = "This OpenRouter account is out of credits: add credits on OpenRouter, or use another key";
/** …enough of it, but for what other requests on it that still run may take (HTTP 402 too): it passes as they end. */
export const CREDIT_BUSY = "OpenRouter says your credit doesn't cover this request together with those still running";
/** How long that is waited for, before each new try (seconds), if OpenRouter doesn't say longer; about a minute in all. */
export const BUSY_WAITS = [5, 10, 20, 30], BUSY_MOST = 70_000;
/** What OpenRouter's answer (HTTP 402, or 403 at a key's limit) says is used up: the key's own limit or the account's credits, only
 *  if it says so, by `limit_source`, by the page of its own it points to, or in so many words; else "either". `theirs`: the words are a provider's behind it, whose bill isn't the person's. Null: another error. */
export function creditOf(status: number, source: string, said: string, theirs = false): "key" | "account" | "either" | null {
  if (status !== 402 && status !== 403) return null;
  if (source === "openrouter_key_limit") return "key";
  if (source === "openrouter_credits") return "account";
  if (theirs) return null;
  // (the one page it points to says it; else its words, where they name one of the two. A key's limit on requests or tokens isn't money)
  const keys = /openrouter\.ai\/settings\/keys/i.test(said), credits = /openrouter\.ai\/settings\/credits/i.test(said), k = /\bkey\b/i.test(said), a = /\baccount\b/i.test(said);
  const limit = /\bkey(?:'s)?(?: (?:credit|spend(?:ing)?|budget|total|daily|weekly|monthly))? limit\b|\bkey\b[^.]*\b(?:credit|spend(?:ing)?|budget) limit\b/i.test(said);
  const is = keys !== credits ? (keys ? "key" : "account") : keys ? "either" : limit && !a ? "key" : a && !k && /\baccount\b[^.]*\bcredits?\b/i.test(said) ? "account" : "either";
  // (403 is other things too: only where it speaks of money. "100 requests per minute", "1000 tokens": those aren't)
  if (status === 403) return !source && !/\b(?:rate|token|request)s?[ -]limit|\d[\d,.]*\s*[km]?\s*(?:requests?|tokens?)\b|\b(?:requests?|tokens?)(?: per |\/)|\btoo many (?:requests|tokens)\b/i.test(said) && (is === "key" || (is === "either" && k && a && /\b(?:credit|spend(?:ing)?|budget) limit\b/i.test(said))) ? is : null;
  return source ? "either" : is;
}
/** Whether its answer says that the credit is there, but held by requests that still run (that passes as they end): by its limit,
 *  or, where it names none, by its words. One that says there is none ("out of credits", "0 in-flight requests") says it at once. */
export const creditHeld = (status: number, source: string, said: string, theirs = false): boolean => source === "openrouter_in_flight_budget" ||
  (status === 402 && !source && !theirs && /in.?flight/i.test(said) && !/(?<!\bnot |n't )\bout of credits?\b|\b(?:0|no|zero|without) in[- ]?flight\b/i.test(said));
/** …and where it doesn't say which: its own words, after these. */
export const CREDIT_SAID = "OpenRouter says: ";
/** An error in the middle of a reply (HTTP 200 by then), where it is one of OpenRouter's credit, a refused key, or a provider's behind
 *  it (`who`: the model's name; `ms`: since it was asked): in the words it has before a reply. Null: another one. */
export function failedInStream(ev: any, who: string, ms: number): string | null {
  const e = ev?.error, md = e?.metadata, src = String(md?.limit_source ?? ""), said = String(e?.message ?? "").slice(0, 400), status = Number(e?.code);
  if (!e || typeof e !== "object") return null;
  const theirs = (md?.raw ?? null) !== null || !!md?.provider_name;
  if (creditHeld(status, src, said, theirs)) return CREDIT_BUSY;
  const spent = creditOf(status, src, said, theirs);
  if (spent) return spent === "key" ? CREDIT_LIMIT : spent === "account" ? NO_CREDITS : CREDIT_SAID + said;
  // (a provider's own words are never taken for one of these: its name is before them)
  return theirs ? providerFailure(who, status || 200, ev, 1, ms) : status === 401 ? "OpenRouter: the key was refused (401)" : null;
}
/** An error the chat says in its own words. */
export class CreditError extends Error { constructor(m: string) { super(m); this.name = "CreditError"; } }
/** The first wait before trying a provider again (then twice as long each time): 1 s; a test's shorter one
 *  (SB_OPENMODEL_RETRY_MS on a host, __sbRetryMs in a page). */
export const retryMs = () => Number((globalThis as any).process?.env?.SB_OPENMODEL_RETRY_MS ?? (globalThis as any).__sbRetryMs) || 1000;
/** A provider's failure in words (OpenRouter's error JSON: code, message, metadata.provider_name, metadata.raw (the
 *  provider's own message), moderation reasons), with how many tries over how long, and a hint by its code. */
export function providerFailure(who: string, status: number, body: any, tries: number, ms: number): string {
  const e = body?.error ?? {}, md = e.metadata ?? {};
  const prov = typeof md.provider_name === "string" ? md.provider_name.slice(0, 60) : "";
  const raw0 = md.raw ?? (Array.isArray(md.reasons) ? `flagged: ${md.reasons.join(", ")}` : "");
  const raw = (typeof raw0 === "string" ? raw0 : JSON.stringify(raw0)).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  const msg = String(e.message ?? body?.message ?? "").replace(/\s+/g, " ").trim();
  const what = raw || msg || `HTTP ${status}`;
  const code = status === 401 ? 401 : Number(e.code) || status;
  const hint = code === 401 ? "" : code === 429 || /rate.?limit/i.test(`${msg} ${raw}`) ? " The provider is rate-limiting: wait a minute, or pick another model." : code >= 500 || /overloaded|provider returned error/i.test(`${msg} ${raw}`) ? " The provider is overloaded: Retry, or try another model." : "";
  return `${who}'s provider${prov ? ` (${prov})` : ""} failed: ${what.length > 300 ? what.slice(0, 299) + "…" : what}. HTTP ${code}. Tried ${tries} time${tries === 1 ? "" : "s"} over ${Math.max(1, Math.round(ms / 1000))} s.${hint}`;
}
/** A provider's words (an error's message, its raw body) with no secret left in them, before they're shown or kept
 *  anywhere: each of `keys` (the request's own, and every key this browser keeps) and anything shaped like a
 *  credential (a bearer or basic token, an sk-/rk-/pk- key, a "key=…" or "token: …" value), each "[key]". */
export function scrubSecrets(text: string, keys: readonly string[] = []): string {
  let s = String(text ?? "");
  // (every key, whatever its length: a long one wherever it is; a short one as its exact text, a word of its own (never
  //  inside a longer one, so "abc" never eats a word))
  for (const k of [...new Set(keys.map((x) => String(x ?? "").trim()))].sort((a, b) => b.length - a.length)) {
    if (!k) continue;
    if (k.length >= 6) s = s.split(k).join("[key]");
    else s = s.replace(new RegExp(`(?<![A-Za-z0-9_-])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_-])`, "g"), "[key]");
  }
  return s
    .replace(/\b(bearer|basic)(\s+)[A-Za-z0-9._~+/=-]{6,}/gi, "$1$2[key]")
    .replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{8,}/g, "[key]")
    .replace(/\b(api[_-]?key|x-api-key|key|token|access[_-]?token|secret|password)(["']?\s*[:=]\s*["']?)(?!\[key\])[A-Za-z0-9._~+/-]{12,}/gi, "$1$2[key]");
}
/** No provider of this model serves it under the request's data policy (data_collection deny, zdr). */
export const NO_PROVIDER = "No provider for this model promises not to store your prompts. Allow it in this model's settings, or pick another";
/** A ":free" model's provider rate-limiting it past what a short wait (FREE_WAIT_MAX, Retry-After honoured) gets
 *  through (William, Dec 20: free models work well until throttling kills a turn): said plainly; the chat offers its
 *  paid version. */
export const FREE_WAIT_MAX = 20_000;
export const FREE_LIMITED = (name: string) => `The free version of ${name} is rate-limited right now.`;
export class FreeLimitError extends Error { code = "free_rate_limited"; constructor(m: string) { super(m); this.name = "FreeLimitError"; } }
export class PolicyError extends Error { code = "no_provider"; constructor(m: string) { super(m); this.name = "PolicyError"; } }
/** OpenRouter's provider routing for privacy: providers that don't collect prompts only (data_collection "deny"), unless
 *  allowed; zero-data-retention endpoints only (zdr), if asked. Sagebrush's chats send it; the eval runs don't. */
export type Privacy = { allowCollection?: boolean; zdr?: boolean };
export const providerOf = (p: Privacy) => ({ data_collection: p.allowCollection ? "allow" : "deny", ...(p.zdr ? { zdr: true } : {}) });
/** OpenRouter's key endpoint (GET {base}/key with the key): its credit limit, what's left, its reset, its expiry. */
export type KeyInfo = { limit: number | null; remaining: number | null; usage: number | null; reset: string | null; expires: string | null; label?: string; at: number };
export async function keyInfoOf(base: string, key: string, signal?: AbortSignal): Promise<KeyInfo | null> {
  if (!key) return null;
  const r = await fetch(base.replace(/\/+$/, "") + "/key", { signal, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
  if (!r?.ok) return null;
  const d = (await r.json().catch(() => null))?.data;
  if (!d || typeof d !== "object") return null;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  return { limit: num(d.limit), remaining: num(d.limit_remaining), usage: num(d.usage), reset: typeof d.limit_reset === "string" ? d.limit_reset.slice(0, 20) : null, expires: typeof d.expires_at === "string" ? d.expires_at.slice(0, 40) : null, ...(typeof d.label === "string" ? { label: d.label.slice(0, 80) } : {}), at: Date.now() };
}

/** Licences that let one use a model's outputs for anything, training other models included. */
export const PERMISSIVE = /^(apache-2\.0|mit|bsd(-\d-clause)?|bsd-3-clause|cc-by-4\.0|openrail|unlicense|isc)$/i;
