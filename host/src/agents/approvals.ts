// What an agent's program asks the person before it does it (modes.ts: a mode that asks), as both drivers carry it: the
// program waits, the person answers in a paired browser, and only that answer lets it go on. No answer is ever a yes:
// not a timeout (there is none), not the turn's end, not a program or a host that stopped (the program asks again if it
// still wants it). What's asked is shown whole or not at all: one too long to show is refused.

/** `what`: what it wants to do, after the agent's name ("run a command"). `text`: that, whole (the command, the
 *  changes), its program's words, untrusted. `cwd`: where, if it says. `why`: the agent's own reason. `chat`: what "Allow for this
 *  chat" would let it do again without asking (absent: it can't be). */
export type Approval = { what: string; text: string; cwd?: string; why?: string; chat?: string };
export type Allowed = "once" | "chat" | "no";
/** Ask the person; aborted when it no longer waits (its answer then counts for nothing). */
/** …`since`: one that outlives the host: its name, the same after a start, and when it was asked. */
export type Approve = (chat: string, a: Approval, gone: AbortSignal, since?: { key: string; at: number }) => Promise<Allowed>;

export const MAX_APPROVAL = 100_000, MAX_APPROVALS = 20;
export const REFUSED = "The person said no to this. Don't try another way to do the same: go on without it, or ask them (ask_person).";
const UNASKED = { long: "Not done: it's too long to show the person, who has to allow it. Do it in smaller parts.", none: "Not done: the person can't be asked for this now." };

/** The approvals one program waits for, by its own id for each. */
export class Asks {
  private open = new Map<string, { c: AbortController; answer: (r: Allowed, why?: string) => void }>();
  /** when the last one stopped waiting */
  private over = 0;
  constructor(private approve: Approve | undefined, private chat: string, private since?: (id: string) => { key: string; at: number }) {}
  /** Whether its program waits for the person, or did less than `ms` ago: silent, it isn't done. */
  waited(ms: number) { return this.open.size > 0 || Date.now() - this.over < ms; }
  /** `answer` is called once with what the person said, or with a refusal and why; never after cancel() or end(). */
  ask(id: string, a: Approval | null, answer: (r: Allowed, why?: string) => void) {
    if (!a || !this.approve || this.open.has(id) || this.open.size >= MAX_APPROVALS) return answer("no", UNASKED.none);
    if (a.text.length + (a.why?.length ?? 0) + (a.cwd?.length ?? 0) + (a.chat?.length ?? 0) > MAX_APPROVAL) return answer("no", UNASKED.long);
    const c = new AbortController();
    this.open.set(id, { c, answer });
    const done = (r: Allowed, why?: string) => { if (this.open.get(id)?.c !== c) return; this.open.delete(id); this.over = Date.now(); answer(r === "chat" && !a.chat ? "once" : r, why); };
    this.approve(this.chat, a, c.signal, ...(this.since ? [this.since(id)] : [])).then((r) => done(r, REFUSED), () => done("no", UNASKED.none));
  }
  /** What was answered before this host's start, again. */
  given(id: string, r: Allowed, why?: string) { const x = this.open.get(id); if (x) { this.cancel(id); x.answer(r, why); } }
  /** Its program no longer waits for this one. */
  cancel(id: string) { const x = this.open.get(id); if (x) { this.open.delete(id); this.over = Date.now(); x.c.abort(); } }
  /** The program is gone: nothing is answered. */
  end() { for (const id of [...this.open.keys()]) this.cancel(id); }
  /** What it asked for isn't what it would do any more: refused, and it can ask again. */
  stale(id: string) { const x = this.open.get(id); if (x) { this.cancel(id); x.answer("no", UNASKED.none); } }
  /** The turn is over and its program stays: each is refused, so nothing in it goes on waiting. */
  refuse() { for (const id of [...this.open.keys()]) this.stale(id); }
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
/** A tool's arguments, whole, a line each: names and texts as they are, anything else as JSON. */
const args = (o: Record<string, unknown>) => Object.entries(o).map(([k, v]) => (typeof v === "string" ? (v.includes("\n") ? `${k}:\n${v}` : `${k}: ${v}`) : `${k}: ${JSON.stringify(v)}`)).join("\n");
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

/** The rules Claude Code suggests for not asking again, kept for this process only (never written to its settings):
 *  those that allow this same tool, or none. */
export function claudeRules(r: Record<string, any>): { type: "addRules"; rules: { toolName: string; ruleContent?: string }[]; behavior: "allow"; destination: "session" } | null {
  if (r.suppress_always_allow_rule === true || !Array.isArray(r.permission_suggestions)) return null;
  const rules = r.permission_suggestions.filter((s: any) => s?.type === "addRules" && s.behavior === "allow" && Array.isArray(s.rules)).flatMap((s: any) => s.rules)
    .filter((x: any) => x && x.toolName === r.tool_name && (x.ruleContent === undefined || typeof x.ruleContent === "string")).map((x: any) => ({ toolName: x.toolName, ...(x.ruleContent !== undefined ? { ruleContent: x.ruleContent } : {}) }));
  // (a rule for all of a tool is for the tools of a server, never for every command or every edit)
  return rules.length && rules.every((x: any) => x.ruleContent || x.toolName.startsWith("mcp__")) ? { type: "addRules", rules, behavior: "allow", destination: "session" } : null;
}
/** Claude Code's can_use_tool, as the person is asked it. (Not in which folder: it doesn't say, and its shell stays in one an
 *  earlier command went to.) */
export function claudeApproval(r: Record<string, any>): Approval | null {
  if (typeof r.tool_name !== "string" || !isObj(r.input)) return null;
  const { tool_name: tool, input: i } = r, mcp = /^mcp__(.+?)__(.+)$/.exec(tool), rules = claudeRules(r);
  const chat = rules ? { chat: rules.rules.map((x) => (x.ruleContent ? `${x.toolName}(${x.ruleContent})` : mcp ? `${mcp[2]}, whatever it's given` : x.toolName)).join(", ") } : {};
  if (tool === "Bash" && str(i.command)) { const { command, description, ...rest } = i; return { what: "run a command", text: `${command}${Object.keys(rest).length ? `\n\n${args(rest)}` : ""}`, ...(str(description) ? { why: description } : {}), ...chat }; }
  if (tool === "ExitPlanMode") return { what: "start on its plan", text: args(i) || "(no plan given)" };
  const file = str(i.file_path) ?? str(i.notebook_path);
  if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(tool) && file) return { what: tool === "Write" ? "write a file" : "edit a file", text: args(i), ...chat };
  return { what: mcp ? `use ${mcp[2]} (${mcp[1]})` : `use ${tool}`, text: args(i) || "(no arguments)", ...chat };
}

