// An open model's chat as it's kept for its next message, on a host and in a page alike. What was sent once is sent again
// unchanged, with what the model thought: its provider then has it in its cache, and asks a fraction of the price. Once the
// chat is longer than there's room for, what goes is, in this order: the thoughts, the middle of old tool outputs, then
// whole exchanges, the oldest first. Outputs are shortened to three quarters of the room, so that the next messages go
// unchanged again; what was said goes no further than it must. No DOM.
type Part = { type?: string; text?: string; id?: string; name?: string; arguments?: Record<string, unknown> };
type Message = { role?: string; content?: unknown; toolCallId?: string; toolName?: string };

/** What an old output keeps (characters): half of it its beginning, half its end. */
const OUTPUT_KEPT = 1000;
const partsOf = (m: unknown): Part[] => { const c = (m as Message | null)?.content; return Array.isArray(c) ? c : []; };
const sizeOf = (x: unknown) => JSON.stringify(x).length;

/** A transcript without what the model thought. */
export const withoutThought = <M>(s: M[]): M[] => s.map((m) => ((m as Message).role === "assistant" && partsOf(m).some((c) => c?.type === "thinking") ? { ...m, content: partsOf(m).filter((c) => c?.type !== "thinking") } : m));

/** An old output, shortened: its beginning and its end, and between them, for the model, that it is. `call`: what gave it; a
 *  file it read can be read again. The note is the same whatever the output says: a file or a page may be somebody else's.
 *  One short already, or shortened before, stays as it is. */
export function shortOutput(text: string, call?: { name?: string; path?: unknown }, keep = OUTPUT_KEPT): string {
  if (text.length <= keep * 1.5) return text;
  const a = text.slice(0, keep / 2).replace(/[\ud800-\udbff]$/, ""), z = text.slice(-keep / 2).replace(/^[\udc00-\udfff]/, "");
  const path = call?.name === "read" && typeof call.path === "string" && /^[^\n\r[\]]{1,300}$/.test(call.path) ? call.path : "";
  const where = path ? `read ${path} again for the whole` : "the whole wasn't kept";
  return `${a}\n[… ${text.length - a.length - z.length} characters of this earlier output left out since; ${where} …]\n${z}`;
}

/** The tool outputs of `s` shortened, the oldest first, until it's no longer than `room`. */
function shortened<M>(s: M[], room: number, keep?: number): M[] {
  const calls = new Map<string, { name?: string; path?: unknown }>(), out = s.slice();
  for (const m of s) if ((m as Message).role === "assistant") for (const c of partsOf(m)) if (c?.type === "toolCall" && c.id) calls.set(c.id, { name: c.name, path: c.arguments?.path });
  let size = sizeOf(out);
  for (let i = 0; i < out.length && size > room; i++) {
    const m = out[i] as Message;
    if (m.role !== "toolResult") continue;
    const parts = partsOf(m).map((p) => (p?.type === "text" && typeof p.text === "string" ? { ...p, text: shortOutput(p.text, calls.get(m.toolCallId ?? ""), keep) } : p));
    const next = { ...m, content: parts } as M, less = sizeOf(m) - sizeOf(next);
    if (less > 0) { out[i] = next; size -= less; }
  }
  return out;
}

/** The answers of an exchange that's too long by itself: both ends of each text, with a mark between. */
function shortReplies<M>(s: M[], room: number): M[] {
  const longest = Math.max(0, ...s.flatMap((m) => ((m as Message).role === "assistant" ? partsOf(m).map((c) => (c?.type === "text" ? c.text!.length : 0)) : [])));
  for (let n = Math.floor(Math.min(room, longest) / 4); n >= 32; n = Math.floor(n / 2)) {
    const cut = s.map((m) => ((m as Message).role !== "assistant" ? m : { ...m, content: partsOf(m).map((c) => (c?.type !== "text" || c.text!.length <= 2 * n + 40 ? c
      : { ...c, text: `${c.text!.slice(0, n).replace(/[\ud800-\udbff]$/, "")}\n[… middle of answer left out …]\n${c.text!.slice(-n).replace(/^[\udc00-\udfff]/, "")}` })) }));
    if (sizeOf(cut) <= room) return cut;
  }
  return [];
}

/** A transcript in at most `chars` characters (JSON). `starts`: whether an exchange starts at a message (the person's own):
 *  whole ones go, so that a call never loses its result. Its last exchange stays, whatever is shortened of it; none, if even
 *  that is too long. The same transcript, the very object, if it fits. */
export function keptChat<M>(s: M[], chars: number, starts: (m: M) => boolean): M[] {
  if (sizeOf(s) <= chars) return s;
  const room = Math.floor(chars * 0.75);
  let out = withoutThought(s);
  // (one that fits without them loses nothing else)
  if (sizeOf(out) > chars) out = shortened(out, room);
  // (what was said goes only as far as it must)
  while (sizeOf(out) > chars) {
    const next = out.findIndex((m, i) => i > 0 && starts(m));
    if (next <= 0) break;
    out = out.slice(next);
  }
  // (one exchange, too long by itself)
  if (sizeOf(out) > chars) out = shortened(out, chars, 300);
  return sizeOf(out) <= chars ? out : shortReplies(out, chars);
}

/** A request's messages without the thoughts sent back in them: all, or those before `until`. The same array if there are none. */
export function withoutSentThoughts<M extends object>(messages: M[], until = messages.length): M[] {
  const has = (m: object) => THOUGHTS.some((k) => k in m);
  return messages.some((m, i) => i < until && has(m)) ? messages.map((m, i) => (i < until && has(m) ? Object.fromEntries(Object.entries(m).filter(([k]) => !THOUGHTS.includes(k))) as M : m)) : messages;
}
const THOUGHTS = ["reasoning", "reasoning_content", "reasoning_details", "reasoning_opaque"];
/** …and with the tool outputs before `until` shortened, the oldest first, until they're `less` characters shorter (JSON). */
export function withShortOutputs<M extends { role?: string; content?: unknown }>(messages: M[], until: number, less: number): M[] {
  const calls = new Map<string, { name?: string; path?: unknown }>(), out = messages.slice();
  for (const m of messages) for (const c of (m as { tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] }).tool_calls ?? []) {
    let path: unknown;
    try { path = JSON.parse(c.function?.arguments ?? "{}")?.path; } catch {}
    if (c.id) calls.set(c.id, { name: c.function?.name, path });
  }
  for (let i = 0; i < until && less > 0; i++) {
    const m = out[i];
    if (m.role !== "tool") continue;
    const by = calls.get((m as { tool_call_id?: string }).tool_call_id ?? "");
    const next = { ...m, content: typeof m.content === "string" ? shortOutput(m.content, by) : Array.isArray(m.content) ? m.content.map((p: Part) => (typeof p?.text === "string" ? { ...p, text: shortOutput(p.text, by) } : p)) : m.content };
    less -= sizeOf(m) - sizeOf(next); out[i] = next;
  }
  return out;
}
