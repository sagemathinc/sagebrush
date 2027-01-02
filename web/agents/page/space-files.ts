// A place's .space.json, for its 3D view (space-view.ts): apart from the page, which the view is of.
import type { SpaceFiles } from "../../workspace/space3d";
import { type FileLocation, isGone } from "../../workspace/locations";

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
