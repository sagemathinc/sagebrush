// What an agent still had in its context, as its program keeps it (Claude Code's transcript, Codex's rollout), made into
// one that another place can go on with: from its last compaction on, since only that is sent to the model; only the
// messages, so that the instructions of where it ran (its host's words, its folder, its tools' lists) stay behind and
// those of where it goes on count; under a new id, so that the two never write to one session.
// Used where a file is made and again where one is read (it's whatever its maker wrote).
// (Checked with Claude Code 2.1.354 and Codex 0.177.3.)
import { withoutNotes } from "../memory/taken-out.ts";
import type { Program } from "./format.ts";

type Obj = Record<string, any>;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const obj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const pick = (o: Obj, ks: readonly string[]) => Object.fromEntries(ks.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
export const linesOf = function* (text: string): Generator<Obj> {
  for (let at = 0; at < text.length;) {
    let nl = text.indexOf("\n", at); if (nl < 0) nl = text.length;
    const l = text.slice(at, nl); at = nl + 1;
    // (a line cut short, or that isn't one of the program's, isn't a message)
    if (l.trim()) { try { const o = JSON.parse(l); if (obj(o)) yield o; } catch {} }
  }
};
export type Context = { text: string; messages: number; /** it starts at a compaction's summary */ compacted: boolean };
export type Where = { id: string; cwd: string; now: number; /** the model provider Codex uses here: a thread without one can't be gone on with */ provider?: string; /** Attachment paths in a session being restored. */ refs?: (text: string) => string };
function sessionLines(text: string, { refs }: Where): Obj[] {
  return refs ? Array.from(linesOf(text), (l) => sessionLine(l, refs)) : [...linesOf(text)];
}

const boundary = (l: Obj) => l.type === "system" && l.subtype === "compact_boundary";
function claude(text: string, w: Where): Context | null {
  const all = sessionLines(text, w).filter((l) => l.isSidechain !== true && UUID.test(l.uuid ?? "")), at = all.findLastIndex(boundary);
  // (messages a compaction kept as they were stand before it in the file, and it names the first and last)
  const named = at < 0 ? [] : [...JSON.stringify(all[at].compactMetadata ?? null).matchAll(/"([0-9a-f-]{36})"/gi)].map((m) => all.findIndex((l) => l.uuid === m[1])).filter((i) => i >= 0 && i < at);
  const stay = named.length ? all.slice(Math.min(...named), Math.max(...named) + 1) : [];
  const message = (l: Obj) => (l.type === "user" || l.type === "assistant") && obj(l.message) && l.message.role === l.type && (typeof l.message.content === "string" || Array.isArray(l.message.content) && l.message.content.length > 0 && l.message.content.every((b: any) => typeof b?.type === "string"));
  const kept = [...stay.filter(message), ...(at < 0 ? all : all.slice(at)).filter((l, i) => (at >= 0 && i === 0) || message(l))];
  if (!kept.some(message)) return null;
  // (each hangs on the one before it: where that one is left out, on the nearest one kept, or a program reading back
  //  from the last would stop there)
  const parent = new Map(all.map((l) => [l.uuid, l.parentUuid])), has = new Set(kept.map((l) => l.uuid));
  let last: string | null = null;
  const out = kept.map((l) => {
    let p = l.parentUuid; const seen = new Set();
    while (typeof p === "string" && !has.has(p) && !seen.has(p)) { seen.add(p); p = parent.get(p); }
    const up = boundary(l) ? null : typeof p === "string" && has.has(p) ? p : last;
    last = l.uuid;
    return JSON.stringify({
      parentUuid: up, isSidechain: false, ...pick(l, ["type", "subtype", "content", "level", "isMeta", "isCompactSummary", "isVisibleInTranscriptOnly", "compactMetadata", "sourceToolAssistantUUID"]),
      ...(message(l) ? { message: pick(l.message, ["id", "type", "role", "model", "content", "stop_reason", "stop_sequence", "usage"]) } : {}),
      uuid: l.uuid, timestamp: typeof l.timestamp === "string" && l.timestamp.length < 40 ? l.timestamp : new Date(w.now).toISOString(), userType: "external", cwd: w.cwd, sessionId: w.id, version: typeof l.version === "string" && /^[\d.]{1,20}$/.test(l.version) ? l.version : "2.1.354", gitBranch: "",
    });
  });
  return { text: out.join("\n") + "\n", messages: kept.filter(message).length, compacted: at >= 0 };
}

/** What Codex tells a model of where it runs goes as the user's: never a person's words. */
export const CODEX_OWN = /^\s*(?:<(?:environment_context|user_instructions|skills_instructions|permissions instructions|collaboration_mode|apps_instructions|INSTRUCTIONS)\b|# AGENTS\.md instructions)/;
const ITEMS = new Set(["function_call", "function_call_output", "custom_tool_call", "custom_tool_call_output", "local_shell_call", "local_shell_call_output", "web_search_call", "tool_search_call", "tool_search_output", "reasoning", "compaction", "compaction_summary"]);
function item(p: unknown): Obj | null {
  if (!obj(p)) return null;
  const { internal_chat_message_metadata_passthrough: _, ...x } = p;
  if (x.type !== "message") return ITEMS.has(x.type) ? x : null;
  if ((x.role !== "user" && x.role !== "assistant") || !Array.isArray(x.content)) return null;
  const content = x.content.filter((c: any) => obj(c) && typeof c.type === "string" && !(x.role === "user" && typeof c.text === "string" && CODEX_OWN.test(c.text)));
  return content.length ? { ...x, content } : null;
}
function codex(text: string, w: Where): Context | null {
  const all = sessionLines(text, w), at = all.findLastIndex((l) => l.type === "compacted" && obj(l.payload)), time = new Date(w.now).toISOString(), out: Obj[] = [];
  const add = (type: string, payload: Obj, t: unknown = time) => out.push({ timestamp: typeof t === "string" && t.length < 40 ? t : time, type, payload });
  add("session_meta", { id: w.id, timestamp: time, cwd: w.cwd, originator: "sagebrush-host", cli_version: "0.177.3", source: "vscode", model_provider: w.provider ?? "openai" });
  let n = 0;
  if (at >= 0) {
    const { message, replacement_history: h } = all[at].payload, words = typeof message === "string" ? message : "";
    const history = Array.isArray(h) ? h.map(item).filter((x): x is Obj => !!x) : words ? [{ type: "message", role: "user", content: [{ type: "input_text", text: words }] }] : [];
    n += history.length;
    add("compacted", { message: words, replacement_history: history }, all[at].timestamp);
  }
  for (const l of all.slice(at + 1)) if (l.type === "response_item") { const x = item(l.payload); if (x) { n++; add("response_item", x, l.timestamp); } }
  return n ? { text: out.map((l) => JSON.stringify(l)).join("\n") + "\n", messages: n, compacted: at >= 0 } : null;
}
/** The session `text` for going on elsewhere, or null: there's no message in it. */
export const contextOf = (program: Program, text: string, w: Where): Context | null => (program === "claude" ? claude(text, w) : codex(text, w));
/** Where Codex looks for a rollout: by this name only, or it says there's none. */
export const rolloutName = (id: string, now: number) => { const t = new Date(now).toISOString(); return `sessions/${t.slice(0, 10).replaceAll("-", "/")}/rollout-${t.slice(0, 19).replaceAll(":", "-")}-${id}.jsonl`; };

/** A line of it, or of a log, with every text through `mask`. (A sealed part, or a picture's data, isn't words: changed, the
 *  program would refuse it.) */
export function maskAll(v: any, mask: (s: string) => string): any {
  const sealed = (k: string, of: Obj) => k === "signature" || k === "encrypted_content" ||
    k === "data" && (of.type === "base64" || of.type === "redacted_thinking") ||
    k === "image_url" && of.type === "input_image" && /^data:image\/[\w.+-]+;base64,[A-Za-z0-9+/]+={0,2}$/.test(of[k]);
  if (typeof v === "string") return mask(v);
  if (Array.isArray(v)) return v.map((x) => maskAll(x, mask));
  return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === "string" && sealed(k, v) ? x : maskAll(x, mask)])) : v;
}
const signed = (block: Obj) => block?.type === "thinking" && typeof block.signature === "string";
/** A signed block must travel intact. In particular, its words cannot follow an attachment to a new path. */
function sessionLine(l: Obj, change: (s: string) => string): Obj {
  const blocks = l.message?.content;
  if (l.type !== "assistant" || !Array.isArray(blocks) || !blocks.some(signed)) return maskAll(l, change);
  const out = maskAll({ ...l, message: { ...l.message, content: [] } }, change);
  out.message.content = blocks.map((b) => signed(b) ? b : maskAll(b, change));
  return out;
}
/** A message to the agent without the person's notes and shared pages that were sent with it. */
function notesOut(m: Obj, shortened = false) {
  if (m?.role !== "user") return;
  if (typeof m.content === "string") { m.content = withoutNotes([m.content], shortened)[0]; return; }
  if (!Array.isArray(m.content)) return;
  const words = m.content.filter((b: any) => typeof b?.text === "string"), out = withoutNotes(words.map((b: Obj) => b.text), shortened);
  words.forEach((b: Obj, i: number) => { b.text = out[i]; });
  // (an empty text is none that a program takes)
  const left = m.content.filter((b: any) => b?.text !== "");
  m.content = left.length ? left : [{ ...words[0], text: "(left out)" }];
}
/** Calls of the host's memory tools (tools/memory-tools.ts) without what was asked and answered: both can have a note's
 *  words. Codex mostly calls them in a script (`exec`), and a script that takes long answers a later `wait` for its cell;
 *  one can keep an answer for a later script (`store`, `load`). Each call is given before its answer. */
