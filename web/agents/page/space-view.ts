// The Agents page: the 3D view of a .space.json in the pane, this browser's (page/pane-hosts.ts) or a place's, a host's or
// Cloud's (page/location-file.ts): the viewer in a frame, following the file as the agent writes it, and the person's
// selection written back to it (web/workspace/space3d.ts's mountSpace, a chunk of its own, fetched when one is shown;
// where ../../workspace/space-gate.ts offers it).
import type { SpaceFiles, SpaceHost, SpaceVersions } from "../../workspace/space3d";
import type { FileLocation } from "../../workspace/locations";
import { spaceLook } from "../../timetravel/space-look";
import type { Host } from "./pane";
import { fileHistory, historySource } from "./text-history";

/** …and its versions, kept and shown as any file's of the pane (TimeTravel, in its head: `own`); `loc`: its place. */
export function mountSpaceView(h: Host, files: SpaceFiles, path: string, own: { head: HTMLElement; status: HTMLElement } | null, loc: Pick<FileLocation, "id" | "kind">) {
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
    opened: begin, came: (t) => tt?.came(t), typed: (t) => { tt?.typed(t); tt?.flush(); },
    another: (t) => { const was = tt; tt = null; void (was?.shown ? was.show(false) : Promise.resolve()).then(() => was?.close()); begin(t); },
  };
  h.copy = () => m?.copy() ?? "";
  // (the object last selected is written a moment after; and edits in the view that aren't saved)
  h.leave = async () => !m || (await m.leave());
  h.unsaved = () => !!m?.unsaved();
  h.dispose = async () => { gone = true; void tt?.close(); await m?.dispose(); };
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

/** A place's file for the 3D view. A version is a number here, as a workspace's is: its bytes' hash has one. */
export function spaceFilesOf(loc: FileLocation): SpaceFiles {
  const seen: string[] = [], revOf = (sha: string) => { const i = seen.indexOf(sha); return i >= 0 ? i : seen.push(sha) - 1; };
  let last: string | null | undefined;
  const no = (code: string, message: string) => Object.assign(new Error(message), { code });
  return {
    canWrite: () => loc.writable(),
    async readUpTo(path, max) {
      const r = await loc.read(path);
      last = r.version;
      if (r.bytes.length > max) throw no("limit", "too large");
      return { entry: { rev: revOf(r.sha256) }, content: r.bytes };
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
