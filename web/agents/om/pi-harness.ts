// The open models' agent loop: Pi's (@earendil-works/pi-agent-core, its Agent: native tool calls, events, steering,
// abort), the model called through pi-ai's OpenAI-compatible API (its OpenAI SDK, a lazy chunk), with OUR tools, prompt
// notes and error words. In Dec 2026's trials it did better than a JSON-step loop of our own (harness.ts keeps that
// loop's schema and parsers, for models without native tool calls). No DOM: the page (open-model.ts) runs it, and a
// host can too.
//
// runAgentPi gives a RunResult (one Step per tool call, the answer as a "final" step), plus Pi's own
// transcript (`session`): a chat's next turn is given it, tool calls and results included (with final answers only, a
// model learns from the chat that it answers without tools, and says it made files it didn't).
//
// What Pi doesn't do and this adds: the step cap and its "one reply left" note; one retry, with a nudge, of an empty
// reply (gpt-oss-20b ends a turn with nothing now and then); the requests as ours go (OpenRouter's data policy, our
// reasoning settings, usage with its cost); our error words (a key's credit limit, no provider under the data policy,
// a provider's failure with its tries), and our retries of a provider's passing failure, by a fetch of our own.
//
// jsonStepStreamFn is a pi-ai stream function over one of OUR backends (harness.ts Backend: WebLLM in its worker, or an
// endpoint whose model has no tool calling): each Pi turn becomes one grammar-constrained JSON step, answered as a
// native tool call or as the final text.
import { Agent, type AgentEvent, type AgentMessage, type AgentTool, type StreamFn, type ThinkingLevel } from "@earendil-works/pi-agent-core";
import { createAssistantMessageEventStream, getCurrentSystemPrompt, getCurrentTools, type AssistantMessage, type Model, type ToolCall } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { withoutTime } from "../../workspace/person-time";
import { errText, parseStep, RESULT_MAX, sig, stepSchema, type Backend, type Msg, type Reply, type RunOpts, type RunResult, type Step, type ToolOut, type ToolSpec, type Tools, type Usage } from "./harness";
import { fitter, tooLong, type Opening } from "./fit";
import { newestPictures, toolPictures, withPictures, type Pic } from "./pictures";
import { BUSY_MOST, BUSY_WAITS, reasoningOf, ROOMS, CREDIT_BUSY, CREDIT_LIMIT, CREDIT_SAID, CreditError, creditOf, failedInStream, FREE_LIMITED, FREE_WAIT_MAX, FreeLimitError, NO_CREDITS, NO_PROVIDER, PolicyError, providerFailure, providerOf, retryMs, scrubSecrets, type Caps, type Privacy } from "./core-backends";
import { chargedOf } from "../../workspace/agent-chat/prices";

/** What a Pi run is driven by: the model (pi-ai's Model), how a turn is streamed, its reasoning level, and the last
 *  request's failure in our words (the fetch below says it; Pi's own message would be the SDK's "Connection error."). */
export type PiSpec = { label: string; model: Model<any>; thinking: ThinkingLevel; stream(o: { maxTokens: number; temperature?: number }): StreamFn; failure?: () => string | null;
  /** (OpenRouter with web search on) each model request's searches, as they come: set by the run that shows them */
  onWeb?: (w: WebUse) => void;
  /** a request waits for the credit other requests hold (true), and goes on (false) */
  onHold?: (on: boolean) => void;
  /** what the model thinks, where its provider says it only in parts (reasoning_details): set by the run that shows it */
  onThought?: (text: string) => void;
  /** what the chat said so far, where its message has it before the person's words (fit.ts shortens it) */
  opening?: Opening;
  /** a request was made shorter, whole messages left out of it or not: set by the run that says so */
  onFitted?: (left: boolean) => void;
  /** a new turn: its searches counted afresh (WEB_TURN_MAX a turn) */
  webTurn?: () => void;
  /** (OpenRouter) the last request's searches and what it cost the person, if it said */
  searches?: number; charged?: number;
  /** Pictures in that request, after fitting the conversation to the model. */
  pictures?: number };
/** One model request's web searches (OpenRouter's openrouter:web_search server tool): how many, the pages they gave
 *  (its url_citation annotations), and the request's whole cost (tokens and searches), in $ if OpenRouter said. */
export type WebUse = { searches: number; sources: { url: string; title: string }[]; cost: number | null };
/** OpenRouter's web search, as a server tool the model calls when it wants (William, Dec 20: on by default, a
 *  checkbox to turn it off; about $0.007 a search with Exa), at most WEB_TURN_MAX searches in a turn. */
export const WEB_TOOL = { type: "openrouter:web_search", parameters: { engine: "exa", max_results: 5 } };
export const WEB_TURN_MAX = 5;

const OR = "https://openrouter.ai/api/v1";
const sleep = (ms: number, signal?: AbortSignal | null) => new Promise<void>((res, rej) => { if (signal?.aborted) return rej(new DOMException("stopped", "AbortError")); const t = setTimeout(res, ms); signal?.addEventListener("abort", () => { clearTimeout(t); rej(new DOMException("stopped", "AbortError")); }, { once: true }); });

/** The fetch our model requests go by (pi-ai gives it to the OpenAI SDK): an error said in our words and thrown (a key's
 *  credit limit, no provider under the data policy, a refused key, a provider's failure with its tries), a passing
 *  failure tried again (four times, after 2, 4, 8 and 16 s), a reasoning setting the endpoint refuses dropped. */
/** An SSE response's body passed through as it is, each of its events parsed on the way to `tap` (before the SDK
 *  reads it: what a request's stream says is told before its turn can end). */
