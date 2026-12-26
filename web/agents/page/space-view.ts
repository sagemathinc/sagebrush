// The Agents page: the 3D view of a .space.json in the pane, this browser's (page/pane-hosts.ts) or a place's, a host's or
// Cloud's (page/location-file.ts): the viewer in a frame, following the file as the agent writes it, and the person's
// selection written back to it (web/workspace/space3d.ts's mountSpace, a chunk of its own, fetched when one is shown;
// where ../../workspace/space-gate.ts offers it).
import type { SpaceFiles, SpaceHost } from "../../workspace/space3d";
import { type FileLocation, isGone } from "../../workspace/locations";
import type { Host } from "./pane";

/** `renamed`: the file has another name, and the view goes on with it: said over it. */
export function mountSpaceView(h: Host, files: SpaceFiles, path: string, own: { head: HTMLElement; status: HTMLElement } | null, renamed: (to: string) => void = () => {}) {
  let m: SpaceHost | null = null, gone = false;
  h.copy = () => m?.copy() ?? "";
  // (the object last selected is written a moment after; and edits in the view that aren't saved)
  h.leave = async () => !m || (await m.leave());
  h.unsaved = () => !!m?.unsaved();
  h.dispose = async () => { gone = true; await m?.dispose(); };
  // (renamed: the view goes on as it is, edits and all, its file under the new name. Moved to another place, or named as
  //  another kind of file, it's opened anew from the file, which must have everything first)
  const goesOn = (to?: string) => !!to && /\.space\.json$/i.test(to);
  h.settle = async (to) => {
    await Promise.race([h.leave!(), new Promise((r) => setTimeout(r, 10_000))]);
    if (m?.writing()) throw new Error("The 3D view is still being saved. Try again in a moment.");
    if (goesOn(to)) return;
    if (m?.dirty()) throw new Error("Unsaved changes in the 3D view. Save the space first.");
    if (m?.unsaved()) throw new Error("The object selected last in the 3D view isn't saved in the file yet.");
  };
  h.moved = (to) => {
    if (gone || !goesOn(to)) return false;
    path = to;
    m?.moved(to);
    renamed(to);
    return true;
  };
  h.release = async () => {
    // (the selection written, 3 s at most, and looked at again after: another object selected or an edit made meanwhile
    //  isn't in the file)
    for (const until = Date.now() + 3000; m && !m.dirty() && m.unsaved(); ) {
      if (!(await Promise.race([m.leave(), new Promise<boolean>((r) => setTimeout(r, Math.max(0, until - Date.now()), false))]))) break;
    }
    if (m?.dirty()) return { ok: false, why: "Unsaved changes in the 3D view. Save the space before closing." };
    if (m?.unsaved()) return { ok: false, why: "The object selected last in the 3D view isn't saved in the file yet." };
    await h.dispose!();
    return { ok: true };
  };
  void (import(new URL("../sagebrush-space3d.js", import.meta.url).href) as Promise<typeof import("../../workspace/space3d")>).then(
    (mod) => { if (!gone) m = mod.mountSpace(files, path, h.el, own); },
    (e) => { if (!gone) h.el.replaceChildren(`Couldn't load the 3D view: ${String(e?.message ?? e)}`); });
}

/** A place's file for the 3D view. A version is a number here, as a workspace's is: its bytes' hash has one. */
export function spaceFilesOf(loc: FileLocation): SpaceFiles {
  const seen: string[] = [], revOf = (sha: string) => { const i = seen.indexOf(sha); return i >= 0 ? i : seen.push(sha) - 1; };
  let last: string | null | undefined;
  const no = (code: string, message: string) => Object.assign(new Error(message), { code });
  return {
    canWrite: () => loc.writable(),
    async readUpTo(path, max) {
      let r, kept = false;
      try { r = await loc.read(path, { max }); last = r.version; } catch (e) {
        // (each place's own words, in the view's; away: what this browser keeps of it, and read again once it's back)
        const code = (e as { code?: string })?.code;
        if (isGone(e)) throw no("missing", "the file was deleted or moved");
        if (code === "too_large") throw no("limit", "too large");
        const k = code === "offline" ? await loc.recent?.(path).catch(() => null) : null;
        if (!k) throw e;
        r = k; kept = true; last = undefined;
      }
      if (r.bytes.length > max) throw no("limit", "too large");
      return { entry: { rev: revOf(r.sha256) }, content: r.bytes, kept };
    },
    async write(path, text, { base }) {
      const r = await loc.writeIfUnchanged(path, new TextEncoder().encode(text), seen[base] ?? "");
      if ("conflict" in r) throw no("conflict", "the file changed there");
      if ("missing" in r) throw no("missing", "the file was deleted or moved");
      last = r.version;
      const rev = revOf(r.sha256);
      return { rev, entry: {} };
    },
    // (a place tells of any change in it: the file is read again only if it's another version)
    watch: (path, changed) => loc.onChange(() => void loc.versions([path]).then(([v]) => {
      const now = "missing" in v ? null : v.version;
      if (now !== last) { last = now; changed(); }
    }, () => {}), path),
  };
}
