// What it's likely to cost that an agent is woken: its provider reads the whole conversation again. That's cheap while the
// provider still has it in its cache, and dear once it hasn't. So that whoever writes to it can choose (messages/messages.ts):
// it's said, and nothing is refused for it.
//   - How large a conversation is comes from its last turn's record (turn_usage.context: meters.mjs). Without one (an older
//     turn, one cleared or gone back since) nothing is said, rather than a guess.
//   - The price is the provider's own, through its API (prices.ts). What the agent then does costs more: that isn't in it.
import { priceOf } from "../../../web/workspace/agent-chat/prices.ts";
import type { LogEvent } from "./log.ts";

/** `tokens`: of the conversation; `cold`: its provider no longer has it in its cache; `usd`: to read it once, if the model has a price */
export type WakeCost = { tokens: number; cold?: true; usd?: number };
/** How long the providers keep a conversation that their programs run, after its last request: Claude Code asks for an hour,
 *  OpenAI's is 30 minutes (the pages in prices.ts). Of an open model's it isn't known. */
const KEPT_MS: Record<string, number> = { claude: 3_600_000, codex: 1_800_000 };

/** Reading `tokens` once, in dollars; undefined: the model has no price. */
export function readCost(model: string | undefined, tokens: number, cold: boolean): number | undefined {
  const p = priceOf(model);
  if (!p) return undefined;
  const [input, read, write, hour] = p.long && tokens > p.long.over ? p.long.rates : p.rates;
  return tokens * (cold ? hour ?? write ?? input : read ?? input) / 1e6;
}

/** One conversation's, kept from its log's events as they come. */
export class WakeSize {
  private size: { tokens: number; model?: string } | null = null;
  private at = 0;
  /** the turn of a fresh run, which has a conversation of its own */
  private apart: unknown;
  apply(e: LogEvent) {
    if (e.method === "chat.cleared" || e.method === "chat.back") { this.size = null; return; }
    if (e.method === "chat.message" && e.params.fresh) { this.apart = e.params.turn_id; return; }
    if (e.method !== "turn.event" || this.apart !== undefined && e.params.turn_id === this.apart) return;
    const v = e.params.event as { type?: unknown; context?: { tokens?: unknown; model?: unknown } } | undefined;
    if (v?.type === "turn_usage") {
      const c = v.context;
      this.size = c && Number.isSafeInteger(c.tokens) && (c.tokens as number) > 0 ? { tokens: c.tokens as number, ...(typeof c.model === "string" ? { model: c.model } : {}) } : null;
      this.at = e.t;
    }
  }
  now(agent: string, now = Date.now()): WakeCost | undefined {
    if (!this.size) return undefined;
    const kept = KEPT_MS[agent], cold = kept !== undefined && now - this.at > kept, usd = kept === undefined ? undefined : readCost(this.size.model, this.size.tokens, cold);
    return { tokens: this.size.tokens, ...(cold ? { cold: true as const } : {}), ...(usd === undefined ? {} : { usd }) };
  }
}

const money = (x: number) => (x < 0.995 ? `${Math.max(1, Math.round(x * 100))} cent${Math.round(x * 100) <= 1 ? "" : "s"}` : `$${x.toFixed(2)}`);
/** …in words, for an agent; "": not known, or less than half a cent. */
export function wakeWords(w: WakeCost | undefined): string {
  if (!w || w.usd === undefined || w.usd < 0.005) return "";
  return `about ${money(w.usd)} at API prices just to read its ${(Math.round(w.tokens / 1000) * 1000).toLocaleString("en-US")} tokens again${w.cold ? ", as its provider's cache no longer has them" : ""}, and then what it does`;
}
/** …as another host said it: only what has that form. */
export function wakeOf(x: unknown): WakeCost | undefined {
  const w = x as Partial<WakeCost> | null | undefined;
  if (!w || typeof w !== "object" || !Number.isSafeInteger(w.tokens) || w.tokens! <= 0) return undefined;
  return { tokens: w.tokens!, ...(w.cold === true ? { cold: true as const } : {}), ...(typeof w.usd === "number" && w.usd >= 0 && w.usd < 1e6 ? { usd: w.usd } : {}) };
}
