// Messages between agents (P6, part 2): one primitive, a message to a handle. On this host for now; messages between
// hosts come with the peer links (part 2b).
//   - A conversation gets a handle from the person (unique on the host, never changed once set) and tags. With no
//     handle it neither sends nor receives. Two agents may write to each other only if their conversations share a tag:
//     the person decides who talks to whom.
//   - A message is delivered into the recipient's conversation as that agent's message (chats.ts send, from), quoted
//     as material from it, never as the person's words. Its sender is the host's word (the calling conversation's
//     handle), never anything in the call.
//   - The guards, which alert the person and never drop silently: a third near-identical message in a row to the
//     same agent is refused; 30 a minute per sender and 250 a day per pair stop it, and the person is told. A retried
//     send (the same text to the same agent, in flight or delivered within 20 s) is the same message, sent once. What
//     looks like a credential is never sent.
//   - The person can pause messages on this host: what's sent meanwhile is held (listed) and delivered on resume, unless
//     its sender's deadline (within_minutes) passed: then it's discarded, never delivered late.
// Kept in <host>/messages/agents.json (a versioned state file, written before memory changes).
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Chats } from "../chats/chats.ts";
import { HANDLE_RE } from "../memory/store.ts";
import { readState, type StateFormat, writeState } from "../state-file.ts";

