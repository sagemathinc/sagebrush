// The open models' loop pieces (pi-harness.ts uses them): what a backend is, a model's turn, a tool's answer, the
// JSON step schema for a model without native tool calls (each turn one {thought, tool, args} object, decoded under a
// grammar where the backend has one), and the parsers for a step written as text.

const S = { type: "string" };

export type Msg = { role: "system" | "user" | "assistant"; content: string };
/** One model turn's counts, as the backend has them (WebLLM: usage.extra's prefill/decode tokens per second). */
export type Usage = { prompt_tokens?: number; completion_tokens?: number; prefill_tps?: number; decode_tps?: number; cost?: number };
/** `provider`: who served the turn, when the backend says (OpenRouter routes a model to one of several). */
export type Reply = { content: string; finish?: string; usage?: Usage; ms: number; provider?: string };
/** `schema` null: a free-text turn (code mode's Python cell). */
export type ChatOpts = { schema: object | null; maxTokens: number; temperature: number; signal: AbortSignal };
export interface Backend {
  label: string;
  /** One model turn over the whole conversation so far (WebLLM reuses its KV cache when `messages` extends its last one). */
  chat(messages: Msg[], o: ChatOpts): Promise<Reply>;
}
/** The most of a tool's answer the model reads (characters): the rest is cut, said so. A tool that pages (read) fits
 *  what matters (its revision, where to read on) under it. */
export const RESULT_MAX = 6000;
/** …and for a model whose context is `window` tokens: more of it for one that has the room, never less than RESULT_MAX
 *  (nor for a window that isn't known). Each answer is sent again with every later step, so it's kept to a small share. */
export const resultMax = (window?: number) => Math.round(Math.min(20_000, Math.max(RESULT_MAX, (window || 0) / 6)));
/** `t` in at most `max` characters: whole if it fits, else its beginning and its end (an error is said last), `left`
 *  between them. Each is cut at a line's end where one is near, and never inside a character. */
export function ends(t: string, max: number, left = (n: number) => `[… ${n} characters left out here …]`): string {
  if (t.length <= max) return t;
  const half = Math.max(0, Math.floor((max - left(t.length).length - 2) / 2));
  let a = half, b = t.length - half;
  const nl = t.lastIndexOf("\n", a - 1), nr = t.indexOf("\n", b);
  if (nl > a - 200 && nl > 0) a = nl; else if (/[\uD800-\uDBFF]/.test(t.charAt(a - 1))) a--;
  if (nr >= 0 && nr < b + 200 && nr < t.length - 1) b = nr + 1; else if (/[\uDC00-\uDFFF]/.test(t.charAt(b))) b++;
  return `${t.slice(0, a)}\n${left(b - a)}\n${t.slice(b)}`;
}
/** A run's time limit, as the model gave it in seconds: in ms; none given: Infinity, as only Stop ends a run; null: not
 *  a limit. (One longer than a timer can wait is none.) */
export function msOf(seconds: unknown): number | null {
  if (seconds === undefined || seconds === null || seconds === "") return Infinity;
  const ms = Number(seconds) * 1000;
  return !(ms > 0) ? null : ms > 2 ** 31 - 1 ? Infinity : ms;
}
export const BAD_SECONDS = "seconds is a number above 0 (or leave it out: there's no time limit)";
/** A tool's answer: its text (what the model reads) and its pictures (PNG or JPEG data URLs: given to an agent that sees
 *  them (file-tools.ts `sees`), otherwise not the model's);
 *  `saved`: the addresses of the files a run kept (run_python), from the page itself, never read out of the text. */
export type ToolOut = { text: string; isError?: boolean; images?: string[]; saved?: string[];
  /** by the place of each of `images`: the file it's of (its address, what it's known by, and which of a notebook's plots), to be read again from there; null: of none */
  kept?: ({ at: string; id: string; plot?: number } | null)[] };
