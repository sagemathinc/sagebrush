// A chat as Markdown, for the person to copy and paste elsewhere (decided Nov 19 2026): what the person wrote and what
// the agent answered, each of the agent's tool calls on one line (its name and what it worked on), and the files it
// wrote as links. The agent's thinking is left out; a permission prompt is one line, with its answer.
import { errorLine, own, sinceClear, type Artifact, type Thread, type ToolCall, type Turn, type UserEntry } from "./events";

export interface TranscriptOptions {
  /** the agent's name, as the chat shows it ("Claude") */
  agent: string;
  /** a file's address, where the page knows it (else the file is named by its path) */
  link?: (path: string) => string | null | undefined;
}

// (inline code that stays code whatever it holds: a backtick inside is fenced by a longer run, as CommonMark has it)
const code = (s: string) => {
  const runs = s.match(/`+/g) ?? [];
  const fence = "`".repeat(Math.max(0, ...runs.map((r) => r.length)) + 1);
  return fence + (/^`|`$/.test(s) ? " " + s + " " : s) + fence;
};
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

function toolLine(t: ToolCall): string {
  const what = t.summary ? " " + code(oneLine(t.summary).slice(0, 200)) : "";
  return `- ${code(t.name ?? t.tool)}${what}${t.status === "ok" ? "" : ` (${t.status})`}`;
}

function fileLine(a: Artifact, o: TranscriptOptions): string {
  const url = a.path ? o.link?.(a.path) : null;
  const name = a.path ?? a.title;
  return url ? `- file: [${name.replace(/[[\]]/g, "\\$&")}](<${url}>)` : `- file: ${code(name)}`;
}

/** What the person wrote, as Markdown. */
export function userMarkdown(e: UserEntry, steering = false): string {
  if (e.marker) return `--- ${e.text.trim()} ---`;
  const tag = e.mode === "note" ? " (a note, not sent to the agent)" : e.unsent ? " (not sent)" : e.doubt ? " (sent, no answer yet)" : e.mode === "queued" ? " (queued)" : steering ? " (steering)" : "";
  return `**${e.theirs ? "Someone else" : "You"}${tag}:**\n\n${e.text.trim()}`;
}

/** One turn of the agent's, as Markdown: its messages, a line per tool call and per file, a line per prompt. */
export function turnMarkdown(thread: Thread, turn: Turn, o: TranscriptOptions): string {
  // (each turn under the agent that answered it: a chat can switch agents part way)
  //  (an agent in the browser's Linux is named as the chat view names it: "Claude", not "Claude in browser")
  const blocks: string[] = [`**${(turn.agent ?? o.agent).replace(/ in browser$/, "")}:**`];
  // (list lines next to each other are one list)
  const push = (s: string) => {
    const last = blocks[blocks.length - 1];
    if (s.startsWith("- ") && /(^|\n)- [^\n]*$/.test(last) && !last.startsWith("**")) blocks[blocks.length - 1] = last + "\n" + s;
    else blocks.push(s);
  };
  const calls = new Set<string>(); // (a call started again: one line)
  for (const p of turn.parts) {
    if (p.kind === "message") {
      if (p.text.trim()) push(p.text.trim() + (p.truncated ? "\n\n(cut at 256 KiB)" : ""));
    } else if (p.kind === "tool") {
      if (calls.has(p.call)) continue;
      calls.add(p.call);
      const t = own(turn.tools, p.call);
      if (t) push(toolLine(t));
    } else if (p.kind === "artifact") {
      const a = thread.artifacts.find((x) => x.id === p.id);
      if (a) push(fileLine(a, o));
    } else if (p.kind === "steer") {
      // (the person's steer, in its place in the turn)
      const u = thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === p.id);
      if (u) blocks.push(userMarkdown(u, true));
    } else if (p.kind === "attention") {
      const a = own(turn.attention, p.id);
      if (a) push(`- asked: ${oneLine(a.title)} (${a.state === "approved" ? "allowed" : a.state === "denied" ? "denied" : "no answer"})`);
    }
  }
  if (turn.error) push(oneLine(errorLine(turn.error.code, turn.error.message)));
  return blocks.join("\n\n");
}

/** What a new agent is given when the person switches a chat to it (C7): the conversation the old agent had, as
 *  Markdown: only what came after the last Clear, without notes (never sent), lines across the chat (markers), or
 *  messages still waiting in the queue (they go to the new agent themselves). */
export function handoffMarkdown(thread: Thread, o: TranscriptOptions): string {
  const entries = sinceClear(thread.entries).filter((e) => !(e.kind === "user" && (e.marker || e.mode === "note" || e.mode === "queued")));
  // (under a plain heading: the chat's title can be a note's first line, or a message from before the Clear)
  return threadMarkdown({ ...thread, title: "Conversation so far", entries }, o);
}

/** The whole chat, as Markdown: its title, then each entry in order, but for what its host said of the person's sign-ins. */
export function threadMarkdown(thread: Thread, o: TranscriptOptions): string {
  // (a steer shown inside its turn isn't said again on its own)
  const inline = new Set(thread.entries.flatMap((e) => (e.kind === "turn" ? e.parts.filter((p) => p.kind === "steer").map((p) => (p as { id: string }).id) : [])));
  const entries = thread.entries.filter((e) => !(e.kind === "user" && (inline.has(e.id) || e.signIns))).map((e) => (e.kind === "user" ? userMarkdown(e) : turnMarkdown(thread, e, o)));
  return [`# ${oneLine(thread.title) || "Chat"}`, ...entries].join("\n\n") + "\n";
}
