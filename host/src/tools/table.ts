// The host's tools for its agents, over MCP: a table of tools, each answered by the host for the conversation the call
// comes from. The agent's MCP server (server.ts) only relays calls; which conversation a call is from is the host's to
// say, from the call's token (endpoint.ts), never from anything in the call.
//   - A name is registered once. A call to an unknown tool, with arguments that aren't an object, or that don't fit
//     its schema (a required property missing, one not listed where additionalProperties is false, a property of the
//     wrong type), is answered as an error the agent reads, never thrown.
//   - A handler's own failure becomes one line to the agent ("<tool> failed: …"); the whole of it goes to the log.
//   - Results are text, at most MAX_RESULT characters, the cut's note included, so one tool can't flood the agent's
//     context.

import type { Call } from "./calls.ts";

/** a picture for the agent to see: a PNG, in base64 */
export type ToolImage = { data: string; mimeType: "image/png" };
export type ToolResult = { text: string; isError?: boolean; images?: ToolImage[] };
export type ToolSpec = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (chat: string, args: Record<string, unknown>, call?: Call) => ToolResult | string | Promise<ToolResult | string>;
  /** What a second run of the same call does, whose host was stopped in the first (calls.ts). "reads": it only looks, and
   *  runs nothing of anybody's, so nobody can tell that it was run twice. "once": it finds what the first did, by the call's
   *  id or as it stands now, and does only what's missing. Absent: neither is so, so it isn't run again, and the agent is
   *  told that nobody knows. */
  again?: "reads" | "once";
  /** what the tool reaches beyond its conversation, for agents that get it only by the person's choice (an open model,
   *  agents/openmodel/tools.ts): "gh" (GitHub, as this host's sign-in), "chats" (the host's other conversations),
   *  "messages" (writes to other agents), "memory" (brings in others' notes and the person's briefs), "run" (runs a
   *  program). [] says it reaches nothing beyond its conversation (ask_person and the like). Absent: never
   *  offered to an open model (a forgotten tag fails closed). Claude Code and Codex get every tool, whatever it says. */
  uses?: readonly string[];
  /** what an open model is told of the tool in one conversation, when that depends on what it may reach there (absent:
   *  the description and schema above) */
  told?: (chat: string) => { description: string; inputSchema: Record<string, unknown> };
};
export const TOOL_NAME_RE = /^[a-z][a-z0-9_]{0,63}$/;
export const MAX_RESULT = 64_000;

/** Text for anything thrown, never a throw itself (an object with no way to be a string included). */
const shown = (x: unknown): string => { try { return String(x); } catch { return "an error that can't be shown"; } };
const firstLine = (e: unknown) => { let m: unknown; try { m = (e as any)?.message; } catch {} return shown(m ?? e).split(/\r\n|\n|\r|\u2028|\u2029/)[0].slice(0, 300); };
const CUT_NOTE = "\n[cut: the result was longer]";
/** At most MAX_RESULT characters, the note included, never ending in half a character. */
function capped(text: string): string {
  if (text.length <= MAX_RESULT) return text;
  let n = MAX_RESULT - CUT_NOTE.length;
  if (/[\ud800-\udbff]/.test(text[n - 1] ?? "")) n--;
  return text.slice(0, n) + CUT_NOTE;
}
const TYPES: Record<string, (v: unknown) => boolean> = {
  string: (v) => typeof v === "string", number: (v) => typeof v === "number" && Number.isFinite(v), integer: (v) => Number.isInteger(v),
  boolean: (v) => typeof v === "boolean", object: (v) => !!v && typeof v === "object" && !Array.isArray(v), array: Array.isArray, null: (v) => v === null,
};
/** Whether the arguments fit the tool's schema, as far as a tool's own schema says (its top level): why not, or null. */
export function argsProblem(schema: Record<string, any>, a: Record<string, unknown>): string | null {
  const props: Record<string, any> = schema?.properties && typeof schema.properties === "object" ? schema.properties : {};
  for (const r of Array.isArray(schema?.required) ? schema.required : []) if (!(typeof r === "string" && Object.hasOwn(a, r))) return `the argument ${String(r).slice(0, 64)} is required`;
  for (const [k, v] of Object.entries(a)) {
    const p = Object.hasOwn(props, k) ? props[k] : undefined;
    if (!p) { if (schema?.additionalProperties === false) return `there's no argument ${k.slice(0, 64)}`; continue; }
    const types = typeof p.type === "string" ? [p.type] : Array.isArray(p.type) ? p.type : [];
    if (types.length && !types.some((t: string) => TYPES[t]?.(v))) return `the argument ${k.slice(0, 64)} must be ${types.join(" or ")}`;
  }
  return null;
}

