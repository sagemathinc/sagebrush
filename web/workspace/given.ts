// What the agents of a page were given, by path and revision: an agent's write "at revision 0" is of the very file whose
// contents it had, never of another put at that path since (made again, brought by a sync), which counts its revisions from
// the start too. Many agents share a page and its workspace, and a write says only its path and its revision: so no two
// files are ever given at one path under one number. The first has its own revision; another at the same path and
// revision is given a number of its own, far past any file's, which stands for that file at its real one. An agent that
// read the first is refused at the old number however often the others have listed, read or written the second since.
import type { Entry } from "./api";

export type GivenFile = Pick<Entry, "kind" | "fid" | "created" | "ref">;
// (as the workspace's own check of a write: a data file's ref is only where its bytes are)
const same = (a: GivenFile, b: GivenFile) => a.kind === b.kind && a.fid === b.fid && a.created === b.created && (a.kind === "file" || a.ref === b.ref);

export class Given {
  private files = new Map<string, GivenFile & { rev: number }>();
  /** the numbers of their own that files have, by the file, its path and its real revision */
  private numbers = new Map<string, number>();
  // (from anywhere in its range: one from before a reload isn't another file's now)
  private next = 2 ** 45 + Math.floor(Math.random() * 2 ** 45);
  /** `max`: how many are remembered, the latest given */
  constructor(private readonly max = 10_000) {}

  private keep<T>(m: Map<string, T>, k: string, v: T) {
    m.delete(k);
    m.set(k, v);
    if (m.size > this.max) m.delete(m.keys().next().value!);
  }
  /** `e` is given to an agent at revision `rev`: the number to give it by. */
  gave(e: GivenFile & { path: string }, rev: number): number {
    const k = `${rev} ${e.path}`, first = this.files.get(k), it = { kind: e.kind, fid: e.fid, created: e.created, ref: e.ref, rev };
    this.keep(this.files, k, first ?? it); // (the first stays as long as the others are given)
    if (!first || same(first, it)) return rev;
    const id = JSON.stringify([it.kind === "file" ? { ...it, ref: null } : it, e.path]), n = this.numbers.get(id) ?? this.next++;
    this.keep(this.numbers, id, n);
    this.keep(this.files, `${n} ${e.path}`, it);
    return n;
  }
  /** The file given at `path` under the number `n`, with its real revision; undefined if none was. */
  at(path: string, n: number): (GivenFile & { rev: number }) | undefined {
    return this.files.get(`${n} ${path}`);
  }
}
