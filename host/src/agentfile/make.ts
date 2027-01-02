// An agent's file (format.ts) from a conversation of this host, in a process of its own (worker.ts): its log, the files
// attached to it, and what its agent still has in its context. Text by text: what looks like a key, or is one this host
// knows, becomes [key]. What was left out is said.
//   For the person themselves: all of it. For someone else (`other`): what the chat shows of the two of them, no tool
//   calls, thinking, other agents' messages, wakes, sensors' own runs or messages the agent never had; and its context only if the person said so (`context`), as that
//   holds what the chat doesn't show: then without thinking and without what only the model's maker can read.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { recordText } from "../agents/record-packed.ts";
import { NOT_SIGNED_IN } from "../agents/turn.ts";
import { readMeta } from "../chats/log.ts";
import { scrubCredentials } from "../secrets.ts";
import { attachmentName } from "./attachment.ts";
import { contextForFile, contextOf, linesOf, maskAll } from "./context.ts";
import { withoutTime } from "../../../web/workspace/person-time.ts";
import { privateOut } from "../memory/taken-out.ts";
import { asSeen, type Event, eventOf, line, LIMITS, type Program, refOf } from "./format.ts";
import { AgentFile } from "./write.ts";

export type Make = {
  out: string; chat: string; other: boolean; context: boolean; attachments: string; known: string[];
  agent: { program: Program; title: string; name?: string; model?: string; effort?: string }; from: { name: string; id: string }; by: string;
  /** which message named it, if any */ titleFrom?: string;
  /** those found already, in its title */ keys?: number;
  /** a provider's filter stopped its agent, and nobody has seen to that: so it is where this goes, too */ held?: boolean;
};
export type Made = { title: string; size: number; messages: number; files: number; context: number | null; keys: number; left_out: string[] };
const FILES = 500_000_000, NOT_OTHERS = new Set(["thinking_delta", "tool_call_started", "tool_call_finished", "turn_meta", "turn_error"]);

/** Claude Code's record as far as that message, where its agent has gone back to it and hasn't begun there yet. */
const upTo = (text: string, id?: string) => { const at = id ? text.indexOf(`"uuid":"${id}"`) : -1, end = at < 0 ? -1 : text.indexOf("\n", at); return end < 0 ? text : text.slice(0, end + 1); };
/** The log's events in order, whole: its closed chunks, then what follows them. */
function* logOf(chat: string): Generator<Record<string, any>> {
  let last = 0;
  const files = readdirSync(join(chat, "chunks")).filter((f) => /^\d+-\d+\.jsonl$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)).map((f) => join(chat, "chunks", f)), live = join(chat, "live.jsonl");
  for (const f of existsSync(live) ? [...files, live] : files) for (const e of linesOf(readFileSync(f, "utf8"))) if (Number(e.seq) > last) { last = Number(e.seq); yield e; }
}

const answerKey = (p: Record<string, any>) => JSON.stringify([p.turn_id, p.event.message]);

/** A turn can start without the program ever taking its messages. The host keeps the reason on the turn, but
 *  the file leaves out instructions to retry. Give those messages waiting receipts instead, unless tried again. */
function forFile(chat: string) {
  // The local importer's record of files in answers and incoming agent messages. This never goes into the ZIP.
  const attached = new Map<string, Set<string>>(), incoming = new Map<string, Set<string>>();
  // (taking back a message removes it from the queue, but can't take it out of the program's session)
  const failed = new Map<string, "signin" | "setup">(), waiting = new Set<string>(), refused = new Set<string>();
  const seen = asSeen((function* () {
    let turn: string | undefined, ids: string[] = [], t = 0;
    for (const x of logOf(chat)) {
      const e = eventOf(x), p = x.params, ev = p?.event;
      if (e && ev?.type === "text_delta" && Array.isArray(ev.attached)) attached.set(answerKey(p), new Set(ev.attached));
      if (e?.method === "chat.message" && p.author === "agent" && Array.isArray(p.attached)) incoming.set(p.id, new Set(p.attached));
      if (e) { yield e; t = e.t; }
      if (!p) continue;
      if (x.method === "turn.event") {
        if (ev?.type === "turn_started") {
          turn = p.turn_id; ids = (e?.params.messages as string[] | undefined) ?? [];
          for (const id of ids) waiting.delete(id);
          // Personal copies keep the outcome, never an instruction to try the turn again.
          if (turn && (ev.notTaken === "signin" || ev.notTaken === "setup")) {
            failed.set(turn, ev.notTaken);
            if (ev.notTaken === "signin") for (const id of ids) refused.add(id);
          }
        } else if (turn && turn === p.turn_id) {
          // Starting a retry doesn't tell us that it took the words. Setup itself may have failed again.
          if (ev?.type === "turn_finished" && ev.outcome === "completed" && !failed.has(turn)) {
            for (const id of ids) refused.delete(id);
          }
          const out = ev?.type === "turn_error" && ev.code === NOT_SIGNED_IN && ev.waits === true;
          if (out || ev?.type === "model_prep" && ev.state === "failed" && ev.step !== "back") {
            if (out || !failed.has(turn)) failed.set(turn, out ? "signin" : "setup");
            for (const id of ids) { waiting.add(id); if (out) refused.add(id); }
          }
        }
      } else if (x.method === "chat.cleared") refused.clear();
      else if (x.method === "chat.message" || x.method === "chat.receipt" && p.state === "dropped") waiting.delete(p.id);
    }
    for (const id of waiting) yield { t, method: "chat.receipt", params: { id, state: "queued" } };
  })());
  return { ...seen, failed, refused, attached, incoming };
}

