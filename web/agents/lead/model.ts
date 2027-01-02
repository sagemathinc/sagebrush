// The coordinator in front (page/lead.ts): what the page says of a project's agents, out of the lists of their computers. Nothing
// here touches the page, so test-lead-model.mjs runs it as it is.
import { againAt, END_ROW, type EndKind } from "../../workspace/agent-chat/turn-end";

/** An agent, as the hosts' lists have it (page/state.ts hosts()). */
export type Seen = {
  id: string; title: string; handle?: string; tags?: readonly string[]; updated: number; running: boolean; waiting: boolean;
  questions: readonly { id?: string; text: string; at: number }[];
  stopped?: { kind: EndKind; at: number; again?: number; twice?: unknown } | null;
};
export type SeenHost = { id: string; name: string; state: "on" | "wait" | "off"; chats: readonly Seen[] };
/** stuck: it waits for the person, or its last turn didn't end well and it doesn't go on by itself. away: its computer isn't
 *  connected, so how it is now isn't known: never counted as finished. */
export type Is = "stuck" | "work" | "done" | "away";
export type Row = { chat: string; host: string; name: string; what: string; is: Is; at: number };

const of = (c: Seen, h: SeenHost): Omit<Row, "chat" | "host" | "name"> => {
  const q = [...c.questions].sort((a, b) => a.at - b.at)[0], s = c.stopped, title = c.handle && c.title !== c.handle ? c.title : "";
  if (h.state !== "on") return { is: "away", what: `${h.name} isn't connected`, at: c.updated };
  if (c.waiting || q) return { is: "stuck", what: q?.text || "Waits for you", at: q?.at ?? c.updated };
  if (c.running) return { is: "work", what: title, at: c.updated };
  // (the person's own Stop is no trouble; a turn that goes on by itself isn't stuck, unless it was stopped twice for the same)
  if (s && s.kind !== "stopped") return s.again && !s.twice ? { is: "work", what: `Goes on ${againAt(s.again)}: ${END_ROW[s.kind]}`, at: s.at } : { is: "stuck", what: `Stopped: ${END_ROW[s.kind]}`, at: s.at };
  return { is: "done", what: s ? `Stopped ${END_ROW[s.kind]}` : title, at: c.updated };
};
/** The agents of a project (null: those in none of `projects`), without its coordinator. Stuck ones: who has waited longest is
 *  first; the others: the latest first. One with nothing in it yet is none. */
export function rowsOf(hosts: readonly SeenHost[], project: string | null, projects: ReadonlySet<string>, lead?: string): Row[] {
  const its = (c: Seen) => (project === null ? !c.tags?.some((t) => projects.has(t)) : !!c.tags?.includes(project));
  const rows = hosts.flatMap((h) => h.chats.filter((c) => c.id !== lead && its(c) && (Number.isFinite(c.updated) || c.running)).map((c) => ({ chat: c.id, host: h.id, name: c.handle || c.title || "New chat", ...of(c, h) })));
  const order = { stuck: 0, work: 1, done: 2, away: 3 };
  return rows.sort((a, b) => order[a.is] - order[b.is] || (a.is === "stuck" ? a.at - b.at : b.at - a.at) || (a.chat < b.chat ? -1 : 1));
}
export function counts(rows: readonly Row[]): Record<Is, number> {
  const n = { stuck: 0, work: 0, done: 0, away: 0 };
  for (const r of rows) n[r.is]++;
  return n;
}
/** In words, for who doesn't see the dots. */
export const countWords = (n: Record<Is, number>) => `Agents: ${n.work} working, ${n.stuck} stuck, ${n.done} finished${n.away ? `, ${n.away} not connected` : ""}`;
/** How many things wait for the person in a project, its coordinator's own questions too. */
export const waitsIn = (hosts: readonly SeenHost[], project: string) => hosts.reduce((n, h) => n + h.chats.reduce((m, c) => m + (c.tags?.includes(project) ? c.questions.length || Number(c.waiting) : 0), 0), 0);
/** Those with every word typed in what the row says. */
export function found(rows: readonly Row[], typed: string): Row[] {
  const words = typed.toLowerCase().replace(/@/g, "").split(/\s+/).filter(Boolean);
  return rows.filter((r) => { const s = `${r.name} ${r.what}`.toLowerCase(); return words.every((w) => s.includes(w)); });
}
/** What the list shows first: what's stuck, else what works, else the rest. */
export const firstPart = (n: Record<Is, number>): Is => (n.stuck ? "stuck" : n.work ? "work" : n.done || !n.away ? "done" : "away");
/** Who may coordinate a project: an agent with a name for messages that is in it, on a connected computer. The longest there first. */
export function mayLead(hosts: readonly (SeenHost & { chats: readonly (Seen & { created?: number })[] })[], project: string): { host: string; chat: string; name: string; title: string; on: string }[] {
  return hosts.filter((h) => h.state === "on").flatMap((h) => h.chats.filter((c) => c.handle && c.tags?.includes(project)).map((c) => ({ host: h.id, chat: c.id, name: c.handle!, title: c.title, on: h.name, made: c.created ?? 0 }))).sort((a, b) => a.made - b.made).map(({ made: _, ...c }) => c);
}
