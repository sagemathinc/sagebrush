// What an open model's provider says, in the person's words: a key's credit limit, an account out of credits, no
// provider under the data policy asked, a free model rate-limited, and any other failure with its provider, its own
// message, the tries and a hint. Also OpenRouter's privacy routing, its key endpoint, and the scrubbing of keys out of
// anything a model or a page is shown. No DOM, no browser API: fetch only.
import { directly } from "./direct.ts";

export const OPENROUTER = "https://openrouter.ai/api/v1";

export const CREDIT_LIMIT = "This key's own credit limit is used up. Your OpenRouter account may still have credit: raise the key's limit there, or use another key";
export const NO_CREDITS = "Your OpenRouter account is low on credits: what's left doesn't cover this request. This isn't the key's limit. Add credits on OpenRouter";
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
/** …and where it doesn't say which: its own words, after these. */
export const CREDIT_SAID = "OpenRouter says: ";
/** An error in the middle of a reply (HTTP 200 by then), where it is one of OpenRouter's credit, a refused key, or a provider's behind
 *  it (`who`: the model's name; `ms`: since it was asked): in the words it has before a reply. Null: another one. */
export function failedInStream(ev: any, who: string, ms: number): string | null {
  const e = ev?.error, md = e?.metadata, src = String(md?.limit_source ?? ""), said = String(e?.message ?? "").slice(0, 400), status = Number(e?.code);
  if (!e || typeof e !== "object") return null;
  const theirs = (md?.raw ?? null) !== null || !!md?.provider_name;
  if (src === "openrouter_in_flight_budget" || (!theirs && !src && status === 402 && /in[- ]?flight/i.test(said))) return CREDIT_BUSY;
  const spent = creditOf(status, src, said, theirs);
  if (spent) return spent === "key" ? CREDIT_LIMIT : spent === "account" ? NO_CREDITS : CREDIT_SAID + said;
  // (a provider's own words are never taken for one of these: its name is before them)
  return theirs ? providerFailure(who, status || 200, ev, 1, ms) : status === 401 ? "OpenRouter: the key was refused (401)" : null;
}
/** The credit left is set aside for requests that run, or just ran: a passing state (waited out, CREDIT_WAITS). */
export const CREDIT_BUSY = "Your OpenRouter account is low on credits: what's left doesn't cover this request together with those still running. This isn't the key's limit. Add credits on OpenRouter, or try again when the others are done";
/** How long that's waited for, in units of retryMs (a second): one wait after the other, the first (and any) as long as
 *  Retry-After says; and at most so long in all. */
export const CREDIT_WAITS = [5, 10, 20, 30], CREDIT_WAIT_MAX = 75;
export const NO_PROVIDER = "No provider for this model promises not to store your prompts. Allow it in this model's settings, or pick another";
/** A ":free" model rate-limited past what a short wait gets through (Retry-After honoured, FREE_WAIT_MAX in all). */
export const FREE_WAIT_MAX = 20_000;
export const FREE_LIMITED = (name: string) => `The free version of ${name} is rate-limited right now: try again in a minute, or use its paid version.`;
/** OpenRouter's ":batch" catalogue entries answer only its Batch API (chat/completions gives 404): never a chat's model. */
export const BATCH_ONLY = "This model id is for OpenRouter's Batch API only and can't be used in a chat: pick it without \":batch\"";
export const isBatchId = (model: string) => /:batch$/i.test(model.trim());

/** An error said in the chat's own words, with a code its callers tell apart. */
export class WordsError extends Error {
  constructor(readonly code: "credit_limit" | "no_credits" | "credit" | "credit_busy" | "no_provider" | "free_rate_limited" | "batch_only" | "key_refused", message: string) { super(message); this.name = "WordsError"; }
}

/** The first wait before trying a provider again (then twice as long each time): 1 s; a test's shorter one
 *  (SB_OPENMODEL_RETRY_MS). */
export const retryMs = () => Number(process.env.SB_OPENMODEL_RETRY_MS) || 1000;
/** How long a company's server may send nothing before its request ends: 6 minutes, as Bun's own fetch has it
 *  (SB_OPENMODEL_SILENT_MS: a test's). */
export const silentMs = () => Number(process.env.SB_OPENMODEL_SILENT_MS) || 360_000;
/** How many times a passing failure (5xx, 429, an overloaded provider) is tried again. */
export const MAX_RETRIES = 4;

/** A provider's failure in words (OpenRouter's error JSON: code, message, metadata.provider_name, metadata.raw),
 *  with how many tries over how long, and a hint by its code. */
