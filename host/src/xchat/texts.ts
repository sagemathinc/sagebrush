// A conversation's texts as the agents' search and reading have them (xchat.ts): the person's messages (another agent's
// and the host's too) but for those taken back, the agent's messages (each one's latest text), and each tool call's
// line, with its outcome. One reading of the log's events for both ways a search finds them: the scan of whole
// conversations (xchat.ts) and the index (chats/search-index.ts), which gives it a text's own events alone.
import type { LogEvent } from "../chats/log.ts";
import { INVISIBLE } from "../checks/checks.ts";
import { scrubCredentials } from "../secrets.ts";

/** `entry`, `part`: where the page shows it (its message or turn, and the message's id in that turn); none: it doesn't.
 *  `shown`: the text as it's read, every credential's shape replaced (shownOf), once it was asked for; `id`: a message's own */
export type Text = { seq: number; t: number; who: string; text: string; entry?: string; part?: string; shown?: string; id?: string; /** of a sensor's new session (agents/fresh.ts), not of the conversation's agent */ fresh?: true; /** it never reached the agent */ unsent?: true; /** of a turn that a provider's filter refused: the program itself puts it before no agent again */ refused?: true };
/** who wrote it, where the chat came from another person's file (agentfile/) */
export const THEIRS = "someone else, who isn't your person";
/** who a tool call's line is by */
export const TOOL = "the agent's tool";
/** `ours`: the last event of a turn of an agent of this computer's (Claude Code, Codex), not of an open model */
export type Texts = { last: number; ours: number; texts: Text[]; partial: Map<string, { x: Text | null; rev: number }>; chars: number; /** the messages new sessions answer, and those sessions' turns */ fresh: Set<unknown>; /** the turn that runs: what it was given, and since when */ now?: { turn: unknown; from: number; ids: Set<unknown> } };
export const noTexts = (): Texts => ({ last: 0, ours: 0, texts: [], partial: new Map(), chars: 0, fresh: new Set() });

/** Every kind of line break a "\n", invisible characters dropped. */
export const visible = (s: string) => s.replace(/\r\n?|[\u0085\u2028\u2029\v\f]/g, "\n").replace(INVISIBLE, "");

/** What a search looks in: the text as it's read (xchat.ts cleanText), with anything shaped like a credential replaced, whole. */
export const shownOf = (x: Text): string => (x.shown ??= scrubCredentials(visible(x.text)));

/** Whether an event says that a message was taken back: it's no longer in the conversation. */
export const takenBack = (e: LogEvent) => e.method === "chat.receipt" && e.params.state === "dropped" && e.params.reason === "withdrawn" && typeof e.params.id === "string";

/** One more event of the log. */
export function addText(c: Texts, e: LogEvent) {
  const p = e.params as any;
  c.last = e.seq;
  const push = (who: string, text: string, entry?: unknown, part?: string) => { if (!text) return; const x: Text = { seq: e.seq, t: e.t, who, text, ...(typeof entry === "string" ? { entry } : {}), ...(part !== undefined ? { part } : {}), ...(c.fresh.has(p.turn_id ?? p.id) ? { fresh: true as const } : {}) }; c.texts.push(x); c.chars += text.length; return x; };
  const say = (x: Text, text: string) => { c.chars += text.length - x.text.length; x.text = text; delete x.shown; };
  if (e.method === "chat.message" && typeof p.text === "string") {
    if (p.fresh) c.fresh.add(p.id).add(p.turn_id ?? p.id);
    const agent = p.from ? `@${String(p.from).slice(0, 40)}` : "an agent";
    const who = p.author === "agent" ? (p.theirs ? agent + " there" : agent)
      : p.author === "host" ? (p.theirs ? "the computer it ran on" : "this computer")
      : p.theirs === true ? THEIRS : "the person";
    const x = push(who, p.text, p.author === "agent" ? undefined : p.id);
    if (x && typeof p.id === "string") x.id = p.id;
  } else if (takenBack(e)) c.texts = c.texts.filter((x) => x.id !== p.id || ((c.chars -= x.text.length), false));
  else if (e.method === "chat.receipt" && ["dropped", "started", "delivered", "possibly_delivered"].includes(p.state)) { const x = c.texts.findLast((x) => x.id === p.id && x.id !== undefined); if (x) { if (p.state === "dropped") x.unsent = true; else delete x.unsent; } }
  if (e.method === "chat.receipt" && c.now && p.turn_id === c.now.turn && ["dispatching", "delivered", "read", "started"].includes(p.state)) c.now.ids.add(p.id);
  if (e.method === "turn.event" && p.event && typeof p.event === "object") {
    const ev = p.event;
    if (p.agent !== "open") c.ours = e.seq;
    if (ev.type === "turn_started") c.now = { turn: p.turn_id, from: e.seq, ids: new Set(Array.isArray(p.messages) ? p.messages : []) };
    if (ev.type === "turn_started" && Array.isArray(p.messages) && p.messages.some((m: unknown) => c.fresh.has(m))) c.fresh.add(p.turn_id);
    // (a message's text: a revision starts it again; each delta of that revision is appended)
    const key = `${p.turn_id}:${ev.message}`;
    if (ev.type === "message_revised") {
      const had = c.partial.get(key);
      if (had?.x) say(had.x, "");
      c.partial.set(key, { x: had?.x ?? null, rev: Number(ev.revision) || 0 });
    } else if (ev.type === "text_delta" && typeof ev.text === "string") {
      const had = c.partial.get(key), rev = Number(ev.revision) || 0;
      if (had?.x && rev > had.rev) { say(had.x, ""); had.rev = rev; }
      if (had?.x) say(had.x, had.x.text + ev.text);
      else { const x = push("the agent", ev.text, p.turn_id, String(ev.message)); if (x) c.partial.set(key, { x, rev }); }
    } else if (ev.type === "tool_call_started" && typeof ev.summary === "string") {
      const x = push(TOOL, `${String(ev.name ?? ev.tool ?? "tool").slice(0, 40)}: ${ev.summary}`);
      if (x) c.partial.set(`${p.turn_id}:tool:${String(ev.call)}`, { x, rev: 0 });
    } else if (ev.type === "tool_call_finished") {
      // (its outcome, as the page shows it: the finished line, and whether it failed)
      const had = c.partial.get(`${p.turn_id}:tool:${String(ev.call)}`)?.x;
      if (had && typeof ev.summary === "string") say(had, `${had.text.slice(0, Math.max(0, had.text.indexOf(": ")))}: ${ev.summary}${ev.status === "error" ? " (failed)" : ""}`);
    }
    else if (ev.type === "turn_finished") {
      for (const k of [...c.partial.keys()]) if (k.startsWith(`${p.turn_id}:`)) c.partial.delete(k);
      const x = c.now?.turn === p.turn_id ? c.now : undefined;
      // (what it was given, and what its agent said in it)
      if (x && (ev.kind === "filter" || ev.refused === true)) for (const y of c.texts) if (y.id !== undefined ? x.ids.has(y.id) : y.seq > x.from && (y.who === "the agent" || y.who === TOOL)) y.refused = true;
      if (x) delete c.now;
    }
  }
}
