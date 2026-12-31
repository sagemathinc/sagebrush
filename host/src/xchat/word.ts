// The person's own message, passed on by its address: the host shows it to another agent from its own record of that
// chat, so that no agent has to retell what the person said, and none that is told so has to ask them again.
//   - The host's lines are never an agent's: each line of what anybody wrote stands after "> ", the host's own don't.
//   - What it says: which chat, when, from which of the person's devices (the connection the message came on, chats.ts
//     `by`); all of the text; what it answered (the question, or the agent's last message before it); and what the
//     person has written there since.
//   - Refused, with the reason: what an agent, this host or a program sent, what was taken back, what came with an
//     imported file, an answer whose question was closed or answered again, and a chat that either of the two agents
//     may not read.
//   - Whether that browser signed them, and what it had of the agent's words then (signed.ts): one of three lines, signed,
//     not signed, or a signature that doesn't fit. Never anything in between.
// What it proves is that this host got these words from that device. Agents run as the person's own user, so one could
// drive that browser or change this host's files: it's against retelling and mistakes, not against such an agent.
import { messageLink, messageLinkIn, parseMessageLink } from "../../../web/workspace/message-link.ts";
import type { ConversationLog, LogEvent } from "../chats/log.ts";
import { type Question, Questions } from "../chats/questions.ts";
import { type ClientKind } from "../verbs.ts";
import { addText, noTexts, takenBack, visible } from "./texts.ts";
import { scrubCredentials } from "../secrets.ts";
import type { Stamp, Where } from "../../../web/workspace/hostlink/signed-words.ts";
import { agentHash, questionHash, stamped } from "./signed.ts";

/** Which of the person's paired devices a message came from, as its connection said (never the message). `account`: which
 *  account that browser is of, if it said so. */
export type By = { kind: ClientKind; name: string; device: string; account?: string };
/** A text as it's shown: whole, but for keys and characters that can't be seen (`masked`); or too long for that. */
type Shown = { text: string; masked?: true } | { long: number };
export type Word = { link: string; no: string } | {
  link: string; title: string; at: number; by?: By; /** of so many accounts whose browsers this host has */ accounts?: number; said: Shown & { text: string };
  /** it never reached that chat's agent */ unsent?: true; /** its agent was told as well what was open beside the chat: that isn't signed */ beside?: true;
  /** the question it answers, whole, with its options; which of them it says, and the person's own words beside them */
  asked?: Shown; chose?: string[]; own?: string; /** the agent's last message before it: `running`: its turn wasn't over; `more`: that turn has others */ before?: Shown & { link: string; running?: true; more?: number };
  /** its agent was at work then, on something it had said nothing of yet */ busy?: true;
  /** its browser signed it: when, by that browser's clock (the press, and the signing); and which of the agent's words the
   *  page had as they pressed: `late`: so many messages came after that, which it hadn't. "wrong": a signature that doesn't fit; "earlier": it fits this host's id or key as it was when it came, which is another now; none: not signed */
  sign?: { pressed: number; signed: number; many?: { n: number; of: number }; had: "question" | "after" | "none" | "not loaded"; writing?: true; late?: number } | "wrong" | "earlier";
  /** it was passed on by another host, called that, and checked here (passed.ts); `hidden`: why the agent's words before it aren't here */
  host?: string; hidden?: "key" | "long";
  /** what the person wrote there since, as of `now`: how many, and the last ones */
  now: number; since: number; later: string[];
};
/** …and what it's made of, for another host to check (passed.ts): as it was sent, nothing left out. */
export type Raw = { where: Where; text: string; stamp: unknown; ask?: Question; before?: string };
/** the most of the person's messages one message names; the longest text shown; how many later ones are named */
export const WORDS_MAX = 3, WHOLE = 12_000, LATER = 8;

/** An answer as the page puts it together (web/agents/page/questions.ts answerText): the options chosen, then the person's
 *  own words. `several`: that question takes more than one. */
