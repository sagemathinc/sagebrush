// What the open models' requests need, anywhere (the browser, or Bun on a host): OpenRouter's base, what a model can do
// (Caps, from OpenRouter's catalogue or given), our words for a provider's failures, OpenRouter's privacy routing, and a
// key's limit. No DOM: fetch only.

// ---- OpenRouter, and any OpenAI-compatible endpoint (Ollama, LM Studio, vLLM, a fine-tune of one's own): one backend,
//      driven by what the model can do (Caps), as data: no per-model code. The key goes to that endpoint only, in its
//      Authorization header, and nowhere else.
export const OPENROUTER = "https://openrouter.ai/api/v1";
/** What a model takes: how a schema is given (json_schema, json_object, or none: plain text, the first valid object
 *  read from it), whether stop sequences are, and its reasoning settings (off where it may be, else the least). */
export type Caps = { json: "json_schema" | "json_object" | "none"; stop: boolean; reasoning?: Record<string, unknown>; /** the tokens a reply may have, its thinking and its tool calls' arguments in them */ room?: number; /** its context, in tokens */ context?: number };
/** The most a reply may have (ROOM_MAX; less for a model that can't): thinking, words and a tool call's arguments share
 *  it, so one that's too small ends a reply in the middle of a sentence or a call, or, all of it spent on thinking, with
 *  nothing at all. What isn't used costs nothing. ROOM: a model of which it isn't known. */
export const ROOM_MAX = 32_000, ROOM = 8192;
/** OpenRouter's model metadata (GET /api/v1/models), as Caps. */
export function capsOf(m: { supported_parameters?: string[]; context_length?: unknown; top_provider?: { max_completion_tokens?: unknown } | null; reasoning?: { mandatory?: boolean; supported_efforts?: string[] } | null } | null | undefined): Caps {
  const sp = new Set(m?.supported_parameters ?? []);
  const json = sp.has("structured_outputs") ? "json_schema" : sp.has("response_format") ? "json_object" : "none";
  let reasoning: Record<string, unknown> | undefined;
  if (sp.has("reasoning") && m?.reasoning) {
    const efforts = m.reasoning.supported_efforts ?? [];
    reasoning = !m.reasoning.mandatory ? (efforts.includes("none") ? { effort: "none" } : { enabled: false }) : { ...(efforts.length ? { effort: ["minimal", "low", "medium"].find((e) => efforts.includes(e)) ?? efforts.at(-1) } : {}), exclude: true };
  }
  const most = Number(m?.top_provider?.max_completion_tokens) || ROOM_MAX, context = Number(m?.context_length) || 0;
  return { json, stop: sp.has("stop"), ...(reasoning ? { reasoning } : {}), room: Math.max(1024, Math.min(ROOM_MAX, most, context ? Math.floor(context / 3) : ROOM_MAX)), ...(context ? { context } : {}) };
}
export const DEFAULT_CAPS: Caps = { json: "json_schema", stop: true };
/** The words for a key whose credit limit is used up (OpenRouter's 402, or 403, with limit_source openrouter_key_limit),
 *  and for an account out of credits (openrouter_credits): said in the chat instead of the raw error. */
export const CREDIT_LIMIT = "This key's credit limit is used up: raise it on OpenRouter, or add a new key";
export const NO_CREDITS = "This OpenRouter account is out of credits: add credits on OpenRouter, or use another key";
/** An error the chat says in its own words, with a code (credit_limit) its callers can tell apart. */
export class CreditError extends Error { code = "credit_limit"; constructor(m: string) { super(m); this.name = "CreditError"; } }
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
  const code = Number(e.code) || status;
  const hint = code === 429 || /rate.?limit/i.test(`${msg} ${raw}`) ? " Free models are rate-limited: wait a minute, or pick a paid model." : code >= 500 || /overloaded|provider returned error/i.test(`${msg} ${raw}`) ? " The provider is overloaded: Retry, or try another model." : "";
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
  const r = await fetch(base.replace(/\/+$/, "") + "/key", { signal, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
  if (!r?.ok) return null;
  const d = (await r.json().catch(() => null))?.data;
  if (!d || typeof d !== "object") return null;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  return { limit: num(d.limit), remaining: num(d.limit_remaining), usage: num(d.usage), reset: typeof d.limit_reset === "string" ? d.limit_reset.slice(0, 20) : null, expires: typeof d.expires_at === "string" ? d.expires_at.slice(0, 40) : null, ...(typeof d.label === "string" ? { label: d.label.slice(0, 80) } : {}), at: Date.now() };
}

/** Licences that let one use a model's outputs for anything, training other models included. */
export const PERMISSIVE = /^(apache-2\.0|mit|bsd(-\d-clause)?|bsd-3-clause|cc-by-4\.0|openrail|unlicense|isc)$/i;
