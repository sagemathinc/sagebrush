// A request fitted to the model's context: what it holds, and how long a reply it asks for. Looked at each time one is sent,
// and again when a provider refuses it as too long (its context may be smaller than the catalogue says, and a text may take
// more tokens than it looks). The chat and its transcript are never changed by it. No DOM.
import { isSteer, isOurs } from "./pi-harness";
import { withoutSentThoughts } from "../../workspace/agent-chat/kept-chat";

/** The least a reply may be asked to be (tokens): less isn't one. */
export const LEAST = 1000;
/** Characters a token is taken for, until a provider says how many it counted. */
const PER = 3;
/** What a picture is taken for (characters): it's paid by its size, not by its data's length. */
const PICTURE = 4500;
/** How often a refused request is made shorter: the last time to the least it can be. */
const SHRINKS = 3;

/** What the chat said so far, before the person's new message (a model taking over): `whole`, or in about `most` characters. */
export type Opening = { whole: string; /** as it was sent last */ now: string; of(most: number): string; /** …in which the newest part isn't whole */ scraps?: boolean };
type Part = { type?: string; text?: string };
type Message = { role: string; content?: string | Part[] | null; tool_calls?: unknown };
type Body = { messages: Message[]; tools?: unknown[]; max_tokens?: number };

/** The first and the last `n` of a text, never half an emoji. */
export const headOf = (s: string, n: number) => s.slice(0, Math.max(0, n)).replace(/[\ud800-\udbff]$/, "");
export const tailOf = (s: string, n: number) => (n > 0 ? s.slice(-n).replace(/^[\udc00-\udfff]/, "") : "");

const sizeOf = (x: unknown): number => {
  let pictures = 0;
  const s = JSON.stringify(x, (_k, v) => (typeof v === "string" && v.startsWith("data:image/") ? (pictures++, "") : v)) ?? "";
  return s.length + pictures * PICTURE;
};
const wordsOf = (m: Message) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((p) => p.text ?? "").join(""));
/** The person's own message, not a step's pictures (pi-ai gives them as the user's), a steer or a note of ours. */
export const asks = (m: Message) => { const t = wordsOf(m); return m.role === "user" && !isOurs(t) && !isSteer(t) && !t.startsWith("Attached image(s) from tool result:"); };
const isSystem = (m: Message) => m.role === "system" || m.role === "developer";

/** `messages` in about `most` characters (JSON). What goes, in this order: what the model thought before the current exchange;
 *  the exchanges before it, the oldest first; what the chat said before this model took over, down to its newest part; this turn's
 *  steps but the last, the oldest first (a call always with its result); the middle of the last step's results. Never the person's message, nor what they
 *  added since. `left`: whole messages were left out. */
export function fitMessages(messages: Message[], most: number, opening?: Opening | null): { messages: Message[]; left: boolean } {
  let out = messages.slice(), left = false;
  const over = () => sizeOf(out) - most;
  const at = () => out.findLastIndex(asks);
  if (over() > 0) out = withoutSentThoughts(out, at());
  while (over() > 0) {
    const first = out.findIndex((m) => !isSystem(m)), next = out.findIndex((m, i) => i > first && asks(m));
    if (first < 0 || next < 0 || first >= at()) break;
    out.splice(first, next - first); left = true;
  }
  const open = (least: number) => {
    const i = at(), m = out[i];
    if (!m || !opening || over() <= 0) return;
    const parts = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content ?? [], t = parts[0]?.text ?? "";
    const had = opening.whole && t.startsWith(opening.whole) ? opening.whole : opening.now;
    if (!had || !t.startsWith(had)) return;
    const put = (now: string) => { opening.now = now; const text = now + t.slice(had.length); out[i] = { ...m, content: typeof m.content === "string" ? text : [{ ...parts[0], text }, ...parts.slice(1)] }; };
    // (its length as JSON is more than as it is: less, till it fits)
    for (let room = Math.max(least, sizeOf(had) - over()), n = 0; n < 6; n++) {
      put(room > 0 ? opening.of(room) : "");
      if (over() <= 0 || room <= least) return;
      room = Math.max(least, room - Math.ceil(over() * 1.1));
    }
    put(least > 0 ? opening.of(least) : "");
  };
  open(Math.min(4000, Math.floor(most / 4)));
  for (;;) {
    const i = at(), a = out.findIndex((m, k) => k > i && m.role === "assistant"), b = out.findIndex((m, k) => k > a && m.role === "assistant");
    if (over() <= 0 || a < 0 || b < 0) break;
    // (what the person added stays)
    out.splice(a, b - a, ...out.slice(a, b).filter((m) => m.role === "user" && isSteer(wordsOf(m)))); left = true;
  }
  open(0);
  const last = at();
  for (let k = last + 1; last >= 0 && k < out.length && over() > 0; k++) {
    const t = out[k].role === "tool" ? wordsOf(out[k]) : "", n = Math.max(500, t.length - Math.ceil(over() * 1.1) - 60);
    if (t.length > n + 60) out[k] = { ...out[k], content: `${headOf(t, Math.ceil(n / 2))}\n[... its middle left out: this model has no room for it ...]\n${tailOf(t, Math.floor(n / 2))}` };
  }
  return { messages: out, left };
}

