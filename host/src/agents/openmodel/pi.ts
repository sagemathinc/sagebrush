// The open models' agent loop: Pi's (@earendil-works/pi-agent-core's Agent: native tool calls, events, steering,
// abort), the model called through pi-ai's OpenAI-compatible API, with OUR tools, prompt notes and error words. Any
// OpenAI-compatible endpoint: OpenRouter, or the person's own (Ollama, LM Studio, vLLM, llama.cpp's server). No DOM.
//
// What Pi doesn't do and this adds:
//   - our requests: OpenRouter's data policy (providerOf), usage with its cost, the model's reasoning settings, and
//     OpenRouter's web search as a server tool (openrouter:web_search; at most WEB_TURN_MAX searches a turn);
//   - our fetch: a passing failure tried again (MAX_RETRIES, after 2, 4, 8, 16 s, or the provider's Retry-After, never
//     longer than RETRY_AFTER_MAX), a ":free" model's rate limit waited out briefly then said plainly, a reasoning
//     setting the endpoint refuses dropped, and every other failure in our words (words.ts);
//   - the loop's guards: the step cap (0: none) with its "one reply left" note; an empty reply asked again once; a tool
//     call written as text (gpt-oss) run for it, at most twice, with a nudge; the same failing call a third time, or
//     the same call REPEAT_STOP times in a row, ends the run ("stuck"), never a silent spin.
import { Agent, type AgentEvent, type AgentMessage, type AgentTool, type StreamFn } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, Model, ToolCall } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { CREDIT_LIMIT, errText, FREE_LIMITED, FREE_WAIT_MAX, MAX_RETRIES, NO_CREDITS, NO_PROVIDER, OPENROUTER, providerFailure, providerOf, retryMs, WordsError, type Privacy } from "./words.ts";
import { chargedOf } from "../../../../web/workspace/agent-chat/prices.ts";

/** A tool as the model is told it (its arguments as JSON Schema properties). */
export type ToolSpec = { name: string; args: Record<string, unknown>; required: string[]; doc: string;
  /** a call with other arguments than these comes to the tool too, which says what is wrong with it (else Pi refuses it) */
  loose?: boolean };
export type ToolOut = { text: string; isError?: boolean; /** why it ended, for its row, when its output doesn't begin with that */ why?: string };
export type Tools = { call(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolOut> };
/** One step of a run: a model turn's tool call (or its answer, tool "final"), and what it gave. */
export type Step = { turn: number; tool?: string; args?: Record<string, unknown>; thought?: string; result?: ToolOut; error?: string; note?: string };
export type RunStop = "final" | "cap" | "stuck" | "error" | "aborted";
/** `truncated`: the answer was cut off by the model's output limit (finish_reason "length"). */
export type RunResult = { answer: string | null; stop: RunStop; steps: Step[]; turns: number; tokensIn: number; tokensOut: number; cost: number; errors: string[]; session: AgentMessage[]; truncated?: boolean };
/** One model request's web searches: how many, the pages they gave, and the request's whole cost if OpenRouter said. */
export type WebUse = { searches: number; sources: { url: string; title: string }[]; cost: number | null };

/** What a model takes: its reasoning settings, and the most tokens a reply may need (a model that must reason). */
export type Caps = { reasoning?: Record<string, unknown>; maxTokens?: number };

export const WEB_TOOL = { type: "openrouter:web_search", parameters: { engine: "exa", max_results: 5 } };
export const WEB_TURN_MAX = 5;
/** The longest a provider's Retry-After is waited (a longer one: tried no more, said). */
export const RETRY_AFTER_MAX = 30_000;
/** How many identical calls in a row end a run (no person is asked on a host: the run ends, saying why). */
export const REPEAT_STOP = 5;
/** …and how many times over two, three or four calls, each with the same result every time: a model going in circles. (More
 *  of them than of one call: it may be waiting for something.) */
export const CIRCLE_STOP = 10;
/** How much of a run's transcript a request has at most, in characters of JSON (some 70,000 tokens), and what it's cut to
 *  then: well under it, so what's sent stays the same for many steps (a provider charges less for what it has just read).
 *  A model with less room says so: these are halved, and it's asked again. */
export const SENT_MAX = 240_000;
/** A free model's rate limit: at most this many waits, each at least FREE_MIN_WAIT (a test's shorter one: retryMs). */
export const FREE_TRIES = 8;
const FREE_MIN_WAIT = () => Math.min(1000, retryMs());

const sleep = (ms: number, signal?: AbortSignal | null) => new Promise<void>((res, rej) => {
  if (signal?.aborted) return rej(new DOMException("stopped", "AbortError"));
  const t = setTimeout(res, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); rej(new DOMException("stopped", "AbortError")); }, { once: true });
});

