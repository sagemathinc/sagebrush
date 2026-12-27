// An agent's file (format.ts) from a conversation of this host, in a process of its own (worker.ts): its log, the files
// attached to it, and what its agent still has in its context. Text by text: what looks like a key, or is one this host
// knows, becomes [key]. What was left out is said.
//   For the person themselves: all of it. For someone else (`other`): what the chat shows of the two of them, no tool
//   calls, thinking, other agents' messages, wakes, sensors' own runs or messages the agent never had; and its context only if the person said so (`context`), as that
//   holds what the chat doesn't show: then without thinking and without what only the model's maker can read.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readMeta } from "../chats/log.ts";
import { scrubCredentials } from "../secrets.ts";
import { attachmentName } from "./attachment.ts";
import { contextOf, linesOf, maskAll, withoutThinking } from "./context.ts";
import { asSeen, type Event, eventOf, line, LIMITS, type Program, refOf } from "./format.ts";
import { AgentFile } from "./write.ts";

export type Make = {
  out: string; chat: string; other: boolean; context: boolean; attachments: string; known: string[];
  agent: { program: Program; title: string; name?: string; model?: string; effort?: string }; from: { name: string; id: string }; by: string;
  /** those found already, in its title */ keys?: number;
};
export type Made = { title: string; size: number; messages: number; files: number; context: number | null; keys: number; left_out: string[] };
const FILES = 500_000_000, NOT_OTHERS = new Set(["thinking_delta", "tool_call_started", "tool_call_finished", "turn_meta", "turn_error"]);

/** Claude Code's record as far as that message, where its agent has gone back to it and hasn't begun there yet. */
const upTo = (text: string, id?: string) => { const at = id ? text.indexOf(`"uuid":"${id}"`) : -1, end = at < 0 ? -1 : text.indexOf("\n", at); return end < 0 ? text : text.slice(0, end + 1); };
/** The log's events in order, whole: its closed chunks, then what follows them. */
function* logOf(chat: string): Generator<unknown> {
  let last = 0;
  const files = readdirSync(join(chat, "chunks")).filter((f) => /^\d+-\d+\.jsonl$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)).map((f) => join(chat, "chunks", f)), live = join(chat, "live.jsonl");
  for (const f of existsSync(live) ? [...files, live] : files) for (const e of linesOf(readFileSync(f, "utf8"))) if (Number(e.seq) > last) { last = Number(e.seq); yield e; }
}