function memoryOut(compacted: boolean) {
  const NAME = /memory_(?:search|index|read|write|archive|brief)/, SAYS = "(left out: a note from the person's memory can be in it)";
  // (cells: of the scripts seen that don't name these tools. A wait for any other, one begun before a compaction too, goes)
  const calls = new Set<string>(), scripts = new Set<string>(), cells = new Set<string>();
  // (one before a compaction may have: it isn't in the file)
  let kept = compacted;
  const argsOf = (x: Obj): Obj => { try { const a = JSON.parse(x.arguments); return obj(a) ? a : {}; } catch { return {}; } };
  return {
    claude(b: Obj) {
      if (b?.type === "tool_use" && NAME.test(b.name)) { calls.add(b.id); b.input = {}; }
      else if (b?.type === "tool_result" && calls.has(b.tool_use_id)) b.content = SAYS;
    },
    codex(x: Obj) {
      if (x?.type === "function_call" || x?.type === "custom_tool_call") {
        const words = `${x.input ?? ""}${x.arguments ?? ""}`, script = x.name === "exec" && (NAME.test(words) || kept && /\bload\b/.test(words));
        if (x.name === "exec" && NAME.test(words) && /\bstore\b/.test(words)) kept = true;
        const known = x.name === "wait" && cells.has(String(argsOf(x).cell_id));
        if (!NAME.test(x.name) && !script && (x.name !== "wait" || known)) { if (x.name === "exec" || known) scripts.add(x.call_id); return; }
        calls.add(x.call_id);
        if (x.name === "wait") return;
        if (x.input !== undefined) x.input = script ? `// ${SAYS}` : "";
        if (x.arguments !== undefined) x.arguments = "{}";
      } else if (/^(?:function|custom_tool)_call_output$/.test(x?.type)) {
        const cell = /^Script running with cell ID (\w+)/.exec(typeof x.output === "string" ? x.output : x.output?.[0]?.text ?? "")?.[1];
        if (calls.has(x.call_id)) { if (cell) cells.delete(cell); x.output = cell ? `Script running with cell ID ${cell}\n${SAYS}` : SAYS; }
        else if (cell && scripts.has(x.call_id)) cells.add(cell);
      }
    },
  };
}
/** For someone else, omit thinking, sealed parts, the notes and shared pages sent with messages, and what the memory
 *  tools were asked and answered. For a personal copy, omit a signed block only if masking it would change it. Keep each surviving message attached to its nearest surviving parent. */