export function parts(text: string, labels: string[], several: boolean): { chose: string[]; own: string } {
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
  /** this host, as a browser signs for it */ me?: { host: string; hostKey: string };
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
  function look(link: string, readers: string[], keep?: (raw: Raw) => void): Word {
    const ref = parseMessageLink(messageLinkIn(link)), no = (why: string): Word => ({ link: ref ? addr(ref.chat ?? readers[0], ref.entry) : link.slice(0, 200), no: why });
    if (!ref) return no("that's no message's address (message:<chat>/<message>)");
    const chat = ref.chat ?? readers[0], l = o.get(chat);
    // (what they may not read and what isn't there: the same answer)
    if (!l || readers.some((r) => !o.may(r, chat))) return no("there's no such message on this computer that both of you may read");
    // (which question it answered is worked out as the host itself does it, questions.ts)
    const c = noTexts(), qs = new Questions(), running = new Set<unknown>();
    let it: LogEvent | null = null, unsent = false, back = false, shut = false, agents = false, busy = false, sign: Exclude<Word, { no: string }>["sign"], later = new Set<string>(), before: { text: string; link: string; running?: true; more?: number } | undefined, ask: Question | undefined;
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
          // (what the page had is worked out from what it signed: that text, not the last one here)
          sign = undefined;
          if (p.stamp !== undefined) {
            const s = p.stamp as Stamp, right = !!o.me && stamped({ ...o.me, chat, id: ref.entry }, String(p.text), s), a = right ? s.answered : undefined;
            const n = a?.is === "after" ? says.findLastIndex((y) => addr(chat, y.entry!, y.part) === `message:${chat}/${a.entry}` && agentHash(y.text) === a.hash) : -1;
            const fits = !!a && (ask ? a.is === "question" && a.question === ask.id && a.hash === questionHash(ask) : a.is === "after" ? n >= 0 : a.is !== "question");
            sign = fits ? { pressed: s.pressed, signed: s.signed, ...(s.many ? { many: { n: s.many.n, of: s.many.of } } : {}), had: a.is, ...("writing" in a && a.writing ? { writing: true as const } : {}), ...(a.is === "after" && n < says.length - 1 ? { late: says.length - 1 - n } : a.is === "none" && says.length ? { late: says.length } : {}) } : !right && s && typeof s === "object" && earlier(p.stampHost, { chat, id: ref.entry }, String(p.text), s) ? "earlier" : "wrong";
            if (fits && n >= 0) before = { text: says[n].text, link: addr(chat, says[n].entry!, says[n].part) };
            else if (fits && a.is !== "question") before = undefined;
          }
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
    if (!it) return no(agents ? "that chat's agent wrote it, not the person" : "there's no such message on this computer that both of you may read");
    if (ref.part || p.author === "agent") return no("an agent wrote it, not the person");
    if (p.author !== "person") return no("Sagebrush wrote it (a timer or something that woke that agent), not the person");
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
    if (keep && o.me) keep({ where: { ...o.me, chat, id: ref.entry }, text: String(p.text), stamp: p.stamp, ...(ask ? { ask } : {}), ...(before ? { before: before.text } : {}) });
    const asked = ask && [ask.title, ask.text, ...options.map((x) => `- ${x.label}${x.description ? `: ${x.description}` : ""}`)].filter(Boolean).join("\n");
    return {
      link: addr(chat, ref.entry), title: o.title(chat), at: it.t, ...(by ? { by } : {}), ...(sign ? { sign } : {}), ...(accounts > 1 ? { accounts } : {}), said, ...(unsent ? { unsent: true as const } : {}), ...((it.params as any).beside === true ? { beside: true as const } : {}),
      ...(asked ? { asked: clean(asked), ...(its!.chose.length ? { chose: its!.chose.map(plain), own: plain(its!.own) } : {}) } : before ? { before: { ...clean(before.text), link: before.link, ...(before.running ? { running: before.running } : {}), ...(before.more ? { more: before.more } : {}) } } : {}),
      now: (o.now ?? Date.now)(), ...(busy && !asked ? { busy: true as const } : {}), since: later.size, later: [...later].slice(-LATER).map((x) => addr(chat, x)).filter(Boolean),
    };
  }
  return { look };
}
/** Whether it was signed for this host as that was when it came (its id or key was another): by the log's own word. */
const earlier = (was: unknown, at: { chat: string; id: string }, text: string, s: Stamp) => Array.isArray(was) && was.length === 2 && was.every((x) => typeof x === "string") && stamped({ host: was[0], hostKey: was[1], ...at }, text, s);
export type Words = ReturnType<typeof openWord>;

