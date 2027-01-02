// What is typed in an open note of a whiteboard of this browser's and isn't in the whiteboard yet (board/inplace.ts), kept by the
// keeper of typed text (agents/page/kept-files.ts: whose it is, how long and how much) under the name by which the Agents page
// puts it into the whiteboard if the page that had it is gone: agents/page/notes-left.ts.
import { flush, keepFile } from "../agents/page/kept-files";
import { UNSAVED_PREFIX } from "../workspace/hostlink/sign-out";

/** `text`, kept at once; null: the whiteboard has all of it. `of`: the whiteboard, "local:" and its id. */
export function keepNotes(of: string, text: string | null) {
  keepFile(UNSAVED_PREFIX + JSON.stringify(["browser", `board:${of}`]), text === null ? null : { text, base: null });
  if (text !== null) flush();
}