export function providerFailure(who: string, status: number, body: any, tries: number, ms: number): string {
  const e = body?.error ?? {}, md = e.metadata ?? {};
  const prov = typeof md.provider_name === "string" ? md.provider_name.slice(0, 60) : "";
  const raw0 = md.raw ?? (Array.isArray(md.reasons) ? `flagged: ${md.reasons.join(", ")}` : "");
  let raw = "";
  try { raw = (typeof raw0 === "string" ? raw0 : JSON.stringify(raw0) ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(); } catch {}
  const msg = String(e.message ?? body?.message ?? "").replace(/<[\/!]?[a-z][^>]*>/gi, " ").replace(/\s+/g, " ").trim();
  // (cut between two words: half of a key wouldn't be known as one where keys are taken out)
  const all = raw || msg, what = (all.length > 300 ? all.slice(0, 299).replace(/\S*$/, "") + "…" : all).replace(/^…$/, "") || `HTTP ${status}`;
  const code = status === 401 ? 401 : Number(e.code) || status;
  const hint = code === 401 ? "" : code === 429 || /rate.?limit/i.test(`${msg} ${raw}`) ? " The provider is rate-limiting: wait a minute, or pick another model." : code >= 500 || /overloaded|provider returned error/i.test(`${msg} ${raw}`) ? " The provider is overloaded: try again, or try another model." : "";
  return `${who}'s provider${prov ? ` (${prov})` : ""} failed: ${what}. HTTP ${code}. Tried ${tries} time${tries === 1 ? "" : "s"} over ${Math.max(1, Math.round(ms / 1000))} s.${hint}`;
}

/** OpenRouter's provider routing for privacy: providers that don't collect prompts only (data_collection "deny"),
 *  unless the person allowed it; zero-data-retention endpoints only (zdr), if asked. */
export type Privacy = { allowCollection?: boolean; zdr?: boolean };
export const providerOf = (p: Privacy) => ({ data_collection: p.allowCollection ? "allow" : "deny", ...(p.zdr ? { zdr: true } : {}) });

/** OpenRouter's key endpoint (GET {base}/key with the key): its credit limit, what's left, when that starts again,
 *  its expiry, and its name in OpenRouter's list: its ends, "sk-or-v1-ac8...123" (never anything longer, whatever comes).
 *  Not a secret. */
export type KeyInfo = { limit: number | null; remaining: number | null; usage: number | null; reset?: string; expires: string | null; label?: string; at: number };
const KEY_ENDS = /^[\w-]{1,20}\.\.\.[\w-]{1,6}$/;
export async function keyInfoOf(base: string, key: string, signal?: AbortSignal): Promise<KeyInfo | null> {
  if (!key) return null;
  const url = base.replace(/\/+$/, "") + "/key", r = await fetch(url, { redirect: "manual", signal, headers: { Authorization: `Bearer ${key}` }, ...directly(url) } as RequestInit).catch(() => null);
  // (also where it names another address: that's never followed, nor its text read)
  if (!r?.ok) { void r?.body?.cancel().catch(() => {}); return null; }
  const d = (await r.json().catch(() => null))?.data;
  if (!d || typeof d !== "object") return null;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  return { limit: num(d.limit), remaining: num(d.limit_remaining), usage: num(d.usage), expires: typeof d.expires_at === "string" ? d.expires_at.slice(0, 40) : null, ...(typeof d.limit_reset === "string" && /^[a-z_]{1,20}$/i.test(d.limit_reset) ? { reset: d.limit_reset } : {}), ...(typeof d.label === "string" && KEY_ENDS.test(d.label) ? { label: d.label } : {}), at: Date.now() };
}

/** Keys by their providers' formats (OpenRouter's, Anthropic's, OpenAI's, GitHub's): never shown to a model or a page. */
export const KEYLIKE = /sk-or-v1-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{32,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/g;
/** `s` with every given key, and anything shaped like a key, replaced by "[key]": the longest key first, so one that's
 *  part of another never leaves the rest of it in the text. */
export function scrub(s: string, keys: Iterable<string>): string {
  for (const k of [...keys].filter((k) => k && k.length >= 8 && s.includes(k)).sort((a, b) => b.length - a.length)) s = s.split(k).join("[key]");
  return s.replace(KEYLIKE, "[key]");
}

/** A model's address that answers with another address (HTTP 3xx), in words: no request of a model goes on to one, as it
 *  would take the conversation along. `to`: its Location, of which only the origin is
 *  shown: a path can hold a token. */
export function movedOn(url: string, to: string | null, own: boolean): string {
  const host = (u: string) => { try { return new URL(u).host; } catch { return ""; } };
  let target = "";
  try {
    const u = new URL(to ?? "", url);
    if (to && /^https?:$/.test(u.protocol)) target = u.origin.slice(0, 300);
  } catch {}
  return `${host(url) || "The model's address"} sends requests on to another address${target ? `, ${target}` : ", which it doesn't name"}. Sagebrush didn't follow it, so nothing of this chat went there. ${!own ? "Try again later." : target ? "If you trust it, enter the model's address there, as its company gives it." : "Check this model's address."}`;
}

/** Anything thrown, as one short line. */
export function errText(e: unknown): string {
  let m: unknown;
  try { m = (e as any)?.message; } catch {}
  let s: string;
  try { s = String(m ?? e); } catch { s = "an error that can't be shown"; }
  return s.split(/\r\n|\n|\r/)[0].slice(0, 500);
}
