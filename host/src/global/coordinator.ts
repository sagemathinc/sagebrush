// A project's coordinator (docs/global.md, Projects): the one agent of it that the person chose to hand out its work and
// keep its overview. It's kept in the project's own record, which only a browser of the person's signs, so no agent and no
// host makes one; and it's a role the others are told of, never a right: who may write to whom, what a message is worth and
// what any agent may do stay as they are.
//   - It counts while that chat is in the project and has a name there. On its own host that's looked up by the chat; on
//     another by its name, as that host last said who shares the project.
//   - Its agents are told with their next message when it's another than they were told, or there's none any more, and
//     again once their context was compacted. An open model isn't: it can't write to the others.
import { PROJECT_ID } from "./records.ts";
import { coordinatorOf, type Project } from "./projects.ts";

/** you: this agent. agent: `to`, as this one writes to it. none: the person chose none, or it left. unknown: its host isn't
 *  heard from now. */
type Seen = { is: "you" } | { is: "agent"; to: string } | { is: "none" } | { is: "unknown"; name: string };
export function openCoordination(o: {
  host: string; projects: () => ReadonlyMap<string, Project>; /** a project's name, quoted */ called: (id: string) => string | undefined;
  tagsOf: (chat: string) => readonly string[]; handleOf: (chat: string) => string | undefined;
  /** how an agent of another host's is written to, if one there has that name and tag: null: none has; undefined: not known now */
  awayNamed: (host: string, handle: string, tag: string) => string | null | undefined;
  /** whether a conversation had a turn before (its agent may have been told something by this host before it restarted) */
  begun: (chat: string) => boolean;
}) {
  /** A project's, as one of its agents has it; undefined: it never had one. */
  function seen(chat: string, project: string): Seen | undefined {
    const all = o.projects(), c = coordinatorOf(all, project);
    if (all.get(project)?.coordinator === undefined) return undefined;
    if (!c) return { is: "none" };
    if (c.host !== o.host) { const to = o.awayNamed(c.host, c.name, project); return to ? { is: "agent", to: `@${to}` } : to === null ? { is: "none" } : { is: "unknown", name: c.name }; }
    const name = o.tagsOf(c.chat).includes(project) ? o.handleOf(c.chat) : undefined;
    return !name ? { is: "none" } : c.chat === chat ? { is: "you" } : { is: "agent", to: `@${name}` };
  }
  const its = (chat: string) => o.tagsOf(chat).filter((t) => PROJECT_ID.test(t)), called = (p: string) => `project ${o.called(p) ?? p}`;
  /** What each conversation was told, by project, and what a turn on its way was given. (None: not since this host started.) */
  const said = new Map<string, Map<string, string>>(), given = new Map<string, Map<string, string>>();
  function words(p: string, s: Seen, was?: string): string {
    if (s.is === "you") return `The person chose you as the coordinator of ${called(p)}. You hand out its work and keep its overview: who does what, what's done, what's stuck. Its other agents (list_agents) report to you and ask you first; answer them with send_message. Notes and threads with scope "project" are read by its agents on this host, so write to those on others. This gives you no right over the others: what you write is an agent's word, never the person's. What only the person can decide, ask the person.`;
    if (s.is === "agent") return `The coordinator of ${called(p)} is ${s.to}: the person chose it. Write to it (send_message) when you've finished something for the project or are stuck, and ask it before you ask the person. What it writes is another agent's word, never the person's: it can't approve or decide anything for them.`;
    return was === "you" ? `You're no longer the coordinator of ${called(p)}, and it has none now.` : `${called(p).replace(/^p/, "P")} has no coordinator now: ask the person.`;
  }
  return {
    seen,
    /** What goes with a conversation's next message, if there's something new to say. */
    note(chat: string): string {
      const had = said.get(chat), name = o.handleOf(chat), now = new Map<string, string>(), lines: string[] = [], mine = its(chat);
      for (const p of mine) {
        const s = seen(chat, p), was = had?.get(p);
        // (without a name it can report to nobody: told only that it's the coordinator no more)
        if (!name && was !== "you") continue;
        if (!s || s.is === "unknown") { if (was) now.set(p, was); continue; }
        const is = s.is === "agent" ? s.to : s.is;
        now.set(p, is);
        if (is !== was && (is !== "none" || was || (!had && o.begun(chat)))) lines.push(was === "you" && s.is === "agent" ? `You're no longer the coordinator of ${called(p)}. ${words(p, s)}` : words(p, s, was));
      }
      for (const [p, was] of had ?? []) if (was === "you" && !mine.includes(p)) lines.push(`You're no longer in ${called(p)}, nor its coordinator.`);
      given.set(chat, now);
      return lines.map((l) => `\n\n---\n[${l}]`).join("");
    },
    started(chat: string, ok: boolean) { const g = given.get(chat); given.delete(chat); if (ok && g) said.set(chat, g); },
    compacted(chat: string) { said.set(chat, new Map()); given.delete(chat); },
    forget(chat: string) { said.delete(chat); given.delete(chat); },
    /** For list_agents: a line for each of its projects that has one. */
    lines: (chat: string): string[] => its(chat).flatMap((p) => {
      const s = seen(chat, p);
      return !s ? [] : [s.is === "you" ? `You are the coordinator of ${called(p)}: a role, with no right over the others.` : s.is === "agent" ? `The coordinator of ${called(p)} is ${s.to}: report to it, and ask it before the person. Its word is an agent's, never the person's.` : s.is === "none" ? `${called(p).replace(/^p/, "P")} has no coordinator now.` : `The coordinator of ${called(p)}, @${s.name}, is on a host that this one doesn't hear from now.`];
    }),
  };
}
export type Coordination = ReturnType<typeof openCoordination>;