export interface Tools {
  call(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolOut>;
}

/** A tool as the model is told it. `changes`: a call changes something (a file, what the person sees): never run from
 *  a call the model wrote as text in its reply (a JSON example it was asked for is words, never a write). */
export type ToolSpec = { name: string; args: Record<string, object>; required: string[]; doc: string; shown?: string; changes?: boolean };

/** The schema each turn is decoded under: one object, {thought, tool, args}, the args those of the tool named. */
export function stepSchema(specs: ToolSpec[]): object {
  return {
    anyOf: specs.map((t) => ({
      type: "object",
      properties: { thought: S, tool: { type: "string", enum: [t.name] }, args: { type: "object", properties: t.args, required: t.required, additionalProperties: false } },
      required: ["thought", "tool", "args"],
      additionalProperties: false,
    })),
  };
}
/** A looser schema, for a backend that refuses the first: any tool name, any args (the harness checks them). */
export function flatSchema(specs: ToolSpec[]): object {
  return { type: "object", properties: { thought: S, tool: { type: "string", enum: specs.map((t) => t.name) }, args: { type: "object" } }, required: ["thought", "tool", "args"], additionalProperties: false };
}
/** The looser schema for a step schema (its tools' names, whatever tools those are). */
export function flatOf(schema: object): object {
  const names = ((schema as { anyOf?: { properties?: { tool?: { enum?: string[] } } }[] }).anyOf ?? []).map((x) => x.properties?.tool?.enum?.[0]).filter((x): x is string => typeof x === "string");
  return { type: "object", properties: { thought: S, tool: { type: "string", enum: names }, args: { type: "object" } }, required: ["thought", "tool", "args"], additionalProperties: false };
}

export const sig = (t: ToolSpec) => t.shown ?? `${t.name} {${Object.keys(t.args).map((k) => (t.required.includes(k) ? `"${k}"` : `"${k}"?`)).join(", ")}}`;

// ---- the loop
export type Step = { turn: number; raw: string; thought?: string; tool?: string; args?: Record<string, unknown>; result?: ToolOut; usage?: Usage; ms: number; toolMs?: number; error?: string; note?: string };
export type RunResult = {
  answer: string | null;
  /** "stuck": stopped after the model repeated failing calls past the guard's notes (an honest failure) */
  stop: "final" | "cap" | "error" | "aborted" | "stuck";
  steps: Step[];
  turns: number;
  tokensIn: number;
  tokensOut: number;
  /** means over the turns that had them (WebLLM's stats; OpenRouter's are estimates: completion tokens / wall time) */
  prefillTps: number | null;
  decodeTps: number | null;
  /** OpenRouter's reported cost, in dollars (0 elsewhere) */
  cost: number;
  /** who served the turns, when the backend says */
  providers: string[];
  errors: string[];
  wallMs: number;
};
export type RunOpts = { maxSteps: number; maxTokens: number; temperature?: number; signal: AbortSignal; onStep?: (s: Step) => void; schema?: object;
  /** the conversation before this message (a chat's earlier exchanges), between the system prompt and the message */
  history?: Msg[];
  /** the person's words sent while the work runs (a steer): taken before each model turn, said as theirs */
  steer?: () => string[];
  /** a tool call about to run (the page's row for it, before its result) */
  onCall?: (s: Step) => void;
  /** who the model is, one line, before its system prompt ("You are INTELLECT-4 (prime-intellect/intellect-4:free), served by
   *  OpenRouter, working as a Sagebrush agent in the person's browser."): it answers "what model are you" and judges its limits */
  identity?: string;
  /** chat use (the Agents page's open models, a host's open-model agent): no evidence check on the final answer (an
   *  answer from what the model knows, a greeting, is fine in a chat); the eval runs keep it */
  chat?: boolean };

/** The complete, balanced JSON objects in `s`, in order (strings and their escapes respected): a model without a
 *  grammar may write one, then go on (a second thought, a special token such as <|eom|>, a new "{") until cut off. */
export function* jsonObjects(s: string): Generator<string> {
  for (let at = s.indexOf("{"); at >= 0; at = s.indexOf("{", at + 1)) {
    let depth = 0, inStr = false;
    for (let i = at; i < s.length; i++) {
      const c = s[i];
      if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) { yield s.slice(at, i + 1); break; }
    }
  }
}
/** Tool calls in a model's own trained syntax, which some write whatever the prompt says: Hermes/Qwen's
 *  <tool_call>{"name": ..., "arguments": ...}</tool_call> (read as JSON objects anyway), Qwen3-Coder's and LFM's
 *  <function=ls><parameter=path>…</parameter></function>, Mistral's [TOOL_CALLS] [{…}]. As {tool, args}, in order. */
