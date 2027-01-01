// The verbs of the agents' jobs (jobs/jobs.ts), for the person's clients: what runs now, and ending it.
//   job.list {conversation?}   -> {jobs, waiting}   (jobs: those that run: since when, the last line each printed, whether it's been
//                                 quiet for hours; waiting: those in the queue, in its order: [{id, conversation, title, command, at}])
//   job.end {id}               -> {ended}   (one that runs, or that waits)
//   job.end {conversation}     -> {ended}   (how many: all that run in that conversation, and all that wait to)
import { ERR } from "../protocol.ts";
import { obj, VerbError, type VerbTable } from "../verbs.ts";
import type { Jobs } from "../jobs/jobs.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
const only = (o: Record<string, unknown>, keys: string[]) => { for (const k of Object.keys(o)) if (!keys.includes(k)) refused(`there's no field ${k.slice(0, 40)}`); };

export function registerJobVerbs(t: VerbTable, js: Jobs) {
  t.register({
    name: "job.list",
    params: (raw) => { const o = obj(raw); only(o, ["conversation"]); if (o.conversation !== undefined && typeof o.conversation !== "string") refused("conversation is a conversation's id"); return { conversation: o.conversation as string | undefined }; },
    handler: (p) => ({ jobs: js.running(p.conversation), waiting: js.waitingViews(p.conversation) }),
  });
  t.register({
    name: "job.end",
    params: (raw) => {
      const o = obj(raw); only(o, ["id", "conversation"]);
      if ((o.id === undefined) === (o.conversation === undefined)) refused("give a job's id, or a conversation's");
      if (o.id !== undefined && (typeof o.id !== "string" || !/^j[0-9a-f]{8}$/.test(o.id))) refused("id is a job's id");
      if (o.conversation !== undefined && typeof o.conversation !== "string") refused("conversation is a conversation's id");
      return o as { id?: string; conversation?: string };
    },
    handler: (p) => ({ ended: p.id !== undefined ? js.end(p.id, "person") || js.unqueue(p.id, "person") : js.endAll(p.conversation!) }),
  });
}
