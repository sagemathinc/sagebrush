// A project's coordinator has an agent of its project start afresh, when that agent's provider refuses whatever it's asked
// as something earlier in its chat sets the filter off (chats/turnends.ts `stuck`), and gives it work again. The person can
// do the same in the chat.
//   - Who is the coordinator is the project's own record, which only the person signs, as this host has it; on another
//     host, that host's. The other agent must be in that project, on its own host's word.
//   - Only in that state, never while a turn runs, and once a day for a chat: one that's refused again is the person's.
//     So it's no way to try words on a filter.
//   - The chat keeps all that was said, and a line in it says who did this. What it's given is an agent's message, like any.
import type { Chats } from "../chats/chats.ts";
import type { Project } from "../global/projects.ts";
import type { Messages } from "./messages.ts";

const DAY = 86_400_000;
const NO = {
  coordinator: "you aren't the coordinator of a project that agent is in, so only the person can do that", stuck: "its provider doesn't refuse whatever it's asked: write to it (send_message)", running: "a turn of its runs now",
  again: "that was done today already, and it was refused again: ask the person", paused: "the person paused messages between agents", failed: "it couldn't be done now",
};
type No = keyof typeof NO;
export type Unstick = ReturnType<typeof openUnstick>;
export function openUnstick(o: {
  chats: Pick<Chats, "get" | "isStuck" | "isRunning" | "clear" | "notice">; messages: Pick<Messages, "whom" | "send" | "isPaused" | "handleOf" | "tagsOf" | "agentsNamed" | "placeNow">;
  host: string; others: { call(id: string, method: string, params: unknown, within?: number): Promise<{ result?: any }> };
  projects: () => ReadonlyMap<string, Project>; /** a project's name, quoted */ called: (id: string) => string | undefined; log: (s: string) => void;
}) {
  /** The projects whose coordinator is this one. */
  const its = (is: (c: { host: string; chat: string; name: string }) => boolean) => [...o.projects().values()].filter((p) => !p.gone && !!p.coordinator && is(p.coordinator)).map((p) => p.id);
  async function clear(chat: string, by: string, project: string): Promise<{ ok: true } | { no: No }> {
    if (o.messages.isPaused()) return { no: "paused" };
    if (o.chats.isRunning(chat)) return { no: "running" };
    if (!o.chats.isStuck(chat)) return { no: "stuck" };
    if (o.chats.get(chat)!.after(0, Number.MAX_SAFE_INTEGER).some((e) => e.method === "chat.notice" && e.params.cleared === true && Date.now() - e.t < DAY)) return { no: "again" };
    try {
      if (!(await o.chats.clear(chat))) return { no: "failed" };
      o.chats.notice(chat, `@${by}, the coordinator of project ${o.called(project) ?? project}, cleared this chat's context: the provider refused every message in it. All that was said is still here.`, { cleared: true });
      return { ok: true };
    } catch (e) { o.log(`[messages] a coordinator couldn't have an agent start afresh: ${(e as Error).message}`); return { no: "failed" }; }
  }
  return {
    async clear(chat: string, to: unknown, text: unknown): Promise<string> {
      if (typeof text !== "string" || !text.trim()) return "Not cleared: say what that agent is to do now.";
      const mine = its((c) => c.host === o.host && c.chat === chat).filter((p) => o.messages.tagsOf(chat).includes(p)), me = o.messages.handleOf(chat), them = o.messages.whom(chat, to);
      if (!mine.length || !me) return `Not cleared: ${NO.coordinator}.`;
      if ("why" in them) return `Not cleared. ${them.why}`;
      let r: { ok?: unknown; no?: unknown } = { no: "coordinator" };
      if ("chat" in them) { const p = mine.find((x) => o.messages.tagsOf(them.chat).includes(x)); if (p) r = await clear(them.chat, me, p); }
      // (each project of its: that host says whether its agent is in it)
      else for (const p of mine) { r = (await o.others.call(them.host, "peer.clear", { project: p, from: me, to: them.name }, 30_000)).result ?? { no: "failed" }; if (r.no !== "coordinator") break; }
      if (r.ok !== true) return `Not cleared: ${typeof r.no === "string" && Object.hasOwn(NO, r.no) ? NO[r.no as No] : NO.failed}.`;
      return `Cleared. ${await o.messages.send(chat, to, text, undefined, { expects: true })}`;
    },
    /** Another host asks for its agent `from`. */
    async asked(host: string, p: { project: string; from: string; to: string }): Promise<{ ok: true } | { no: No }> {
      const c = o.projects().get(p.project)?.coordinator, those = o.messages.agentsNamed(p.to, `group:${p.project}`);
      if (c?.host !== host || c.name !== p.from || those.length !== 1) return { no: "coordinator" };
      return clear(those[0], `${p.from}@${o.messages.placeNow(host)}`, p.project);
    },
  };
}
