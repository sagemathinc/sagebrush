// The tools with which an agent closes folders that nobody needs now (drive/away-asks.ts, drive/closed.ts): stored whole and checked, then gone
// from this disk; and opens them again. Closing is asked of the person once, for the whole list. Registered only where this computer can do it.
//   folder_close {folders: [{path, why}]}      folder_open {folder, to?}
//   closed_folders {folder?, find?, after?}    closed_file {folder, file, to}
//   folder_keep {folder, for?, until?, release?}
import { CLOSE_LIMITS, size } from "../drive/close-question.ts";
import type { AwayAsks } from "../drive/away-asks.ts";
import { quote } from "../checks/checks.ts";
import type { ToolTable } from "./table.ts";

export function registerCloseTools(t: Pick<ToolTable, "register">, asks: Pick<AwayAsks, "askClose" | "askOpen" | "closed" | "names" | "file" | "keep">) {
  const text = (description: string) => ({ type: "string", description }), said = (r: { ok: true; text: string } | { ok: false; why: string }, no = "Not done") => (r.ok ? r.text : { text: `${no}: ${r.why}.`, isError: true });
  const CLOSED = "its full path as it was, its address or its id";
  // (no `uses`: none of these is offered to an open model)
  t.register({
    name: "folder_close",
    description: `Close folders on this computer that nobody needs now, to give the disk its room back: up to ${CLOSE_LIMITS.folders} at once. Closing isn't deleting: each is stored whole in the person's Sagebrush cloud and checked first, and can be opened again; no agent can delete a stored copy. Name all that can go in one call: the person is asked once, for all of them, and one question is open at a time. It goes on after your turn, so end it: you get one message when it's over, which says what was closed, and what wasn't and why. A folder that somebody works in, that others link into, or that changes meanwhile stays as it is.`,
    inputSchema: {
      type: "object",
      properties: { folders: { type: "array", minItems: 1, maxItems: CLOSE_LIMITS.folders, items: { type: "object", properties: { path: text("the folder's full path"), why: text(`why nobody needs it now, in one line for the person, at most ${CLOSE_LIMITS.why} characters`) }, required: ["path", "why"], additionalProperties: false } } },
      required: ["folders"], additionalProperties: false,
    },
    handler: (chat, a) => said(asks.askClose(chat, a), "Not begun"),
  });
  t.register({
    name: "folder_open",
    description: "Open a closed folder again (folder_close, closed_folders). At its own place that begins at once, if nothing lies there and the disk has room; anywhere else the person is asked. Nothing is ever written over, and nothing in it is run. You get a message when it's there. If you need only one file, closed_file is quicker.",
    inputSchema: { type: "object", properties: { folder: text(CLOSED), to: text("another place: the full path of a folder that's new or empty (default: where it was)") }, required: ["folder"], additionalProperties: false },
    handler: async (chat, a) => said(await asks.askOpen(chat, a), "Not begun"),
  });
  t.register({
    name: "closed_folders",
    description: "The folders that were closed on this computer, the newest first: where each was, when, by whom, why, how large. With `folder`, the names of the files in that one, without opening it.",
    inputSchema: { type: "object", properties: { folder: text(CLOSED), find: text("with folder: only files that have this in their path"), after: text("with folder: go on after this file, where there are more") }, additionalProperties: false },
    handler: async (chat, a) => {
      if (a.folder !== undefined) return said(await asks.names(chat, a));
      if (a.find !== undefined || a.after !== undefined) return said({ ok: false, why: "find and after look in one folder: name it" });
      const l = asks.closed(chat);
      return l.length ? `${l.slice(0, 100).map((c) => `${quote(c.path, 400)}: closed ${new Date(c.at).toISOString().slice(0, 16).replace("T", " ")} UTC by ${quote(c.by.name, 80)}, ${size(c.bytes)}, ${c.files.toLocaleString("en-US")} files; said: ${quote(c.why, 200)}${c.trouble ? "; NO BROWSER COULD OPEN IT: the person has to look at it on the Agents page" : ""}`).join("\n")}${l.length > 100 ? `\nand ${l.length - 100} older` : ""}` : "No folder is closed on this computer.";
    },
  });
  t.register({
    name: "closed_file",
    description: "Fetch one file of a closed folder, without opening the folder. It's put where nothing lies; a large one goes on after the answer, and you get a message.",
    inputSchema: { type: "object", properties: { folder: text(CLOSED), file: text("its path in that folder, like results/table.csv (closed_folders lists them)"), to: text("the full path to put it at, where nothing lies") }, required: ["folder", "file", "to"], additionalProperties: false },
    handler: async (chat, a) => said(await asks.file(chat, a), "Not fetched"),
  });
  t.register({
    name: "folder_keep",
    description: "Say what a folder is for: which agent made it or needs it, and for which task. Other agents and the person see it when they look for what can be closed. Good when you make a clone, a worktree or a large folder. With `until` nobody closes it before then (7 days at most); without, it's only a note.",
    inputSchema: { type: "object", properties: { folder: text("its full path"), for: text("what it's for, in one line"), until: text("a time with its zone, like 2027-01-31T18:00Z"), release: { type: "boolean", description: "true: take back what you said of it" } }, required: ["folder"], additionalProperties: false },
    handler: (chat, a) => said(asks.keep(chat, a), "Not noted"),
  });
}
