import { under } from "../files/place.ts";

/** Which conversations work in a folder now, or did within `within` ms: in it, in a folder in it, or in one around it. Not by a folder of `whole` (the
 *  home folder, the work folder): agents that begin there would hold all that lies in them. `at` gives a folder's real path. */
export function worksIn<C extends { folder?: string | null; running?: boolean; updated: number }>(chats: C[], folder: string, x: { at: (folder: string) => string; whole: (string | null | undefined)[]; within?: number; now?: number }): C[] {
  const at = (f: string) => { try { return x.at(f); } catch { return f; } };
  const here = at(folder), whole = x.whole.filter((f): f is string => !!f).map(at), now = x.now ?? Date.now();
  return chats.filter((c) => {
    if (!c.folder || !(c.running || now - c.updated < (x.within ?? 0))) return false;
    const f = at(c.folder);
    return under(f, here) || (!whole.some((w) => under(w, f) && under(f, w)) && under(here, f));
  });
}