const num = (m: RegExpExecArray | null) => (m ? Number(m[1]) : undefined);
/** What a refusal says of sizes, in tokens: the model's whole context, and what was sent to it (without the reply). */
export function sizesIn(said: string, reply: number): { window?: number; input?: number } {
  const s = said.replace(/(\d),(?=\d{3}\b)/g, "$1");
  // ("input length and `max_tokens` exceed context limit: 188240 + 21333 > 200000"; "prompt is too long: 9000 tokens > 8192 maximum")
  const sum = /(\d+) \+ (\d+) > (\d+)/.exec(s), long = /(\d+) tokens > (\d+)/.exec(s);
  const window = sum ? Number(sum[3]) : long ? Number(long[2]) : num(/(?:context|sequence|prompt|input)[ _](?:length|window|size|limit)[^\d.]{0,40}(\d{3,})/i.exec(s)) ?? num(/(\d{3,})[- ]tokens? (?:context|limit)/i.exec(s));
  let input = sum ? Number(sum[1]) : long ? Number(long[1]) : num(/(\d+) (?:tokens )?(?:of text input|(?:in|from) (?:the |your )?(?:messages|input|prompt))/i.exec(s)) ?? num(/(?:messages|input|prompt)[^\d.]{0,40}?(?:resulted in|contains?|has|is|have|of) (?:at least )?(\d{3,}) (?:input )?tokens/i.exec(s));
  if (input === undefined) { const all = num(/requested (?:about |a total of )?(\d+) tokens/i.exec(s)); if (all !== undefined && all > reply) input = all - reply; }
  return { ...(window && window >= 512 ? { window } : {}), ...(input ? { input } : {}) };
}
/** Whether a refusal is of the conversation's length (not of the reply's alone). */
export const tooLong = (status: number, said: string) => status === 413 || /(?:context|prompt|input|sequence|messages|conversation)[^.]{0,40}(?:length|window|size|limit|too long|too large|exceed)|too many tokens/i.test(said);

// (what a provider said this chat's model has room for, where that's less than the catalogue's: the next turn's first request
//  fits then)
const learned = new Map<string, number>();
export const forgetLearned = () => learned.clear();

