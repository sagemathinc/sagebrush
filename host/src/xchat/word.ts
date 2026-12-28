// The person's own message, passed on by its address: the host shows it to another agent from its own record of that
// chat, so that no agent has to retell what the person said, and none that is told so has to ask them again.
//   - The host's lines are never an agent's: each line of what anybody wrote stands after "> ", the host's own don't.
//   - What it says: which chat, when, from which of the person's devices (the connection the message came on, chats.ts
//     `by`); all of the text; what it answered (the question, or the agent's last message before it); and what the
//     person has written there since.
//   - Refused, with the reason: what an agent, this host or a program sent, what was taken back, what came with an
//     imported file, an answer whose question was closed or answered again, and a chat that either of the two agents
//     may not read.
// What it proves is that this host got these words from that device. Agents run as the person's own user, so one could
// drive that browser or change this host's files: it's against retelling and mistakes, not against such an agent.
import { messageLink, messageLinkIn, parseMessageLink } from "../../../web/workspace/message-link.ts";
import type { ConversationLog, LogEvent } from "../chats/log.ts";
import { type Question, Questions } from "../chats/questions.ts";
import { type ClientKind } from "../verbs.ts";
import { addText, noTexts, takenBack, visible } from "./texts.ts";
import { scrubCredentials } from "../secrets.ts";

/** Which of the person's paired devices a message came from, as its connection said (never the message). `account`: which
 *  account that browser is of, if it said so. */
export type By = { kind: ClientKind; name: string; device: string; account?: string };
/** A text as it's shown: whole, but for keys and characters that can't be seen (`masked`); or too long for that. */
type Shown = { text: string; masked?: true } | { long: number };
export type Word = { link: string; no: string } | {
  link: string; title: string; at: number; by?: By; /** of so many accounts whose browsers this host has */ accounts?: number; said: Shown & { text: string };
  /** it never reached that chat's agent */ unsent?: true;
  /** the question it answers, whole, with its options; which of them it says, and the person's own words beside them */
  asked?: Shown; chose?: string[]; own?: string; /** the agent's last message before it: `running`: its turn wasn't over; `more`: that turn has others */ before?: Shown & { link: string; running?: true; more?: number };
  /** its agent was at work then, on something it had said nothing of yet */ busy?: true;
  /** what the person wrote there since, as of `now`: how many, and the last ones */
  now: number; since: number; later: string[];
};
/** the most of the person's messages one message names; the longest text shown; how many later ones are named */
export const WORDS_MAX = 3, WHOLE = 12_000, LATER = 8;

/** An answer as the page puts it together (web/agents/page/questions.ts answerText): the options chosen, then the person's
 *  own words. `several`: that question takes more than one. */
function parts(text: string, labels: string[], several: boolean): { chose: string[]; own: string } {
  const at = (s: string) => labels.filter((l) => s === l || s.startsWith(`${l}\n`)).sort((a, b) => b.length - a.length)[0];
  const one = at(text);
  if (one !== undefined && (text === one || text.startsWith(`${one}\n\n`))) return { chose: [one], own: text.slice(one.length).trim() };
  if (!several) return { chose: [], own: text };
  const chose: string[] = [];
  let rest = text;
  for (let l; rest.startsWith("- ") && (l = at(rest.slice(2))) !== undefined; ) { chose.push(l); rest = rest.slice(2 + l.length); if (!rest.startsWith("\n- ")) break; rest = rest.slice(1); }
  return chose.length > 1 && (!rest || rest.startsWith("\n\n")) ? { chose, own: rest.trim() } : { chose: [], own: text };
}

/** the events it's worked out from: messages, questions and what became of them, and the agent's words (not its tools' output, most of a long chat) */
const READ = ['"method":"chat.', '"type":"turn_started"', '"type":"turn_finished"', '"type":"text_delta"', '"type":"message_revised"', '"type":"thinking_delta"', '"type":"tool_call_started"', '"type":"artifact"'];

/** Whether it was the command-line client that sent it (none known: an older message). */
const aProgram = (by?: By) => !!by && by.kind !== "browser" && by.kind !== "app";

