// The host's tools for its agents, over MCP: a table of tools, each answered by the host for the conversation the call
// comes from. The agent's MCP server (server.ts) only relays calls; which conversation a call is from is the host's to
// say, from the call's token (endpoint.ts), never from anything in the call.
//   - A name is registered once. A call to an unknown tool, or with arguments that aren't an object, is answered as
//     an error the agent reads, never thrown.
//   - A handler's own failure becomes one line to the agent ("<tool> failed: …"); the whole of it goes to the log.
//   - Results are text, capped (MAX_RESULT), so one tool can't flood the agent's context.

export type ToolResult = { text: string; isError?: boolean };
export type ToolSpec = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (chat: string, args: Record<string, unknown>) => ToolResult | string | Promise<ToolResult | string>;
};
export const TOOL_NAME_RE = /^[a-z][a-z0-9_]{0,63}$/;
export const MAX_RESULT = 64_000;

const firstLine = (e: unknown) => String((e as any)?.message ?? e).split(/\r\n|\n|\r|\u2028|\u2029/)[0].slice(0, 300);

export class ToolTable {
  private tools = new Map<string, ToolSpec>();
  constructor(private log: (s: string) => void = () => {}) {}

  register(t: ToolSpec) {
    if (!TOOL_NAME_RE.test(t.name)) throw new Error(`a tool name must match ${TOOL_NAME_RE}: ${t.name}`);
    if (this.tools.has(t.name)) throw new Error(`the tool ${t.name} is registered twice`);
    this.tools.set(t.name, t);
  }
  names() { return [...this.tools.keys()]; }
  /** What the agent is told (MCP tools/list). */
  list() { return [...this.tools.values()].map(({ name, description, inputSchema }) => ({ name, description, inputSchema })); }

  /** One call, for `chat`: always a result, never a throw. */
  async call(chat: string, name: unknown, args: unknown): Promise<ToolResult> {
    const t = typeof name === "string" ? this.tools.get(name) : undefined;
    if (!t) return { text: `There is no tool ${typeof name === "string" ? name.slice(0, 64) : "by that name"} on this host.`, isError: true };
    const a = args === undefined || args === null ? {} : args;
    if (typeof a !== "object" || Array.isArray(a)) return { text: `${t.name}: its arguments must be an object.`, isError: true };
    try {
      const r = await t.handler(chat, a as Record<string, unknown>);
      const out = typeof r === "string" ? { text: r } : r;
      const text = String(out?.text ?? "");
      return { text: text.length > MAX_RESULT ? text.slice(0, MAX_RESULT) + "\n[cut: the result was longer]" : text, ...(out?.isError ? { isError: true } : {}) };
    } catch (e) {
      try { this.log(`the tool ${t.name} failed in ${chat}: ${(e as any)?.stack ?? e}`); } catch {}
      return { text: `${t.name} failed: ${firstLine(e)}`, isError: true };
    }
  }
}