export function make(j: Make): Made {
  let keys = j.keys ?? 0, others = 0, tools = 0, never = 0, bytes = 0;
  const mask = (s: string) => { const t = scrubCredentials(s, j.known); if (t !== s) keys += Math.max(1, t.split("[key]").length - s.split("[key]").length); return t; };
  // ---- its events, as the person sees the chat; for someone else, of the two of them only (and the pictures it drew)
  const drawn = new Set<string>(), step = (p: Record<string, any>) => `${p.turn_id}\n${p.event.call}`;
  const seen = asSeen((function* () { for (const x of logOf(j.chat)) { const e = eventOf(x); if (e) yield e; } })()), { unsent, fresh } = seen, kept = new Set<unknown>();
  if (j.other) for (const e of seen.events) { const p = e.params as Record<string, any>; if (p.event?.picture) drawn.add(step(p)); }
  const log = !j.other ? seen.events : seen.events.filter((e) => {
    const p = e.params as Record<string, any>;
    // (of a sensor's own run also what it asked, and what was written into it)
    if (e.method === "chat.notice" || fresh.has(p.turn_id)) return void others++;
    if (e.method === "chat.message") { if (p.author !== "person") return void others++; if (unsent.has(p.id)) return void never++; kept.add(p.id); }
    if (e.method === "chat.receipt") return kept.has(p.id);
    if (e.method === "turn.event" && NOT_OTHERS.has(p.event.type) && !(p.event.call && drawn.has(step(p)))) { if (p.event.type === "tool_call_started") tools++; return false; }
    return true;
  });
  if (!log.some((e) => e.method === "chat.message")) throw new Error("there's no message in this chat yet");

  const title = mask(line(j.agent.title)) || "A chat", f = new AgentFile(j.out), left: string[] = [];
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
    const refs = (text: string, attached: boolean) => {
      if (!text.includes("Attachments/")) return text;
      for (const n of there) for (const w of forms(n)) for (const at of [`${j.attachments}/${w}`, `Attachments/${w}`]) {
        if (!text.includes(at) || (!attached && !given.get(n))) continue;
        // (a longer path that only ends so is another file's)
        const re = new RegExp(`(^|[\\s(<"'\`])${at.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[\\s)>"'\`])`, "g");
        text = text.replace(re, (match, before, offset) => {
          // Inside quotes a space can be part of a longer, missing name. Only pack an exact match.
          const end = closer.get(before);
          if (end && text[offset + match.length] !== end) return match;
          const to = place(n);
          return to ? `${before}${refOf(to)}` : match;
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
      return text;
    };
    const events = log.map((e) => {
      const p = maskAll(e.params, mask) as Record<string, any>;
      if (typeof p.text === "string") p.text = refs(p.text, p.author === "person");
      if (typeof p.event?.text === "string") p.event.text = refs(p.event.text, false);
      if (j.other && p.event?.call) for (const k of ["summary", "input", "body", "body_cut"]) delete p.event[k];
      if (p.event?.picture) { const n = p.event.picture.path.split("/").pop(), to = there.includes(n) ? place(n) : null; if (to) p.event.picture.path = refOf(to); else { delete p.event.picture; missing.add(n); } }
      return { ...e, params: p };
    });
    f.add("log.jsonl", events.map((e) => JSON.stringify(e)).join("\n") + "\n");
    // (for people: relative addresses, which a reader of Markdown opens beside it)
    f.add("transcript.md", `# ${title}\n${events.flatMap((e) => {
      const p = e.params as Record<string, any>, m = e.method, run = fresh.has(p.turn_id ?? p.id);
      const status = unsent.get(p.id), note = status === "waiting" ? " (not sent yet)" : status === "dropped" ? " (it never reached the agent)" : "";
      const says = m === "chat.message" ? (p.author === "person" ? `${p.theirs ? "Someone else" : "Person"}${note}` : p.author === "agent" ? `@${p.from}` : run ? "What started a run of its own, for a sensor" : "What woke the agent") : m === "chat.ask" ? "The agent asks" : p.event?.type === "text_delta" || p.event?.picture ? (run ? "That run" : "Agent") : null;
      const words = `${p.event?.picture ? `![A picture it drew](${p.event.picture.path})` : p.text ?? p.event?.text}${(p.options ?? []).map((o: any) => `\n- ${o.label}${o.description ? `: ${o.description}` : ""}`).join("")}`;
      return says ? [`\n**${says}**, ${new Date(e.t).toISOString().slice(0, 16).replace("T", " ")} UTC\n\n${words.replaceAll("agentfile:files/", "files/")}\n`] : [];
    }).join("")}`);

    // ---- what its agent still has in its context
    const { program } = j.agent, at = join(j.chat, "agent", program === "claude" ? "claude-transcript.jsonl" : "codex-rollout.jsonl");
    const wanted = !j.other || j.context, raw = wanted && existsSync(at) ? contextOf(program, upTo(readFileSync(at, "utf8"), program === "claude" ? readMeta(join(j.chat, "meta.json"))?.from?.id : undefined), { id: "00000000-0000-4000-8000-000000000000", cwd: "/", now: Date.now() }) : null;
    const c = raw && j.other ? withoutThinking(program, raw) : raw;
    if (c) f.add(`context/${program}.jsonl`, [...linesOf(c.text)].map((l) => JSON.stringify(maskAll(l, mask))).join("\n") + "\n");
    if (!wanted) left.push("What the agent has in its context: a new agent gets the end of the chat, quoted");
    else if (!c) left.push("What the agent had in its context: there's none kept. A new agent gets the end of the chat instead");
    else if (c.compacted) left.push("What the agent did before its last summary, but for the chat's own messages: it doesn't have that here either");
    if (j.other) left.push(tools || others ? "Its tool calls and thinking, messages from other agents, what woke it, and its sensors' own runs" : "Its thinking");
    if (never) left.push(`${never} ${never === 1 ? "message" : "messages"} of yours that never reached the agent`);
    const lost = missing.size;
    if (lost) left.push(`${lost} attached ${lost === 1 ? "file" : "files"}: not there any more, too large, or not readable`);
    if (keys) left.push(`What looks like a key, in ${keys} ${keys === 1 ? "place" : "places"}: it says [key] there now. A password in ordinary words can't be recognised: look for those yourself`);
    left.push("What it may do, its project, notes, sensors, watches and schedules, and the files it worked on", "Sign-ins and keys");
    const messages = events.filter((e) => e.method === "chat.message").length;
    f.finish({ made: Date.now(), by: j.by, from: { kind: "sagebrush", ...j.from }, agent: { ...j.agent, title }, counts: { messages, events: events.length }, left_out: left });
    return { title, size: statSync(j.out).size, messages, files: [...given.values()].filter(Boolean).length, context: c?.messages ?? null, keys, left_out: left };
  } catch (e) { f.abort(); throw e; }
}
