// Tool rows a person can read: what the agent did, and to what (toolWords), and the outcome in a few words
// (toolOutcome), never the tool's JSON. Names as the agent says them: Claude Code's own tools (Bash, Read, Edit, …),
// the host's tools over MCP (mcp__sagebrush_host__x for Claude, sagebrush_host.x for Codex), and Codex's own items.
import { SERVER_NAME } from "../tools/server.ts";

type Args = Record<string, any>;
const s = (p: unknown) => (typeof p === "string" ? p : "");

const WORDS: Record<string, (a: Args) => [string, string]> = {
  // (Claude Code's own tools)
  Bash: (a) => ["Ran command", s(a.command)], Read: (a) => ["Read", s(a.file_path)], Write: (a) => ["Wrote", s(a.file_path)],
  Edit: (a) => ["Edited", s(a.file_path)], MultiEdit: (a) => ["Edited", s(a.file_path)], NotebookEdit: (a) => ["Edited", s(a.notebook_path)],
  Grep: (a) => ["Searched files for", s(a.pattern)], Glob: (a) => ["Listed files", s(a.pattern)],
  WebFetch: (a) => ["Fetched", s(a.url)], WebSearch: (a) => ["Searched the web for", s(a.query)], TodoWrite: () => ["Updated its plan", ""],
  // (Codex's own items: a command, an edit, a web search by what it did)
  shell: (a) => ["Ran command", s(a.command)], edit: (a) => ["Edited", s(a.path)],
  // (the app server names its actions openPage and findInPage; open_page and find_in_page are accepted too)
  web_search: (a) => /^open_?page$/i.test(s(a.action?.type)) ? ["Opened", s(a.action.url)]
    : /^find_?in_?page$/i.test(s(a.action?.type)) ? ["Looked in", `${s(a.action.url)}${a.action.pattern ? ` for “${s(a.action.pattern)}”` : ""}`]
    : ["Searched the web for", s(a.action?.query ?? a.query)],
  // (a picture it drew: drawn.ts)
  imageGeneration: (a) => ["Drew a picture", s(a.prompt)],
  // (one it looked at, an agent of its own, a pause, a plan; `unshown`: an item of a kind not known here)
  imageView: (a) => ["Looked at", s(a.path)], collabAgentToolCall: (a) => ["Used a helper agent", s(a.prompt)],
  sleep: (a) => ["Waited", typeof a.ms === "number" ? `${Math.round(a.ms / 1000)} s` : ""], plan: (a) => ["Made a plan", s(a.text)],
  unshown: (a) => ["Codex did something this version can't show:", s(a.kind)],
  // (the host's own tools over MCP, by address)
  volumes: () => ["Listed the places", ""], ls: (a) => ["Listed files", s(a.path)], read: (a) => ["Read", s(a.path)], write: (a) => ["Wrote", s(a.path)],
  search: (a) => ["Searched file names for", `${s(a.query)}${a.path ? ` in ${s(a.path)}` : ""}`],
  copy: (a) => ["Copied", `${s(a.from)} → ${s(a.to)}`], move: (a) => ["Moved", `${s(a.from)} → ${s(a.to)}`],
  trash: (a) => ["Trashed", s(a.path)], open: (a) => ["Opened", s(a.address)],
};
// (tools whose rows would only be noise)
export const HIDDEN_TOOLS = new Set(["ToolSearch"]);

const baseName = (name: unknown) => { const n = String(name ?? ""), own = [`mcp__${SERVER_NAME}__`, `${SERVER_NAME}.`].find((p) => n.startsWith(p)); return own ? n.slice(own.length) : n; };

/** A tool call as words: [what it did, to what]. */
export function toolWords(name: string, input: unknown): [string, string] {
  const base = baseName(name);
  let a: unknown = input;
  if (typeof a === "string") { try { a = JSON.parse(a); } catch { a = { command: a, path: a }; } }
  const args: Args = a && typeof a === "object" ? (a as Args) : {};
  const f = WORDS[base];
  const r: [string, string] = f ? f(args) : [base.replace(/^mcp__.+?__/, "").replace(/_/g, " "), ""];
  // (Codex runs each command as `bash -lc '…'`: the command itself is what was run)
  if (r[0] === "Ran command") r[1] = r[1].replace(/^(?:\/(?:usr\/)?bin\/)?(?:bash|sh) -lc (?:(['"])([\s\S]*)\1|([^'"\s][\s\S]*))$/, (_m, _q, x, y) => x ?? y);
  return r;
}

/** Whether a tool's output says that a command in it was killed (memory running out does that: share.ts says if it was). */
export const wasKilled = (text: string) => /\bexit(?:ed with)? (?:code|status) 137\b|\bSIGKILL\b/i.test(text) || (/\bkilled\b/i.test(text) && text.split("\n").some(killedLine));
// (a shell's line: "Killed", or "bash: line 1: 4242 Killed  ./big". Each looked at once, however long: an output's one
//  line may be all of it)
function killedLine(l: string): boolean {
  if (/^killed\b/i.test(l)) return true;
  const word = /\bkilled\b/gi, from = l.indexOf(": ");
  word.lastIndex = from + 2;
  return from >= 0 && word.test(l);
}
/** A call's row: what it was on, and what came of it. `why` (that it was ended for memory) is always there in full, the
 *  command before it cut. */
export const callRow = (on: string, why: string | null, outcome: string, ok: boolean) => {
  const room = 200 - (why?.length ?? 0) - 3;
  return ([why && on.length > room ? `${on.slice(0, room - 1)}…` : on, why ?? outcome].filter(Boolean).join(" → ") || (ok ? "done" : "failed")).slice(0, 200);
};

/** A tool's result in a few words: a failure's first line; for a success, its first informative line of output, or
 *  nothing (the row then says what was done, to what); never JSON. */
export function toolOutcome(_name: string, text: string, ok: boolean): string {
  const t = String(text ?? "");
  let j: any = null;
  try { j = JSON.parse(t); } catch {}
  if (!ok) {
    // (a failure given as JSON: its words (error, or message), never the JSON)
    if (j && typeof j === "object") { const w = [j.error, j.message, j.error?.message].find((x) => typeof x === "string" && x.trim()); return w ? w.split("\n")[0].slice(0, 160) : "failed"; }
    return t.split("\n")[0].slice(0, 160);
  }
  if (j && typeof j === "object") return "";
  return t.split("\n").find((l) => l.trim())?.slice(0, 120) ?? "";
}