export type FitDeps = { /** the chat and its model */ name: string; /** its context, as the catalogue or the person has it */ window?: number; opening(): Opening | null | undefined; /** a request was made shorter; `left`: whole messages were left out of it */ fitted(left: boolean): void };
/** One turn's requests, fitted. */
export function fitter(d: FitDeps) {
  let per = PER, turn: number | undefined; // (`turn`: what was refused in it without a figure)
  const window = () => { const all = [d.window, learned.get(d.name), turn].filter((x): x is number => !!x); return all.length ? Math.min(...all) : undefined; };
  // (in `most` characters; or in as many as `atMost`, where the newest of what the chat said before goes whole only so)
  const shorter = (b: Body, most: number, atMost = most): boolean => {
    const had = sizeOf(b.messages), o = d.opening(), now = o?.now ?? "";
    let r = { messages: b.messages, left: false };
    for (const chars of new Set([most, atMost])) {
      if (o) { o.now = now; o.scraps = false; }
      r = fitMessages(b.messages, chars - sizeOf(b.tools ?? []), o);
      if (!o || (o.now && !o.scraps)) break;
    }
    b.messages = r.messages;
    const less = sizeOf(r.messages) < had;
    if (less) d.fitted(r.left);
    return less;
  };
  return () => {
    let want = 0, times = 0, replies = 0;
    const least = () => Math.min(LEAST, want), tokens = (b: Body) => Math.ceil((sizeOf(b.messages) + sizeOf(b.tools ?? [])) / per);
    const reply = (b: Body, w: number) => { b.max_tokens = Math.min(want, Math.max(least(), w - tokens(b))); };
    // (nothing goes while there's room for it all and the least reply; once something must, a longer reply has its room too)
    const fit = (b: Body, w: number) => {
      const atMost = (w - least()) * per, over = () => sizeOf(b.messages) + sizeOf(b.tools ?? []) > atMost, had = b.messages;
      // (if it's enough that what the model thought before goes, nothing else does)
      if (over()) b.messages = withoutSentThoughts(had, had.findLastIndex(asks));
      const did = over() && shorter(b, (w - Math.min(want, Math.max(LEAST, Math.floor(w / 4)))) * per, atMost);
      reply(b, w);
      return did || b.messages !== had;
    };
    return {
      /** a request about to be sent, as it may be */
      first(body: string): string {
        const b = JSON.parse(body) as Body, w = window();
        want = b.max_tokens ?? 0;
        if (!w || !want || !Array.isArray(b.messages)) return body;
        fit(b, w);
        return JSON.stringify(b);
      },
      /** one refused as too long: how to send it again; null: a shorter reply may do; "": nothing more can go */
      refused(body: string, said: string): string | null {
        const b = JSON.parse(body) as Body, had = b.max_tokens ?? 0, says = sizesIn(said, had);
        if (!want || !Array.isArray(b.messages)) return null;
        if (says.input) { const p = ((sizeOf(b.messages) + sizeOf(b.tools ?? [])) / says.input) * 0.97; if (p > 0.2 && p < 12) per = p; }
        if (says.window) learned.set(d.name, Math.min(says.window, learned.get(d.name) ?? Infinity));
        else turn = Math.min(turn ?? Infinity, tokens(b) + had - 1);
        const w = says.window ? window()! : undefined;
        // (what was sent leaves room for a reply: only that is made shorter; not for ever, where the count grows each time)
        if (w && says.input && replies < SHRINKS && w - says.input >= least() && w - says.input < had) { replies++; b.max_tokens = Math.min(want, w - says.input); return JSON.stringify(b); }
        // (no figure: a shorter reply is tried first)
        if (!w && !times && had > 1024) return null;
        if (times++ >= SHRINKS) return "";
        if (w && times < SHRINKS && fit(b, w)) return JSON.stringify(b);
        const now = sizeOf(b.messages) + sizeOf(b.tools ?? []), did = shorter(b, times < SHRINKS ? now * 0.6 : 0);
        if (w) reply(b, w); else b.max_tokens = Math.min(want, times < SHRINKS ? 4096 : 1024);
        if (!did && (b.max_tokens ?? 0) >= had) return "";
        return JSON.stringify(b);
      },
      /** said when nothing more can go */
      small(body: string, said: string): string {
        const w = says(said) ?? learned.get(d.name), tools = !!(JSON.parse(body) as Body).tools?.length;
        return `This model's context${w ? ` (${w.toLocaleString("en-US")} tokens)` : ""} is too small for this chat${tools ? " with its tools" : ""}.${w ? "" : ` Its provider said: ${said.trim()}`}`;
      },
    };
  };
}
const says = (said: string) => sizesIn(said, 0).window;
