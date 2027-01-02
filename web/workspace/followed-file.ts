// A file of this browser's while the person types in it: a FileLocation that has that very file, wherever it is by now, so
// what isn't saved yet goes to it, and never to another that has its name since. Renamed or moved elsewhere (another tab,
// an agent, the sync), it's followed too, with nothing typed that it hasn't as well: the next key would go to another file.
// Gone, with nothing typed: what is at the path is the file to show. Once it has been followed
// to another path, or what is typed went on in a copy, the path it was opened at is never its own again: if it's gone then,
// it is missing, whatever has that path by now (another's file), and what is typed next is a copy again.
import { type FileLocation, type LocationEntry, isGone, type OnItsWay } from "./locations";

export type Followed = FileLocation & {
  /** the file, by its place's own word for it (fileOf); undefined: not read yet, or the place has none */
  file(): string | undefined;
  /** where it is (or was last, once it's gone), if that isn't the path it was opened at */
  at(): string | null;
  /** whether another file has the path it was opened at */
  replaced(): boolean;
  /** `made`, a copy of what is typed, is the file from here on */
  goOn(made: LocationEntry): void };

/** `path`'s file of `loc`, followed while `unsaved()`; `loc` itself where it doesn't know its files but by their paths. `moved`: where it is (at) has changed. */
export function followed(loc: FileLocation, unsaved: () => boolean, moved: () => void = () => {}): Followed {
  let file: string | undefined, to: string | null = null, other = false;
  /** the file's path; null: it was at another path than this, and is gone */
  const where = async (path: string): Promise<string | null> => {
    if (!file || !loc.where) return path;
    if (to === null) {
      const v = (await loc.versions([path]))[0];
      if (v && !("missing" in v) && loc.fileOf!(v.version) === file) return path;
    }
    const now = await loc.where(file);
    if (now === null && to !== null) return null;
    if (now === null && !unsaved()) return path;
    const was = to, had = other;
    to = now === path ? null : now;
    other = to !== null && !("missing" in ((await loc.versions([path]))[0] ?? { missing: true }));
    if (to !== was || other !== had) moved();
    return now ?? path;
  };
  /** `ask` of the file, by its path: where it was, and it was moved before that was answered (missing there by then, or another
   *  has its name), asked again where it is. null: gone (where). */
  const ofIt = async <T>(path: string, ask: (p: string) => Promise<T>, version: (r: T) => string | null): Promise<T | null> => {
    for (let i = 0; ; i++) {
      const p = await where(path);
      if (p === null) return null;
      let r: T | undefined, why: unknown;
      try { r = await ask(p); } catch (e) { if (!isGone(e)) throw e; why = e; }
      const v = r === undefined ? null : version(r);
      if ((v === null || (file && loc.fileOf?.(v) !== file)) && file && loc.where && i < 5 && (await where(path)) !== p) continue;
      if (r === undefined) throw why;
      return r;
    }
  };
  return Object.assign(Object.create(loc) as FileLocation, {
    file: () => file,
    at: () => to,
    replaced: () => other,
    goOn(made: LocationEntry) { file = loc.fileOf?.(made.version); to = made.path; },
    async read(path: string, o?: Parameters<FileLocation["read"]>[1]) {
      const r = await ofIt(path, (p) => loc.read(p, o), (r) => r.version);
      if (r === null) throw Object.assign(new Error(`${to} isn't there`), { code: "missing" });
      if (to === null) file = loc.fileOf?.(r.version);
      return r;
    },
    async versions(paths: string[]) {
      return Promise.all(paths.map(async (path) => (await ofIt(path, async (p) => (await loc.versions([p]))[0], (v) => (!v || "missing" in v ? null : v.version))) ?? { path, missing: true as const }));
    },
    // (made anew where it was opened, once it's gone: the file from here on)
    async create(path: string, bytes: Uint8Array, by?: Parameters<FileLocation["create"]>[2], way?: OnItsWay) {
      const gone = to !== null && (await where(path)) === null, made = await loc.create(path, bytes, by, way);
      if (gone) { file = loc.fileOf?.(made.version); to = null; other = false; }
      return made;
    },
    async writeIfUnchanged(path: string, bytes: Uint8Array, sha: string, by?: Parameters<FileLocation["writeIfUnchanged"]>[3], _file?: string, way?: OnItsWay) {
      let p = await where(path);
      if (p === null) return { missing: true as const };
      let r = await loc.writeIfUnchanged(p, bytes, sha, by, file, way);
      // (moved as this was on its way: written where it is by now)
      for (let i = 0; i < 3 && file && !("ok" in r); i++) {
        const now: string | null = await where(path);
        if (now === null || now === p) break;
        r = await loc.writeIfUnchanged((p = now), bytes, sha, by, file, way);
      }
      // (it's gone, and another has its path: the one the person is asked about from here on)
      if ("conflict" in r && file && p === path && (await loc.where?.(file)) === null) file = loc.fileOf?.(r.current.version);
      return r;
    },
  });
}
