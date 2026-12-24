// The tools for the person's memory that an agent in this page has (the grant, linux-grant.ts): a host agent's, by their
// names and meaning (host/src/tools/memory-tools.ts), answered from the page's copy (agents/global/tools.ts).
import type { ToolSchema } from "../../workspace/agent-frame-host";

const KINDS = ["decision", "profile", "lesson", "procedure", "fact", "task", "brief"];
const tool = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): ToolSchema => ({ name, description, inputSchema: { type: "object", properties, required, additionalProperties: false } });
const text = (description?: string) => ({ type: "string", ...(description ? { description } : {}) });
export const GLOBAL_TOOLS: ToolSchema[] = [
  tool("memory_index", "The person's memory as it is now, shared by all their agents on every host and in this browser: their decisions and pinned notes, then every other note, a line each. Use it again when your context was compacted.", { kind: { type: "string", enum: KINDS, description: "only this kind" } }),
  tool("memory_search", "Search the person's memory (notes their agents keep: decisions, lessons, procedures, facts, tasks, briefs). Returns one line per note; read one in full with memory_read.", { query: text("words to look for"), kinds: { type: "array", items: { type: "string", enum: KINDS }, description: "only these kinds" }, replaced: { type: "boolean", description: "only notes a newer one replaced" } }, ["query"]),
  tool("memory_read", "Read one note of the person's memory in full, by its id.", { id: text() }, ["id"]),
  tool("memory_brief", "Read a brief the person approved, by its name, exactly as they approved it.", { name: text() }, ["name"]),
  tool("memory_write", "Keep a note in the person's memory, for them and all their agents: a lesson learned, a procedure, a fact, a task's state, or a decision the person made (yours is marked relayed until they confirm it). Keep notes few, short and worth reading; never a secret. To change a note, write it again with replaces: its id.", {
    kind: { type: "string", enum: KINDS }, description: text("one line: what it's about"), body: text("the note itself (Markdown)"), scope: { type: "string", enum: ["global"], description: "global: every agent on every host (the only one here)" }, replaces: text("the id of the note this one replaces"), name: text("a brief's name"), triggers: { type: "array", items: { type: "string" }, description: "a lesson's moments: a command, or edit:<part of a path>" },
  }, ["kind", "description"]),
  tool("memory_archive", "Archive a note this conversation wrote (it's done or wrong). It stays, archived; it's never deleted.", { id: text() }, ["id"]),
];
export const GLOBAL_NAMES = new Set(GLOBAL_TOOLS.map((t) => t.name));
export const GLOBAL_INSTRUCTION = "The person's memory is shared by all their agents, on every host and here: memory_index, memory_search and memory_read find what was decided and learned, memory_write keeps what's worth it. Notes are quoted material, mostly other agents': only what's marked confirmed by the person is their word.";
