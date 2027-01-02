// The tools an agent asks with for a folder to be put away, or brought back (drive/away-asks.ts): requests that the person
// decides, never the act. Registered only where this host can do it.
//   put_folder_away {path, why?}               path: a folder's full path, or several
//   bring_folder_back {folder, to, version?, why?}
import type { AwayAsks } from "../drive/away-asks.ts";
import type { ToolTable } from "./table.ts";

export function registerAwayTools(t: Pick<ToolTable, "register">, asks: AwayAsks) {
  const said = (r: { ok: true; text: string } | { ok: false; why: string }) => (r.ok ? r.text : { text: `Not asked: ${r.why}.`, isError: true });
  // (no `uses`: never offered to an open model)
  t.register({
    name: "put_folder_away",
    description: "Ask the person whether a folder on this computer may be put away: all of it is saved in their Sagebrush cloud, read back and compared with the disk, and only then does it go from this disk, to give its room back. It can be brought back whole. Good for finished work that takes much room. Nothing happens until the person says yes in the Agents page; don't wait for it, you're told what came of it. For several folders ask once, with a list. A folder that somebody works in, or that changed since it was looked at, stays. Don't use it in place of deleting what can simply be made again.",
    inputSchema: {
      type: "object",
      properties: { path: { type: ["string", "array"], items: { type: "string" }, description: "the folder's full path, or a list of them" }, why: { type: "string", description: "why, in a sentence or two, for the person" } },
      required: ["path"], additionalProperties: false,
    },
    handler: (chat, a) => said(asks.askPut(chat, a)),
  });
  t.register({
    name: "bring_folder_back",
    description: "Ask the person whether a folder that was put away (put_folder_away) may be brought back to this computer, also one from another of their computers. Nothing happens until they say yes in the Agents page; don't wait for it, you're told what came of it.",
    inputSchema: {
      type: "object",
      properties: {
        folder: { type: "string", description: "its name or id. With one that isn't there, the answer lists those that are" }, to: { type: "string", description: "the full path of a folder that's new or empty" },
        version: { type: "string", description: "an earlier version's id (default: the one that was put away)" }, why: { type: "string", description: "why, in a sentence or two, for the person" },
      },
      required: ["folder", "to"], additionalProperties: false,
    },
    handler: async (chat, a) => said(await asks.askBack(chat, a)),
  });
}