function tapSSE(body: ReadableStream<Uint8Array>, tap: (ev: any) => void): ReadableStream<Uint8Array> {
  const dec = new TextDecoder();
  let buf = "";
  const lines = (final: boolean) => {
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0 || (final && buf)) {
      const line = (i >= 0 ? buf.slice(0, i) : buf).trim(); buf = i >= 0 ? buf.slice(i + 1) : "";
      if (!line.startsWith("data:")) continue;
      const d = line.slice(5).trim();
      if (!d || d === "[DONE]") continue;
      try { tap(JSON.parse(d)); } catch {}
    }
  };
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctl) { try { buf += dec.decode(chunk, { stream: true }); lines(false); } catch {} ctl.enqueue(chunk); },
    flush() { try { buf += dec.decode(); lines(true); } catch {} },
  }));
}
/** What a request's stream says of its web searches: its url_citation annotations and its usage's server-tool count. */
export function webTap(done: (w: WebUse) => void): (ev: any) => void {
  const sources = new Map<string, string>();
  let searches = 0, cost: number | null = null, sent = false;
  return (ev) => {
    for (const c of ev?.choices ?? []) for (const a of c?.delta?.annotations ?? c?.message?.annotations ?? []) {
      const u = a?.url_citation ?? a;
      if (a?.type === "url_citation" && typeof u?.url === "string" && /^https?:\/\//.test(u.url) && sources.size < 40 && !sources.has(u.url)) sources.set(u.url.slice(0, 500), String(u.title ?? "").slice(0, 200));
    }
    const us = ev?.usage;
    if (us && !sent) {
      searches = Number(us.server_tool_use_details?.web_search_requests) || 0;
      cost = chargedOf(us) ?? null;
      sent = true;
      if (searches > 0 || sources.size) done({ searches: Math.max(searches, sources.size ? 1 : 0), sources: [...sources].map(([url, title]) => ({ url, title })), cost });
    }
  };
}
/** What a stream says of the model's thinking in parts alone (OpenRouter's `reasoning_details`: its text, or a summary of it).
 *  Where the plain words are there too, pi-ai reads those. */
export function thoughtTap(said: (text: string) => void): (ev: any) => void {
  return (ev) => {
    for (const c of ev?.choices ?? []) {
      const d = c?.delta;
      if (!Array.isArray(d?.reasoning_details) || ["reasoning", "reasoning_content", "reasoning_text"].some((k) => typeof d[k] === "string" && d[k])) continue;
      const text = d.reasoning_details.map((x: any) => (x?.type === "reasoning.text" ? x.text : x?.type === "reasoning.summary" ? x.summary : "")).filter((x: unknown) => typeof x === "string").join("");
      if (text) said(text);
    }
  };
}
function ourFetch(who: string, isOR: boolean, privacy: (() => Privacy) | undefined, said: (m: string) => void, tapOf?: (body: string | undefined) => ((ev: any) => void) | null, keyless?: () => boolean, hold?: (on: boolean) => void, fit?: ReturnType<typeof fitter>): typeof fetch {
  return (async (url: RequestInfo | URL, init?: RequestInit) => {
    const t0 = performance.now();
    let body = typeof init?.body === "string" ? init.body : undefined, tries = 0, attempts = 0, freeWaited = 0, freeTries = 0, stripped = false, credits = 0, busy = 0, busyMs = 0;
    // (what the model has room for: before it's sent, and again when it's refused as too long)
    const fits = body === undefined ? undefined : fit?.();
    if (fits) body = fits.first(body!);
    // (the longest reply it asks for)
    const room = () => { try { return Number(JSON.parse(body ?? "{}")?.max_tokens) || 0; } catch { return 0; } };
    const setRoom = (n: number) => { body = JSON.stringify({ ...JSON.parse(body!), max_tokens: n }); };
    // (a ":free" model, rate-limited: retried briefly (Retry-After honoured, FREE_WAIT_MAX in all), then said plainly)
    const freeModel = (() => { try { const m = String(JSON.parse(body ?? "{}")?.model ?? ""); return /:free$/.test(m) ? m : null; } catch { return null; } })();
    // (the OpenAI SDK's own x-stainless-* headers dropped: an endpoint of the person's own (Ollama, LM Studio, a proxy)
    //  may not allow them across origins, and a browser's preflight would then fail the request; nothing needs them)
    const headers = new Headers(init?.headers);
    for (const k of [...headers.keys()]) if (/^x-stainless/i.test(k)) headers.delete(k);
    init = { ...init, headers };
    // (a provider's error words never carry the request's key, nor anything like one: some echo the headers back)
    const own = keyless?.() ? "" : (headers.get("authorization") ?? "").replace(/^\s*bearer\s+/i, "");
    const clean = (x: string) => scrubSecrets(x, [own]);
    for (;;) {
      attempts++;
      // (no key: no Authorization header at all (the SDK's stand-in "none" never sent): an endpoint without keys. Asked at
      //  each try, which ends here once the key isn't theirs to use any more)
      if (keyless?.()) headers.delete("authorization");
      const r = await fetch(url, { ...init, ...(body !== undefined ? { body } : {}), credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" });
      if (r.ok) {
        // (a request with web search: its stream also read here, for the searches and their pages)
        const tap = tapOf?.(body);
        if (!tap || !r.body) return r;
        return new Response(tapSSE(r.body, tap), { status: r.status, statusText: r.statusText, headers: r.headers });
      }
      const j0 = await r.json().catch(() => null);
      const j = j0 === null ? null : (() => { try { return JSON.parse(clean(JSON.stringify(j0))); } catch { return { error: { message: clean(String(j0?.error?.message ?? j0?.message ?? "")) } }; } })();
      const msg = clean(String(j?.error?.message ?? j?.message ?? `HTTP ${r.status}`)).slice(0, 400);
      // (OpenRouter's "Provider returned error": the provider's own words are beside it)
      const raw = j?.error?.metadata?.raw, all = `${msg} ${raw === undefined || raw === null ? "" : clean(typeof raw === "string" ? raw : JSON.stringify(raw)).slice(0, 2000)}`;
      // (…of a provider's behind OpenRouter: its bill isn't the person's)
      const src = String(j?.error?.metadata?.limit_source ?? ""), theirs = (raw ?? null) !== null || !!j?.error?.metadata?.provider_name;
      const fail = (e: Error) => { said(e.message); throw e; };
      // (a 401, before any of its words are read: with a provider's name it's that provider's failure (it refuses OpenRouter,
      //  not the person's key: another key changes nothing), else the person's key is refused. Neither is tried again)
      if (r.status === 401) fail(new Error(isOR && theirs ? providerFailure(who, 401, j, attempts, performance.now() - t0) : `${isOR ? "OpenRouter" : "the endpoint"}: the key was refused (401)`));
      if (privacy && /data policy|privacy|data.collection|zero.data.retention|\bzdr\b/i.test(msg)) fail(new PolicyError(NO_PROVIDER));
      // (OpenRouter's credit is there, held by requests that still run: waited for, and said meanwhile. Another endpoint's 402 is
      //  its own error, in its own words)
      if (isOR && (src === "openrouter_in_flight_budget" || (r.status === 402 && !src && !theirs && /in[- ]?flight/i.test(msg)))) {
        const ra = Number(r.headers.get("retry-after")), asked = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 0, least = (BUSY_WAITS[busy] ?? Infinity) * retryMs();
        // (as long as OpenRouter says; after the first, never less than these: "in a moment" each time would use them all up at once)
        const wait = busy ? Math.max(asked, least) : asked || least;
        if (busyMs + wait > BUSY_MOST) fail(new CreditError(CREDIT_BUSY));
        busy++; busyMs += wait; hold?.(true);
        try { await sleep(wait, init?.signal); } finally { hold?.(false); }
        continue;
      }
      // (what's left pays for less than the longest reply: asked for what it does pay, if that's a reply at all)
      const afford = r.status === 402 ? Math.floor(Number(/can only afford (\d+)/i.exec(all)?.[1])) : 0;
      const thinks = /"reasoning":\{[^}]*(?:"effort":"(?!none")|"enabled":true)/.test(body ?? "");
      if (afford >= (thinks ? 500 : 100) && afford < room() && credits++ < 4) { setRoom(afford); continue; }
      const spent = isOR ? creditOf(r.status, src, msg, theirs) : null;
      if (spent) fail(new CreditError(spent === "key" ? CREDIT_LIMIT : spent === "account" ? NO_CREDITS : CREDIT_SAID + msg));
      const refused = r.status === 400 || r.status === 404 || r.status === 422;
      // (a longer reply than it can give, by itself or with what it was sent: asked for less, and less again)
      const next = ROOMS.find((n) => n < room());
      if (fits && (refused || r.status === 413) && tooLong(r.status, all)) {
        const less = fits.refused(body!, all);
        if (less) { body = less; continue; }
        if (less === "") fail(new Error(fits.small(body!, msg)));
      }
      if ((refused || r.status === 413) && next && /max_(completion_|output_|new_)?tokens|(maximum|max|model's) (context|output|completion)|context (length|window|size)|too many tokens/i.test(all)) { setRoom(next); continue; }
      // (an endpoint that refuses reasoning fields: asked once more without any of them, then its error stands)
      if (refused && !stripped && body && (/reason/i.test(msg) || /reasoning|thinking|effort/i.test(all)) && /"reasoning/.test(body)) { stripped = true; body = withoutReasoning(body); continue; }
      if (freeModel && (r.status === 429 || /rate.?limit/i.test(msg))) {
        const ra = Number(r.headers.get("retry-after"));
        const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : retryMs() * 2 ** freeTries;
        if (freeWaited + wait <= FREE_WAIT_MAX) { freeWaited += wait; freeTries++; await sleep(wait, init?.signal); continue; }
        fail(new FreeLimitError(FREE_LIMITED(who)));
      }
      if ((r.status >= 500 || r.status === 429 || /provider returned error|overloaded|timed? ?out|rate.?limit|too many requests/i.test(msg)) && tries++ < 4) { await sleep(retryMs() * 2 ** tries, init?.signal); continue; }
      fail(new Error(providerFailure(who, r.status, j ?? { error: { message: msg } }, attempts, performance.now() - t0)));
    }
  }) as typeof fetch;
}

/** A request body without reasoning fields: the top-level `reasoning`, and each message's `reasoning`,
 *  `reasoning_content` and `reasoning_details` (pi-ai writes a model's thinking back that way). */
export function withoutReasoning(body: string): string {
  try {
    const b = JSON.parse(body);
    if (b && typeof b === "object") {
      delete b.reasoning;
      if (Array.isArray(b.messages)) for (const m of b.messages) if (m && typeof m === "object") { delete m.reasoning; delete m.reasoning_content; delete m.reasoning_details; }
    }
    return JSON.stringify(b);
  } catch { return body; }
}

/** An OpenAI-compatible model (OpenRouter, any endpoint) as pi-ai's Model, with what the model takes (Caps, as our
 *  backends use them: the same reasoning settings), and OpenRouter's privacy routing (data_collection deny unless the
 *  person allowed it; zero data retention if asked). */
export function piOpenAI(o: { base: string; key: () => string; model: string; caps?: Caps; name?: string; label?: string; context?: number; openrouter?: boolean; privacy?: () => Privacy;
  /** OpenRouter's web search for this chat (on unless the person turned it off) */
  web?: () => boolean;
  /** how much it thinks, a level of its own (core-backends.ts levelsOf) */
  think?: string | null;
  /** the chat's name, for OpenRouter to keep it with one provider */
  chat?: string;
  /** it takes pictures */
  sees?: boolean }): PiSpec {
  const base = o.base.replace(/\/+$/, ""), isOR = o.openrouter ?? base === OR;
  // (contextWindow 0: Pi leaves the reply's length alone, which fit.ts sets by what the request really holds)
  const model: Model<"openai-completions"> = {
    id: o.model, name: o.name ?? o.model, api: "openai-completions", provider: isOR ? "openrouter" : "endpoint", baseUrl: base,
    reasoning: false, input: o.sees ? ["text", "image"] : ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 0, maxTokens: 4096,
    compat: { maxTokensField: "max_tokens", supportsStore: false, supportsDeveloperRole: false, supportsStrictMode: false },
  } as Model<"openai-completions">;
  const api = openAICompletionsApi();
  const reasoning = reasoningOf(o.caps, o.think ?? null);
  let last: string | null = null;
  // (web search: OpenRouter only; at most WEB_TURN_MAX searches a turn, then the tool isn't offered again in it)
  let turnSearches = 0;
  const webNow = () => isOR && !!o.web?.() && turnSearches < WEB_TURN_MAX;
  const f = ourFetch((o.label ?? o.name ?? o.model).split(" · ")[0], isOR, o.privacy, (m) => (last = m),
    (body) => {
      // (the pictures of the request that was answered: one in the history can be sent again on each step, a tool can add one,
      //  and fit.ts leaves some out)
      if (isOR) spec.pictures = body?.match(/"type":"image_url"/g)?.length ?? 0;
      const thought = thoughtTap((t) => spec.onThought?.(t)), at = performance.now(), credit = (ev: any) => { const w = isOR ? failedInStream(ev, (o.label ?? o.name ?? o.model).split(" · ")[0], performance.now() - at) : Number(ev?.error?.code) === 401 ? "the endpoint: the key was refused (401)" : null; if (w) last = scrubSecrets(w, [o.key()]); }, web = body && body.includes('"openrouter:web_search"') ? webTap((w) => { turnSearches += w.searches; spec.searches = w.searches; spec.onWeb?.(w); }) : null;
      return (ev) => { if (isOR && ev?.usage) spec.charged = chargedOf(ev.usage) ?? spec.charged; web?.(ev); thought(ev); if (ev?.error) credit(ev); };
    }, () => !o.key(), (on) => spec.onHold?.(on),
    fitter({ name: `${o.chat ?? ""}|${base}|${o.model}`, window: o.context ?? o.caps?.window, opening: () => spec.opening, fitted: (left) => spec.onFitted?.(left) }));
  const spec: PiSpec = {
    label: `${o.label ?? `${isOR ? "OpenRouter" : base} ${o.model}`}`, model, thinking: "off",
    failure: () => last,
    stream: ({ maxTokens, temperature }) => (m, ctx, opts) => { last = null; spec.searches = spec.charged = undefined; spec.pictures = 0; return api.streamSimple(m, ctx, {
      ...opts, apiKey: o.key() || "none", temperature, maxTokens, maxRetries: 0, fetch: f, identity: null as any,
      // (the request as our backend sends it: how much it thinks, OpenRouter's usage with its cost and
      //  its provider routing by the chat's data policy)
      onPayload: (p: any) => {
        return { ...p, ...(reasoning ? { reasoning } : {}), ...(isOR ? { usage: { include: true }, ...(o.chat ? { session_id: o.chat } : {}) } : {}), ...(o.privacy ? { provider: providerOf(o.privacy()) } : {}),
          ...(webNow() ? { tools: [...(Array.isArray(p.tools) ? p.tools : []), WEB_TOOL], max_tool_calls: WEB_TURN_MAX - turnSearches } : {}) };
      },
    }); },
    webTurn: () => { turnSearches = 0; },
  };
  return spec;
}

/** A ToolSpec (as our harness tells the model a tool) as a JSON Schema for a native tool call. */
const paramsOf = (t: ToolSpec) => ({ type: "object", properties: t.args, required: t.required, additionalProperties: false });
const textOf = (m: AssistantMessage) => m.content.filter((c): c is { type: "text"; text: string } => c.type === "text").map((c) => c.text).join("").trim();
const clip = (s: string) => (s.length > RESULT_MAX ? s.slice(0, RESULT_MAX) + `\n[... cut: ${s.length - RESULT_MAX} more characters]` : s);
/** What an empty reply is answered with, once. */
export const EMPTY_NUDGE = "Your last reply was empty. Reply to the person now: call a tool if you still need one, or give your answer.";
export const ONE_LEFT = "You have one reply left: give your final answer now.";
export const TEXT_CALL_NUDGE = "Your last reply was a tool call written as text, not a call: it has been run for you. Now reply to the person in plain words (or call a tool the proper way).";
/** A reply whose whole text is a tool call written as JSON (gpt-oss does this, e.g. {"turn_meta": {...}} or
 *  {"name": "write", "arguments": {...}}): the tool and its arguments, if the tool is one of `names`; else null. */
export function textToolCall(text: string, names: Set<string>): { name: string; args: Record<string, unknown> } | null {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  if (!t.startsWith("{") || !t.endsWith("}") || t.length > 20000) return null;
  let v: any;
  try { v = JSON.parse(t); } catch { return null; }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const obj = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
  for (const [nk, ak] of [["name", "arguments"], ["tool", "args"], ["name", "args"], ["tool", "arguments"]] as const)
    if (typeof v[nk] === "string" && names.has(v[nk])) { const a = typeof v[ak] === "string" ? (() => { try { return JSON.parse(v[ak]); } catch { return null; } })() : v[ak]; const args = obj(a ?? {}); if (args) return { name: v[nk], args }; }
  const keys = Object.keys(v);
  if (keys.length === 1 && names.has(keys[0]) && obj(v[keys[0]])) return { name: keys[0], args: v[keys[0]] };
  return null;
}

export type PiRunOpts = Omit<RunOpts, "steer"> & {
  /** the pictures of the person's message (none for a model that can't see) */
  pictures?: Pic[];
  /** what the person added since the last step, each with its pictures */
  steer?: () => Added[] | Promise<Added[]>;
  /** each piece of the model's text as it streams (the chat's message), by the model turn it is in */
  onText?: (turn: number, delta: string) => void;
  /** each piece of what the model thinks, as it streams (where it lets it be seen) */
  onThink?: (turn: number, delta: string) => void;
  /** the text streamed for that model turn is taken back (it was a tool call written as text, run for it instead) */
  onRetract?: (turn: number) => void;
  /** the chat's own Pi transcript so far (its tool calls and results too), in place of `history` (final answers only) */
  session?: AgentMessage[];
  /** (with no step cap) the same tool call, identical arguments, REPEAT_PAUSE times in a row: asked before it runs
   *  again (true: go on, counted afresh; false: the call isn't run and the run ends, "aborted") */
  onRepeat?: (tool: string, times: number) => Promise<boolean>;
  /** (the same) two, three or four calls going round, each with the same result every time, CIRCLE_STOP times over: asked
   *  before they go round again, as onRepeat is */
  onCircle?: (tools: string[], times: number) => Promise<boolean>;
  /** where the model is: waiting for its first token, streaming, or a tool running (the Working line's live figures) */
  onPhase?: (phase: "waiting" | "streaming" | "tool") => void;
  /** characters the model streamed (text, thinking or a tool call's arguments), as they come */
  onDelta?: (chars: number) => void;
  /** a model turn's tokens and, from its timing, how fast it read (to its first token) and wrote (after it) */
  onSpeed?: (s: { input: number; output: number; prefillMs: number; decodeMs: number }) => void;
  /** what a request used, as soon as it's over, however it ended (meters.mjs's words for it): its cost only when the
   *  provider says it */
  onUse?: (u: { input_tokens: number; output_tokens: number; cache_read_tokens?: number; cache_write_tokens?: number; thinking_tokens?: number; pictures?: number; searches?: number; cost_usd?: number }) => void;
};
/** The person's words sent while a turn runs, and the pictures they show. */
export type Added = { text: string; pictures?: Pic[] };
/** How many identical calls in a row pause a run with no step cap (William, Dec 20: one cheap guard, never a silent end). */
export const REPEAT_PAUSE = 5;
/** …and how many times over the same two, three or four calls, each with the same result every time (more than of one call:
 *  the model may be waiting for something). */
export const CIRCLE_STOP = 10;
/** The last calls of a run, each with its result. `next`: the calls it goes round, if call `k` is the next of them. */
function circling() {
  let lately: { k: string; tool: string; r: string[] }[] = [];
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  return {
    add(k: string, tool: string, r: string[]) { lately.push({ k, tool, r }); if (lately.length > 4 * CIRCLE_STOP) lately.shift(); },
    next(k: string): string[] | null {
      for (let p = 2; p <= 4; p++) {
        const l = lately.slice(-p * CIRCLE_STOP);
        if (l.length === p * CIRCLE_STOP && l[0].k === k && l.every((x, i) => x.k === l[i % p].k && same(x.r, l[i % p].r))) return l.slice(0, p).map((x) => x.tool);
      }
      return null;
    },
    clear() { lately = []; },
  };
}
/** A run's Pi transcript (the system message aside): what the next turn of the same chat is given as `session`. */
export type PiRunResult = RunResult & { session: AgentMessage[];
  /** its last reply ended at the longest it may be: with words so far, or with thinking alone */
  cut?: "text" | "thinking" };

/** Runs `prompt` on Pi's Agent with our tools (specs: the toolset's, without "final": the answer is the model's text). */
/** How long the model waits for a call it wrote as text (ms). */
const TEXT_RUN_MS = 3000;
export async function runAgentPi(spec: PiSpec, tools: Tools, prompt: string, o: PiRunOpts & { specs: ToolSpec[]; system: string }): Promise<PiRunResult> {
  const t0 = performance.now();
  const steps: Step[] = [], errors: string[] = [], providers: string[] = [];
  let tokensIn = 0, tokensOut = 0, cost = 0, answer: string | null = null, stop: RunResult["stop"] = "cap", calls = 0, nudged = false, textCalls = 0;
  // (the tools a call written as text is run for: only those that change nothing (read, ls…); a write or an edit written
  //  as text is the model's words (a JSON example the person asked for, say), shown as its answer, never run)
  const toolNames = new Set(o.specs.filter((t) => t.name !== "final" && !t.changes).map((t) => t.name));
  const byId = new Map<string, Step>(), textRuns: ((r: ToolOut) => void)[] = [];
  // (the same call failing again and again (the same tool and arguments): after the third time, the run ends ("stuck",
  //  as our harness's guard ends it), rather than spending the rest of the step cap on it)
  const failing = new Map<string, number>();
  let stuck = false;
  const callKey = (tool: string, args: unknown) => tool + " " + JSON.stringify(args ?? {}).replace(/\s+/g, " ");
  // (the calls in a row that are the same call, for onRepeat; the person's "Stop" there ends the run)
  let lastKey = "", streak = 0, repeatStopped = false;
  const rounds = circling();
  const notRun = () => { repeatStopped = true; agent.abort(); return { content: [{ type: "text" as const, text: "Not run: the person stopped the run." }], details: { images: [] as string[] }, isError: true }; };
  const agentTools: AgentTool<any>[] = o.specs.filter((t) => t.name !== "final").map((t) => ({
    name: t.name, label: t.name, description: t.doc, parameters: paramsOf(t), executionMode: "sequential",
    async execute(_id: string, params: Record<string, unknown>, signal?: AbortSignal) {
      o.onPhase?.("tool");
      const k = callKey(t.name, params);
      if (k === lastKey) streak++; else { lastKey = k; streak = 1; }
      if (o.onRepeat && streak >= REPEAT_PAUSE) {
        const go = await o.onRepeat(t.name, streak).catch(() => false);
        if (!go || o.signal.aborted) return notRun();
        streak = 0; rounds.clear();
      }
      const round = o.onCircle ? rounds.next(k) : null;
      if (round) {
        const go = await o.onCircle!(round, CIRCLE_STOP).catch(() => false);
        if (!go || o.signal.aborted) return notRun();
        rounds.clear();
      }
      const r = await tools.call(t.name, params ?? {}, signal ?? o.signal).catch((e): ToolOut => ({ text: errText(e), isError: true }));
      if (o.onCircle) rounds.add(k, t.name, [r.text, ...(r.images ?? [])]);
      // (a failure says so first: an OpenAI-style tool message has no error flag, so the model learns it from the text)
      const seen = r.images?.length && spec.model.input.includes("image") ? toolPictures(r.images, typeof params?.path === "string" ? params.path : undefined, r.kept) : [];
      return { content: [{ type: "text", text: (r.isError ? "Error: " : "") + (clip(r.text) || "(no output)") }, ...seen], details: { images: r.images ?? [], ...(r.saved ? { saved: r.saved } : {}) }, ...(r.isError ? { isError: true } : {}) };
    },
  }));
  const msgOf = (role: "user" | "assistant", text: string): AgentMessage => role === "user" ? { role: "user", content: text, timestamp: Date.now() } as AgentMessage
    : { role: "assistant", content: [{ type: "text", text }], api: spec.model.api, provider: spec.model.provider, model: spec.model.id, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: Date.now() } as AgentMessage;
  // (our history's final answers are JSON steps: their answers' text)
  const history = (o.history ?? []).map((m: Msg) => msgOf(m.role === "user" ? "user" : "assistant", m.role === "user" ? m.content : (() => { try { const v = JSON.parse(m.content); return String(v?.args?.answer ?? m.content); } catch { return m.content; } })()));
  const system = o.identity ? `${o.identity}\n${o.system}` : o.system;
  const fit = newestPictures(spec.model.input.includes("image"));
  const agent = new Agent({
    initialState: { systemPrompt: system, model: spec.model, thinkingLevel: spec.thinking, tools: agentTools, messages: o.session ? o.session.filter((m) => (m as { role?: string }).role !== "system") : history },
    streamFn: spec.stream({ maxTokens: o.maxTokens, temperature: o.temperature }),
    toolExecution: "sequential",
    identity: null as any,
    transformContext: async (m: AgentMessage[]) => fit(m),
    finishTurn: async ({ message, toolResults }) => {
      if (message.stopReason === "error" || message.stopReason === "aborted") return;
      // (an empty reply: asked again once, with a nudge; a second one ends the run without an answer)
      const empty = !toolResults.length && !message.content.some((c) => c.type === "toolCall") && !textOf(message);
      // (not one that was all thinking, up to the longest it may be: the next would be too, and is paid for)
      if (empty && message.stopReason === "length") return { action: "end" };
      if (empty && !nudged && calls < o.maxSteps) { nudged = true; agent.steer({ role: "user", content: EMPTY_NUDGE, timestamp: Date.now() }); return { action: "continue" }; }
      // (a tool call written as text instead of made (gpt-oss: {"turn_meta": {...}} as its whole reply): never shown as
      //  the answer; the call is made for it (its result goes to the log), and the model is asked to go on, at most twice)
      const tc = !toolResults.length && !message.content.some((c) => c.type === "toolCall") ? textToolCall(textOf(message), toolNames) : null;
      if (tc && textCalls < 2 && calls < o.maxSteps && !o.signal.aborted) {
        textCalls++;
        answer = null;
        // (the text it streamed is taken back: it was a call, not words for the person)
        o.onRetract?.(calls);
        const s: Step = { turn: calls, raw: "", ms: 0, tool: tc.name, args: tc.args, note: "written as text: run for it" };
        steps.push(s); o.onCall?.(s);
        const got = (r: ToolOut) => { if (s.result) return; s.result = r; o.onStep?.(s); };
        const done = tools.call(tc.name, tc.args, o.signal).then(got, (e) => got({ text: errText(e), isError: true }));
        textRuns.push(got);
        // (what it gave goes to the model with the nudge; one that takes long: that it hasn't)
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([done, new Promise<void>((r) => { timer = setTimeout(r, TEXT_RUN_MS); })]).finally(() => clearTimeout(timer));
        const r = s.result, seen = r?.images?.length && spec.model.input.includes("image") ? toolPictures(r.images, typeof tc.args.path === "string" ? tc.args.path : undefined, r.kept) : [];
        const words = `${TEXT_CALL_NUDGE}\n${r ? `Its result${r.isError ? " (an error)" : ""}:\n${clip(r.text) || "(no output)"}` : "It hasn't answered yet, so you don't have its result: never guess it. Call the tool the proper way if you need it."}`;
        agent.steer({ role: "user", content: seen.length ? withPictures(words, seen) : words, timestamp: Date.now() } as AgentMessage);
        return { action: "continue" };
      }
      if (stuck) return { action: "end" };
      // (the step cap: as our harness, a model turn is a step; one turn before it, the same note ours gives)
      if (calls >= o.maxSteps) return { action: "end" };
      if (toolResults.length && calls === o.maxSteps - 1) agent.steer({ role: "user", content: ONE_LEFT, timestamp: Date.now() });
      for (const t of (await o.steer?.()) ?? []) agent.steer({ role: "user", content: t.pictures?.length ? withPictures(STEER + t.text, t.pictures) : STEER + t.text, timestamp: Date.now() } as AgentMessage);
      return undefined;
    },
  });
  spec.onThought = (t) => { o.onDelta?.(t.length); o.onThink?.(calls + 1, t); };
  const onAbort = () => agent.abort();
  o.signal.addEventListener("abort", onAbort);
  let turnStart = performance.now(), firstAt = 0, cut: PiRunResult["cut"];
  agent.subscribe((e: AgentEvent) => {
    if (e.type === "turn_start") { turnStart = performance.now(); firstAt = 0; o.onPhase?.("waiting"); }
    if (e.type === "message_update") {
      const ae = e.assistantMessageEvent as any;
      if (!firstAt && ae?.type !== "start") { firstAt = performance.now(); o.onPhase?.("streaming"); }
      if (typeof ae?.delta === "string" && ae.delta) o.onDelta?.(ae.delta.length);
    }
    if (e.type === "message_update" && (e.assistantMessageEvent as any).type === "thinking_delta") o.onThink?.(calls + 1, String((e.assistantMessageEvent as any).delta ?? ""));
    if (e.type === "message_update" && (e.assistantMessageEvent as any).type === "text_delta") o.onText?.(calls + 1, (e.assistantMessageEvent as any).delta);
    if (e.type === "message_end" && (e.message as AssistantMessage).role === "assistant") {
      const m = e.message as AssistantMessage;
      calls++;
      const u = m.usage;
      // (pi-ai's input excludes the cached part: the prompt's tokens are both, as our backends count them)
      const pin = (u?.input ?? 0) + (u?.cacheRead ?? 0) + (u?.cacheWrite ?? 0);
      // (its cost: OpenRouter's own word in the stream; pi-ai passes it on only when it also says whose key it was)
      const charged = spec.charged ?? (u?.cost?.totalFromProvider ? u.cost.total : undefined);
      tokensIn += pin; tokensOut += u?.output ?? 0; cost += charged ?? 0;
      // (pi-ai writes 0 for the thinking and the cache a provider says nothing of: those are left out)
      if (pin || u?.output || spec.searches || charged !== undefined || (spec.pictures && m.stopReason !== "error" && m.stopReason !== "aborted")) o.onUse?.({
        input_tokens: u?.input ?? 0, output_tokens: u?.output ?? 0,
        ...(u?.cacheRead ? { cache_read_tokens: u.cacheRead } : {}), ...(u?.cacheWrite ? { cache_write_tokens: u.cacheWrite } : {}),
        ...(u?.reasoning ? { thinking_tokens: u.reasoning } : {}), ...(spec.searches ? { searches: spec.searches } : {}), ...(spec.pictures ? { pictures: spec.pictures } : {}), ...(charged !== undefined ? { cost_usd: charged } : {}),
      });
      if (m.stopReason !== "error" && m.stopReason !== "aborted") { const end = performance.now(), first = firstAt || end; o.onSpeed?.({ input: pin, output: u?.output ?? 0, prefillMs: first - turnStart, decodeMs: end - first }); }
      const usage: Usage = { prompt_tokens: pin, completion_tokens: u?.output, cost: charged };
      const ms = Math.round((m as any).durationMs ?? performance.now() - turnStart);
      const tcs = m.content.filter((c): c is ToolCall => c.type === "toolCall");
      const text = textOf(m);
      const raw = [text, ...tcs.map((c) => JSON.stringify({ tool: c.name, args: c.arguments }))].filter(Boolean).join("\n");
      if (m.stopReason === "error" || m.stopReason === "aborted") {
        // (the failure in our words, when our fetch said it; else Pi's)
        const why = spec.failure?.() ?? m.errorMessage ?? m.stopReason;
        const s: Step = { turn: calls, raw, ms, usage, error: why };
        steps.push(s); o.onStep?.(s);
        errors.push(`turn ${calls}: ${why}`);
        stop = m.stopReason === "aborted" || o.signal.aborted ? "aborted" : "error";
        return;
      }
      cut = !tcs.length && m.stopReason === "length" ? (text ? "text" : "thinking") : undefined;
      if (!tcs.length) {
        // (no tool call: the model's text is its answer; an empty one is asked again, once)
        const s: Step = { turn: calls, raw, ms, usage, tool: "final", args: { answer: text } };
        if (!text) { s.error = `an empty reply (${m.stopReason})`; s.note = cut ? "all of it thinking" : nudged ? "an empty reply again" : "an empty reply: asked again"; errors.push(`turn ${calls}: empty reply (${m.stopReason})`); }
        else { answer = text; stop = "final"; }
        steps.push(s); o.onStep?.(s);
        return;
      }
      if (text) { answer = null; stop = "cap"; }
      tcs.forEach((c, i) => {
        const s: Step = { turn: calls, raw: i === 0 ? raw : "", ms: i === 0 ? ms : 0, ...(i === 0 ? { usage } : {}), thought: text || undefined, tool: c.name, args: c.arguments as Record<string, unknown> };
        if (c.argumentsError) s.error = c.argumentsError.slice(0, 300);
        byId.set(c.id, s); steps.push(s);
      });
    }
    if (e.type === "tool_execution_start") { const s = byId.get(e.toolCallId); if (s) { (s as any)._t = performance.now(); o.onCall?.(s); } }
    if (e.type === "tool_execution_end") {
      const s = byId.get(e.toolCallId);
      if (s) {
        const r = e.result as { content?: { type: string; text?: string }[]; details?: { images?: string[]; saved?: string[] } };
        const text = (r?.content ?? []).map((c) => (c.type === "text" ? c.text : "")).join("\n");
        s.toolMs = Math.round(performance.now() - ((s as any)._t ?? performance.now())); delete (s as any)._t;
        s.result = { text, ...(e.isError ? { isError: true } : {}), ...(r?.details?.images?.length ? { images: r.details.images } : {}), ...(r?.details?.saved ? { saved: r.details.saved } : {}) };
        if (e.isError) {
          errors.push(`turn ${s.turn}: ${s.tool} failed`);
          const k = callKey(s.tool!, s.args), n = (failing.get(k) ?? 0) + 1;
          failing.set(k, n);
          if (n >= 3) stuck = true;
        }
        o.onStep?.(s);
      }
    }
  });
  // (stopped before it began, while its folder was looked at or its model loaded: nothing sent)
  if (!o.signal.aborted) try { await (o.pictures?.length ? agent.prompt({ role: "user", content: withPictures(prompt, o.pictures), timestamp: Date.now() } as AgentMessage) : agent.prompt(prompt)); } catch (e) { errors.push(errText(e)); stop = o.signal.aborted ? "aborted" : "error"; }
  finally { o.signal.removeEventListener("abort", onAbort); }
  // (the calls it wrote as text: their rows done before the turn is; one that still hasn't answered says so, and holds up
  //  neither the turn nor what waits for its end)
  for (const got of textRuns) got({ text: "It didn't answer.", isError: true });
  fit.over(agent.state.messages);
  if (o.signal.aborted || repeatStopped) stop = "aborted";
  else if (stuck && stop === "cap") { stop = "stuck"; errors.push("stopped after the same failing call three times"); }
  if (stop === "cap") errors.push(answer === null && calls < o.maxSteps ? "ended without an answer" : `no final answer in ${o.maxSteps} turns`);
  return { answer, stop, steps, turns: calls, tokensIn, tokensOut, prefillTps: null, decodeTps: null, cost, providers, errors, wallMs: Math.round(performance.now() - t0), session: agent.state.messages.filter((m) => (m as { role?: string }).role !== "system"), ...(cut ? { cut } : {}) };
}

/** A chat's Pi transcript, kept with it: at most `chars` characters of it (JSON), whole exchanges dropped from the
 *  start (an exchange: from a person's message to the next one), so a tool call never loses its result. A person's
 *  message is as Pi records a prompt (its content a list of parts) or as a history's (a string); a steer ("The person
 *  adds …") or one of our own nudges is in the middle of an exchange, never where one starts. */
export const userTextOf = (m: AgentMessage): string | null => {
  const x = m as { role?: string; content?: unknown };
  if (x.role !== "user") return null;
  if (typeof x.content === "string") return x.content;
  return Array.isArray(x.content) ? x.content.map((c) => (c && typeof c === "object" && (c as { type?: unknown }).type === "text" ? String((c as { text?: unknown }).text ?? "") : "")).join("") : null;
};
/** A transcript as it's kept once its turn is over: without what the model thought, which only that turn's steps needed. */
export const withoutThought = (s: AgentMessage[]): AgentMessage[] => s.map((m) => {
  const x = m as { role?: string; content?: unknown };
  return x.role === "assistant" && Array.isArray(x.content) && x.content.some((c) => c?.type === "thinking") ? { ...m, content: x.content.filter((c) => c?.type !== "thinking") } as AgentMessage : m;
});
const NOT_A_START = { has: (t: string) => t === EMPTY_NUDGE || t === ONE_LEFT || t.startsWith(TEXT_CALL_NUDGE) };
/** How a steer (the person's words sent while the turn runs) starts, as the model is told it. */
const STEER = "The person adds, while you work: ";
export const isSteer = (t: string) => t.startsWith(STEER);
/** A note of ours, told the model as the person's. */
export const isOurs = (t: string) => NOT_A_START.has(t);
/** Whether a message is where an exchange starts: the person's, no steer and no nudge of ours. */
export const startsExchange = (m: AgentMessage) => { const t = userTextOf(m); return t !== null && !t.startsWith(STEER) && !NOT_A_START.has(t); };
export function trimSession(s: AgentMessage[], chars = 60_000): AgentMessage[] {
  let out = s;
  while (JSON.stringify(out).length > chars) {
    const next = out.findIndex((m, i) => i > 0 && startsExchange(m));
    if (next <= 0) return [];
    out = out.slice(next);
  }
  return out;
}

// ---- WebLLM (or any of our backends) as a Pi provider: each turn one JSON step by grammar, as a native tool call
const FINAL: ToolSpec = { name: "final", args: { answer: { type: "string" } }, required: ["answer"], doc: "the end: your answer to the person" };
/** A pi-ai stream function over our Backend: the transcript (system prompt, declared tools, user / assistant /
 *  toolResult messages) said in our JSON turn format, the reply decoded by the step schema, given back to Pi as a
 *  toolCall (or the answer's text). An invalid reply is asked again, twice, with the reason. */
export type JsonStepOpts = {
  /** each reply of the backend (its usage: a WebLLM model's own prefill and decode speeds) */
  onReply?: (r: Reply) => void;
  /** tool results kept whole: the last N; older ones cut to a line (a small context: a model on this browser's GPU) */
  keepResults?: number;
  /** the whole request at most about this many characters: older results, then older messages, cut first */
  budgetChars?: number;
};
/** What introduces the person's new message after the earlier conversation said as one block (a chat that changed
 *  models, open-model.ts): from it on is the current request, which fitMsgs never cuts. */
export const NEW_MESSAGE = "The person's new message:\n";
/** What ends a clone's summary of the chat it came from, before what its own chat said: fitMsgs keeps the summary and
 *  cuts what's between, while there's room for it. */
export const SUMMARY_END = "\n\n---\n(That was the other chat. This chat starts here.)\n\n";
/** The transcript as our backend's messages, fitted: tool results but the last `keep` cut to their first line, then,
 *  over `budget` characters, older turns shortened, then left out, oldest first. `current`: the index of the person's
 *  latest message (default: the last user message that isn't a tool result). The system prompt and the current request
 *  (that message, or its part from NEW_MESSAGE on) are never cut: a request is over its budget only if those two alone
 *  are. The person's local time is kept in the newest message that has it: an older one's is room for the chat. */
export function fitMsgs(msgs: Msg[], keep = Infinity, budget = Infinity, current?: number): Msg[] {
  const mine = msgs.map((m) => m.role === "user" && !/^Result of /.test(m.content) && withoutTime(m.content) !== m.content), last = mine.lastIndexOf(true);
  const out = msgs.map((m, i) => ({ ...m, ...(mine[i] && i !== last ? { content: withoutTime(m.content) } : {}) }));
  const results = out.map((m, i) => (m.role === "user" && /^Result of /m.test(m.content) ? i : -1)).filter((i) => i >= 0);
  for (const i of results.slice(0, Math.max(0, results.length - keep))) {
    if (i === current) continue;
    out[i].content = out[i].content.replace(/(Result of [^\n]*:\n)([\s\S]*)/g, (_x, head: string, body: string) => body.length > 300 ? `${head}${body.slice(0, 300)}… [older result cut]` : head + body);
  }
  const size = () => out.reduce((a, m) => a + m.content.length, 0);
  if (size() <= budget) return out;
  let cur = current ?? out.findLastIndex((m, i) => i > 0 && m.role === "user" && !/^Result of /.test(m.content));
  if (cur < 1 || cur >= out.length) cur = out.length - 1;
  // (room kept for the note that says steps were left out)
  const NOTE = 70;
  let dropped = 0;
  const over = () => size() + (dropped ? NOTE : 0) - budget;
  // 1. the other messages but the last, shortened to their start
  for (let i = 1; i < out.length - 1 && over() > 0; i++) {
    if (i !== cur && out[i].content.length > 200) out[i].content = `${out[i].content.slice(0, 200)}… [cut to fit the model's context]`;
  }
  // 2. the turns before the current message left out, oldest first (an answer whose question is gone goes with it)
  while (cur > 1 && over() > 0) { out.splice(1, 1); cur--; dropped++; }
  while (dropped && cur > 1 && out[1].role === "assistant") { out.splice(1, 1); cur--; dropped++; }
  // 3. the earlier conversation said before the new message, in the current message: kept to its newest part
  if (over() > 0) {
    const c = out[cur].content, k = c.lastIndexOf(NEW_MESSAGE);
    if (k > 0) {
      // (a clone's summary at its start: kept whole when what's after it gives the room)
      const e = c.indexOf(SUMMARY_END), end = e + SUMMARY_END.length, at = e > 0 && end <= k && k - end >= over() + 70 ? end : 0;
      const head = c.slice(at, k), n = Math.max(0, head.length - over() - 60);
      out[cur] = { ...out[cur], content: `${c.slice(0, at)}${n > 0 ? `[earlier part cut to fit the model's context] …${head.slice(head.length - n)}` : "[the earlier conversation left out to fit the model's context]\n\n"}${c.slice(k)}` };
    }
  }
  // 4. this turn's steps after the current message, but the last, left out, oldest first
  while (out.length - 1 > cur + 1 && over() > 0) { out.splice(cur + 1, 1); dropped++; }
  if (dropped) out[1] = { ...out[1], content: `[${dropped} earlier step${dropped === 1 ? "" : "s"} left out to fit the model's context]\n\n${out[1].content}` };
  // 5. still over: the other messages kept to their newest part (the last, a step's, to its start and end); never the
  //    system prompt or the current request
  for (let i = 1; i < out.length && size() > budget; i++) {
    if (i === cur) continue;
    const c = out[i].content, n = Math.max(200, c.length - (size() - budget) - 60);
    if (n >= c.length) continue;
    out[i] = { ...out[i], content: i === out.length - 1 ? `${c.slice(0, Math.floor(n / 2))}… [cut to fit the model's context] …${c.slice(c.length - Math.ceil(n / 2))}` : `[earlier part cut to fit the model's context] …${c.slice(c.length - n)}` };
  }
  return out;
}
export function jsonStepStreamFn(backend: Backend, o: { maxTokens: number; temperature?: number } & JsonStepOpts): StreamFn {
  let n = 0;
  return (model, ctx, opts) => {
    const out = createAssistantMessageEventStream();
    const msg = (content: AssistantMessage["content"], stopReason: AssistantMessage["stopReason"], usage: Usage, errorMessage?: string): AssistantMessage => ({
      role: "assistant", content, api: model.api, provider: model.provider, model: model.id, stopReason, timestamp: Date.now(), ...(errorMessage ? { errorMessage } : {}),
      usage: { input: usage.prompt_tokens ?? 0, output: usage.completion_tokens ?? 0, cacheRead: 0, cacheWrite: 0, totalTokens: (usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0), cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: usage.cost ?? 0, totalFromProvider: usage.cost !== undefined } },
    } as AssistantMessage);
    void (async () => {
      const tools = getCurrentTools(ctx.messages);
      const specs: ToolSpec[] = [...tools.map((t) => { const p = t.parameters as { properties?: Record<string, object>; required?: string[] }; return { name: t.name, args: p.properties ?? {}, required: p.required ?? [], doc: t.description }; }), FINAL];
      const system = `${getCurrentSystemPrompt(ctx.messages)}\n\nEvery reply is ONE JSON object, one tool call or the final answer:\n{"thought": "<one short sentence>", "tool": "<tool name>", "args": {...}}\nTools:\n${specs.map((t) => `- ${sig(t)}: ${t.doc}.`).join("\n")}`;
      const msgs: Msg[] = [{ role: "system", content: system }];
      const say = (role: Msg["role"], content: string) => { const last = msgs.at(-1)!; if (last.role === role && role === "user") last.content += "\n\n" + content; else msgs.push({ role, content }); };
      // (the person's latest message: its index, kept whole when the history is fitted to a small context; what they add
      //  while the turn runs goes with it, so both are kept; our own notes ("one reply left") are never it)
      let current = -1;
      for (const m of ctx.messages) {
        if (m.role === "user") {
          const words = typeof m.content === "string" ? m.content : m.content.map((c) => (c.type === "text" ? c.text : "[a picture]")).join("\n");
          if (words.startsWith(STEER) && current > 0) { msgs[current].content += "\n\n" + words; continue; }
          say("user", words);
          if (!NOT_A_START.has(words)) current = msgs.length - 1;
        }
        else if (m.role === "assistant") {
          const tc = m.content.find((c): c is ToolCall => c.type === "toolCall");
          const text = m.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join("");
          say("assistant", JSON.stringify(tc ? { thought: text, tool: tc.name, args: tc.arguments } : { thought: "", tool: "final", args: { answer: text } }));
        } else if (m.role === "toolResult") say("user", `Result of ${m.toolName}${m.isError ? " (error)" : ""}:\n${m.content.map((c) => (c.type === "text" ? c.text : "[a picture]")).join("\n")}`);
      }
      const usage: Usage = { prompt_tokens: 0, completion_tokens: 0 };
      try {
        for (let tries = 0; ; tries++) {
          const r = await backend.chat(o.keepResults !== undefined || o.budgetChars !== undefined ? fitMsgs(msgs, o.keepResults, o.budgetChars, current > 0 ? current : undefined) : msgs, { schema: stepSchema(specs), maxTokens: Math.max(o.maxTokens, opts?.maxTokens ?? 0), temperature: o.temperature ?? 0, signal: opts?.signal ?? new AbortController().signal });
          usage.prompt_tokens! += r.usage?.prompt_tokens ?? 0; usage.completion_tokens! += r.usage?.completion_tokens ?? 0;
          // Only a charge reported for every attempt is the cost of the whole step. A reported zero counts too.
          const c = r.usage?.cost;
          usage.cost = c !== undefined && Number.isFinite(c) && c >= 0 && (!tries || usage.cost !== undefined) ? (usage.cost ?? 0) + c : undefined;
          o.onReply?.(r);
          const p = parseStep(r.content, specs);
          if ("error" in p) { if (tries < 2) { msgs.push({ role: "assistant", content: r.content }, { role: "user", content: p.error }); continue; } throw new Error(`no valid step: ${p.error}`); }
          const thought = p.thought ?? "";
          if (p.tool === "final") {
            const text = String(p.args.answer ?? "");
            const m = msg([{ type: "text", text }], "stop", usage);
            out.push({ type: "start", partial: m });
            out.push({ type: "text_start", contentIndex: 0, partial: m }); out.push({ type: "text_delta", contentIndex: 0, delta: text, partial: m }); out.push({ type: "text_end", contentIndex: 0, content: text, partial: m });
            out.push({ type: "done", reason: "stop", message: m }); out.end(m);
            return;
          }
          const call: ToolCall = { type: "toolCall", id: `js${++n}`, name: p.tool, arguments: p.args as any };
          // (the step's thought isn't said to the person as a message: a tool call's turn has no text)
          const m = msg([call], "toolUse", usage);
          out.push({ type: "start", partial: m });
          out.push({ type: "toolcall_start", contentIndex: 0, partial: m }); out.push({ type: "toolcall_end", contentIndex: 0, toolCall: call, partial: m });
          out.push({ type: "done", reason: "toolUse", message: m }); out.end(m);
          void thought;
          return;
        }
      } catch (e) {
        const aborted = !!opts?.signal?.aborted;
        const m = msg([], aborted ? "aborted" : "error", usage, errText(e));
        out.push({ type: "error", reason: aborted ? "aborted" : "error", error: m }); out.end(m);
      }
    })();
    return out;
  };
}
/** One of our backends as a PiSpec (WebLLM: localBackend(engine); an endpoint's model without tool calling). Its
 *  failures are the backend's own words (core-backends.ts), as Pi's error message. */
export function piOverBackend(backend: Backend, id: string, j: JsonStepOpts = {}): PiSpec {
  const model = { id, name: id, api: "json-step", provider: "sagebrush", baseUrl: "", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 32768, maxTokens: 4096 } as unknown as Model<any>;
  return { label: backend.label, model, thinking: "off", stream: (o) => jsonStepStreamFn(backend, { ...o, ...j }) };
}
