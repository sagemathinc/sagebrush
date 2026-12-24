// The folder of My files that has the global records (host/docs/global.md): .sagebrush/global/, files of records, a line
// each, that each of the person's browsers only adds its own to. They're served to My files' sync from the page's copy
// (agents/global/folder.ts), never from the workspace: they don't show in Files, and no agent's file tool reaches them.
//   - One that isn't here though it was (this browser was signed out since, its copy cleared) isn't a removal: it's the
//     volume's still, and is read from there again (`foreign`, as cloud-volume.ts has it).
//   - A page whose copy can't be opened leaves them all in the volume ("unread"), and the rest of My files syncs.
import type { Files } from "./cloud-volume";

export const GLOBAL_FOLDER = ".sagebrush/global/";
export type Folder = {
  /** the files, by name, with their SHA-256 */
  list(): Promise<Map<string, string>>;
  read(name: string): Promise<Uint8Array>;
  write(name: string, bytes: Uint8Array): Promise<void>;
  remove(name: string): Promise<void>;
  watch(f: () => void): () => void;
};
const FILE = /^[\w.-]{1,80}\.jsonl$/;
export function withFolder(files: Files, folder: Folder | undefined): Files {
  if (!folder) return files;
  const its = (p: string) => p.startsWith(GLOBAL_FOLDER), name = (p: string) => p.slice(GLOBAL_FOLDER.length);
  const here = () => folder.list().catch((e) => { console.warn("my files: the global folder:", e); return new Map<string, string>(); });
  return {
    ...files,
    async list(skipped) {
      const out = await files.list(skipped);
      // (one an older page put in the workspace: not what is synced)
      for (const p of [...out.keys()]) if (its(p)) out.delete(p);
      for (const p of skipped ?? []) if (its(p)) skipped!.delete(p);
      for (const [n, sha] of await here()) out.set(GLOBAL_FOLDER + n, sha);
      return out;
    },
    sha: async (p) => (its(p) ? (await here()).get(name(p)) ?? null : files.sha(p)),
    read: (p) => (its(p) ? folder.read(name(p)) : files.read(p)) as ReturnType<Files["read"]>,
    async write(p, bytes, expect) {
      if (!its(p)) return files.write(p, bytes, expect);
      try { await folder.write(name(p), bytes); } catch (e) { console.warn("my files: the global folder:", e); return "unread"; }
    },
    refuses: (p) => (its(p) ? !FILE.test(name(p)) : files.refuses?.(p) ?? false),
    remove: async (p, expect) => { if (its(p)) await folder.remove(name(p)).catch(() => {}); else await files.remove(p, expect); },
    rename: async (a, b) => { if (!its(a) && !its(b)) await files.rename(a, b); },
    owned: async (p) => (its(p) ? true : files.owned?.(p) ?? true),
    kind: async (p) => (its(p) ? ((await here()).has(name(p)) ? "file" : null) : files.kind?.(p) ?? null),
    foreign: async (p) => (its(p) ? !(await here()).has(name(p)) : files.foreign?.(p) ?? false),
    disown: async (p) => { if (!its(p)) await files.disown?.(p); },
  };
}
