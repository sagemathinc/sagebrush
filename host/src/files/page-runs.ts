// May a web page that lies on this computer run as soon as it's opened beside a chat (fs.runs)? An agent that is held back
// (agents/modes.ts) can read more than it can send: a page of its making, run without a press, could send it. So a page
// waits for the person's press where such an agent may have written it, and wherever that can't be told.
//   - The host keeps the folders where one could ever write (state/page-writers.json), each by its path and by its disk's and
//     its own number, so that it's known by another name too. One is added before the turn begins that could write there, and
//     stays, also when the conversation is released from its mode or deleted.
//   - What the host itself writes for such an agent, outside its folder, counts as that agent's (wrote); so does all in the
//     folder where the chats' attachments are laid.
//   - What's older than that list waits: who wrote it isn't known. By ctime, which a program can't set as it likes.
//   - The answer is for one content, read through the one opening of the file that the answer is from: `etag` is the SHA-256 of
//     those bytes, and the page runs no others.
//   - Where the list can't be written, or a folder's numbers can't be read, the turn begins all the same, and from then on every
//     page waits till this host has started again, with a new list.
// WHAT STAYS OPEN: a page that the person or an agent with full access moved or copied out of such a folder (by git too), or
// wrote from what such an agent told it; one that the person allowed a held agent to write elsewhere, with a command of its
// own (WRITES), or that Claude Code wrote elsewhere on "Plan" or "Auto", which run some commands without asking; and what a
// program did that was held back by something other than this host. So "at once" says where a page didn't come from, as far as
// is known here: it isn't a word about what the page does.
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync, rmSync, statSync, type Stats } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import type { ChatMeta } from "../chats/log.ts";
import { isThere, readState, type StateFormat, writeState } from "../state-file.ts";
import { etagOf, FsError, type Place, realish, under } from "./place.ts";

/** etag: the SHA-256 of the page's bytes, hex; data: those bytes (base64), where they were asked for and there are at most DATA_MAX. */
export type Runs = { run: "at once" | "press"; why?: string; etag: string; size: number; data?: string };
type Kind = "codex" | "codex that asks" | "claude" | "open";
/** Where an agent that's held back may have written: in its folder and the temporary ones, or anywhere (then every page waits). */
export const WRITES: Record<Kind, "its folder" | "anywhere"> = { codex: "its folder", "codex that asks": "its folder", claude: "its folder", open: "its folder" };
/** The largest page that's looked at, and that's given with its answer (a verb's answer holds no more, as fs.read's). */
export const PAGE_MAX = 64 << 20, DATA_MAX = 8 << 20;

type Meta = Pick<ChatMeta, "agent" | "mode" | "folder" | "held" | "others">;
/** `id`: "disk:file", by the numbers the system gives them; none for one that wasn't there. */
type Folder = { path: string; id?: string };
type State = { since: number; folders: Folder[] };
const LIST: StateFormat<State> = {
  name: "page writers", version: 1, initial: () => ({ since: 0, folders: [] }),
  check: (d: any) => {
    if (!Number.isFinite(d?.since) || d.since <= 0 || !Array.isArray(d.folders) || !d.folders.every((f: any) => typeof f?.path === "string" && isAbsolute(f.path) && (f.id === undefined || /^\d+:\d+$/.test(f.id)))) throw new Error("not a time and a list of folders");
    return { since: d.since, folders: d.folders.map((f: Folder) => ({ path: f.path, ...(f.id ? { id: f.id } : {}) })) };
  },
};
const kindOf = (agent: string, mode: string | undefined): Kind => (agent === "open" ? "open" : agent === "codex" ? (mode?.endsWith("/never") ? "codex" : "codex that asks") : "claude");
const gone = (e: unknown) => ["ENOENT", "ENOTDIR"].includes(String((e as NodeJS.ErrnoException).code));
const idOf = (p: string) => { const s = statSync(p, { bigint: true }); return `${s.dev}:${s.ino}`; };

export type PageRuns = ReturnType<typeof openPageRuns>;
/** `folder`: where a conversation works that is held back with this folder chosen (throws: nowhere, so it can't begin); `work`:
 *  where one without a mode does; `attachments`: where the chats' pictures and files are laid. `all`: every conversation there
 *  is, archived ones too; null: some can't be read. `id`: a folder's numbers (tests). */
