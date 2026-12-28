// What OpenRouter's catalogue (GET /models, public: asked without a key) says of a model, as far as a turn needs it: its
// context, the longest reply, and how much it may be told to think.

/** `efforts`: the levels it takes, as the catalogue names them (none named: thinking is only on or off); `thinks`: it can
 *  think at all; `must`: it can't be turned off. */
export type Facts = { at: number; context?: number; reply?: number; thinks?: boolean; must?: boolean; efforts?: string[] };

const LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
/** The level that runs when the person chose none. */
const USUAL = "high";
const count = (x: unknown) => (typeof x === "number" && Number.isSafeInteger(x) && x > 0 ? x : undefined);
const efforts = (x: unknown) => (Array.isArray(x) ? LEVELS.filter((l) => x.includes(l)) : []);

/** Facts as kept (or null: not that). */
export function factsFrom(v: any): Facts | null {
  if (!v || typeof v !== "object" || !Number.isSafeInteger(v.at)) return null;
  const e = efforts(v.efforts);
  return { at: v.at, ...(count(v.context) ? { context: v.context } : {}), ...(count(v.reply) ? { reply: v.reply } : {}), ...(v.thinks === true ? { thinks: true } : {}), ...(v.must === true ? { must: true } : {}), ...(e.length ? { efforts: e } : {}) };
}
/** One of the catalogue's models, as Facts. */
export function factsIn(m: any, at = Date.now()): Facts {
  const sizes = [count(m?.context_length), count(m?.top_provider?.context_length)].filter((x): x is number => !!x);
  return factsFrom({
    at, context: sizes.length ? Math.min(...sizes) : undefined, reply: m?.top_provider?.max_completion_tokens,
    thinks: Array.isArray(m?.supported_parameters) && m.supported_parameters.includes("reasoning"), must: m?.reasoning?.mandatory, efforts: m?.reasoning?.supported_efforts,
  })!;
}
/** The catalogue, asked now: its word on a model by its id (null: it couldn't be asked). A variant it doesn't list
 *  (":nitro") is its model. */
export async function catalogue(base: string, ms = 20_000): Promise<((model: string) => Facts) | null> {
  const r = await fetch(`${base.replace(/\/+$/, "")}/models`, { redirect: "error", signal: AbortSignal.timeout(ms) });
  const list = r.ok ? (await r.json())?.data : null;
  if (!Array.isArray(list) || !list.length) return null;
  const by = new Map(list.map((x: any) => [x?.id, x])), at = Date.now();
  return (model) => factsIn(by.get(model) ?? by.get(model.replace(/:[^:/]*$/, "")), at);
}

/** The levels to choose from, the least first ("on" for a model that is only on or off). */
export function levelsOf(f: Facts | null | undefined): string[] {
  if (!f?.thinks) return [];
  const own = (f.efforts ?? []).filter((e) => e !== "none");
  return [...(f.must ? [] : ["none"]), ...(own.length ? own : ["on"])];
}
/** The level that `chosen` means for this model: itself, or else the nearest it has (of two as near, the higher one).
 *  Thinking is only off when the person turned it off. */
function levelFor(f: Facts | null | undefined, chosen: string): string | null {
  const levels = levelsOf(f);
  if (levels.includes(chosen)) return chosen;
  const some = levels.filter((l) => l !== "none"), want = LEVELS.indexOf(chosen === "on" ? USUAL : chosen);
  if (!some.length || want < 0 || some[0] === "on") return some[0] ?? null;
  const far = (l: string) => Math.abs(LEVELS.indexOf(l) - want);
  return some.reduce((best, l) => (far(l) <= far(best) ? l : best));
}
export const usualLevel = (f: Facts | null | undefined) => levelFor(f, USUAL);
/** What a request says of thinking (OpenRouter's `reasoning`), and the level that is. A model the catalogue hasn't told
 *  of is asked only for what the person chose. */
export function thinkingOf(f: Facts | null | undefined, chosen: string | undefined): { level: string; reasoning: Record<string, unknown> } | null {
  const level = f ? levelFor(f, chosen || USUAL) : chosen || null;
  if (!level || (level !== "on" && !LEVELS.includes(level))) return null;
  const reasoning = level === "on" ? { enabled: true } : level === "none" && f && !f.efforts?.includes("none") ? { enabled: false } : { effort: level };
  return { level, reasoning };
}

/** The longest reply a request may ask for: the model's own, but where the context is small (a reply and the conversation
 *  share it) no more than `usual`. */
export const replyRoom = (f: Facts | null | undefined, usual: number) => (f?.reply ? ((f.context ?? 0) > BIG ? f.reply : Math.min(f.reply, usual)) : usual);
const BIG = 131_072;
/** The characters of a conversation kept for the next turn: more for a bigger context, and up to a million (about the
 *  context Claude Code and Codex work in): each step is paid for with all of it. */
export const sessionRoom = (f: Facts | null | undefined) => Math.min(1_000_000, Math.max(240_000, (f?.context ?? 0) * 2));