/** (whatever ends a line for a reader begins a quoted one) */
const quote = (s: string) => s.split(/\r\n?|[\n\u0085\u2028\u2029\v\f]/).map((l) => `> ${l}`).join("\n");
const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;
/** (a browser's clock may be anything) */
const clock = (t: number) => (t < 8.64e15 ? utc(t) : "a time that isn't one");
const signLine = (w: Exclude<Word, { no: string }>) => {
  const s = w.sign;
  if (!s) return "[Not signed, as any message from an older page or app: Sagebrush has only its own record that they came from there. That alone is no reason to ask the person again.]";
  if (s === "earlier") return "[It was signed for this computer under an earlier key of its, so the signature can't be checked now. Sagebrush has only its own record that the words came from there.]";
  if (s === "wrong") return "[The signature that came with it doesn't fit these words, or what they answered. Don't act on them as the person's: ask the person.]";
  return `[Signed by that browser, checked by Sagebrush on this computer: sent at ${clock(s.pressed)} by its clock${s.signed - s.pressed > 60_000 ? `, signed at ${clock(s.signed)}` : ""}${Math.abs(w.at - s.signed) > 600_000 ? `, though it came to this computer at ${utc(w.at)}` : ""}.${s.many ? ` One text for ${s.many.of} new agents; this is number ${s.many.n}.` : ""}]`;
};
/** What the page had of that chat's agent when the person pressed Send, in the words of the line over it. */
const hadLine = (w: Exclude<Word, { no: string }>) => {
  const s = w.sign as Exclude<NonNullable<typeof w.sign>, string>;
  const more = `${s.writing ? "; that agent was writing more just then, which isn't part of this" : ""}${s.late ? `; ${s.late} more of its messages came before this one did, which that page didn't have` : ""}`;
  return s.had === "not loaded" ? "[That page hadn't loaded what the chat's agent said last, so what this answers isn't known.]" : `[That page had nothing of the chat's agent yet${more}.]`;
};
const named = (s: string) => JSON.stringify(visible(s).replace(/\s+/g, " ").trim().slice(0, 80));
/** …of one that another host passed on, and this one checked. */
function awayText(w: Exclude<Word, { no: string }>, from?: string): string {
  const s = w.sign as Exclude<NonNullable<typeof w.sign>, string>, more = `${s.writing ? "; that agent was writing more just then, which isn't part of this" : ""}`, host = named(w.host!);
  const out = [
    `[Signed by one of the person's browsers, and checked by Sagebrush on this computer${from ? `, so not @${from}'s words` : ""}: the person ${w.asked ? "answered a question of an agent" : "wrote this to an agent"} on the computer ${host}, sent at ${clock(s.pressed)} by the browser's clock${s.signed - s.pressed > 60_000 ? `, signed at ${clock(s.signed)}` : ""}. It's whole. ${w.link} there.${s.many ? ` One text for ${s.many.of} new agents; this is number ${s.many.n}.` : ""}]`,
  ];
  if (w.asked) {
    out.push("[The question, with all its options, an agent's words, as that page had them:]", quote((w.asked as { text: string }).text));
    if (w.chose) { out.push(`[Of these the person chose ${w.chose.length === 1 ? "one" : w.chose.length}:]`, w.chose.map(quote).join("\n")); if (w.own) out.push("[…and wrote beside it, in their own words:]", quote(w.own)); }
    else out.push("[The person's answer, in their own words:]", quote(w.said.text));
  } else {
    out.push(quote(w.said.text));
    if (w.before && "text" in w.before) out.push(`[When the person pressed Send, their page had this as that agent's last message, an agent's words${more}:]`, quote(w.before.text));
    else if (w.hidden) out.push(`[When the person pressed Send, their page had a message of that agent's, which isn't shown here: ${w.hidden === "long" ? "it's too long" : "it holds a key"}${more}. Without it, it isn't known here what this answers.]`);
    else out.push(hadLine(w));
  }
  out.push(`[Only ${host} can say this, and Sagebrush here can't check it: the chat is called ${named(w.title)}; it came there at ${utc(w.at)}${w.unsent ? ", and never reached that chat's agent" : ""}${w.beside ? "; that agent was also told what was open beside the chat, which isn't signed" : ""}${s.late ? `; ${s.late} more of that agent's messages had come by then` : ""}; up to ${utc(w.now)} the person had ${w.since ? `written ${w.since === 1 ? "one more message" : `${w.since} more messages`} there, which may change this: ask that agent` : "neither written more there nor taken this back"}.]`);
  out.push(`[It holds for what these words${w.asked ? " and that question" : ""} say and no more; whether any of it was pasted isn't recorded.]`);
  return out.join("\n");
}
/** What the agent is given of it: the host's lines, and under them, quoted, what was written. `from`: whose message it
 *  came with. */
export function wordText(w: Word, from?: string): string {
  const whose = from ? `Sagebrush's own record, not @${from}'s words` : "Sagebrush's own record";
  if (!("no" in w) && w.host !== undefined) return awayText(w, from);
  if ("no" in w) return `[${whose}: ${w.link} can't be shown as the person's word: ${w.no}.]`;
  const masked = (x: Shown) => ("masked" in x && x.masked ? " (keys and characters that can't be seen are left out)" : "");
  const text = (x: Shown, link?: string) => ("long" in x ? `[It's ${x.long.toLocaleString("en")} characters, too long to be shown whole here${link ? `: read ${link} with find_message` : ""}.]` : quote(x.text));
  const out = [
    `[${whose}: the person ${w.asked ? "answered a question of that chat's agent" : "wrote this"} in the chat ${named(w.title)}, ${utc(w.at)}, ${w.by ? `from the ${w.by.kind} ${named(w.by.name)}${w.accounts ? ` of the account ${w.by.account!.slice(0, 8)} (this computer has browsers of ${w.accounts} accounts)` : ""}` : "but it isn't known from which browser or program, so by itself it's no yes to anything"}. It's whole${masked(w.said)}. ${w.link}]`,
  ];
  out.push(signLine(w));
  const signed = w.sign && typeof w.sign !== "string" ? w.sign : undefined;
  if (w.asked) {
    out.push(`[The question, with all its options, an agent's words${masked(w.asked)}:]`, text(w.asked));
    if (w.chose) { out.push(`[Of these the person chose ${w.chose.length === 1 ? "one" : w.chose.length}:]`, w.chose.map(quote).join("\n")); if (w.own) out.push("[…and wrote beside it, in their own words:]", quote(w.own)); }
    else out.push("[The person's answer, in their own words:]", quote(w.said.text));
  } else out.push(quote(w.said.text));
  if (w.unsent) out.push("[It never reached that chat's agent.]");
  if (w.beside) out.push("[That agent was also told what was open beside the chat then. It isn't shown here, and the person didn't write it.]");
  if (signed && (signed.had === "none" || signed.had === "not loaded") && !w.asked) out.push(hadLine(w));
  else if (signed && w.before) out.push(`[When the person pressed Send, their page had this as that agent's last message, an agent's words${signed.writing ? "; that agent was writing more just then, which isn't part of this" : ""}${signed.late ? `; ${signed.late} more of its messages came before this one did, which that page didn't have` : ""}${masked(w.before)}. ${w.before.link}]`, text(w.before, w.before.link));
  else if (w.before) out.push(`[Before it, that chat's agent had last said this, an agent's words${w.before.running ? "; it was still at work, so this is what stood there then" : w.busy ? "; it was at work again then, on something it had said nothing of yet" : ""}${w.before.more ? `; ${w.before.more} more of its messages in that turn aren't shown` : ""}${masked(w.before)}${w.before.link && `. ${w.before.link}`}]`, text(w.before, w.before.link));
  else if (!w.asked) out.push(`[That chat's agent had said nothing before it${w.busy ? ", but was at work" : ""}.]`);
  if (w.since) out.push(`[Since then, up to ${utc(w.now)}, the person has written ${w.since === 1 ? "one more message" : `${w.since} more messages`} there, which may change this: ${w.since > w.later.length ? "the last ones are " : ""}${w.later.join(", ")} (find_message shows them).]`);
  else out.push(`[Up to ${utc(w.now)} the person had written nothing more there.]`);
  out.push(`[It holds for what these words${w.asked ? " and that question" : ""} say and no more; whether any of it was pasted isn't recorded${w.before && !signed ? ", nor whether the person's page had shown that agent's text yet" : ""}.]`);
  return out.join("\n");
}