export function contextForFile(program: Program, c: Context, other: boolean, mask: (s: string) => string, refs: (s: string) => string): Context | null {
  const open = (x: Obj) => !/^(?:reasoning|compaction|compaction_summary|thinking|redacted_thinking)$/.test(x?.type) && x?.encrypted_content === undefined;
  const keep = (x: Obj) => other ? open(x) : !signed(x) || JSON.stringify(maskAll(x, mask)) === JSON.stringify(x);
  let gone = 0; const lines: Obj[] = [], memory = memoryOut(c.compacted);
  for (const l of linesOf(c.text)) {
    if (other && program === "claude") { notesOut(l.message); if (Array.isArray(l.message?.content)) l.message.content.forEach(memory.claude); }
    else if (other) { notesOut(l.payload); memory.codex(l.payload); for (const x of l.payload?.replacement_history ?? []) { notesOut(x, true); memory.codex(x); } }
    if (program === "claude") {
      if (Array.isArray(l.message?.content)) { l.message.content = l.message.content.filter(keep); if (!l.message.content.length) { gone++; continue; } }
    } else if (other && l.type === "response_item" && !open(l.payload)) { gone++; continue; }
    else if (other && l.type === "compacted") { const h = l.payload.replacement_history, k = h.filter(open); gone += h.length - k.length; l.payload.replacement_history = k; }
    lines.push(sessionLine(l, (s) => refs(mask(s))));
  }
  // (a line whose parent went has the one before it)
  if (program === "claude") { const has = new Set<string>(); let last: string | null = null; for (const l of lines) { if (l.parentUuid && !has.has(l.parentUuid)) l.parentUuid = last; has.add(l.uuid); last = l.uuid; } }
  const messages = c.messages - gone;
  return messages > 0 ? { ...c, text: lines.map((l) => JSON.stringify(l)).join("\n") + "\n", messages } : null;
}
/** The summary it begins with, in words, if it has one. */
export function summaryOf(text: string): string | undefined {
  for (const l of linesOf(text)) {
    const c = l.type === "compacted" ? l.payload?.message : l.isCompactSummary ? l.message?.content : undefined, s = typeof c === "string" ? c : Array.isArray(c) ? c.map((b: Obj) => (typeof b?.text === "string" ? b.text : "")).join("\n") : "";
    if (s.trim()) return s.length > 60_000 ? `${s.slice(0, 60_000)}\n(cut)` : s;
  }
}
