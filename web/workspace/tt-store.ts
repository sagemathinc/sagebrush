// Where TimeTravel's versions are kept for every browser of a person: one small interface, and behind it the places that
// keep them (design/timetravel-logs.md): My files, in the person's encrypted drive (tt-drive.ts), and a host, in its own
// private folder.
//
// The editors keep each version in this browser's own history database first, as ever (notebook/stores.js). That is the
// queue too: what isn't in the file's place yet is sent there from it (tt-sender.ts), and a version counts as sent only once
// it was read back from there, never because sending it didn't fail.
import type { PatchEnvelope as Env } from "patchflow";
import type { Line, LogFiles, Read } from "./tt-logs.ts";
import type { Listed, Opened } from "./tt-snap.ts";

export type { Env };
/** What a document is: which records its versions are made of (tt-history.ts's codec). */
export type Kind = "notebook" | "board" | "text";
export const KINDS: readonly Kind[] = ["notebook", "board", "text"];
/** What a document is, by its file's name. */
export const kindOf = (path: string): Kind => (/\.ipynb$/i.test(path) ? "notebook" : /\.board\.json$/i.test(path) ? "board" : "text");
/** A file, by its path in its place: in My files as the drive has it ("a/b.md", no leading "/"), on a host as its location
 *  has it. `doc`: its identity in this browser, where it has one (My files'): the path is then the one it has when it's asked
 *  for, wherever it went meanwhile. */
export type TtFile = { path: string; kind: Kind; doc?: string; /** on a host: the file's id, as the host gave it with the file: its path only finds it; in a drive: versions of this history, whichever file is there now */ h?: string };
/** A version, as a line of a log. */
export const versionLine = (e: Env): Line => ({ id: `e ${e.time}`, at: e });

/** A file's history can't be asked for, or added to, now. `later`: nothing is wrong with it (offline, locked, the host is off):
 *  what waits is sent once it can be. `old`: the host's program has no place for histories yet: it is sent once it's updated.
 *  `gone`: the person, or their account, isn't let at it any more. Any other error is one to say. */
export class NotNow extends Error {
  constructor(readonly why: "later" | "old" | "gone", message = "TimeTravel's versions can't be reached now") { super(message); this.name = "NotNow"; }
}

/** Up to `ms`, by this browser's clock, a document here was another file: the one of the history `h` (none: not known). */
export type Cut = { ms: number; h?: string };
/** The file has another history now, which has none of this browser's versions of it: all of them are to go there.
 *  `cuts`: but for those made up to then, which are of the files it was before, the first one first: each goes to that one's
 *  history (add, with its `h`), and stays here where that isn't known. */
export class Anew extends Error {
  constructor(readonly cuts: readonly Cut[] = []) { super("this file has another history now"); this.name = "Anew"; }
  /** when it became the file it is */
  get before(): number | undefined { return this.cuts.at(-1)?.ms; }
}

/** The history has other files by now than those that were listed: it is opened again. */
export class Changed extends Error { constructor() { super("this file's history has changed meanwhile"); this.name = "Changed"; } }

/** What became of files, in the order it did. (A file changed is nobody's business here: its versions say it.) */
export type Moved =
  /** renamed or moved in Sagebrush: its history goes along. `folder`: with all that is in it */
  | { did: "renamed"; path: string; to: string; folder?: boolean }
  /** deleted: its history stays */
  | { did: "removed"; path: string }
  /** copied: `to` has no history until its first version, and that one's says which file it was copied from */
  | { did: "copied"; path: string; to: string };

/** A volume's one place for histories, for every browser: the drive of the account signed in, a host; a large folder or a
 *  project's drive one day. One object for each. */
export interface TtPlace {
  /** Which volume, for this browser's note of what is there: never the same for two accounts, two drives or two hosts. */
  readonly id: string;
  /** All there is of this file's history: the files of its folder as they lie there, every browser's logs (tt-logs.ts).
   *  Null: it has none. An error (NotNow, or another) says that it isn't known, never null. */
  read(file: TtFile, o?: { signal?: AbortSignal }): Promise<LogFiles | null>;
  /** …the same, without reading it: its files by name and size, its snapshots among them (tt-snap.ts), and those of them that
   *  are asked for. A place without this is read whole. */
  open?(file: TtFile, o?: { signal?: AbortSignal }): Promise<Opened | null>;
  /** A snapshot of the file's history put beside it: of the one that was opened as `of`, whichever the file has by now; false:
   *  there is no such history (any more). */
  snap?(file: TtFile, name: string, bytes: Uint8Array, of: Opened): Promise<boolean>;
  /** These lines put into this browser's own log of the file's history, which is begun if it has none. The ids of those that
   *  were READ BACK from there since: only they may be let go of here. It may take a while (the drive's go along with the files'
   *  next push); lines asked for twice are there once. What isn't in the answer is asked for again some other time. `all`:
   *  these are all the versions this browser has of the file; where they aren't, and the file has another history now than
   *  the one the others went to, it says so (Anew), and all are asked for. */
  add(file: TtFile, lines: Line[], o?: { all?: boolean; /** told the file's id, once lines are in its history */ is?: (h: string) => void;
    /** of the times it said this file was another up to (Anew `before`), the last that is seen to here */ cut?: number }): Promise<Set<string>>;
  /** Of these files, those that have a history there, where that is cheaper to say than `read` for each. */
  which?(paths: string[]): Promise<string[]>;
  /** What became of files. Done once it is written down there, or kept here for when it can be. */
  moved(l: Moved[]): Promise<void>;
  /** Told when another browser's versions may have come (of `path`, or of any file): what is shown of it is read again. */
  watch?(f: (path: string | null) => void): () => void;
  /** Nothing of it is held here any more: signed out, the host unpaired, another account signed in. */
  close(): void;
}

/** What was read whole, as if it had been opened. */
export function openedOf(files: LogFiles): Opened {
  const parts: Listed[] = [...files].map(([name, b]) => ({ name, size: b.length, tag: "" }));
  return { parts, snaps: [], get: async (names) => new Map(names.flatMap((n) => { const b = files.get(n); return b ? [[n, b] as const] : []; })) };
}

// ---- lines that say something of the history itself (the versions' are tt-history.ts's)
/** Whose a log is: what its browser is called, for the panel. The place writes it as the first line of a log. */
export type Who = { log: string; name: string };
export const whoLine = (w: Who): Line => ({ id: `w ${w.log}`, at: { log: w.log, name: w.name.slice(0, 200) } });
/** What the document is: its path may be gone, or changed. The place writes it with a history's first line. */
export const kindLine = (kind: Kind): Line => ({ id: `k ${kind}`, at: { kind } });

/** A folder's lines, as `readLogs` gives them: those of the versions apart from what is said of the history. */
export function parted(r: Read): { versions: Pick<Read, "lines" | "damaged" | "unread">; who: Map<string, string>; kinds: Kind[] } {
  const lines = new Map<string, Line>(), who = new Map<string, string>(), kinds: Kind[] = [];
  for (const [id, l] of r.lines) {
    const x = l.at as { log?: unknown; name?: unknown; kind?: unknown } | null;
    if (id.startsWith("w ") && typeof x?.name === "string" && id === `w ${x.log}`) who.set(x.log as string, x.name);
    else if (id.startsWith("k ") && KINDS.includes(x?.kind as Kind) && id === `k ${x!.kind}`) kinds.push(x!.kind as Kind);
    else lines.set(id, l);
  }
  return { versions: { lines, damaged: r.damaged, unread: r.unread }, who, kinds };
}
