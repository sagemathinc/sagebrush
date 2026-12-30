// What turns used, added up by kind: which agent and model, where it ran, how it was paid. The host's book of its chats
// (host/src/chats/usage-book.ts) and the Agents page's sums of this browser's own chats count by these same lines.
import { costOf, isCharged, missingSearchPrice } from "./prices";
import { modelsOf, paidOf, tokensOf, type ModelUse } from "./usage";

/** `none`: tokens whose cost isn't known (they're in the counts) */
export type Sums = { input: number; read: number; write: number; write1h: number; output: number; thinking: number; usd: number; none: number; guess: number; missingSearches: number };
export const SUMS = ["input", "read", "write", "write1h", "output", "thinking", "usd", "none", "guess", "missingSearches"] as const;
/** What ran: the agent, its model ("": not known), where an open model ran, and how it was paid (usage.ts). */
export type Kind = { agent: string; model: string; src: string; paid: string };
/** `guess`: the part of `usd` that was charged and is an estimate (its provider didn't say what it took) */
export type Use = Kind & Sums;

export const zero = (): Sums => ({ input: 0, read: 0, write: 0, write1h: 0, output: 0, thinking: 0, usd: 0, none: 0, guess: 0, missingSearches: 0 });

/** A turn's record as sums per kind. `model`: what the turn ran on, for a record from before models were in it. */
export function usesOf(agent: string, event: Record<string, any>, model = ""): Use[] {
  let all: ModelUse[] = modelsOf(event.models);
  if (!all.length) all = modelsOf([{ ...(event.usage ?? {}), model }]).map((m) => (m.cost_usd === undefined ? { ...m, old: true } as ModelUse : m));
  const paid = paidOf(event.paid) ?? "", out = new Map<string, Use>();
  for (const m of all) {
    const k: Kind = { agent, model: m.model ?? "", src: m.from ?? "", paid }, key = JSON.stringify(Object.values(k)), n = tokensOf(m);
    // (a record from before said too little for a price. A model in the person's own browser costs nothing)
    const usd = m.from === "browser" ? 0 : "old" in m ? undefined : costOf(m);
    const x = out.get(key) ?? { ...k, ...zero() };
    x.input += m.input_tokens ?? 0; x.read += m.cache_read_tokens ?? 0; x.write += m.cache_write_tokens ?? 0; x.write1h += m.cache_write_1h_tokens ?? 0;
    x.output += m.output_tokens ?? 0; x.thinking += m.thinking_tokens ?? 0; x.usd += usd ?? 0; if (usd === undefined) x.none += n;
    if (usd && isCharged(m.from, paid) && !(m.from && m.cost_usd !== undefined)) x.guess += usd;
    if (missingSearchPrice(m)) x.missingSearches += m.searches ?? 0;
    out.set(key, x);
  }
  return [...out.values()].filter((x) => SUMS.some((k) => x[k] > 0));
}