export const TAG_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
export const REPEATS = 3, PER_MINUTE = 30, PER_PAIR_DAY = 250, MAX_TEXT = 64_000, MAX_TAGS = 10, MAX_HELD = 1000;
const DEDUPE_MS = 120_000, DEDUPE_DELIVERED_MS = 20_000, MAX_DEADLINE_MIN = 7 * 24 * 60;
const SECRET = /(sk-ant-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{32,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|AIza[0-9A-Za-z_-]{35})/;
const norm = (t: string) => t.toLowerCase().replace(/[0-9]+/g, "#").replace(/\s+/g, " ").trim();

export type AgentEntry = { handle: string; tags: string[] };
export type Held = { id: string; from: string; to: string; text: string; at: number; expires?: number };
type State = { agents: Record<string, AgentEntry>; paused: boolean; held: Held[] };
const isEntry = (e: any) => !!e && typeof e === "object" && typeof e.handle === "string" && HANDLE_RE.test(e.handle) && Array.isArray(e.tags) && e.tags.length <= MAX_TAGS && e.tags.every((t: unknown) => typeof t === "string" && TAG_RE.test(t));
const isHeld = (h: any) => !!h && typeof h.id === "string" && typeof h.from === "string" && typeof h.to === "string" && typeof h.text === "string" && Number.isFinite(h.at) && (h.expires === undefined || Number.isFinite(h.expires));
export const MESSAGES_STATE: StateFormat<State> = {
  name: "agent messages", version: 1, initial: () => ({ agents: {}, paused: false, held: [] }),
  check: (d: any) => {
    if (!d || typeof d !== "object" || !d.agents || typeof d.agents !== "object" || typeof d.paused !== "boolean" || !Array.isArray(d.held)) throw new Error("not {agents, paused, held}");
    for (const [c, e] of Object.entries(d.agents)) if (!/^[a-z2-7]{16}$/.test(c) || !isEntry(e)) throw new Error(`a bad agent entry for ${c.slice(0, 20)}`);
    if (!d.held.every(isHeld)) throw new Error("a bad held message");
    return d as State;
  },
};

export type MessagesOptions = { dir: string; chats: Chats; log?: (s: string) => void; alert?: (conversation: string, text: string) => void; now?: () => number };
export type Messages = ReturnType<typeof openMessages>;

export function openMessages(o: MessagesOptions) {
  const log = o.log ?? (() => {});
  const now = o.now ?? Date.now;
  mkdirSync(o.dir, { recursive: true, mode: 0o700 });
  const path = join(o.dir, "agents.json");
  let st: State = readState(path, MESSAGES_STATE);
  /** Write the state, then keep it: nothing changes in memory unless it's on disk. */
  const commit = (next: State) => { writeState(path, MESSAGES_STATE, next); st = next; };
  const recent = new Map<string, string[]>(), sentAt = new Map<string, number[]>();
  const sends = new Map<string, { id: string; at: number; state: "delivered" | "held" | "failed"; n: number }>();

  const convOf = (handle: string) => Object.entries(st.agents).find(([, e]) => e.handle === handle)?.[0];
  const entry = (conversation: string) => st.agents[conversation];

  /** The person sets a conversation's handle (once) and tags. */
  function setAgent(conversation: string, p: { handle?: unknown; tags?: unknown }): { ok: true; agent: AgentEntry } | { ok: false; why: string } {
    if (!o.chats.get(conversation)) return { ok: false, why: "no such conversation on this host" };
    const cur = st.agents[conversation];
    let handle = cur?.handle;
    if (p.handle !== undefined) {
      const h = typeof p.handle === "string" ? p.handle.trim().replace(/^@/, "").toLowerCase() : "";
      if (!HANDLE_RE.test(h)) return { ok: false, why: "a handle: 3 to 40 lowercase letters, digits and dashes, not starting or ending with a dash" };
      if (cur && cur.handle !== h) return { ok: false, why: `this conversation is @${cur.handle} already; a handle never changes` };
      const other = convOf(h);
      if (other && other !== conversation) return { ok: false, why: `@${h} is taken on this host` };
      handle = h;
    }
    if (!handle) return { ok: false, why: "give the conversation a handle first" };
    let tags = cur?.tags ?? [];
    if (p.tags !== undefined) {
      if (!Array.isArray(p.tags) || p.tags.length > MAX_TAGS || !p.tags.every((t) => typeof t === "string" && TAG_RE.test(t))) return { ok: false, why: `tags: at most ${MAX_TAGS}, each lowercase letters, digits, - and _` };
      tags = [...new Set(p.tags as string[])];
    }
    const agent = { handle, tags };
    try { commit({ ...st, agents: { ...st.agents, [conversation]: agent } }); } catch (e) { return { ok: false, why: `it couldn't be saved: ${(e as Error).message}` }; }
    return { ok: true, agent };
  }

  /** Who a conversation's agent may write to: every other handle it shares a tag with. */
  function reachable(conversation: string) {
    const me = entry(conversation);
    if (!me) return [];
    return Object.entries(st.agents).filter(([c, e]) => c !== conversation && e.tags.some((t) => me.tags.includes(t))).map(([c, e]) => ({ handle: e.handle, tags: e.tags, title: o.chats.get(c)?.meta.title ?? "" }));
  }

  function deliver(conversation: string, m: Held): { ok: true } | { ok: false; why: string } {
    try { o.chats.send(conversation, { id: m.id, text: m.text, from: m.from }); return { ok: true }; }
    catch (e) { return { ok: false, why: (e as Error).message.slice(0, 200) }; }
  }

  /** An agent's message, from its own conversation (the host's word for who sends), to a handle. Says what became of it. */
  function send(fromConversation: string, toRaw: unknown, textRaw: unknown, withinMinutes?: unknown): string {
    const me = entry(fromConversation);
    if (!me) return "Not sent: this conversation has no handle, so it can't send messages. The person gives it one.";
    const text = typeof textRaw === "string" ? textRaw : "";
    if (!text.trim()) return "Not sent: the message is empty.";
    if (text.length > MAX_TEXT) return `Not sent: the message is ${text.length.toLocaleString("en")} characters; the limit is ${MAX_TEXT.toLocaleString("en")}. Put the long part in a file and send its path.`;
    if (SECRET.test(text)) { log(`[messages] refused: @${me.handle} sent what looks like a credential`); return "Not sent: it contains what looks like a credential (a key or token). Credentials never go to other agents."; }
    const to = typeof toRaw === "string" ? toRaw.trim().replace(/^@/, "").toLowerCase() : "";
    const toConv = HANDLE_RE.test(to) ? convOf(to) : undefined;
    if (!toConv) return `There's no agent @${to.slice(0, 40)} here (list_agents shows who you can write to).`;
    if (toConv === fromConversation) return "That's you.";
    const them = entry(toConv)!;
    if (!them.tags.some((t) => me.tags.includes(t))) return `You and @${them.handle} share no tag, so you can't write to each other. The person decides that (each conversation's tags).`;
    const t = now();
    // (a retried send: the same text to the same agent, held, or delivered within 20 s: sent once)
    const key = createHash("sha256").update(`${me.handle}\0${them.handle}\0${text}`).digest("hex");
    for (const [k, v] of sends) if (t - v.at > DEDUPE_MS) sends.delete(k);
    const prev = sends.get(key);
    if (prev && (prev.state === "held" || (prev.state === "delivered" && t - prev.at < DEDUPE_DELIVERED_MS))) {
      prev.n++;
      return prev.state === "held" ? `This same message to @${them.handle} is already held; it goes once.` : `Delivered to @${them.handle} ${Math.round((t - prev.at) / 1000)} s ago already: the same message isn't sent twice.`;
    }
    // (the guards)
    const pair = `${me.handle}>${them.handle}`, n = norm(text), last = recent.get(pair) ?? [];
    if (last.length >= REPEATS - 1 && last.slice(-(REPEATS - 1)).every((x) => x === n)) {
      log(`[messages] refused a repeat: @${me.handle} to @${them.handle}`);
      return `Not sent: that's the same message to @${them.handle} ${REPEATS} times in a row. If nothing has changed, there's nothing to send; if you're stuck, ask the person (ask_person).`;
    }
    const minute = (sentAt.get(me.handle) ?? []).filter((x) => t - x < 60_000), day = (sentAt.get(pair) ?? []).filter((x) => t - x < 86_400_000);
    if (minute.length >= PER_MINUTE || day.length >= PER_PAIR_DAY) {
      const why = minute.length >= PER_MINUTE ? `more than ${PER_MINUTE} messages in a minute` : `more than ${PER_PAIR_DAY} messages to @${them.handle} in a day`;
      log(`[messages] stopped @${me.handle}: ${why}`);
      try { o.alert?.(fromConversation, `Messages from @${me.handle} were stopped: ${why}. Its next messages go again once it's under the limit.`); } catch {}
      return `Not sent: ${why}. The person has been told. Stop sending and wait for them.`;
    }
    recent.set(pair, [...last, n].slice(-REPEATS)); sentAt.set(me.handle, [...minute, t]); sentAt.set(pair, [...day, t]);
    const mins = typeof withinMinutes === "number" && Number.isFinite(withinMinutes) && withinMinutes > 0 ? Math.min(withinMinutes, MAX_DEADLINE_MIN) : undefined;
    const m: Held = { id: `am-${randomBytes(8).toString("hex")}`, from: me.handle, to: them.handle, text, at: t, ...(mins ? { expires: t + mins * 60_000 } : {}) };
    if (st.paused) {
      if (st.held.length >= MAX_HELD) return `Not sent: messages on this host are paused and ${MAX_HELD} are held already; wait for the person.`;
      try { commit({ ...st, held: [...st.held, m] }); } catch (e) { return `Not sent: it couldn't be held (${(e as Error).message}).`; }
      sends.set(key, { id: m.id, at: t, state: "held", n: 0 });
      return `Held: the person paused messages between agents on this host. It goes when they resume them.${m.expires ? ` If that isn't by ${new Date(m.expires).toISOString().slice(0, 16).replace("T", " ")} UTC, it's discarded.` : ""}`;
    }
    const r = deliver(toConv, m);
    sends.set(key, { id: m.id, at: t, state: r.ok ? "delivered" : "failed", n: 0 });
    return r.ok ? `Delivered to @${them.handle}.` : `Not delivered: ${r.why}.`;
  }

  /** The person's pause: held while on; on resume, each held message delivered (or discarded past its deadline). */
  function setPaused(on: boolean): { ok: true; delivered: number; discarded: number } | { ok: false; why: string } {
    if (on) { try { commit({ ...st, paused: true }); return { ok: true, delivered: 0, discarded: 0 }; } catch (e) { return { ok: false, why: (e as Error).message }; } }
    const t = now();
    let delivered = 0, discarded = 0;
    const keep: Held[] = [];
    for (const m of st.held) {
      if (m.expires && m.expires < t) { discarded++; log(`[messages] discarded at its deadline: ${m.id} from @${m.from} to @${m.to}`); continue; }
      const conv = convOf(m.to);
      const r = conv ? deliver(conv, m) : { ok: false as const, why: `@${m.to} is gone` };
      if (r.ok) delivered++; else { log(`[messages] a held message wasn't delivered (${r.why}): kept`); keep.push(m); }
    }
    try { commit({ ...st, paused: false, held: keep }); } catch (e) { return { ok: false, why: (e as Error).message }; }
    return { ok: true, delivered, discarded };
  }

  return {
    setAgent, reachable, send, setPaused,
    isPaused: () => st.paused,
    held: () => st.held.map((m) => ({ ...m, text: m.text.slice(0, 200) })),
    directory: () => Object.entries(st.agents).map(([conversation, e]) => ({ conversation, ...e })),
    handleOf: (conversation: string) => st.agents[conversation]?.handle,
    handleExists: (h: string) => !!convOf(h),
    /** a conversation removed: its handle freed */
    forget(conversation: string) {
      if (!st.agents[conversation]) return;
      const { [conversation]: _gone, ...rest } = st.agents;
      try { commit({ ...st, agents: rest }); } catch (e) { log(`[messages] a removed conversation's handle wasn't freed: ${(e as Error).message}`); }
    },
  };
}