export function make(j: Make): Made {
  let keys = j.keys ?? 0, others = 0, tools = 0, never = 0, bytes = 0;
  const relative = (s: string) => j.other ? s.replaceAll(j.attachments + "/", "Attachments/") : s;
  // (a note marked private is taken out of a file for someone else where its mark is found, whoever wrote it down there)
  const notes = j.other ? privateOut() : null;
  const mask = (had: string) => { const s = notes ? notes.text(had) : had, t = scrubCredentials(s, j.known); if (t !== s) keys += Math.max(1, t.split("[key]").length - s.split("[key]").length); return t; };
  const unplaced = (s: string) => mask(withoutTime(s));
  // ---- its events, as the person sees the chat; for someone else, of the two of them only (and the pictures it drew)
  const drawn = new Set<string>(), step = (p: Record<string, any>) => `${p.turn_id}\n${p.event.call}`;
  const seen = forFile(j.chat), { unsent, fresh, failed, refused } = seen, kept = new Set<unknown>();
  if (j.other) for (const e of seen.events) { const p = e.params as Record<string, any>; if (p.event?.picture) drawn.add(step(p)); }
  const log = !j.other ? seen.events : seen.events.filter((e) => {
    const p = e.params as Record<string, any>;
    // (of a sensor's own run also what it asked, and what was written into it)
    if (e.method === "turn.event" && failed.has(p.turn_id)) return false;
    if (e.method === "chat.notice" || fresh.has(p.turn_id)) return void others++;
    if (e.method === "chat.message") { if (p.author !== "person") return void others++; if (unsent.has(p.id)) return void never++; kept.add(p.id); }
    if (e.method === "chat.receipt") return kept.has(p.id);
    if (e.method === "turn.event" && NOT_OTHERS.has(p.event.type) && !(p.event.call && drawn.has(step(p)))) { if (p.event.type === "tool_call_started") tools++; return false; }
    return true;
  });
  if (!log.some((e) => e.method === "chat.message")) throw new Error("there's no message in this chat yet");

  // (even its title can have come from a message that stays behind)
  // An imported title is stored as a fixed one. Remember what named it until the person renames it.
  const titleFrom = j.titleFrom ?? seen.events.find((e) => e.method === "chat.message" && e.params.named === j.agent.title)?.params.id;
  const omitTitle = j.other && titleFrom && !kept.has(titleFrom);
  if (omitTitle) keys = 0;
  const title = omitTitle ? "A chat" : relative(mask(line(j.agent.title))) || "A chat", f = new AgentFile(j.out), left: string[] = [];
  try {
    // ---- the files the person attached, by the names their messages have for them
    const there = existsSync(j.attachments) ? readdirSync(j.attachments, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name).sort((a, b) => b.length - a.length) : [], given = new Map<string, string | null>();
    // (as it's written in code, in an address between <>, and in an attribute: web/agents/attach.ts)
    const forms = (n: string) => [...new Set([n, n.replace(/[<>\\&]/g, "\\$&"), n.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")])];
    const used = new Set<string>(), missing = new Set<string>();
    const place = (n: string) => {
      if (!given.has(n)) {
        let to: string | null = null;
        try {
          const p = join(j.attachments, n), size = statSync(p).size;
          if (bytes + size <= FILES) {
            const name = `files/${attachmentName(n, used)}`;
            f.add(name, readFileSync(p)); bytes += size; to = name;
          }
        } catch { /* no longer readable */ }
        if (!to) missing.add(n);
        given.set(n, to);
      }
      return given.get(n)!;
    };
    const named = new RegExp(`([\`"'<(])(?:${j.attachments.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|Attachments)/`, "g");
    const closer = new Map([["`", "`"], ['"', '"'], ["'", "'"], ["<", ">"], ["(", ")"]]);
    const refs = (text: string, attached: boolean, imported?: Set<string>) => {
      if (imported) for (const path of imported) if (!there.includes(basename(path))) missing.add(basename(path));
      if (!text.includes("Attachments/")) return text;
      for (const n of there) for (const w of forms(n)) for (const at of [`${j.attachments}/${w}`, `Attachments/${w}`]) {
        if (!text.includes(at) || (!attached && !given.get(n) && !imported?.has(join(j.attachments, n)))) continue;
        // In prose a name ends at whatever can't go on it: "a.csv's", "a.csv," and "a.csv." have a.csv; "a.csv.bak", "a.csv-old"
        // and "b/Attachments/a.csv" are other files. In code, quotes and <> only the whole of it counts: a space or a comma there
        // can be part of a longer name.
        const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_.~%/\\\\-])${at.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{M}\\p{N}_~%-]|\\.+[\\p{L}\\p{N}_~%-])`, "gu");
        text = text.replace(re, (match, offset) => {
          const quote = text[offset - 1], end = quote === "(" ? undefined : closer.get(quote);
          if (end && text[offset + match.length] !== end) return match;
          const to = place(n);
          return to ? refOf(to) : match;
        });
      }
      // (one the person attached that isn't there any more)
      if (attached) for (const m of text.matchAll(named)) {
        const at = m.index + m[0].length, end = text.indexOf(closer.get(m[1])!, at);
        if (end <= at) continue;
        let name = text.slice(at, end);
        if (m[1] === "<") name = name.replace(/\\([<>\\&])/g, "$1");
        if (m[1] === '"') name = name.replace(/&lt;/g, "<").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
        if (!name.includes("\n")) missing.add(name);
      }
      return relative(text);
    };
    // (that it was held once, where it came from itself, is over)
    const events = log.filter((e) => e.method !== "chat.held").map((e) => {
      // (its agent can have repeated what it was told of the person's time; what the person wrote stays theirs)
      const p = maskAll(e.params, j.other && e.method !== "chat.message" ? unplaced : mask) as Record<string, any>;
      if (e.method === "chat.message") {
        if (!j.other && p.id === titleFrom && unsent.has(p.id)) p.named = title;
        else delete p.named;
      }
      if (!j.other && p.event?.type === "turn_started" && failed.has(p.turn_id)) p.event.notTaken = failed.get(p.turn_id);
      if (typeof p.text === "string") p.text = refs(p.text, p.author === "person", p.author === "agent" ? seen.incoming.get(p.id) : undefined);
      if (typeof p.event?.text === "string") p.event.text = refs(p.event.text, false, p.event.type === "text_delta" ? seen.attached.get(answerKey(p)) : undefined);
      if (j.other && (p.event?.type === "tool_call_finished" || p.event?.type === "tool_call_started")) for (const k of ["summary", "input", "body", "body_cut", "diff"]) delete p.event[k];
      if (p.event?.picture) { const n = p.event.picture.path.split("/").pop(), to = there.includes(n) ? place(n) : null; if (to) p.event.picture.path = refOf(to); else { delete p.event.picture; missing.add(n); } }
      return { ...e, params: p };
    });
    if (j.held) events.push({ t: events.at(-1)?.t ?? 0, method: "chat.held", params: {} });
    f.add("log.jsonl", events.map((e) => JSON.stringify(e)).join("\n") + "\n");
    // (for people: relative addresses, which a reader of Markdown opens beside it)
    f.add("transcript.md", `# ${title}\n${events.flatMap((e) => {
      const p = e.params as Record<string, any>, m = e.method, run = fresh.has(p.turn_id ?? p.id);
      const status = unsent.get(p.id), note = status === "waiting" ? " (not sent yet)" : status === "dropped" ? " (it never reached the agent)" : "";
      const says = m === "chat.message" ? (p.author === "person" ? `${p.theirs ? "Someone else" : "Person"}${note}` : p.author === "agent" ? (p.from ? `@${p.from}` : "An agent") : run ? "What started a run of its own, for a sensor" : "What woke the agent") : m === "chat.ask" ? "The agent asks" : p.event?.type === "text_delta" || p.event?.picture ? (run ? "That run" : "Agent") : null;
      const words = `${p.event?.picture ? `![A picture it drew](${p.event.picture.path})` : p.text ?? p.event?.text}${(p.options ?? []).map((o: any) => `\n- ${o.label}${o.description ? `: ${o.description}` : ""}`).join("")}`;
      return says ? [`\n**${says}**, ${new Date(e.t).toISOString().slice(0, 16).replace("T", " ")} UTC\n\n${words.replaceAll("agentfile:files/", "files/")}\n`] : [];
    }).join("")}`);

    // ---- what its agent still has in its context
    const { program } = j.agent, at = join(j.chat, "agent", program === "claude" ? "claude-transcript.jsonl" : "codex-rollout.jsonl");
    // (the program can have written down a message before it refused it)
    const withheld = j.other && j.context && refused.size > 0;
    const wanted = !j.other || j.context && !withheld, had = wanted ? recordText(at) : null, raw = had !== null ? contextOf(program, upTo(had, program === "claude" ? readMeta(join(j.chat, "meta.json"))?.from?.id : undefined), { id: "00000000-0000-4000-8000-000000000000", cwd: "/", now: Date.now() }) : null;
    const c = raw && contextForFile(program, raw, j.other, j.other ? unplaced : mask, (s) => refs(s, false));
    if (c) f.add(`context/${program}.jsonl`, c.text);
    if (withheld) left.push("The agent's context may contain a message that was waiting for sign-in, even one taken back since. A new agent gets the end of the chat instead");
    else if (!wanted) left.push("What the agent has in its context: a new agent gets the end of the chat, quoted");
    else if (!c) left.push("What the agent had in its context: there's none kept. A new agent gets the end of the chat instead");
    else if (c.compacted) left.push("What the agent did before its last summary, but for the chat's own messages: it doesn't have that here either");
    if (j.other && c) left.push("Its thinking. The context can still include tool calls and results, messages from other agents and what woke it, even though the chat leaves them out", "Your notes and shared pages that were sent with messages, and what it asked your memory and was told. The context can still include what it read in your notes or pages itself, or repeated");
    else if (j.other) left.push(tools || others ? "Its tool calls and thinking, messages from other agents, what woke it, and its sensors' own runs" : "Its thinking");
    if (never) left.push(`${never} ${never === 1 ? "message" : "messages"} of yours that never reached the agent`);
    const lost = missing.size;
    if (lost) left.push(`${lost} attached ${lost === 1 ? "file" : "files"}: not there any more, too large, or not readable`);
    if (keys) left.push(`What looks like a key, in ${keys} ${keys === 1 ? "place" : "places"}: it says [key] there now unless the whole signed block was left out. A password in ordinary words can't be recognised: look for those yourself`);
    // (whether one was found or not: one that wasn't is what this is about)
    if (notes) left.push(`Notes marked "Not for other people" are taken out where Sagebrush can find them. They can still be in it: in the agent's own words, shown by a command in another form, read from a file, or from an older brief. Look through the file before you give it away; it's an ordinary zip file`);
    // (a file for the person themselves has tool calls and the context, and notes in both)
    const some = !j.other || !!c;
    left.push(`What it may do, its project, ${some ? "" : "notes, "}sensors, watches and schedules, and the files it worked on`, ...(some && !j.other ? ["Your memory and shared pages themselves. Notes and pages that the agent was sent, or looked up, are in the file, those marked \"Not for other people\" too"] : []), "Sign-ins and keys");
    const messages = events.filter((e) => e.method === "chat.message").length;
    f.finish({ made: Date.now(), by: j.by, from: { kind: "sagebrush", ...(j.other ? { id: j.from.id } : j.from) }, agent: { ...j.agent, title }, counts: { messages, events: events.length }, left_out: left });
    return { title, size: statSync(j.out).size, messages, files: [...given.values()].filter(Boolean).length, context: c?.messages ?? null, keys, left_out: left };
  } catch (e) { f.abort(); throw e; }
}