/** The changes of a Codex fileChange item, whole. */
export const codexChanges = (changes: unknown) => (Array.isArray(changes) && changes.length ? changes.map((c: any) => `${c?.kind?.type ?? "change"} ${c?.path}${c?.kind?.move_path ? ` -> ${c.kind.move_path}` : ""}\n${c?.diff ?? ""}`).join("\n") : null);
/** What Codex asks (`changes`: those of the item it asks about, as it announced them), and what an answer is in its
 *  words. null: a request that isn't for an approval. An approval that can't be shown has `a` null: refused. */
export function codexApproval(method: string, p: any, changes: string | null): { a: Approval | null; reply(r: Allowed): unknown } | null {
  const why = str(p?.reason) ? { why: p.reason as string } : {}, cwd = str(p?.cwd) ? { cwd: p.cwd as string } : {};
  const decision = (r: Allowed) => ({ decision: r === "no" ? "decline" : r === "chat" ? "acceptForSession" : "accept" });
  if (method === "item/commandExecution/requestApproval") {
    const net = p?.networkApprovalContext, command = str(p?.command);
    // (more than the command: a wider reach asked for with it, which this wouldn't show: refused)
    if (p?.additionalPermissions) return { a: null, reply: decision };
    if (net) return { a: str(net.host) ? { what: "reach the network", text: `${net.protocol ?? "host"}: ${net.host}${command ? `\n\n${command}` : ""}`, ...cwd, ...why } : null, reply: decision };
    return { a: command ? { what: p.kind === "writeStdin" ? "type into a running command" : "run a command", text: command, ...cwd, ...why, ...(p.kind === "writeStdin" ? {} : { chat: "this same command" }) } : null, reply: decision };
  }
  if (method === "item/fileChange/requestApproval") {
    // (a wider grant asked for in the same breath isn't one this shows: refused)
    return { a: changes && !p?.grantRoot ? { what: "change files", text: changes, ...cwd, ...why, chat: "any change to the files named here" } : null, reply: decision };
  }
  if (method === "mcpServer/elicitation/request" && p?._meta?.codex_approval_kind === "mcp_tool_call") {
    const m = p._meta, tool = str(m.tool_name), session = Array.isArray(m.persist) && m.persist.includes("session");
    return {
      a: tool ? { what: `use ${tool} (${p.serverName})`, text: isObj(m.tool_params) && Object.keys(m.tool_params).length ? args(m.tool_params) : "(no arguments)", ...(session ? { chat: `${tool}, whatever it's given` } : {}) } : null,
      reply: (r) => (r === "no" ? { action: "decline", content: null, _meta: null } : { action: "accept", content: {}, _meta: r === "chat" ? { persist: "session" } : null }),
    };
  }
  return null;
}
