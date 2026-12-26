// An agent's file (format.ts) from a conversation of this host, in a process of its own (worker.ts): its log, the files
// attached to it, and what its agent still has in its context. Text by text: what looks like a key, or is one this host
// knows, becomes [key]. What was left out is said.
//   For the person themselves: all of it. For someone else (`other`): what the chat shows of the two of them, no tool
//   calls, thinking, other agents' messages or wakes; and its context only if the person said so (`context`), as that
//   holds what the chat doesn't show: then without thinking and without what only the model's maker can read.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { scrubCredentials } from "../secrets.ts";
import { contextOf, linesOf, maskAll, withoutThinking } from "./context.ts";
import { type Event, eventOf, line, LIMITS, type Program, refOf } from "./format.ts";
import { AgentFile } from "./write.ts";

export type Make = {
  out: string; chat: string; other: boolean; context: boolean; attachments: string; known: string[];
  agent: { program: Program; title: string; name?: string; model?: string; effort?: string }; from: { name: string; id: string }; by: string;
};
export type Made = { size: number; messages: number; files: number; context: number | null; keys: number; left_out: string[] };
const FILES = 500_000_000, NOT_OTHERS = new Set(["thinking_delta", "tool_call_started", "tool_call_finished", "turn_meta", "turn_error"]);

/** The log's events in order, whole: its closed chunks, then what follows them. */
function* logOf(chat: string): Generator<unknown> {
  let last = 0;
  const files = readdirSync(join(chat, "chunks")).filter((f) => /^\d+-\d+\.jsonl$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)).map((f) => join(chat, "chunks", f)), live = join(chat, "live.jsonl");
  for (const f of existsSync(live) ? [...files, live] : files) for (const e of linesOf(readFileSync(f, "utf8"))) if (Number(e.seq) > last) { last = Number(e.seq); yield e; }
}

