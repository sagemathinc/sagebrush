// The watch tools every agent on this host has (P7; watches/watches.ts). A watch belongs to the calling conversation
// (the tool endpoint's token), never to one the call names.
//   watch {kind, ...}     arm a watch (pr, repo, time, file); says what it watches and until when
//   unwatch {id}          end one of this conversation's watches
//   watches {}            this conversation's watches, live and recently ended
import type { Watches } from "../watches/watches.ts";
import type { ToolTable } from "./table.ts";

/** What a watch tool reaches (pr and repo watches read through the host's GitHub sign-in). Files are no part of it: a
 *  file watch has the reach of the agent's own file reading (watches/reach.ts), whatever switch is on. */
export const WATCH_USES = ["gh"] as const;
const FILE_DOC = { host: "file {path, regex?} (new lines appended to a file; path is its address (<host>:~/x), ~/x or the absolute path).", read: "file {path, regex?} (new lines appended to a file in your working folder, its path as read takes it)." };
/** What an agent is told of the watch tool: file watches only where it can have them. */
function told(files: "host" | "read" | null, minutes = 1) {
  return {
    description: [
      "Watch something and get a message from this host when it happens, instead of checking again and again. Kinds:",
      "pr {repo, number, events?: [head, checks, closed, comment, label], comment_regex?, label?} (default events: head, checks, closed);",
      "repo {repo, events: [issue, pr, release, push], label?, title_regex?, base?, branch?};",
      "time {at? (ISO time) | in_minutes? | every_minutes?, note} (a reminder);",
      ...(files ? [FILE_DOC[files]] : []),
      ...(minutes > 1 ? [`On this paid model, reminders for this chat are at least ${minutes} minutes apart.`] : []),
      "until_hours ends it sooner (default 7 days; at most 30). The first look is the baseline: only what happens after you set it wakes you.",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["pr", "repo", "time", ...(files ? ["file"] : [])] },
        repo: { type: "string" }, number: { type: "number" },
        events: { type: "array", items: { type: "string" } },
        comment_regex: { type: "string" }, title_regex: { type: "string" }, ...(files ? { regex: { type: "string" }, path: { type: "string" } } : {}),
        label: { type: "string" }, base: { type: "string" }, branch: { type: "string" },
        at: { type: "string" }, in_minutes: { type: "number" }, every_minutes: { type: "number" }, note: { type: "string" },
        until_hours: { type: "number" },
      },
      required: ["kind"],
      additionalProperties: false,
    },
  };
}

/** How long the answer to `watch` waits for its first look at GitHub, so that a repository or pull request that can't be
 *  seen is said at once. */
const LOOK_MS = 15_000;
const within = async (p: Promise<void>, ms: number) => { let tm: ReturnType<typeof setTimeout> | undefined; try { await Promise.race([p.catch(() => {}), new Promise<void>((r) => { tm = setTimeout(r, ms); })]); } finally { clearTimeout(tm); } };

export function registerWatchTools(t: ToolTable, ws: Watches, o: { lookMs?: number } = {}) {
  t.register({
    name: "watch",
    ...told("host"),
    told: (chat) => told(ws.files(chat), ws.reminderMinutes(chat)),
    // (what the calling conversation's agent may not read is refused here, whatever it was told: watches.ts add)
    handler: async (chat, a) => {
      const r = ws.add(chat, a);
      if (!r.ok) return `Not watching: ${r.why}`;
      if (r.looked) await within(r.looked, o.lookMs ?? LOOK_MS);
      // (over already: its first look found the pull request closed, say, or the person ended it meanwhile)
      const w = ws.get(r.watch.id), more = ws.waiting(chat, r.watch.id) ? " What it saw comes to you as a message." : "";
      if (w?.state !== "armed") return `Not watching any more: ${w ? ws.describe(w) : `${r.watch.id} was ended`}.${more}`;
      const no = r.looked ? ws.failed(r.watch.id) : null;
      return `${r.text}${no ? ` But it can't be seen on GitHub now (${no.slice(0, 200)}). It's looked at again as it goes on; if the name is wrong, or this host may not read it, unwatch ${r.watch.id}.` : ""}`;
    },
    uses: WATCH_USES,
  });
  t.register({
    name: "unwatch",
    description: "End one of this conversation's watches, by its id (watches lists them).",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
    handler: (chat, a) => {
      const id = String(a.id), ended = ws.cancel(chat, id), more = ws.waiting(chat, id) ? " What it saw before this still comes to you as a message." : "";
      return ended ? `Ended ${id}.${more}` : more ? `${id.slice(0, 20)} had ended already.${more}` : `No live watch ${id.slice(0, 20)} of this conversation.`;
    },
    uses: [],
  });
  t.register({
    name: "watches",
    description: "This conversation's watches: what each watches, whether it's live, and what it last saw.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: (chat) => {
      const mine = ws.list(chat);
      if (!mine.length) return "This conversation has no watches. watch sets one.";
      return (ws.isPaused() ? "The person has paused wake-ups on this host: nothing is checked or sent until they resume, and a wake already on its way is held.\n" : "") + mine.map((w) => `- ${w.before ? "(set before the context was cleared) " : ""}${ws.describe(w)}`).join("\n");
    },
    uses: [],
  });
}
