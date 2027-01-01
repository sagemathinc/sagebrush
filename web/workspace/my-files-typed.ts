// The files of this browser that have typed text beside them which isn't in them yet, found again only by the file here: a
// .tex's draft (latex/drafts.ts), a board's last change (board/page.ts). Such a file stays when this browser's copies are
// deleted (my-files.ts clear): one brought again from Cloud is another file here, and its text wouldn't be offered.
import { BOARD_KEYS, type Workspace } from "./api";
import { texNotSaved } from "./export/kept";
import { signedInHere } from "./signed-in";

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
/** The id a file of this name was known by before it had one of its own (agents/page/download-all.ts has the same). */
const older = async (path: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${signedInHere() ?? ""}\0browser\0${path}`))).slice(0, 16);

/** Their paths. Where the drafts can't all be looked at, every .tex here counts. */
export async function typedBeside(ws: Workspace): Promise<string[]> {
  const tex = await texNotSaved(ws, older).catch(() => ({ files: [], whole: false })), out = new Set(tex.files.map((f) => f.path));
  for (const e of await ws.list("/", { recursive: true })) {
    if (e.trashed || e.remote) continue;
    if (!tex.whole && e.kind === "file" && /\.tex$/i.test(e.path)) out.add(e.path);
    // (the storage not to be read: a board's change may be there)
    if (e.kind === "board" && e.ref) try { if ([BOARD_KEYS.pending(e.ref), BOARD_KEYS.unread(e.ref)].some((k) => localStorage.getItem(k) !== null)) out.add(e.path); } catch { out.add(e.path); }
  }
  return [...out];
}
