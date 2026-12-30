// An agent's branch (chat plan PR 3, packet r4e): git_branch copies main into /Branches/<name>/, a folder of the
// person's workspace that the agent which made it (its grant's id) may change, and no other agent.  What the host
// keeps of it is a record in the workspace's meta store, keyed by its root folder's fid, never by its name:
//
//   agent-branch:<fid>          {name, owner, status, entries, bytes, made, reason?}
//   agent-branch-h:<fid>:<k>    the base hashes, [relPath, sha256][], whole entries, each page at most PAGE_BYTES
//
// The records are the host's alone: never in an agent's entry data, never offered by forAgent.  This module holds
// what the workspace (api.ts, in every page) needs: the limits, the ownership rule an agent's change passes
// (branchRefusal, asked by the workspace holding its lock) and its texts, and the form of what is copied and hashed.
// git_branch's own flow and the rest of its texts are git-branch.ts's, only in the pages that offer it.

import { BRANCHES, nameOf, within, type Kind } from "./paths";
import { docCanonBytes } from "./canon-doc";
export { BRANCHES };
/** A branch's name: the agent's choice, for what the work is about. */
export const BRANCH_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** What the branch store takes in all, in bytes (branch-store.ts's STORE_LIMITS.historyBytes), and so the most one
 * git_branch copies.  A constant of its own: a page's chunk that has the store takes no more of this file for it. */
export const HISTORY_BYTES = 64 * 2 ** 20;
/** git_branch's creation-copy limits (not lifetime quotas: later edits in a branch follow the workspace's own).
 * `bytes` is what the branch store takes in all: a branch's
 * first commit keeps every file, so a larger folder could be copied but never committed.
 * `branches` counts every record, making, ready and failed; `hashBytes` bounds the base hashes' pages as stored
 * (their JSON in UTF-8, every page: under it), `pageBytes` each page (at most), and `pathBytes` the copied entries'
 * relative paths, each as JSON in UTF-8 (escapes counted), together (at most): the hardening review's ruling on Option A. */
export const BRANCH_LIMITS = { branches: 16, entries: 2000, bytes: HISTORY_BYTES, pathBytes: 512 * 2 ** 10, hashBytes: 2 ** 20, pageBytes: 32 * 2 ** 10 };
export const BRANCH_KEY = "agent-branch:";
export const BRANCH_HASH_KEY = "agent-branch-h:";
/** A branch's review state (branch-store.ts's history beside it), keyed by the root folder's fid like its record. */
export const BRANCH_REVIEW_KEY = "agent-branch-r:";

/** A branch's runs (run-verbs.ts notes them, the review page reads them), keyed by the root folder's fid like its record:
 * apart from the review state, so a note never touches a commit's or an accept's seq. */
export const BRANCH_RUNS_KEY = "agent-branch-runs:";
/** One file's latest run in a branch: when the run's snapshot was read (`at`, ms), and the git blob id of the file's
 * canonical bytes as that snapshot had them, under the branch's canon. */
export type BranchRun = { at: number; oid: string };
/** By path within the branch ("/a.ipynb"), as pairs (never an object keyed by path: a file named __proto__ is a name
 * like any other); `seq` goes up by one at every write (the wake's). */
export type BranchRuns = { seq: number; runs: [string, BranchRun][] };
/** A branch's runs, at most: entries, and their JSON's UTF-8 bytes. */
export const RUNS_LIMITS = { count: 2000, bytes: 64 * 2 ** 10 };

/** Whether the run `a` is newer than `b`: later `at`, then the larger oid (so two notes of one time agree whichever
 * lands first). */
const newerRun = (a: BranchRun, b: BranchRun) => a.at > b.at || (a.at === b.at && a.oid > b.oid);

/** `cur` with `path`'s run noted as `run`, unless the one kept is as new or newer (null: nothing to write).  Paths
 * `alive` says are gone are dropped; past RUNS_LIMITS the oldest go first (by `at`, then path); a note too large to
 * be kept alone is not written. */
export function mergeRun(cur: BranchRuns | null, path: string, run: BranchRun, alive: (p: string) => boolean, limits = RUNS_LIMITS): BranchRuns | null {
  const one = (e: [string, BranchRun]) => jsonBytes(e);
  if (2 + one([path, run]) > limits.bytes) return null;
  const was = cur?.runs.find(([p]) => p === path)?.[1];
  if (was && !newerRun(run, was)) return null;
  const kept: [string, BranchRun][] = (cur?.runs ?? []).filter(([p]) => p !== path && alive(p));
  kept.push([path, run]);
  // (newest first; the oldest dropped until both bounds hold: a JSON array's bytes are its entries', the commas between,
  //  and its brackets)
  kept.sort((x, y) => (x[1].at !== y[1].at ? y[1].at - x[1].at : x[0] < y[0] ? 1 : x[0] > y[0] ? -1 : 0));
  let bytes = 2 + kept.reduce((n, e) => n + one(e), 0) + kept.length - 1;
  while (kept.length > limits.count || bytes > limits.bytes) { bytes -= one(kept.pop()!) + 1; }
  return { seq: (cur?.seq ?? 0) + 1, runs: kept };
}

/** Where a branch's review stands (an API: people see words, chosen where they're shown). */
export type ReviewStatus = "open" | "review" | "accepted" | "partly-accepted" | "rejected" | "changes-requested";
/** The person's decision on one file of the reviewed commit, bound to that file's canonical hash in it. */
export type FileDecision = { decision: "accepted" | "rejected" | "changes"; reason?: string; hash: string };
/** A branch's review state.  `seq` goes up by one at every change, so a decision belongs to one `{head, seq}`;
 * `pending` is a commit whose ref is being moved (branch-store.ts writes objects, then this, then the ref, then
 * finalizes), so a crash at any step is reconciled on the next read. */
export type BranchReview = {
  seq: number; base: string; head: string; commits: number; canon: 1 | 2; status: ReviewStatus; updated: number;
  title?: string; note?: string; files?: Record<string, FileDecision>; decided?: number; reviewSeq?: number;
  pending?: { head: string; review: boolean; title?: string };
  /** an accept under way (review-actions.ts): written before main's files are, finished on the next read if a page
   * closed meanwhile; the decisions it records once they are */
  accepting?: { head: string; paths: string[]; pre: Record<string, MainIdentity | null>; done: string[]; files: Record<string, FileDecision>; note?: string; status: ReviewStatus };
};

/** A file of main exactly as an accept checked it: which entry (kind, fid, created, and a document's ref) at which
 * revision; null, none there. */
export type MainIdentity = { kind: string; fid?: string; ref?: string | null; created: number; rev: number
};

export type BranchStatus = "making" | "ready" | "failed";
/** A canonical function for base hashes (branch-canon.ts's canonBytes, handed in by the pages that offer branches). */
export type BranchCanon = (kind: Exclude<Kind, "folder">, content: any) => Uint8Array;
/** `canon`: the version of branch-canon.ts its base hashes were made with (absent: canon 1, git_branch's first form). */
export type BranchRecord = { name: string; owner: string; status: BranchStatus; entries: number; bytes: number; made: number; reason?: string; canon?: 2 };

/** An entry git_branch captured (git-branch.ts): its identity and revision, and its logical size. */
export type BranchSource = { path: string; kind: Kind; created: number; fid?: string; ref?: string | null; rev: number; sha256?: string; size: number };
/** Why a branch's copy stopped (Workspace.copyForBranch): the grant changed, a source changed (`at`), or the
 * branch's root moved. */
export class BranchStop extends Error {
  constructor(readonly why: "grant" | "changed" | "moved", readonly at?: string) { super(why); }
}

/** The ownership rule's refusals, as the agent is told them (board's COPY, packet r2–r4e), word for word; the rest
 * of git_branch's texts are git-branch.ts's (BRANCH_TEXT there holds them all). */
export const RULE_TEXT = {
  unfinished: "this branch wasn't finished, so it can't be changed: make a new one with git_branch under another name",
  otherConnection: "this branch was made under another connection: ask the person to remove it, or make a new one with git_branch",
  onlyGitBranch: "only git_branch makes a folder in /Branches",
  persons: "a branch's folder is the person's to remove or move: work inside it",
  notYours: "this folder in /Branches isn't a branch you made: make a new one with git_branch",
} as const;

/** What the workspace found for a path in /Branches (AdmitCheck's `branch`), read in the same transaction as the
 * entry: the branch's root folder there now (`/Branches/<x>`; absent: nothing there), and its record, only if the
 * record is that folder's (by fid) and names it (a folder renamed within /Branches is no branch). */
export type BranchAt = { root?: { path: string; kind: Kind; fid?: string }; record?: BranchRecord };

/** The ownership rule (packet r4 P3-2): why an agent's change at `c.path` is refused, or null.  `owner` is the
 * agent's grant's id (null: none, which owns nothing).  Reads follow the grant alone (Q4): a duplicate's source is
 * read, so it passes here.  Outside /Branches nothing is said here: the grant decides, as for any folder. */
export function branchRefusal(c: { op: string; role: string; path: string; entry?: unknown; branch?: BranchAt }, owner: string | null): string | null {
  if (!within(c.path, BRANCHES)) return null;
  if (c.op === "duplicate" && c.role === "source") return null;
  const T = RULE_TEXT;
  // (/Branches itself: made by the page, the person's to remove or move)
  if (c.path === BRANCHES) return c.entry === undefined || c.role === "destination" || c.op === "mkdir" || c.op === "create" ? T.onlyGitBranch : T.persons;
  const atRoot = !c.path.slice(BRANCHES.length + 1).includes("/");
  const root = c.branch?.root, rec = c.branch?.record;
  // (making a folder, or anything, at /Branches/<x>: git_branch's alone)
  if (atRoot && (c.entry === undefined || c.role === "destination" || c.op === "mkdir" || c.op === "create" || c.op === "restore")) return T.onlyGitBranch;
  if (!root) return T.onlyGitBranch;
  if (!rec || root.kind !== "folder" || rec.name !== nameOf(root.path)) return T.notYours;
  // (its own branch's folder, removed: to Trash, behind the remove's approval like any file, which says the branch's
  // review history goes with it; the removal's own transaction deletes its record, review state, runs and hash pages
  // (Workspace.move), so a restore gives a plain folder.  A failed branch's folder too: the one thing an agent may do
  // with a failed branch)
  if (atRoot && c.op === "remove") {
    if (rec.status !== "ready" && rec.status !== "failed") return T.unfinished;
    return owner === null || rec.owner !== owner ? T.otherConnection : null;
  }
  if (rec.status !== "ready") return T.unfinished;
  if (owner === null || rec.owner !== owner) return T.otherConnection;
  // (its own ready branch: anything inside; its folder itself only removed, above, never moved or renamed)
  return atRoot ? T.persons : null;
}

/** A notebook's document as another notebook begins with it: none of the links of the one it's copied from, nor their kinds, nor
 *  a try of one (share-client/publish.ts ShareRecord). */
export const withoutLinks = <T>(doc: T): T => (doc && typeof doc === "object" && !Array.isArray(doc) ? Object.fromEntries(Object.entries(doc).filter(([k]) => !k.startsWith("share_"))) as T : doc);
/** What a branch copy of an entry writes (as Workspace.duplicate copies it: a notebook's document without its id,
 * rev and updated; a board's document; a data file's bytes), its logical size (a data file's bytes; a document's
 * JSON in UTF-8, outputs included), and the text its base hash is of: a data file's bytes; a notebook's cells'
 * kinds and sources (no outputs); a board's JSON. */
export function branchCopy(kind: Exclude<Kind, "folder">, content: any): { content: unknown; size: number; canonical: Uint8Array } {
  const enc = new TextEncoder();
  if (kind === "file") {
    const b = docCanonBytes("file", content, 1);
    return { content: b, size: b.length, canonical: b };
  }
  if (kind === "notebook") {
    const { id: _i, rev: _r, updated: _u, ...doc } = withoutLinks(content) ?? {};
    return { content: doc, size: enc.encode(JSON.stringify(doc)).length, canonical: docCanonBytes("notebook", doc, 1) };
  }
  const json = JSON.stringify(content);
  return { content: structuredClone(content), size: enc.encode(json).length, canonical: enc.encode(json) };
}

/** Bytes as stored: `v`'s JSON in UTF-8 (escapes, non-ASCII and unpaired surrogates as JSON.stringify writes them). */
export const jsonBytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/** The base hashes in pages of whole entries, in path order, each page's JSON at most `pageBytes`; null if the
 * paths together (each's JSON, with `folders`', the copied folders' that have no hash) are over `pathBytes`, an entry alone is over a page, or the pages together reach
 * `hashBytes` (refused at capture, before anything is made; a path is never cut).  Every hash is 64 hex characters,
 * so capture lays the pages out exactly (with any 64 characters) before anything is hashed: a page's JSON is
 * `[` + its entries' JSON joined by `,` + `]`. */
export function hashPages<T extends [string, string]>(entries: T[], limits = BRANCH_LIMITS, folders: string[] = []): T[][] | null {
  const sorted = [...entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  let paths = 0;
  for (const e of sorted) paths += jsonBytes(e[0]);
  for (const f of folders) paths += jsonBytes(f);
  if (paths > limits.pathBytes) return null;
  const pages: T[][] = [];
  let page: T[] = [], used = 2, total = 0;
  for (const e of sorted) {
    const n = jsonBytes([e[0], "0".repeat(64)]);
    if (2 + n > limits.pageBytes) return null;
    const more = page.length ? n + 1 : n;
    if (used + more > limits.pageBytes) { pages.push(page); total += used; page = []; used = 2; }
    used += page.length ? n + 1 : n;
    page.push(e);
  }
  if (page.length) { pages.push(page); total += used; }
  return total >= limits.hashBytes ? null : pages;
}