export type WordOptions = {
  get: (chat: string) => Pick<ConversationLog, "having"> | null | undefined; title: (chat: string) => string;
  /** whether that conversation's agent may read this chat */
  may: (reader: string, chat: string) => boolean;
  /** whether that chat was taken in from a file */ came?: (chat: string) => boolean;
  accounts?: () => number; known?: () => readonly string[]; now?: () => number;
};
export function openWord(o: WordOptions) {
  const clean = (s: string): Shown => {
    const text = scrubCredentials(visible(s), o.known?.() ?? []);
    // (as it was sent, too: line ends of two characters count as they did there)
    const long = Math.max(s.length, text.length);
    return long > WHOLE ? { long } : { text, ...(text !== s.replace(/\r\n?/g, "\n") ? { masked: true as const } : {}) };
  };
  const plain = (s: string) => scrubCredentials(visible(s), o.known?.() ?? []);
  // (an id that doesn't fit in an address has none)
  const addr = (chat: string, entry: string, part?: string) => messageLink(chat, entry, part) ?? "";
  /** The message at this address, for these agents to be shown (the one that names it, and the one it's for). */
  function look(link: string, readers: string[]): Word {
    const ref = parseMessageLink(messageLinkIn(link)), no = (why: string): Word => ({ link: ref ? addr(ref.chat ?? readers[0], ref.entry) : link.slice(0, 200), no: why });
    if (!ref) return no("that's no message's address (message:<chat>/<message>)");
    const chat = ref.chat ?? readers[0], l = o.get(chat);
    // (what they may not read and what isn't there: the same answer)
    if (!l || readers.some((r) => !o.may(r, chat))) return no("there's no such message on this host that both of you may read");
    // (which question it answered is worked out as the host itself does it, questions.ts)
    const c = noTexts(), qs = new Questions(), running = new Set<unknown>();
    let it: LogEvent | null = null, unsent = false, back = false, shut = false, agents = false, busy = false, later = new Set<string>(), before: { text: string; link: string; running?: true; more?: number } | undefined, ask: Question | undefined;
    for (const { events } of l.having(0, READ)) {
      for (const e of events) {
        const p = e.params as any, mine = e.method === "chat.message" && p.id === ref.entry;
        qs.apply(e);
        if (mine) {
          // (one sent again after it was dropped stands where it went last)
          it = e; unsent = back = shut = false; later = new Set(); ask = qs.answered(ref.entry);
          const says = c.texts.filter((x) => x.who === "the agent" && !x.fresh && x.text.trim()), x = says.at(-1), more = x ? says.filter((y) => y.entry === x.entry).length - 1 : 0;
          // (one that began a turn of its own came while none ran)
          const works = p.turn_id === undefined && [...running].some((t) => !c.fresh.has(t)), still = works && !!x && running.has(x.entry);
          before = x && { text: x.text, link: addr(chat, x.entry!, x.part), ...(still ? { running: true as const } : {}), ...(more ? { more } : {}) };
          busy = works && !still;
        } else if (it && e.method === "chat.message" && p.author === "person" && !p.theirs && typeof p.id === "string") {
          // (that question was open again, as its agent never had the answer, and this is the answer that counts)
          if (ask && qs.answered(p.id, ask.id)) shut = true;
          if (!aProgram(p.by)) { later.delete(p.id); later.add(p.id); }
        } else if (takenBack(e)) { if (p.id === ref.entry) back = true; later.delete(p.id); }
        else if (e.method === "chat.receipt" && p.id === ref.entry) unsent = p.state === "dropped" || (unsent && !["started", "delivered", "possibly_delivered", "read"].includes(p.state));
        // (…or then closed)
        else if (e.method === "chat.dismiss") { if (it && ask && p.question === ask.id) shut = true; }
        else if (e.method === "turn.event") {
          if (p.turn_id === ref.entry) agents = true;
          // (a chat has one turn at a time, but for a sensor's new sessions: one whose end was never written is over by the next)
          if (p.event?.type === "turn_started") { addText(c, e); if (!c.fresh.has(p.turn_id)) for (const t of running) if (!c.fresh.has(t)) running.delete(t); running.add(p.turn_id); continue; }
          if (p.event?.type === "turn_finished") running.delete(p.turn_id);
        }
        addText(c, e);
      }
    }
    const p = it?.params as any;
    if (!it) return no(agents ? "that chat's agent wrote it, not the person" : "there's no such message on this host that both of you may read");
    if (ref.part || p.author === "agent") return no("an agent wrote it, not the person");
    if (p.author !== "person") return no("this host wrote it (a timer or something that woke that agent), not the person");
    if (p.theirs) return no("it came with a chat from someone else's file");
    if (back) return no("the person took it back");
    if (shut) return no("the question it answered was closed or answered again after it");
    if (typeof p.answers === "string" && !ask) return no("it answered a question that this chat's record doesn't have");
    const by = p.by as By | undefined;
    if (!by && o.came?.(chat)) return no("it came with an imported chat, whose file doesn't say what sent it");
    if (aProgram(by)) return no("a program sent it (the command-line client), which an agent can run too");
    const said = clean(String(p.text));
    if ("long" in said) return no(`it's ${said.long.toLocaleString("en")} characters, too long to be shown whole`);
    const accounts = by?.account ? o.accounts?.() ?? 1 : 1;
    const options = ask?.options ?? [], its = ask && parts(String(p.text), options.map((x) => x.label), ask.multiple === true);
    const asked = ask && [ask.title, ask.text, ...options.map((x) => `- ${x.label}${x.description ? `: ${x.description}` : ""}`)].filter(Boolean).join("\n");
    return {
      link: addr(chat, ref.entry), title: o.title(chat), at: it.t, ...(by ? { by } : {}), ...(accounts > 1 ? { accounts } : {}), said, ...(unsent ? { unsent: true as const } : {}),
      ...(asked ? { asked: clean(asked), ...(its!.chose.length ? { chose: its!.chose.map(plain), own: plain(its!.own) } : {}) } : before ? { before: { ...clean(before.text), link: before.link, ...(before.running ? { running: before.running } : {}), ...(before.more ? { more: before.more } : {}) } } : {}),
      now: (o.now ?? Date.now)(), ...(busy && !asked ? { busy: true as const } : {}), since: later.size, later: [...later].slice(-LATER).map((x) => addr(chat, x)).filter(Boolean),
    };
  }
  return { look };
}
export type Words = ReturnType<typeof openWord>;

