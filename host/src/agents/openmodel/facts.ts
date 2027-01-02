// What OpenRouter's catalogue (GET /models, public: asked without a key) says of a model, as far as a turn needs it: its
// context, the longest reply, how much it may be told to think, and its prices.
import { openPriceIn, type OpenPrice } from "../../../../web/workspace/agent-chat/prices.ts";
import { directly } from "./direct.ts";

/** `efforts`: the levels it takes, as the catalogue names them (none named: thinking is only on or off); `thinks`: it can
 *  think at all; `must`: it can't be turned off; `unlisted`: OpenRouter told, and doesn't know the model; `price`: what a
 *  turn is estimated by when OpenRouter doesn't say its cost (null: the list has none of it that's fixed). */
export type Facts = { at: number; unlisted?: true; context?: number; reply?: number; thinks?: boolean; must?: boolean; efforts?: string[]; price?: OpenPrice | null };

/** Told of within a day. */
export const freshFacts = (f: Facts) => Math.abs(Date.now() - f.at) < 86_400_000;

const LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
/** The level that runs when the person chose none. */
const USUAL = "high";
const count = (x: unknown) => (typeof x === "number" && Number.isSafeInteger(x) && x > 0 ? x : undefined);
const efforts = (x: unknown) => (Array.isArray(x) ? LEVELS.filter((l) => x.includes(l)) : []);

const dollars = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
/** A price as kept (undefined: none was). */
const priceFrom = (p: any): OpenPrice | null | undefined => (p === null ? null : p && dollars(p.in) && dollars(p.out) && /^\d{4}-\d{2}-\d{2}$/.test(p.at)
  ? { in: p.in, out: p.out, ...(dollars(p.read) ? { read: p.read } : {}), ...(dollars(p.write) ? { write: p.write } : {}), ...(dollars(p.perPicture) ? { perPicture: p.perPicture } : {}), at: p.at } : undefined);
/** Facts as kept (or null: not that). */
export function factsFrom(v: any): Facts | null {
  if (!v || typeof v !== "object" || !Number.isSafeInteger(v.at)) return null;
  const e = efforts(v.efforts), price = priceFrom(v.price);
  return { at: v.at, ...(v.unlisted === true ? { unlisted: true } : {}), ...(count(v.context) ? { context: v.context } : {}), ...(count(v.reply) ? { reply: v.reply } : {}), ...(v.thinks === true ? { thinks: true } : {}), ...(v.must === true ? { must: true } : {}), ...(e.length ? { efforts: e } : {}), ...(price !== undefined ? { price } : {}) };
}
/** One of the catalogue's models, as Facts. `itself`: that's the very model asked for, and not one it's a variant of,
 *  whose price is another. */
export function factsIn(m: any, at = Date.now(), itself = true): Facts {
  if (!m) return { at, unlisted: true };
  const sizes = [count(m?.context_length), count(m?.top_provider?.context_length)].filter((x): x is number => !!x);
  return factsFrom({
    at, context: sizes.length ? Math.min(...sizes) : undefined, reply: m?.top_provider?.max_completion_tokens,
    thinks: Array.isArray(m?.supported_parameters) && m.supported_parameters.includes("reasoning"), must: m?.reasoning?.mandatory,
    // (null: it takes every level; left out: thinking is only on or off)
    efforts: m?.reasoning?.supported_efforts === null ? LEVELS.filter((l) => l !== "none" || m.reasoning.mandatory !== true) : m?.reasoning?.supported_efforts,
    price: (itself && openPriceIn(m, new Date(at).toISOString().slice(0, 10))) || null,
  })!;
}
// (an answer that names another address isn't followed: it's one that isn't ok. "manual", as the error of "error" has the address in it)
async function get(base: string, path: string, ms: number): Promise<Response> {
  const url = base.replace(/\/+$/, "") + path, r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(ms), ...directly(url) } as RequestInit);
  if (!r.ok) void r.body?.cancel().catch(() => {});
  return r;
}
const plainId = (model: string) => model.replace(/:[^:/]*$/, "");
/** The catalogue, asked now: its word on a model by its id or its dated name (null: not in the list), or null: it couldn't
 *  be asked. A variant it doesn't list (":nitro") is its model. */
export async function catalogue(base: string, ms = 20_000): Promise<((model: string) => Facts | null) | null> {
  const r = await get(base, "/models", ms);
  const list = r.ok ? (await r.json())?.data : null;
  if (!Array.isArray(list) || !list.length) return null;
  // (a dated name is also that of the model's variants, ":batch" say, which have limits of their own: the model's own holds)
  const at = Date.now(), own = (x: any) => !/:/.test(String(x?.id)), by = new Map<unknown, any>();
  for (const x of [...list].sort((a, b) => Number(own(a)) - Number(own(b)))) by.set(x?.canonical_slug, x);
  for (const x of list) by.set(x?.id, x);
  return (model) => { const has = by.get(model) ?? by.get(plainId(model)); return has ? factsIn(has, at, by.has(model)) : null; };
}
/** Another name of a model ("claude-sonnet-4-5" for 4.5) isn't in the list: OpenRouter is asked for that one by itself
 *  (null: it couldn't be). */
export async function oneModel(base: string, model: string, ms = 20_000): Promise<Facts | null> {
  const plain = plainId(model);
  if (!/^[^/]+\/[^/]+$/.test(plain) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(plain)) return factsIn(null);
  try {
    const one = await get(base, `/model/${plain}`, ms);
    return one.ok ? factsIn((await one.json())?.data, Date.now(), plain === model) : one.status === 404 ? factsIn(null) : null;
  } catch { return null; }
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
  const level = f && !f.unlisted ? levelFor(f, chosen || USUAL) : chosen || null;
  if (!level || (level !== "on" && !LEVELS.includes(level))) return null;
  const reasoning = level === "on" ? { enabled: true } : level === "none" && f && !f.unlisted && !f.efforts?.includes("none") ? { enabled: false } : { effort: level };
  return { level, reasoning };
}

/** The longest reply a request asks for: the model's own, up to MOST; where the context is small (a reply and the
 *  conversation share it), no more than `usual`. A request goes only to providers that allow a reply as long as it asks
 *  for, and few of a model's providers allow its longest: MOST is what nearly all do. */
export const replyRoom = (f: Facts | null | undefined, usual: number) => (f?.reply ? Math.min(f.reply, (f.context ?? 0) > BIG ? MOST : usual) : usual);
const BIG = 131_072, MOST = 65_536;