/** An SSE body passed through as it is, each event parsed on the way to `tap` (what a request's stream says of its web
 *  searches is known before its turn can end). */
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
    // (a line that never ends is cut: a stream can't grow this buffer without bound)
    if (buf.length > 1 << 20) buf = "";
  };
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctl) { try { buf += dec.decode(chunk, { stream: true }); lines(false); } catch {} ctl.enqueue(chunk); },
    flush() { try { buf += dec.decode(); lines(true); } catch {} },
  }));
}
/** What a request's stream says of its web searches: its url_citation annotations and its usage's server-tool count. */
export function webTap(done: (w: WebUse) => void): (ev: any) => void {
  const sources = new Map<string, string>();
  let sent = false;
  return (ev) => {
    for (const c of ev?.choices ?? []) for (const a of c?.delta?.annotations ?? c?.message?.annotations ?? []) {
      const u = a?.url_citation ?? a;
      if (a?.type === "url_citation" && typeof u?.url === "string" && /^https?:\/\//.test(u.url) && sources.size < 40 && !sources.has(u.url.slice(0, 500))) sources.set(u.url.slice(0, 500), String(u.title ?? "").slice(0, 200));
    }
    const us = ev?.usage;
    if (us && !sent) {
      sent = true;
      const searches = Number(us.server_tool_use_details?.web_search_requests) || 0;
      const cost = chargedOf(us) ?? null;
      if (searches > 0 || sources.size) done({ searches: Math.max(searches, sources.size ? 1 : 0), sources: [...sources].map(([url, title]) => ({ url, title })), cost });
    }
  };
}

/** A Retry-After header in ms: seconds, or an HTTP date; null if absent or unreadable (a negative wait is none). */
export function retryAfterMs(h: string | null, now = Date.now()): number | null {
  if (!h) return null;
  const n = Number(h);
  if (Number.isFinite(n)) return n > 0 ? n * 1000 : null;
  const t = Date.parse(h);
  return Number.isFinite(t) ? Math.max(0, t - now) : null;
}

/** The fetch our model requests go by (pi-ai gives it to the OpenAI SDK). */
function ourFetch(who: string, isOR: boolean, privacy: (() => Privacy) | undefined, said: (m: string) => void, tapOf?: (body: string | undefined) => ((ev: any) => void) | null): typeof fetch {
  return (async (url: RequestInfo | URL, init?: RequestInit) => {
    const t0 = performance.now();
    let body = typeof init?.body === "string" ? init.body : undefined, tries = 0, attempts = 0, freeWaited = 0, freeTries = 0, droppedReasoning = false;
    const freeModel = (() => { try { return /:free$/.test(String(JSON.parse(body ?? "{}")?.model ?? "")); } catch { return false; } })();
    // (the OpenAI SDK's own x-stainless-* headers dropped: nothing needs them, and an endpoint of the person's own
    //  (a proxy) may refuse them)
    const headers = new Headers(init?.headers);
    for (const k of [...headers.keys()]) if (/^x-stainless/i.test(k)) headers.delete(k);
    init = { ...init, headers };
    const fail = (e: Error): never => { said(e.message); throw e; };
    for (;;) {
      attempts++;
      const r = await fetch(url, { ...init, ...(body !== undefined ? { body } : {}) });
      if (r.ok) {
        const tap = tapOf?.(body);
        if (!tap || !r.body) return r;
        return new Response(tapSSE(r.body, tap), { status: r.status, statusText: r.statusText, headers: r.headers });
      }
      const j = await r.json().catch(() => null);
      const msg = String(j?.error?.message ?? j?.message ?? `HTTP ${r.status}`).slice(0, 400);
      const src = String(j?.error?.metadata?.limit_source ?? "");
      if (privacy && /data policy|privacy|data.collection|zero.data.retention|\bzdr\b/i.test(msg)) fail(new WordsError("no_provider", NO_PROVIDER));
      if ((r.status === 402 || r.status === 403) && (src === "openrouter_key_limit" || (r.status === 402 && !src && /key limit|credit limit/i.test(msg)))) fail(new WordsError("credit_limit", CREDIT_LIMIT));
      if (r.status === 402 && (src === "openrouter_credits" || (!src && /insufficient credits|more credits/i.test(msg)))) fail(new WordsError("credit_limit", NO_CREDITS));
      if (r.status === 401) fail(new WordsError("key_refused", `${isOR ? "OpenRouter" : "the endpoint"}: the key was refused (401)`));
      const refused = r.status === 400 || r.status === 404 || r.status === 422;
      // (a reasoning setting the endpoint refuses: dropped, once; only if the request has one, never by its prompt's words)
      if (refused && body && !droppedReasoning && /reason/i.test(msg)) {
        let b: any = null;
        try { b = JSON.parse(body); } catch {}
        if (b && typeof b === "object" && Object.hasOwn(b, "reasoning")) { delete b.reasoning; body = JSON.stringify(b); droppedReasoning = true; continue; }
      }
      const after = retryAfterMs(r.headers.get("retry-after"));
      if (freeModel && (r.status === 429 || (r.status >= 500 && /rate.?limit/i.test(msg)))) {
        // (at least a second between tries, and at most FREE_TRIES of them, whatever Retry-After says)
        const wait = Math.max(after ?? retryMs() * 2 ** freeTries, FREE_MIN_WAIT());
        if (freeTries < FREE_TRIES && freeWaited + wait <= FREE_WAIT_MAX) { freeWaited += wait; freeTries++; await sleep(wait, init?.signal); continue; }
        fail(new WordsError("free_rate_limited", FREE_LIMITED(who)));
      }
      // (tried again only for a passing failure by its status (5xx, 429, 408) or OpenRouter's in-flight budget, never by
      //  a message's words; a wait asked for that's longer than RETRY_AFTER_MAX isn't waited)
      if ((r.status >= 500 || r.status === 429 || r.status === 408 || src === "openrouter_in_flight_budget") && tries < MAX_RETRIES && (after === null || after <= RETRY_AFTER_MAX)) {
        tries++;
        await sleep(after ?? retryMs() * 2 ** tries, init?.signal);
        continue;
      }
      fail(new Error(providerFailure(who, r.status, j ?? { error: { message: msg } }, attempts, performance.now() - t0)));
    }
  }) as typeof fetch;
}

/** How a run's model is called: pi-ai's Model, how a turn streams, and the last request's failure in our words. */
export type PiSpec = { model: Model<any>; stream(o: { maxTokens: number; temperature: number }): StreamFn; failure(): string | null; onWeb?: (w: WebUse) => void; webTurn(): void; /** what the last request cost the person, if OpenRouter said */ charged?: number };

/** An OpenAI-compatible model (OpenRouter, an endpoint of the person's) as a PiSpec. */
export function piOpenAI(o: { base: string; key: () => string; model: string; name?: string; caps?: Caps; context?: number; privacy?: () => Privacy; web?: () => boolean; openrouter?: boolean }): PiSpec {
  const base = o.base.replace(/\/+$/, ""), isOR = o.openrouter ?? base === OPENROUTER;
  const model = {
    id: o.model, name: o.name ?? o.model, api: "openai-completions", provider: isOR ? "openrouter" : "endpoint", baseUrl: base,
    reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: o.context ?? 131072, maxTokens: 4096,
    compat: { maxTokensField: "max_tokens", supportsStore: false, supportsDeveloperRole: false, supportsStrictMode: false },
  } as Model<"openai-completions">;
  const api = openAICompletionsApi();
  let last: string | null = null, turnSearches = 0;
  const webNow = () => isOR && !!o.web?.() && turnSearches < WEB_TURN_MAX;
  const f = ourFetch(o.name ?? o.model, isOR, o.privacy, (m) => (last = m),
    (body) => { const web = body?.includes('"openrouter:web_search"') ? webTap((w) => { turnSearches += w.searches; spec.onWeb?.(w); }) : null; return isOR ? (ev) => { if (ev?.usage) spec.charged = chargedOf(ev.usage) ?? spec.charged; web?.(ev); } : web; });
  const spec: PiSpec = {
    model, failure: () => last, webTurn: () => { turnSearches = 0; },
    stream: ({ maxTokens, temperature }) => (m, ctx, opts) => {
      last = null; spec.charged = undefined;
      return api.streamSimple(m, ctx, {
        ...opts, apiKey: o.key() || "none", temperature, maxTokens: Math.max(maxTokens, o.caps?.maxTokens ?? 0), maxRetries: 0, fetch: f, identity: null as any,
        onPayload: (p: any) => ({
          ...p, ...(o.caps?.reasoning ? { reasoning: o.caps.reasoning } : {}), ...(isOR ? { usage: { include: true } } : {}), ...(o.privacy ? { provider: providerOf(o.privacy()) } : {}),
          ...(webNow() ? { tools: [...(Array.isArray(p.tools) ? p.tools : []), WEB_TOOL], max_tool_calls: WEB_TURN_MAX - turnSearches } : {}),
        }),
      });
    },
  };
  return spec;
}

const paramsOf = (t: ToolSpec) => ({ type: "object", properties: t.args, required: t.required, additionalProperties: t.loose === true });
const textOf = (m: AssistantMessage) => m.content.filter((c): c is { type: "text"; text: string } => c.type === "text").map((c) => c.text).join("").trim();
/** what a tool result gives the model at most (tools.ts keeps its outputs under it, their notes included) */
const RESULT_MAX = 10_000;
const clip = (s: string) => (s.length > RESULT_MAX ? s.slice(0, RESULT_MAX) + `\n[... cut: ${s.length - RESULT_MAX} more characters]` : s);
export const EMPTY_NUDGE = "Your last reply was empty. Reply to the person now: call a tool if you still need one, or give your answer.";
export const TEXT_CALL_NUDGE = "Your last reply was a tool call written as text, not a call: it has been run for you. Now reply to the person in plain words (or call a tool the proper way).";
export const LAST_REPLY = "You have one reply left: give your final answer now.";
export const STEER_PREFIX = "The person adds, while you work: ";
/** What stands in a transcript for steps cut away. */
export const STEPS_CUT = "[Earlier steps of this work were left out here, to make room. What they changed is as they left it.]";
const TOO_LONG = /context (?:length|window|size)|maximum context|too many (?:input )?tokens|prompt is too long|exceeds? the (?:model's )?(?:maximum|context)/i;

/** A reply whose whole text is a tool call written as JSON, in one of the explicit forms models use for it: gpt-oss's
 *  {"turn_meta": {...}}, or {"name"|"tool": "write", "arguments"|"args": {...} or its JSON text}. Its tool must be one
 *  of `tools` (name -> its argument names), and every argument one of that tool's: an ordinary JSON answer (say
 *  {"name": "ls", "description": "lists files"}) is never taken for a call. Else null. */
export function textToolCall(text: string, tools: Map<string, Set<string>>): { name: string; args: Record<string, unknown> } | null {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  if (!t.startsWith("{") || !t.endsWith("}") || t.length > 20000) return null;
  let v: any;
  try { v = JSON.parse(t); } catch { return null; }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const obj = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
  const fits = (name: string, args: Record<string, unknown>) => { const known = tools.get(name); return !!known && Object.keys(args).every((k) => known.has(k)); };
  const keys = Object.keys(v);
  const nk = keys.find((k) => k === "name" || k === "tool"), ak = keys.find((k) => k === "arguments" || k === "args");
  // (the named form: exactly a name and its arguments (a "type" or an "id" beside them allowed), nothing else)
  if (nk && ak && typeof v[nk] === "string" && keys.every((k) => k === nk || k === ak || k === "type" || k === "id")) {
    const a = typeof v[ak] === "string" ? (() => { try { return JSON.parse(v[ak]); } catch { return null; } })() : v[ak];
    const args = obj(a);
    return args && fits(v[nk], args) ? { name: v[nk], args } : null;
  }
  // (gpt-oss's form: the tool's name as the only key, its arguments the value)
  if (keys.length === 1 && obj(v[keys[0]]) && fits(keys[0], v[keys[0]])) return { name: keys[0], args: v[keys[0]] as Record<string, unknown> };
  return null;
}

/** What one request used, as its provider said (meters.mjs's words for it). Its cost only when the provider says it. */
export type RequestUse = { input_tokens: number; output_tokens: number; cache_read_tokens?: number; cache_write_tokens?: number; thinking_tokens?: number; cost_usd?: number };
/** pi-ai's usage of a request, in those words. `charged`: its cost as OpenRouter's stream said it (chargedOf), as pi-ai
 *  passes one on only when it also says whose key it was. (It writes 0 for the thinking and the cache a provider says nothing of: those are left out.) */
export const requestUse = (u: AssistantMessage["usage"] | undefined, charged = u?.cost?.totalFromProvider ? u.cost.total : undefined): RequestUse | null => {
  if (!u || !(u.input || u.output || u.cacheRead || u.cacheWrite || charged)) return null;
  return { input_tokens: u.input ?? 0, output_tokens: u.output ?? 0, ...(u.cacheRead ? { cache_read_tokens: u.cacheRead } : {}), ...(u.cacheWrite ? { cache_write_tokens: u.cacheWrite } : {}), ...(u.reasoning ? { thinking_tokens: u.reasoning } : {}), ...(charged !== undefined ? { cost_usd: charged } : {}) };
};

export type RunOpts = {
  /** model turns at most (0: no cap; the repeat and failure guards still end a run that spins) */
  maxSteps: number; maxTokens: number; temperature: number; signal: AbortSignal;
  system: string; specs: ToolSpec[];
  /** the conversation's Pi transcript so far (tool calls and results too) */
  session?: AgentMessage[];
  /** the person's words while the run works: taken at each model turn's end */
  steer?: () => string[];
  onText?: (turn: number, delta: string) => void;
  /** that model turn's streamed text is taken back (it was a tool call written as text, run for it instead) */
  onRetract?: (turn: number) => void;
  onCall?: (s: Step) => void;
  onStep?: (s: Step) => void;
  /** a model turn's tokens and how fast it read (to its first token) and wrote (after it) */
  onSpeed?: (s: { input: number; output: number; prefillMs: number; decodeMs: number }) => void;
  /** what a request used, as soon as it's over, however it ended */
  onUse?: (u: RequestUse) => void;
};

/** Runs `prompt` on Pi's Agent with our tools. */
export async function runAgentPi(spec: PiSpec, tools: Tools, prompt: string, o: RunOpts): Promise<RunResult> {
  const steps: Step[] = [], errors: string[] = [];
  let tokensIn = 0, tokensOut = 0, cost = 0, answer: string | null = null, stop: RunStop = "cap", calls = 0, nudged = false, textCalls = 0, truncated = false;
  const cap = o.maxSteps > 0 ? o.maxSteps : Infinity;
  const toolArgs = new Map(o.specs.map((t) => [t.name, new Set(Object.keys(t.args))]));
  const byId = new Map<string, Step>();
  const failing = new Map<string, number>();
  let stuck: string | null = null, lastKey = "", streak = 0;
  // (the last calls, each with its result: the same few, over and over, get it nowhere)
  const lately: string[] = [];
  const circles = (k: string, r: string) => {
    lately.push(`${k}\n${r}`); if (lately.length > 4 * CIRCLE_STOP) lately.shift();
    for (let p = 2; p <= 4; p++) { const l = lately.slice(-p * CIRCLE_STOP); if (l.length === p * CIRCLE_STOP && l.every((x, i) => x === l[i % p])) return p; }
    return 0;
  };
  // (what a request is given of the transcript: all of it, or once that's too long what was asked and the latest steps, the
  //  same until it's too long again)
  let most = SENT_MAX, head: { was: number; put: AgentMessage[] } | null = null;
  const sentOf = (all: AgentMessage[]) => {
    const now = head ? [...head.put, ...all.slice(head.was)] : all;
    if (JSON.stringify(now).length <= most) return now;
    const sys = now.filter((m) => (m as { role?: string }).role === "system"), kept = trimSession(now.filter((m) => (m as { role?: string }).role !== "system"), most / 2);
    // (one message alone is longer than that: it's sent, and the provider says)
    if (!kept.length) return now;
    head = { was: all.length, put: [...sys, ...kept] };
    return head.put;
  };
  const round = (k: string, r: string) => { const p = circles(k, r); if (p && !stuck) stuck = `the same ${p} calls ${CIRCLE_STOP} times over, with the same results`; };
  const callKey = (tool: string, args: unknown) => { try { return tool + " " + JSON.stringify(args ?? {}).replace(/\s+/g, " "); } catch { return tool; } };
  const agentTools: AgentTool<any>[] = o.specs.map((t) => ({
    name: t.name, label: t.name, description: t.doc, parameters: paramsOf(t), executionMode: "sequential",
    async execute(_id: string, params: Record<string, unknown>, signal?: AbortSignal) {
      // (the run is stopping (a guard tripped): no later call of the same reply runs)
      if (stuck) return { content: [{ type: "text", text: "Not run: the run is stopping." }], details: {}, isError: true };
      const k = callKey(t.name, params);
      if (k === lastKey) streak++; else { lastKey = k; streak = 1; }
      if (streak >= REPEAT_STOP) {
        stuck = `the same ${t.name} call ${streak} times in a row`;
        agent.abort();
        return { content: [{ type: "text", text: "Not run: the same call again; the run ends." }], details: {}, isError: true };
      }
      const r = await tools.call(t.name, params ?? {}, signal ?? o.signal).catch((e) => ({ text: errText(e), isError: true }));
      // (a failure says so first: an OpenAI-style tool message has no error flag, so the model learns it from the text)
      return { content: [{ type: "text", text: (r.isError ? "Error: " : "") + (clip(r.text) || "(no output)") }], details: {}, ...(r.isError ? { isError: true } : {}) };
    },
  }));
  const agent = new Agent({
    initialState: { systemPrompt: o.system, model: spec.model, thinkingLevel: "off", tools: agentTools, messages: (o.session ?? []).filter((m) => (m as { role?: string }).role !== "system") },
    streamFn: spec.stream({ maxTokens: o.maxTokens, temperature: o.temperature }),
    toolExecution: "sequential",
    transformContext: async (all) => sentOf(all),
    // (every queued message goes in at the next model turn: one at a time would leave a person's steer behind a nudge,
    //  and lose it when the run ends at the step cap)
    steeringMode: "all",
    identity: null as any,
    finishTurn: async ({ message, toolResults }) => {
      if (message.stopReason === "error" || message.stopReason === "aborted") return;
      const noCall = !toolResults.length && !message.content.some((c) => c.type === "toolCall");
      if (noCall && !textOf(message) && !nudged && calls < cap) { nudged = true; agent.steer({ role: "user", content: EMPTY_NUDGE, timestamp: Date.now() }); return { action: "continue" }; }
      const tc = noCall ? textToolCall(textOf(message), toolArgs) : null;
      if (tc && textCalls < 2 && calls < cap) {
        textCalls++;
        answer = null;
        o.onRetract?.(calls);
        const s: Step = { turn: calls, tool: tc.name, args: tc.args, note: "written as text: run for it" };
        steps.push(s); o.onCall?.(s);
        // (run before the model goes on, as a call it made: the same guards, and its result told to it)
        const k = callKey(tc.name, tc.args);
        if (k === lastKey) streak++; else { lastKey = k; streak = 1; }
        s.result = streak >= REPEAT_STOP ? { text: "Not run: the same call again.", isError: true } : await tools.call(tc.name, tc.args, o.signal).catch((e) => ({ text: errText(e), isError: true }));
        if (streak >= REPEAT_STOP) stuck = `the same ${tc.name} call ${streak} times in a row`;
        if (s.result.isError) { const n = (failing.get(k) ?? 0) + 1; failing.set(k, n); if (n >= 3 && !stuck) stuck = `${tc.name} failed the same way three times`; }
        round(k, s.result.text);
        o.onStep?.(s);
        if (stuck) return { action: "end" };
        agent.steer({ role: "user", content: `${TEXT_CALL_NUDGE}\nIts result${s.result.isError ? " (an error)" : ""}:\n${clip(s.result.text) || "(no output)"}`, timestamp: Date.now() });
        return { action: "continue" };
      }
      if (stuck) return { action: "end" };
      if (calls >= cap) return { action: "end" };
      if (toolResults.length && calls === cap - 1) agent.steer({ role: "user", content: LAST_REPLY, timestamp: Date.now() });
      for (const t of o.steer?.() ?? []) agent.steer({ role: "user", content: STEER_PREFIX + t, timestamp: Date.now() });
      return undefined;
    },
  });
  const onAbort = () => agent.abort();
  o.signal.addEventListener("abort", onAbort);
  let turnStart = performance.now(), firstAt = 0;
  agent.subscribe((e: AgentEvent) => {
    if (e.type === "turn_start") { turnStart = performance.now(); firstAt = 0; }
    if (e.type === "message_update") {
      const ae = e.assistantMessageEvent as any;
      if (!firstAt && ae?.type !== "start") firstAt = performance.now();
      if (ae?.type === "text_delta" && typeof ae.delta === "string") o.onText?.(calls + 1, ae.delta);
    }
    if (e.type === "message_end" && (e.message as AssistantMessage).role === "assistant") {
      const m = e.message as AssistantMessage;
      calls++;
      const u = m.usage, use = requestUse(u, spec.charged);
      if (use) o.onUse?.(use);
      const pin = (u?.input ?? 0) + (u?.cacheRead ?? 0) + (u?.cacheWrite ?? 0);
      tokensIn += pin; tokensOut += u?.output ?? 0; cost += use?.cost_usd ?? 0;
      if (m.stopReason !== "error" && m.stopReason !== "aborted") { const end = performance.now(), first = firstAt || end; o.onSpeed?.({ input: pin, output: u?.output ?? 0, prefillMs: first - turnStart, decodeMs: end - first }); }
      const tcs = m.content.filter((c): c is ToolCall => c.type === "toolCall");
      const text = textOf(m);
      if (m.stopReason === "error" || m.stopReason === "aborted") {
        const why = spec.failure() ?? m.errorMessage ?? m.stopReason;
        const s: Step = { turn: calls, error: why };
        steps.push(s); o.onStep?.(s);
        errors.push(why);
        stop = m.stopReason === "aborted" || o.signal.aborted ? "aborted" : "error";
        return;
      }
      if (!tcs.length) {
        const s: Step = { turn: calls, tool: "final", args: { answer: text } };
        if (!text) { s.error = `an empty reply (${m.stopReason})`; s.note = nudged ? "an empty reply again" : "an empty reply: asked again"; }
        else { answer = text; stop = "final"; if (m.stopReason === "length") truncated = true; }
        steps.push(s); o.onStep?.(s);
        return;
      }
      if (text) { answer = null; stop = "cap"; }
      for (const c of tcs) {
        const s: Step = { turn: calls, thought: text || undefined, tool: c.name, args: c.arguments as Record<string, unknown> };
        if ((c as any).argumentsError) s.error = String((c as any).argumentsError).slice(0, 300);
        byId.set(c.id, s); steps.push(s);
      }
    }
    if (e.type === "tool_execution_start") { const s = byId.get(e.toolCallId); if (s) o.onCall?.(s); }
    if (e.type === "tool_execution_end") {
      const s = byId.get(e.toolCallId);
      if (s) {
        const r = e.result as { content?: { type: string; text?: string }[] };
        s.result = { text: (r?.content ?? []).map((c) => (c.type === "text" ? c.text : "")).join("\n"), ...(e.isError ? { isError: true } : {}) };
        if (e.isError) {
          const k = callKey(s.tool!, s.args), n = (failing.get(k) ?? 0) + 1;
          failing.set(k, n);
          if (n >= 3 && !stuck) stuck = `${s.tool} failed the same way three times`;
        }
        round(callKey(s.tool!, s.args), s.result.text);
        o.onStep?.(s);
      }
    }
  });
  try {
    await agent.prompt(prompt);
    // (longer than the model takes: less of it, and on from where it was)
    while ((stop as RunStop) === "error" && TOO_LONG.test(errors.at(-1) ?? "") && most > SENT_MAX / 16 && !o.signal.aborted) {
      most = Math.min(most, JSON.stringify(sentOf(agent.state.messages)).length) / 2; head = null;
      const all = agent.state.messages; let n = all.length; while (n && (all[n - 1] as { role?: string }).role === "assistant") n--;
      agent.state.messages = all.slice(0, n);
      errors.pop(); stop = "cap";
      await agent.continue();
    }
  } catch (e) { errors.push(errText(e)); stop = o.signal.aborted ? "aborted" : "error"; }
  finally { o.signal.removeEventListener("abort", onAbort); }
  if (o.signal.aborted) stop = "aborted";
  else if (stuck && stop !== "final") { stop = "stuck"; errors.push(`stopped: ${stuck}`); }
  if (stop === "cap") errors.push(answer === null && calls < cap ? "ended without an answer" : `no final answer in ${o.maxSteps} steps`);
  return { answer, stop, steps, turns: calls, tokensIn, tokensOut, cost, errors, ...(truncated ? { truncated: true } : {}), session: agent.state.messages.filter((m) => (m as { role?: string }).role !== "system") };
}

// (a person's message: Pi keeps it as text, or as parts)
const saidIn = (c: unknown) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((p: any) => (p?.type === "text" ? String(p.text ?? "") : "")).join("") : null);
/** What of a run's transcript the next turn has: all of it, as long as a request may have it; else as much as one is cut to,
 *  the model being told what was left out. */
export const keptOf = (all: AgentMessage[]): AgentMessage[] => (JSON.stringify(all).length <= SENT_MAX ? all : trimSession(all, SENT_MAX / 2));
/** A turn of many steps, too long by itself: what was asked, and its latest steps. The results of its older calls are cut
 *  short first, then its first steps go, each call with its result. None: not even its last step fits. */
function latestSteps(s: AgentMessage[], chars: number): AgentMessage[] {
  const l = [...s], size = (m: unknown) => JSON.stringify(m).length + 1;
  let n = JSON.stringify(l).length, at = 1;
  for (let i = 0; i < l.length && n > chars; i++) {
    const m = l[i] as any;
    if (m?.role !== "toolResult" || !Array.isArray(m.content)) continue;
    const cut = { ...m, content: m.content.map((p: any) => (p?.type === "text" && String(p.text ?? "").length > 300 ? { ...p, text: String(p.text).slice(0, 300) + " [… cut here, to make room]" } : p)) };
    n -= size(m) - size(cut); l[i] = cut;
  }
  if (n > chars) n += STEPS_CUT.length + 60;
  // (what the person added on the way is kept: it holds for the steps after it)
  const added: AgentMessage[] = [];
  while (at < l.length && (n > chars || (at > 1 && (l[at] as { role?: string }).role !== "assistant"))) { const m = l[at++] as any; if (m?.role === "user" && saidIn(m.content)?.startsWith(STEER_PREFIX)) added.push(m); else n -= size(m); }
  return at === 1 ? l : at < l.length ? [l[0], ...added, { role: "user", content: STEPS_CUT, timestamp: 0 }, ...l.slice(at)] : [];
}
/** A conversation's Pi transcript, kept with it: at most `chars` characters of JSON, whole exchanges dropped from the
 *  start (an exchange: from a person's message to the next one), so a tool call never loses its result; of one too long by
 *  itself, its latest steps. */
export function trimSession(s: AgentMessage[], chars = 60_000): AgentMessage[] {
  let out = s;
  const nudge = (t: string) => t.startsWith(STEER_PREFIX) || t === EMPTY_NUDGE || t.startsWith(TEXT_CALL_NUDGE) || t === LAST_REPLY || t === STEPS_CUT;
  const person = (m: AgentMessage) => { if ((m as { role?: string }).role !== "user") return false; const t = saidIn((m as { content?: unknown }).content); return t !== null && !nudge(t); };
  while (JSON.stringify(out).length > chars) {
    const next = out.findIndex((m, i) => i > 0 && person(m));
    if (next > 0) { out = out.slice(next); continue; }
    return latestSteps(out, chars);
  }
  return out;
}