export function nativeCalls(raw: string): { tool: string; args: Record<string, unknown> }[] {
  const out: { tool: string; args: Record<string, unknown> }[] = [];
  for (const m of raw.matchAll(/<function=([\w.-]+)>([\s\S]*?)<\/function>/g)) {
    const args: Record<string, unknown> = {};
    for (const p of m[2].matchAll(/<parameter=([\w-]+)>\n?([\s\S]*?)\n?<\/parameter>/g)) { const v = p[2]; args[p[1]] = /^-?\d+$/.test(v.trim()) ? Number(v.trim()) : v; }
    out.push({ tool: m[1], args });
  }
  // (Harmony's: "<|start|>assistant to=read<|message|>path=\"…\"" or "… to=functions.ls<|message|>{…}", Muse Glimmer's)
  for (const m of raw.matchAll(/\bto=(?:functions\.)?([\w-]+)[^<\n]*<\|message\|>([\s\S]*?)(?=<\||$)/g)) {
    const body = m[2].trim();
    let args: Record<string, unknown> = {};
    const key = m[1] === "run_python" ? "code" : m[1] === "search" ? "query" : m[1] === "find" ? "text" : "path";
    const called = /^[\w.]+\(\s*(["'])((?:\\.|(?!\1).)*)\1/.exec(body);
    try { const v = JSON.parse(body); if (v && typeof v === "object") args = v; } catch {
      if (called && m[1] !== "run_python") args = { [key]: called[2] };
      else for (const p of body.matchAll(/(\w+)\s*=\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s,]+)/g)) { const v = p[2]; args[p[1]] = /^["']/.test(v) ? v.slice(1, -1).replace(/\\(.)/g, "$1") : /^-?\d+$/.test(v) ? Number(v) : v; }
      if (!Object.keys(args).length && body) args = { [key]: body };
    }
    out.push({ tool: m[1], args });
  }
  return out;
}
/** A model's turn as a step: the FIRST complete JSON object in it that is a valid step (constrained decoding gives
 *  exactly one; without a grammar there may be prose, a code fence, or more after it, all ignored), checked against the
 *  tools; else why not. */
export function parseStep(raw: string, specs: ToolSpec[]): { tool: string; args: Record<string, unknown>; thought?: string } | { error: string } {
  let firstError: string | null = null;
  for (const text of jsonObjects(raw)) {
    let v: any;
    try { v = JSON.parse(text); } catch { continue; }
    if (!v || typeof v !== "object" || Array.isArray(v) || !("tool" in v || "name" in v)) continue;
    const r = checkStep(v, specs);
    if (!("error" in r)) return r;
    firstError ??= r.error;
  }
  // (no JSON step: a tool call in the model's own syntax, taken as meant)
  for (const c of nativeCalls(raw)) { const r = checkStep({ thought: "", tool: c.tool, args: c.args }, specs); if (!("error" in r)) return r; firstError ??= r.error; }
  return { error: firstError ?? "Your reply was not one JSON object. Reply with exactly one JSON object: {\"thought\": ..., \"tool\": ..., \"args\": {...}}." };
}
function checkStep(v: any, specs: ToolSpec[]): { tool: string; args: Record<string, unknown>; thought?: string } | { error: string } {
  const tool = String(v.tool ?? v.name ?? "");
  const spec = specs.find((t) => t.name === tool);
  if (!spec) return { error: `There is no tool "${tool}". The tools are: ${specs.map((t) => t.name).join(", ")}.` };
  let args = v.args && typeof v.args === "object" && !Array.isArray(v.args) ? v.args : v.arguments && typeof v.arguments === "object" ? v.arguments : {};
  // (final's fields where a model without a grammar puts them: the answer inside answers_exactly, or asked and evidence
  //  beside the answer; taken as meant)
  if (tool === "final" && "answers_exactly" in spec.args) {
    const ax = args.answers_exactly && typeof args.answers_exactly === "object" ? args.answers_exactly : {};
    args = { answers_exactly: { asked: ax.asked ?? args.asked ?? "", evidence: ax.evidence ?? args.evidence ?? "" }, answer: args.answer ?? ax.answer ?? v.answer };
  }
  const missing = spec.required.filter((k) => args[k] === undefined || args[k] === null || args[k] === "");
  if (missing.length) return { error: `${tool} needs ${missing.map((k) => `"${k}"`).join(" and ")}: ${sig(spec)}.` };
  if (tool === "final" && "answers_exactly" in spec.args && (typeof args.answers_exactly !== "object" || !args.answers_exactly)) return { error: `final needs "answers_exactly": {"asked": ..., "evidence": ...}.` };
  return { tool, args, thought: typeof v.thought === "string" ? v.thought : undefined };
}

/** An error's words, one line's worth (its name if it has one), at most 600 characters. */
export function errText(e: unknown): string {
  const x = e as { name?: string; message?: string } | null;
  const s = x && typeof x === "object" && "message" in x ? `${x.name && x.name !== "Error" ? x.name + ": " : ""}${x.message}` : String(e);
  return s.slice(0, 600);
}