export class ToolTable {
  private tools = new Map<string, ToolSpec>();
  constructor(private log: (s: string) => void = () => {}) {}

  register(t: ToolSpec) {
    if (!TOOL_NAME_RE.test(t.name)) throw new Error(`a tool name must match ${TOOL_NAME_RE}: ${t.name}`);
    if (this.tools.has(t.name)) throw new Error(`the tool ${t.name} is registered twice`);
    this.tools.set(t.name, t);
  }
  names() { return [...this.tools.keys()]; }
  /** what a tool uses (its tags); undefined: it says nothing (a strict allowlist never offers it) */
  uses(name: string): readonly string[] | undefined { return this.tools.get(name)?.uses; }
  /** …and what a second run of a call would do (one there isn't does nothing) */
  again(name: unknown): "reads" | "once" | undefined { const t = typeof name === "string" ? this.tools.get(name) : undefined; return t ? t.again : "reads"; }
  /** The tools tagged with one use, e.g. "gh": for a driver that must leave them out. */
  using(what: string) { return [...this.tools.values()].filter((t) => t.uses?.includes(what)).map((t) => t.name); }
  /** Each tool with what it reaches (`uses`), for an agent whose tools are filtered by it; as `chat`'s agent is told of
   *  it, if one is given. */
  withUses(chat?: string) { return [...this.tools.values()].map(({ name, description, inputSchema, uses, told }) => ({ name, ...(told && chat !== undefined ? told(chat) : { description, inputSchema }), uses: Array.isArray(uses) ? [...uses] : null })); }
  /** What the agent is told (MCP tools/list). */
  list() { return [...this.tools.values()].map(({ name, description, inputSchema }) => ({ name, description, inputSchema })); }

  /** One call, for `chat`: always a result, never a throw. */
  async call(chat: string, name: unknown, args: unknown, call?: Call): Promise<ToolResult> {
    const t = typeof name === "string" ? this.tools.get(name) : undefined;
    if (!t) return { text: `There is no tool ${typeof name === "string" ? name.slice(0, 64) : "by that name"} on this host.`, isError: true };
    // (no arguments at all is an empty object; anything else must be one)
    const a = args === undefined ? {} : args;
    if (!a || typeof a !== "object" || Array.isArray(a)) return { text: `${t.name}: its arguments must be an object.`, isError: true };
    const bad = argsProblem(t.inputSchema, a as Record<string, unknown>);
    if (bad) return { text: `${t.name}: ${bad}.`, isError: true };
    try {
      const r = await t.handler(chat, a as Record<string, unknown>, call);
      const out = typeof r === "string" ? { text: r } : r;
      return { text: capped(shown(out?.text ?? "")), ...(out?.isError ? { isError: true } : {}), ...(out?.images?.length ? { images: out.images } : {}) };
    } catch (e) {
      let stack: unknown; try { stack = (e as any)?.stack; } catch {}
      try { this.log(`the tool ${t.name} failed in ${chat}: ${shown(stack ?? e)}`); } catch {}
      return { text: `${t.name} failed: ${firstLine(e)}`, isError: true };
    }
  }
}