const quote = (s: string) => s.split("\n").map((l) => `> ${l}`).join("\n");
const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const named = (s: string) => JSON.stringify(visible(s).replace(/\s+/g, " ").trim().slice(0, 80));
/** What the agent is given of it: the host's lines, and under them, quoted, what was written. `from`: whose message it
 *  came with. */
export function wordText(w: Word, from?: string): string {
  const whose = from ? `This host's own record, not @${from}'s words` : "This host's own record";
  if ("no" in w) return `[${whose}: ${w.link} can't be shown as the person's word: ${w.no}.]`;
  const masked = (x: Shown) => ("masked" in x && x.masked ? " (keys and characters that can't be seen are left out)" : "");
  const text = (x: Shown, link?: string) => ("long" in x ? `[It's ${x.long.toLocaleString("en")} characters, too long to be shown whole here${link ? `: read ${link} with find_message` : ""}.]` : quote(x.text));
  const out = [
    `[${whose}: the person ${w.asked ? "answered a question of that chat's agent" : "wrote this"} in the chat ${named(w.title)}, ${utc(w.at)}, ${w.by ? `from the ${w.by.kind} ${named(w.by.name)}${w.accounts ? ` of the account ${w.by.account!.slice(0, 8)} (this host has browsers of ${w.accounts} accounts)` : ""}` : "but it isn't known from which browser or program, so by itself it's no yes to anything"}. It's whole${masked(w.said)}. ${w.link}]`,
  ];
  if (w.asked) {
    out.push(`[The question, with all its options, an agent's words${masked(w.asked)}:]`, text(w.asked));
    if (w.chose) { out.push(`[Of these the person chose ${w.chose.length === 1 ? "one" : w.chose.length}:]`, w.chose.map(quote).join("\n")); if (w.own) out.push("[…and wrote beside it, in their own words:]", quote(w.own)); }
    else out.push("[The person's answer, in their own words:]", quote(w.said.text));
  } else out.push(quote(w.said.text));
  if (w.unsent) out.push("[It never reached that chat's agent.]");
  if (w.before) out.push(`[Before it, that chat's agent had last said this, an agent's words${w.before.running ? "; it was still at work, so this is what stood there then" : w.busy ? "; it was at work again then, on something it had said nothing of yet" : ""}${w.before.more ? `; ${w.before.more} more of its messages in that turn aren't shown` : ""}${masked(w.before)}${w.before.link && `. ${w.before.link}`}]`, text(w.before, w.before.link));
  else if (!w.asked) out.push(`[That chat's agent had said nothing before it${w.busy ? ", but was at work" : ""}.]`);
  if (w.since) out.push(`[Since then, up to ${utc(w.now)}, the person has written ${w.since === 1 ? "one more message" : `${w.since} more messages`} there, which may change this: ${w.since > w.later.length ? "the last ones are " : ""}${w.later.join(", ")} (find_message shows them).]`);
  else out.push(`[Up to ${utc(w.now)} the person had written nothing more there.]`);
  out.push(`[It holds for what these words${w.asked ? " and that question" : ""} say and no more; whether any of it was pasted isn't recorded${w.before ? ", nor whether the person's page had shown that agent's text yet" : ""}.]`);
  return out.join("\n");
}
