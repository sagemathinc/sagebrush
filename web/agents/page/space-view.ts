// The Agents page: the 3D view of a .space.json in the pane, this browser's (page/pane-hosts.ts) or a place's, a host's or
// Cloud's (page/location-file.ts): the viewer in a frame, following the file as the agent writes it, and the person's
// selection written back to it (web/workspace/space3d.ts's mountSpace, a chunk of its own, fetched when one is shown;
// where ../../workspace/space-gate.ts offers it).
import type { SpaceFiles, SpaceHost, SpaceVersions } from "../../workspace/space3d";
import type { FileLocation } from "../../workspace/locations";
import { spaceLook } from "../../timetravel/space-look";
import { fileHistory, historySource } from "./text-history";
import type { Host } from "./pane";

/** `renamed`: the file has another name, and the view goes on with it: said over it. */
export function mountSpaceView(h: Host, files: SpaceFiles, path: string, own: { head: HTMLElement; status: HTMLElement } | null, loc: Pick<FileLocation, "id" | "kind">, renamed: (to: string) => void = () => {}) {
  let m: SpaceHost | null = null, gone = false, tt: ReturnType<typeof fileHistory> | null = null;
  const begin = (text: string) => {
    if (!own || gone) return;
    tt = fileHistory(own.head, h.el.querySelector<HTMLElement>(".space-frame")!, historySource(loc, path, () => m?.fid()), {
      name: path.split("/").pop()!, text: () => m?.text() ?? null, may: () => m?.can() ?? false,
      // (still selected there: what was selected last)
      settled: async () => { await m?.leave(); },
      revert: (t) => m!.put(t), space: () => spaceLook(path),
    });
    tt.opened(text);
    tt.more.hidden = false;
  };
  const kept: SpaceVersions = {
    opened: begin, came: (t) => tt?.came(t), typed: (t) => { tt?.typed(t); tt?.writing(t)(); },
    another: (t) => { void tt?.close(); tt = null; begin(t); },
  };
  h.copy = () => m?.copy() ?? "";
  // (the object last selected is written a moment after; and edits in the view that aren't saved)
  h.leave = async () => !m || (await m.leave());
  h.unsaved = () => !!m?.unsaved();
  h.dispose = async () => { gone = true; const closed = tt?.close(); await m?.dispose(); await closed; };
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
    const current = m?.text();
    path = to;
    if (current != null && tt) kept.another(current);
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
    (mod) => { if (!gone) m = mod.mountSpace(files, path, h.el, own, kept); },
    (e) => { if (!gone) h.el.replaceChildren(`Couldn't load the 3D view: ${String(e?.message ?? e)}`); });
}
