// The watch tools every agent on this host has (P7; watches/watches.ts). A watch belongs to the calling conversation
// (the tool endpoint's token), never to one the call names.
//   watch {kind, ...}     arm a watch (pr, repo, time, file); says what it watches and until when
//   unwatch {id}          end one of this conversation's watches
//   watches {}            this conversation's watches, live and recently ended
import type { Watches } from "../watches/watches.ts";
import type { ToolTable } from "./table.ts";

export function registerWatchTools(t: ToolTable, ws: Watches) {
  t.register({
    name: "watch",
    description: [
      "Watch something and get a message from this host when it happens, instead of checking again and again. Kinds:",
      "pr {repo, number, events?: [head, checks, closed, comment, label], comment_regex?, label?} (default events: head, checks, closed);",
      "repo {repo, events: [issue, pr, release, push], label?, title_regex?, base?, branch?};",
      "time {at? (ISO time) | in_minutes? | every_minutes?, note} (a reminder);",
      "file {path, regex?} (new lines appended to a file in this host's folders).",
      "until_hours ends it sooner (default 7 days; at most 30). The first look is the baseline: only what happens after you set it wakes you.",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["pr", "repo", "time", "file"] },
        repo: { type: "string" }, number: { type: "number" },
        events: { type: "array", items: { type: "string" } },
        comment_regex: { type: "string" }, title_regex: { type: "string" }, regex: { type: "string" },
        label: { type: "string" }, base: { type: "string" }, branch: { type: "string" },
        at: { type: "string" }, in_minutes: { type: "number" }, every_minutes: { type: "number" }, note: { type: "string" },
        path: { type: "string" }, until_hours: { type: "number" },
      },
      required: ["kind"],
      additionalProperties: false,
    },
    handler: (chat, a) => { const r = ws.add(chat, a); return r.ok ? r.text : `Not watching: ${r.why}`; },
    // (pr and repo watches read through the host's GitHub sign-in)
    uses: ["gh"],
  });
  t.register({
    name: "unwatch",
    description: "End one of this conversation's watches, by its id (watches lists them).",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
    handler: (chat, a) => (ws.cancel(chat, String(a.id)) ? `Ended ${a.id}.` : `No live watch ${String(a.id).slice(0, 20)} of this conversation.`),
    uses: [],
  });
  t.register({
    name: "watches",
    description: "This conversation's watches: what each watches, whether it's live, and what it last saw.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: (chat) => {
      const mine = ws.list(chat);
      if (!mine.length) return "This conversation has no watches. watch sets one.";
      return (ws.isPaused() ? "The person has paused wake-ups on this host: nothing is checked or sent until they resume, and a wake already on its way is held.\n" : "") + mine.map((w) => `- ${ws.describe(w)}`).join("\n");
    },
    uses: [],
  });
}