export function make(j: Make): Made {
  let keys = 0, others = 0, tools = 0, lost = 0, bytes = 0;
  const mask = (s: string) => { const t = scrubCredentials(s, j.known); if (t !== s) keys += Math.max(1, t.split("[key]").length - s.split("[key]").length); return t; };
  // ---- its events; a message's pieces put together, so that a key over two of them is seen
  const log: Event[] = [], runs: { text: string[]; into: Record<string, any> }[] = [], open = new Map<string, { of: string; run: (typeof runs)[number] }>();
  for (const x of logOf(j.chat)) {
    const e = eventOf(x);
    if (!e) continue;
    const p = e.params as Record<string, any>, ev = p.event;
    if (j.other && (e.method === "chat.notice" || (e.method === "chat.message" && p.author !== "person"))) { others++; continue; }
    if (j.other && ev && NOT_OTHERS.has(ev.type)) { if (ev.type === "tool_call_started") tools++; continue; }
    if (ev?.type === "text_delta" || ev?.type === "thinking_delta") {
      const of = `${ev.type}\n${ev.message ?? ""}\n${ev.revision ?? ""}`, had = open.get(p.turn_id);
      if (had?.of === of) { had.run.text.push(ev.text); continue; }
      const run = { text: [ev.text], into: ev }; runs.push(run); open.set(p.turn_id, { of, run });
    } else if (ev) open.delete(p.turn_id);
    log.push(e);
  }
  for (const { text, into } of runs) into.text = text.join("");
  if (!log.some((e) => e.method === "chat.message")) throw new Error("there's no message in this chat yet");

  const f = new AgentFile(j.out), left: string[] = [];
  try {
    // ---- the files the person attached, by the names their messages have for them
    const there = existsSync(j.attachments) ? readdirSync(j.attachments, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name).sort((a, b) => b.length - a.length) : [], given = new Map<string, string | null>();
    // (as it's written in code, in an address between <>, and in an attribute: web/agents/attach.ts)
    const forms = (n: string) => [...new Set([n, n.replace(/[<>\\&]/g, "\\$&"), n.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")])];
    const place = (n: string) => {
      if (!given.has(n)) {
        const p = join(j.attachments, n), size = statSync(p).size, name = `files/${n.replace(/[^\p{L}\p{N}._ -]+/gu, "-").replace(/^[.\-~ ]+|[ .]+$/g, "").slice(-120) || "file"}`;
        let to: string | null = name;
        for (let i = 2; [...given.values()].includes(to); i++) to = name.replace(/(\.[^.]*)?$/, `-${i}$1`);
        if (bytes + size > FILES) to = null; else try { f.add(to, readFileSync(p)); bytes += size; } catch { to = null; }
        if (!to) lost++;
        given.set(n, to);
      }
      return given.get(n)!;
    };
    const refs = (text: string, attached: boolean) => {
      if (!text.includes("Attachments/")) return text;
      for (const n of there) for (const w of forms(n)) for (const at of [`${j.attachments}/${w}`, `Attachments/${w}`]) {
        if (!text.includes(at) || (!attached && !given.get(n))) continue;
        // (a longer path that only ends so is another file's)
        const re = new RegExp(`(^|[\\s(<"'\`])${at.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[\\s)>"'\`])`, "g");
        if (re.test(text)) { const to = place(n); if (to) text = text.replace(re, (_, b) => `${b}${refOf(to)}`); }
      }
      return text;
    };
    const events = log.map((e) => {
      const p = maskAll(e.params, mask) as Record<string, any>;
      if (typeof p.text === "string") p.text = refs(p.text, p.author === "person");
      if (typeof p.event?.text === "string") p.event.text = refs(p.event.text, false);
      return { ...e, params: p };
    });
    f.add("log.jsonl", events.map((e) => JSON.stringify(e)).join("\n") + "\n");
    // (for people: relative addresses, which a reader of Markdown opens beside it)
    f.add("transcript.md", `# ${line(j.agent.title) || "A chat"}\n${events.flatMap((e) => {
      const p = e.params as Record<string, any>, says = e.method === "chat.message" && p.author !== "host" ? (p.author === "agent" ? `@${p.from}` : p.theirs ? "Someone else" : "Person") : p.event?.type === "text_delta" ? "Agent" : null;
      return says ? [`\n**${says}**, ${new Date(e.t).toISOString().slice(0, 16).replace("T", " ")} UTC\n\n${String(p.text ?? p.event.text).replaceAll("agentfile:files/", "files/")}\n`] : [];
    }).join("")}`);

    // ---- what its agent still has in its context
    const { program } = j.agent, at = join(j.chat, "agent", program === "claude" ? "claude-transcript.jsonl" : "codex-rollout.jsonl");
    const wanted = !j.other || j.context, raw = wanted && existsSync(at) ? contextOf(program, readFileSync(at, "utf8"), { id: "00000000-0000-4000-8000-000000000000", cwd: "/", now: Date.now() }) : null;
    const c = raw && j.other ? withoutThinking(program, raw) : raw;
    if (c) f.add(`context/${program}.jsonl`, [...linesOf(c.text)].map((l) => JSON.stringify(maskAll(l, mask))).join("\n") + "\n");
    if (!wanted) left.push("What the agent has in its context: a new agent gets the end of the chat, quoted");
    else if (!c) left.push("What the agent had in its context: there's none kept. A new agent gets the end of the chat instead");
    else if (c.compacted) left.push("What the agent did before its last summary, but for the chat's own messages: it doesn't have that here either");
    if (j.other) left.push(tools || others ? "Its tool calls and thinking, messages from other agents, and what woke it" : "Its thinking");
    if (lost) left.push(`${lost} attached ${lost === 1 ? "file" : "files"}: too large, or not readable`);
    if (keys) left.push(`What looks like a key, in ${keys} ${keys === 1 ? "place" : "places"}: it says [key] there now. A password in ordinary words can't be recognised: look for those yourself`);
    left.push("What it may do, its project, notes, sensors, watches and schedules, and the files it worked on", "Sign-ins and keys");
    const messages = events.filter((e) => e.method === "chat.message").length;
    f.finish({ made: Date.now(), by: j.by, from: { kind: "sagebrush", ...j.from }, agent: { ...j.agent, title: mask(j.agent.title) }, counts: { messages, events: events.length }, left_out: left });
    return { size: statSync(j.out).size, messages, files: [...given.values()].filter(Boolean).length, context: c?.messages ?? null, keys, left_out: left };
  } catch (e) { f.abort(); throw e; }
}
