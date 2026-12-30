// What an open model thought, sent back to it with its chat, on a host and in a page alike. What was sent once is sent again
// unchanged, the thoughts too: its provider then has it in its cache, and asks a fraction of the price. And what is left
// out where a provider refuses them, or the setting that asks for them. No DOM.
type Part = { type?: string };
const partsOf = (m: unknown): Part[] => { const c = (m as { content?: unknown } | null)?.content; return Array.isArray(c) ? c : []; };

/** A transcript (Pi's) without what the model thought. */
export const withoutThought = <M>(s: M[]): M[] => s.map((m) => ((m as { role?: string }).role === "assistant" && partsOf(m).some((c) => c?.type === "thinking") ? { ...m, content: partsOf(m).filter((c) => c?.type !== "thinking") } : m));

const THOUGHTS = ["reasoning", "reasoning_content", "reasoning_details", "reasoning_opaque"], thinks = (m: object) => THOUGHTS.some((k) => k in m);
/** A request's messages without the thoughts sent back in them: all, or those before `until`. The same array if there are none. */
export function withoutSentThoughts<M extends object>(messages: M[], until = messages.length): M[] {
  return messages.some((m, i) => i < until && thinks(m)) ? messages.map((m, i) => (i < until && thinks(m) ? Object.fromEntries(Object.entries(m).filter(([k]) => !THOUGHTS.includes(k))) as M : m)) : messages;
}

/** What a chat's provider refused, kept with the chat: the thoughts sent back to it (1: those before the person's last
 *  message; 2: all), and the setting that asks for them (as it was sent, JSON). */
export type Refused = { thoughts?: 1 | 2; setting?: string };

const NAMED = /reasoning|\bthink(?:ing|s)?\b|\bthoughts?\b|\beffort\b/i;
/** …as something of the messages, not as the setting */
const OF_MESSAGES = /reasoning_|signature|\bmessages?\b|\b(?:thinking|reasoning|thoughts?)\W{0,3}(?:blocks?|content|text|details)\b/i;
/** All that a refusal says, wherever it says it; but not the request some repeat in it, nor the model's name. */
function wordsIn(answer: unknown, model: unknown): string {
  const all: string[] = [], walk = (x: unknown): void => {
    if (typeof x === "string") all.push(x);
    else if (Array.isArray(x)) all.push(x.filter((y) => typeof y !== "object").join(".")), x.forEach((y) => { if (typeof y === "object") walk(y); });
    else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) if (k !== "input" && k !== "ctx") walk(v);
  };
  walk(answer);
  const said = all.join("\n");
  return typeof model === "string" && model ? said.split(model).join("") : said;
}

/** One request's thinking: `given`, its body as the chat has it. What is known to be refused is left out from the start; where
 *  the provider refuses more, one thing goes for each refusal, first the one it names. `asks`: whether a message is the
 *  person's own. */
export function thinking<M extends object>(given: string | undefined, known: Refused, asks: (m: M) => boolean) {
  let b: { messages?: M[]; reasoning?: unknown; model?: unknown } | null = null;
  try { b = JSON.parse(given ?? ""); } catch {}
  const all = Array.isArray(b?.messages) ? b.messages : [], last = all.findLastIndex(asks), asked = JSON.stringify(b?.reasoning);
  let thoughts: 0 | 1 | 2 = known.thoughts ?? 0, setting = asked !== undefined && asked === known.setting, news = false;
  const fewer = () => {
    if (thoughts < 1 && all.some((m, i) => i < last && thinks(m))) thoughts = 1;
    else if (thoughts < 2 && all.some((m, i) => i >= last && thinks(m))) thoughts = 2;
    else return false;
    return true;
  };
  const plain = () => asked !== undefined && !setting && (setting = true);
  const messages = () => (thoughts ? withoutSentThoughts(all, thoughts === 1 ? Math.max(last, 0) : undefined) : all);
  return {
    messages,
    /** the setting is left out */
    get plain() { return setting; },
    body(): string | undefined {
      if (!b || (!setting && messages() === all)) return given;
      const { reasoning, ...rest } = b;
      return JSON.stringify({ ...(setting ? rest : b), messages: messages() });
    },
    /** Leaves the setting out, whatever was said. */
    drop: plain,
    /** Whether a refusal names it, and there's something of it to leave out: then `body` is another. A refused key, credit
     *  and a wait have their own ways, whatever they say. */
    refused(status: number, answer: unknown): boolean {
      if (status < 400 || status >= 500 || [401, 402, 408, 429].includes(status)) return false;
      const said = wordsIn(answer, b?.model);
      if (!NAMED.test(said)) return false;
      if (!OF_MESSAGES.test(said)) { if (!plain() && !fewer()) return false; }
      // (without any thoughts it's refused still: it wasn't they, so they are sent again)
      else if (!fewer()) { if (!plain()) return false; thoughts = known.thoughts ?? 0; }
      return (news = true);
    },
    /** The provider took it: what had to go for that is known from now on. */
    taken(): void {
      if (!news) return;
      if (thoughts) known.thoughts = thoughts;
      if (setting) known.setting = asked;
    },
  };
}