export function openPageRuns(o: {
  dir: string; place: Pick<Place, "stat" | "home">; work: string; attachments: string; folder: (chosen?: string) => string; all: () => Meta[] | null;
  temps?: () => string[]; now?: () => number; id?: (path: string) => string; log?: (s: string) => void;
}) {
  const file = join(o.dir, "state", "page-writers.json"), now = o.now ?? Date.now, log = (s: string) => o.log?.(`[files] pages that run: ${s}`), numbers = o.id ?? idOf;
  // (of what isn't there yet: the real path of the deepest folder that is, with the rest. Throws where that can't be told)
  const real = (p: string) => realish(p);
  const temps = o.temps ?? (() => ["/tmp", "/var/tmp", process.env.TMPDIR ?? ""].filter(isAbsolute));
  let list: State | null = null;
  /** Nothing is known from now on. The list goes, so that the next start begins a new one. */
  const lost = (why: string) => {
    list = null;
    log(`${why}: every page waits for a press until Sagebrush starts again`);
    try { rmSync(file, { force: true }); } catch (e) { log(`its list couldn't be taken away either (${(e as Error).message})`); }
  };
  /** A folder (or a file) as the list keeps it. Throws if it's there and can't be looked at. */
  const kept = (path: string): Folder => { const p = real(path); try { return { path: p, id: numbers(p) }; } catch (e) { if (!gone(e)) throw e; return { path: p }; } };
  /** The folders where it may write: none where it isn't held back. */
  const writes = (m: Meta): string[] => {
    const out: string[] = [], add = (kind: Kind, folder: () => string) => {
      if (WRITES[kind] === "anywhere") { out.push("/"); return; }
      // (one it chose that's gone now: what comes to lie there later may be its own, moved back)
      try { out.push(folder()); } catch { if (m.folder && isAbsolute(m.folder)) out.push(m.folder); }
      out.push(...temps());
    };
    const modes = [[m.agent, m.mode] as const, ...Object.entries(m.others ?? {}).map(([a, x]) => [a, x?.mode] as const)];
    for (const [agent, mode] of modes) if (mode !== undefined) add(kindOf(agent, mode), () => o.folder(m.folder));
    if (m.agent === "open" || m.held) add(kindOf(m.agent, undefined), () => o.work);
    return out;
  };
  const note = (paths: () => string[]) => {
    if (!list) return;
    try {
      const has = new Set(list.folders.map((f) => `${f.id} ${f.path}`)), more: Folder[] = [];
      for (const p of new Set(paths())) { const f = kept(p), k = `${f.id} ${f.path}`; if (!has.has(k)) { has.add(k); more.push(f); } }
      if (!more.length) return;
      const next = { ...list, folders: [...list.folders, ...more] };
      writeState(file, LIST, next);
      list = next;
    } catch (e) { lost(`where an agent may write couldn't be noted (${(e as Error).message})`); }
  };
  try {
    const fresh = !isThere(file), metas = o.all();
    if (fresh && !metas) log("not every conversation could be read: every page waits for a press until Sagebrush starts again");
    else {
      list = fresh ? { since: now(), folders: [] } : readState(file, LIST);
      if (fresh) writeState(file, LIST, list);
      note(() => (metas ?? []).flatMap(writes));
    }
  } catch (e) { lost(`the list of where agents may write can't be used (${(e as Error).message})`); }

  const UNKNOWN = "Sagebrush can't tell now who may have written this page.", CHANGES = "This page is being changed.";
  /** Why the file that's open waits, or null: `path` as it was asked for, `at` where that leads. */
  const waits = (path: string, at: string, st: Stats): string | null => {
    if (!list) return UNKNOWN;
    const home = o.place.home, asked = under(path, home) ? join(real(home), path.slice(home.length)) : path;
    if (at !== asked) return "This page is reached through a link.";
    if (st.nlink !== 1) return "This page's file has another name too, somewhere on this computer.";
    if (!(st.ctimeMs >= list.since)) return "This page is older than Sagebrush's notes of which agents may write where.";
    const above = new Set([`${st.dev}:${st.ino}`]);
    for (let d = dirname(at); ; d = dirname(d)) { above.add(numbers(d)); if (d === dirname(d)) break; }
    if (under(at, real(o.attachments))) return "This page came into a chat as an attachment.";
    return list.folders.some((f) => under(at, f.path) || (f.id !== undefined && above.has(f.id))) ? "An agent that may not do everything can write in this folder, or could before." : null;
  };
  return {
    /** Before a turn of this conversation begins, with the mode and folder that it begins with. */
    begins: (m: Meta) => note(() => writes(m)),
    /** Before the host writes at `path` itself for this conversation's agent: noted by where that leads, also through a link in its own folder. */
    wrote: (m: Meta | undefined, path: string) => { if (!m || m.mode !== undefined || m.held || m.agent === "open") note(() => { const at = real(path); return list!.folders.some((f) => under(at, f.path)) ? [] : [path]; }); },
    /** May the page at `path` run at once? `data`: with its bytes. */
    of(path: string, data = false): Runs {
      const s = o.place.stat(path);
      if (s.kind === "dir" || s.target === "dir") throw new FsError("that's a folder", "is_a_folder");
      // (where it leads was looked at by stat above: nothing of the host's own. What's opened is held against that)
      const at = realpathSync(s.path), fd = openSync(at, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const st = fstatSync(fd);
        if (etagOf(st) !== s.etag) throw new FsError("it's being changed: ask again", "conflict");
        if (!st.isFile()) throw new FsError("that's no file", "refused");
        if (st.size > PAGE_MAX) throw new FsError("it's too large for a page", "too_large");
        const bytes = Buffer.alloc(st.size);
        for (let n = 0; n < bytes.length;) { const k = readSync(fd, bytes, n, bytes.length - n, n); if (!(k > 0)) throw new FsError("it's being changed: ask again", "conflict"); n += k; }
        let why: string | null;
        try {
          why = waits(s.path, at, st);
          // (and looked at once more: a folder on the way may have been swapped, or the file written, meanwhile)
          if (why === null && (etagOf(fstatSync(fd)) !== s.etag || realpathSync(s.path) !== at || etagOf(statSync(at)) !== s.etag)) why = CHANGES;
        } catch (e) { log((e as Error).message); why = UNKNOWN; }
        return { run: why === null ? "at once" : "press", ...(why === null ? {} : { why }), etag: createHash("sha256").update(bytes).digest("hex"), size: bytes.length, ...(data && bytes.length <= DATA_MAX ? { data: bytes.toString("base64") } : {}) };
      } finally { closeSync(fd); }
    },
  };
}
