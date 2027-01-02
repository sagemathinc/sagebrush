// Whether other folders need one that's to be put away: by links that lead into it, or as the git repository that they're of or borrow from (host/docs/drive.md, "Put away"). What was found is one walk over
// the whole home (room-walk.ts), made at the start of a closing: this only judges its lines, and looks at one borrower again.
//   - It's good for an hour from its START: a link made before that moment is in it.
//   - What it can't tell isn't a no. Broken off, not whole, cut short, too old, not as deep as the folder, or with places that weren't looked at (closed to
//     us, or on another disk): not known, and the folder stays. A person who's asked is told of such places by name, and may say yes all the same (`asked`).
//   - A link to a folder that this one is in may need it too, so it counts.
//   - A link made since the walk isn't seen, nor one in a folder that the walk was told to skip, nor a path
//     written in a script, nor one to a folder that the link lies in itself (data/idx/up -> data). That's said, not hidden.
import { lstatSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { under } from "../files/place.ts";
import type { Line } from "./room-walk.ts";

export const WALK_GOOD_MS = 3_600_000;
const NAMED = 20;
/** What a walk said, as far as it's of use here */
export type Walked = {
  /** ms; by the same clock as `now` below */ from: number;
  roots: string[]; depth: number; again: string[];
  /** `git`: by git's own word */ into: { from: string; to: string; n: number; git?: true }[]; /** repositories whose list of worktrees couldn't be read */ dark: string[]; /** each folder that has a line, and how many places in it the walk was told to skip */ skipped: Map<string, number>; /** each folder that has a line, and the places in it where another disk begins */ other: Map<string, number>; unread: { path: string; n: number }[]; /** folders that couldn't be read, or where another disk begins, by name: the walk says the first 100 */ hidden: { path: string; disk?: true }[]; end: { whole: boolean; intoCut?: true } | null;
};
/** Takes the lines as they come. (Folders come after those in them) */
export function walking(job: { roots: string[]; depth: number; again: string[] }, from: number): Walked & { line(l: Line): void } {
  const real = (p: string) => { try { return realpathSync(p); } catch { return resolve(p); } };
  // (as the walk has them: one that lies in another is left to that one, and depth counts from there)
  const all = [...new Set(job.roots.map(real))], w: Walked = { from, roots: all.filter((r) => !all.some((o) => o !== r && under(r, o))), depth: job.depth, again: job.again, into: [], dark: [], skipped: new Map(), other: new Map(), unread: [], hidden: [], end: null };
  return Object.assign(w, { line(l: Line) {
    if (l.t === "into") w.into.push({ from: l.from, to: l.to, n: l.n });
    else if (l.t === "needs") w.into.push({ from: l.from, to: l.to, n: 1, git: true });
    else if (l.t === "tree") { if (l.at === undefined) w.dark.push(l.repo); else w.into.push({ from: l.at, to: l.repo, n: 1, git: true }); }
    else if (l.t === "hidden") w.hidden.push({ path: l.path, ...(l.disk ? { disk: true as const } : {}) });
    else if (l.t === "end") w.end = { whole: l.whole, ...(l.intoCut ? { intoCut: true as const } : {}) };
    else if (l.t === "folder") {
      // (a name that isn't text may look like another's)
      if (!l.odd) { w.other.set(l.path, l.other ?? 0); w.skipped.set(l.path, l.skipped ?? 0); }
      // (named is the lowest that has it: what a folder in it has said already isn't counted again)
      if (l.unread) { const n = l.unread - w.unread.reduce((s, u) => s + (u.path !== l.path && under(u.path, l.path) ? u.n : 0), 0); if (n > 0) w.unread.push({ path: l.path, n }); }
    }
  } });
}

export type Lender = { from: string; n: number; /** it leads to a folder that this one is in */ above?: true; /** it's a worktree of a repository in it, or uses its objects: git needs it there */ git?: true };
/** needed: from where links lead into it, or to a folder around it, and how many. lent: folders that are put away already and need it: it's opened with them.
 *  other: another disk begins in it at so many places, so it can't go as one. unread: places outside it that couldn't be looked at; apart: how many other disks
 *  begin outside it; hidden: the names of both, as far as the walk told them, for the person to say yes to; dark: repositories in it that may have worktrees elsewhere, as their list couldn't be read. Those three make it "unseen", with what was found all the same; with `asked` only dark does.
 *  skipped: how many places outside it the walk was told to skip: to be said to the person */
export type Found = { needed: Lender[]; lent: string[]; other: number; unread: { path: string; n: number }[]; unreadMore: number; apart: number; hidden: { path: string; disk?: true }[]; dark: string[]; skipped: number };
export type Needed = ({ known: true } & Found) | ({ known: false; why: "unseen" } & Found) | { known: false; why: "none" | "broken" | "cut" | "old" | "deep" };
/** `gone`: real paths of folders that were put away since and really aren't there any more: their links need nothing now. One that's only meant to go counts, as it may stay.
 *  `asked`: a person reads the question, which names what's in `unread` and says how many other disks there are (`apart`): those don't hold the folder back then */
export function neededBy(w: Walked | null, folder: string, o: { now: number; gone?: string[]; asked?: boolean }): Needed {
  if (!w) return { known: false, why: "none" };
  if (!w.end || !w.end.whole) return { known: false, why: "broken" };
  if (w.end.intoCut) return { known: false, why: "cut" };
  // (a clock that was put back tells nothing)
  if (!(o.now >= w.from && o.now - w.from <= WALK_GOOD_MS)) return { known: false, why: "old" };
  let p: string; try { p = realpathSync(folder); } catch { return { known: false, why: "none" }; }
  const root = w.roots.find((r) => under(p, r)), way = root === undefined ? [] : p.slice(root.length).split("/").filter(Boolean), other = w.other.get(p);
  // (its lines are cut at that depth, and at a folder that can be made again. One without a line wasn't there, wasn't entered, or was too small to be told)
  if (root === undefined || other === undefined || way.length > w.depth || way.slice(0, -1).some((n) => w.again.includes(n))) return { known: false, why: "deep" };
  const all = new Map<string, Lender>(), lent = new Set<string>();
  for (const l of w.into) if (!under(l.from, p) && (under(l.to, p) || (!l.git && under(p, l.to)))) {
    const by = (o.gone ?? []).find((g) => under(l.from, g)), above = !under(l.to, p), key = `${l.git ? 2 : above ? 1 : 0}${l.from}`, had = all.get(key);
    if (by !== undefined) lent.add(by); else if (!had) all.set(key, { from: l.from, n: l.n, ...(above ? { above: true as const } : {}), ...(l.git ? { git: true as const } : {}) }); else if (!l.git) had.n += l.n;
  }
  const outside = (m: Map<string, number>) => w.roots.reduce((s, r) => s + (m.get(r) ?? 0), 0) - (m.get(p) ?? 0), unread = w.unread.filter((u) => !under(u.path, p)), apart = outside(w.other), dark = w.dark.filter((x) => under(x, p));
  const found: Found = { needed: [...all.values()].sort((a, b) => b.n - a.n), lent: [...lent].sort(), other, unread: unread.slice(0, NAMED), unreadMore: Math.max(0, unread.length - NAMED), apart, hidden: w.hidden.filter((h) => !under(h.path, p)), dark: dark.slice(0, NAMED), skipped: outside(w.skipped) };
  return (!o.asked && (unread.length || apart > 0)) || dark.length ? { known: false, why: "unseen", ...found } : { known: true, ...found };
}

/** The folders of one list, those that need others of it first: once the borrower is away, the other may go too. Where two need each other neither can be
 *  first; they come last, and each stays for the other's sake */
export function borrowersFirst(w: Walked, folders: string[]): string[] {
  const left = [...folders], out: string[] = [], needs = (a: string, b: string) => w.into.some((l) => under(l.from, a) && (under(l.to, b) || (!l.git && under(b, l.to))) && !under(l.from, b));
  while (left.length) { const i = left.findIndex((p) => !left.some((q) => q !== p && needs(q, p))); if (i < 0) break; out.push(...left.splice(i, 1)); }
  return [...out, ...left];
}

/** Right before a folder goes: whether a link in what `by` names still leads into it, or to a folder around it, as it may have been removed since the walk. true too where
 *  that can't be told, and for what git needs: only a new walk tells that it doesn't any more */
export async function borrows(by: Pick<Lender, "from" | "git">, folder: string, signal?: AbortSignal): Promise<boolean> {
  if (by.git) return true;
  const { from } = by;
  try {
    const p = realpathSync(folder), near = (at: string) => under(at, p) || under(p, at);
    const into = (l: string): boolean => {
      if (near(resolve(dirname(l), readlinkSync(l)))) return true;
      try { return near(realpathSync(l)); } catch (e) { if (["ENOENT", "ENOTDIR", "ELOOP"].includes((e as NodeJS.ErrnoException).code ?? "")) return false; throw e; }
    };
    let at0: string; try { at0 = join(realpathSync(dirname(from)), basename(from)); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return false; throw e; }
    const s = lstatSync(at0, { throwIfNoEntry: false });
    if (!s) return false;
    if (s.isSymbolicLink()) return into(at0);
    const dirs = s.isDirectory() ? [at0] : [];
    for (let n = 1; dirs.length; n++) {
      if (n % 200 === 0) { await new Promise<void>((go) => setImmediate(go)); signal?.throwIfAborted(); }
      const at = dirs.pop()!;
      if (under(at, p)) continue;
      for (const e of readdirSync(at, { withFileTypes: true })) { const l = join(at, e.name); if (e.isSymbolicLink()) { if (into(l)) return true; } else if (e.isDirectory()) dirs.push(l); }
    }
    return false;
  } catch { signal?.throwIfAborted(); return true; }
}
