// An agent's branch (chat plan PR 3, packet r4e): workspace.git_branch {name} copies main (every entry the grant lets
// the agent read, but /Branches, /Trash and /Proposals) into /Branches/<name>/, a folder only that grant's agent may
// change, and keeps the base hash of each copy for the later PRs' evidence.  No git store yet.
//
// One branch is made at a time in this browser profile: the run holds the Web Lock BRANCH_LOCK throughout, and so
// does the reconcile, which therefore never sees a live run's `making` record.  In order:
//   1. reconcile (records whose root left /Branches/<name> released; a `making` one of a run that ended, failed);
//   2. capture: the entries, their identity and revision, their logical sizes; the limits checked, and that the branch
//      store has room for the first commit (made, if need be, of what only removed branches used: branch-free.ts), so a branch too large is refused before anything is made or copied;
//   3. the root and its reservation made together (makeBranchRoot), or nothing made;
//   4. each entry copied (copyForBranch: rechecked holding the workspace's lock right before it is written);
//   5. published (publishBranch): ready, with the hashes' pages, in one transaction, if the root is still its own.
// A failure after 3 leaves the partial in place, `failed`, still charged, read-only to every agent, until the person
// removes it (the workspace has no hard delete).

import { BRANCHES, BRANCH_LIMITS, BRANCH_NAME, RULE_TEXT, BranchStop, branchCopy, hashPages, type BranchCanon, type BranchSource } from "./branch-rules";
import { CANON, canonBytes } from "./branch-canon";
import { BRANCH_LOCK, freeUnused, type FreeHost, type Freed } from "./branch-free";
import { HISTORY_CAP, mib, openBranchStore } from "./branch-store";
import { baseCommit, fullBytes } from "./git-verbs";
// (the git verbs past git_branch, for the pages that hand this module to mountAgentPairing as `branches`)
export { gitServe } from "./git-verbs";
import { grantProblem, inGrant, norm, type Grant } from "./agent-grant";
import { badValue, check } from "./agent-schema";
import { PAGE_VERBS } from "./verbs-page";
import { within, normPath, type Kind } from "./paths";

/** What the agent is told (board's COPY, packet r2–r4e and Option A), word for word: the ownership rule's refusals
 * (branch-rules.ts, which the workspace carries) and git_branch's own. */
export const BRANCH_TEXT = {
  ...RULE_TEXT,
  badName: "a branch name is 1 to 40 of a-z, 0-9 and -, starting with a letter or digit",
  taken: (name: string) => `the name "${name}" is taken: pick another name for git_branch`,
  readOnly: "the grant is read only: ask the person to allow changes",
  notInGrant: "branches go in /Branches, which your grant doesn't include: ask the person to allow it, or work in the folders you have",
  branches: `this workspace has ${BRANCH_LIMITS.branches} branches, the most it holds: ask the person to remove one, or work in the folders you have`,
  entries: "main has more than 2,000 entries, the most git_branch copies: work in the folders you have",
  bytes: (n: number) => `main's files come to ${mib(n)}, and git_branch copies at most ${mib(BRANCH_LIMITS.bytes)}: work in the folders you have`,
  room: (need: number, left: number, freed: Freed) => `a branch of main needs ${mib(need)} of this workspace's branch history, which has ${Math.floor((left / 2 ** 20) * 10) / 10} MiB left of ${mib(HISTORY_CAP.bytes)}${freed.bytes ? `, after ${mib(freed.bytes)} of removed branches was freed` : ""}: ${freed.why === "busy" ? "a commit under way kept removed branches' part from being freed, so try again, " : "ask the person to remove branches they no longer need, "}or work in the folders you have, where files, saving and TimeTravel work as before`,
  hashBytes: "main's paths are too long in total for git_branch to copy: work in the folders you have",
  failed: (reason: string, name: string) => `the branch couldn't be made (${reason}): what was copied stays in ${BRANCHES}/${name} until the person removes it; try another name, or work in the folders you have`,
  moved: "the branch couldn't be made: its folder in /Branches was moved, removed or replaced during the copy; make a new one with git_branch",
  grantChanged: "your grant changed during the copy",
  changed: (p: string) => `${p} changed while it was being copied`,
  closed: "the page closed during the copy",
  next: (name: string) => `Work in ${BRANCHES}/${name}/: changes there leave the rest of the workspace as it is. Its notebooks start with file changes off, like any notebook an agent makes.`,
} as const;
const T = BRANCH_TEXT;

/** git_branch's parameters checked (the pairing's schema has only the facade's verbs): its name said as the agent
 * was told it (board's C1) rather than as the schema's pattern, then the rest by its schema; null if fine. */
export function gitBranchParams(params: unknown): string | null {
  const p = params as any;
  if (p && typeof p === "object" && !Array.isArray(p) && typeof p.name === "string" && !BRANCH_NAME.test(p.name)) return T.badName;
  return badValue(params) ?? check(PAGE_VERBS.git_branch.params, params);
}
/** Why the grant `g` may not make the branch `params.name` now (Q2: write, and /Branches/<name> in its folders, with
 * no implicit widening), or null: the pairing's authorization of git_branch, as agent-grant.ts's is of the verbs. */
export function gitBranchProblem(params: any, g: Grant | null, now: number): string | null {
  const no = grantProblem(g, now);
  if (no) return no;
  if (!g!.write) return T.readOnly;
  if (!BRANCH_NAME.test(params?.name)) return T.badName;
  return inGrant(norm(`${BRANCHES}/${params.name}`), g!.folders) ? null : T.notInGrant;
}

export { BRANCH_LOCK };
/** What main isn't: never copied into a branch. */
const NOT_MAIN = [BRANCHES, "/Trash", "/Proposals"];
/** Tests' hook at named steps of a run (awaited: a test pauses the run there, or closes the tab). */
export const GIT_BRANCH_HOOK: { step?: (s: "captured" | "rooted" | "copied" | "copied-all", i?: number) => void | Promise<void> } = {};

type Listed = { path: string; kind: Kind; created: number; fid?: string; ref?: string | null; rev?: number; sha256?: string; size?: number; mode?: string };
/** What git_branch needs of the workspace: Workspace.branchHost(actor), the host's alone. */
export type BranchHost = {
  /** The workspace's database name (the branch store's, branch-store.ts). */
  dbName: string;
  list(folder: string): Promise<Listed[]>;
  stat(p: string): Promise<Listed | undefined>;
  read(p: string): Promise<{ entry: Listed; content: unknown; rev: number }>;
  /** The bytes of JSON a copy at `dest` of this notebook will be, before it is made. */
  copyLength(dest: string, content: unknown, mode?: string): Promise<number>;
  makeBranchRoot(name: string, charge: { owner: string; entries: number; bytes: number }, live: () => boolean): Promise<{ fid: string } | { refused: "taken" | "branches" | "entries" | "bytes" | "grant" }>;
  copyForBranch(src: BranchSource, dest: string, root: { fid: string; name: string }, live: () => boolean, canon?: BranchCanon): Promise<string | null>;
  publishBranch(fid: string, name: string, pages: [string, string][][], live: () => boolean, canon?: 2): Promise<"ok" | "moved" | "grant">;
  failBranch(fid: string, reason: string): Promise<void>;
  reconcileBranches(closed: string): Promise<unknown>;
  records: FreeHost["records"];
  branchReview: FreeHost["branchReview"];
};
export type GitBranchResult = { branch: string; worktree: string; files: number; bytes: number; next: string };

/** A refusal or failure as the pairing says it (its code, the agent's text). */
const said = (code: "invalid" | "exists" | "limit" | "conflict" | "storage", message: string) => Object.assign(new Error(message), { code });

/** `f` holding the creation lock (BRANCH_LOCK), exclusive across this browser's tabs. */
export function withBranchLock<R>(f: () => Promise<R>): Promise<R> {
  const locks = (globalThis.navigator as any)?.locks;
  if (!locks || typeof locks.request !== "function") return Promise.reject(said("storage", "this browser has no Web Locks, which changes to the workspace need: nothing was changed"));
  return locks.request(BRANCH_LOCK, f);
}

/** The reconcile, whenever the workspace changes here or in another tab, and once a little after the page opens:
 * debounced, one at a time, and never awaited by an op's callback (it only schedules), so a git_branch never waits
 * on it. Only when there are branch records (a read first): a workspace without branches takes no lock and no write,
 * so a page's start (its pairing's restore among it) is never slowed by it. */
export function watchBranches(ws: { watch(f: () => void): () => void; reconcileBranches(closed: string): Promise<unknown>; branchRecords?(): Promise<Map<string, unknown>> }): () => void {
  let pending = false, busy: Promise<unknown> | null = null, stopped = false;
  const go = async () => {
    while (busy) await busy;
    pending = false;
    if (stopped) return;
    busy = (async () => {
      if (ws.branchRecords && !(await ws.branchRecords()).size) return;
      await withBranchLock(() => ws.reconcileBranches(T.closed));
    })().catch(() => {}).finally(() => { busy = null; });
  };
  const schedule = (ms = 200) => { if (pending || stopped) return; pending = true; setTimeout(() => void go(), ms); };
  const off = ws.watch(() => schedule());
  schedule(2000);
  return () => { stopped = true; off(); };
}

/** What git_branch reads of main: the readable entries in `folders` (the grant's), but what isn't main, with each
 * one's identity, revision and logical size (a document read for it).  Refused, nothing made, over the entries'
 * limit (before any document is read), or if a copy's path couldn't be made (the workspace's own reason).
 * `docs`: the bytes each notebook's copy will be, by its path; `most`: the bytes the branch's first commit keeps, if
 * all of them are new to the branch store. */
async function capture(host: BranchHost, folders: string[], name: string): Promise<{ all: BranchSource[]; docs: Map<string, number>; most: number }> {
  const seen = new Map<string, Listed>();
  const inMain = (p: string) => p !== "/" && !NOT_MAIN.some((x) => within(p, x));
  for (const f of folders.includes("/") ? ["/"] : folders) {
    if (f !== "/") {
      if (!inMain(f)) continue;
      const e = await host.stat(f);
      if (!e) continue;
      seen.set(e.path, e);
      if (e.kind !== "folder") continue;
    }
    for (const e of await host.list(f)) if (inMain(e.path)) seen.set(e.path, e);
    if (seen.size > BRANCH_LIMITS.entries) throw said("limit", T.entries);
  }
  const out: BranchSource[] = [], docs = new Map<string, number>();
  let most = 0;
  for (const e of [...seen.values()].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    try { normPath(BRANCHES + "/" + name + e.path); } catch (err) { throw said("invalid", String((err as Error)?.message ?? err)); }
    if (e.kind === "folder") { out.push({ path: e.path, kind: "folder", created: e.created, fid: e.fid, rev: 0, size: 0 }); continue; }
    if (e.kind === "file") { most += e.size ?? 0; out.push({ path: e.path, kind: "file", created: e.created, fid: e.fid, rev: e.rev ?? 0, sha256: e.sha256, size: e.size ?? 0 }); continue; }
    const r = await host.read(e.path), kind = r.entry.kind as "notebook" | "board";
    const copy = kind === "notebook" ? await host.copyLength(BRANCHES + "/" + name + e.path, r.content, r.entry.mode) : fullBytes(kind, r.content).length;
    if (kind === "notebook") docs.set(r.entry.path, copy);
    most += canonBytes(kind, r.content, CANON).length + copy;
    out.push({ path: r.entry.path, kind: r.entry.kind, created: r.entry.created, fid: r.entry.fid, ref: r.entry.ref, rev: r.rev, size: branchCopy(r.entry.kind as "notebook" | "board", r.content).size });
  }
  return { all: out, docs, most };
}

/** What the branch store lacks for the first commit of a branch of `all`: the new bytes that commit would keep (each
 * file's canonical bytes, and each document's whole JSON) and what the store has left, if that is less; else null.
 * A notebook's copy has an identity of its own, so its JSON is always new, and is counted as the copy will be, not as
 * the notebook is.  What the store has already is looked up only when it could matter: with room for `most` (all of it
 * new) nothing is read a second time.  A file that can't be read now is left to the copy, which says so; baseCommit's
 * own check stays the one that decides. */
async function lacksRoom(host: BranchHost, all: BranchSource[], docs: Map<string, number>, most: number): Promise<{ need: number; left: number } | null> {
  const store = await openBranchStore(host.dbName);
  const left = Math.max(0, HISTORY_CAP.bytes - (await store.usage()));
  if (most <= left) return null;
  const blobs: Uint8Array[] = [];
  let need = 0;
  for (const s of all) {
    if (s.kind === "folder") continue;
    const content = await host.read(s.path).then((r) => r.content, () => undefined);
    if (content === undefined) continue;
    blobs.push(canonBytes(s.kind, content, CANON));
    if (s.kind === "notebook") need += docs.get(s.path)!;
    else if (s.kind === "board") blobs.push(fullBytes("board", content));
  }
  need += await store.newBytes(blobs);
  return need > left ? { need, left } : null;
}

/** git_branch: the branch `name` made for the grant whose id is `owner`, from the folders it may read, while `live()`
 * (that grant, still in force).  Refusals and failures are errors with a code and the agent's text. */
export function gitBranch(host: BranchHost, a: { name: string; owner: string; folders: string[]; live: () => boolean; actor?: string }): Promise<GitBranchResult> {
  const { name } = a;
  const step = async (s: Parameters<NonNullable<typeof GIT_BRANCH_HOOK.step>>[0], i?: number) => { await GIT_BRANCH_HOOK.step?.(s, i); };
  const rel = (p: string) => p.slice(1);
  return withBranchLock(async () => {
    await host.reconcileBranches(T.closed);
    const { all, docs, most } = await capture(host, a.folders, name);
    const folders = all.filter((s) => s.kind === "folder").map((s) => rel(s.path));
    const bytes = all.reduce((n, s) => n + s.size, 0);
    if (bytes > BRANCH_LIMITS.bytes) throw said("limit", T.bytes(bytes));
    // (the hashes' pages laid out now, exactly: every hash is 64 characters)
    const fill = "0".repeat(64);
    if (!hashPages(all.filter((s) => s.kind !== "folder").map((s) => [rel(s.path), fill] as [string, string]), BRANCH_LIMITS, folders)) throw said("limit", T.hashBytes);
    if (await lacksRoom(host, all, docs, most)) {
      const freed = await freeUnused(host, { held: true }).catch((): Freed => ({ bytes: 0, why: "doubt" }));
      // (looked at anew: what went may have been this main's files too)
      const lacks = await lacksRoom(host, all, docs, most);
      if (lacks) throw said("limit", T.room(lacks.need, lacks.left, freed));
    }
    await step("captured");
    // (the grant checked again inside the root's own transaction, right before anything is made)
    if (!a.live()) throw said("invalid", T.grantChanged);
    const made = await host.makeBranchRoot(name, { owner: a.owner, entries: all.length, bytes }, a.live);
    if ("refused" in made) throw made.refused === "taken" ? said("exists", T.taken(name)) : made.refused === "grant" ? said("invalid", T.grantChanged) : said("limit", made.refused === "bytes" ? T.bytes(bytes) : T[made.refused]);
    const { fid } = made, root = BRANCHES + "/" + name;
    await step("rooted");
    const fail = async (reason: string, text: string): Promise<never> => {
      await host.failBranch(fid, reason);
      throw said("conflict", text);
    };
    const MOVED = "its folder in /Branches was moved, removed or replaced during the copy";
    const hashes: [string, string][] = [];
    try {
      for (let i = 0; i < all.length; i++) {
        const h = await host.copyForBranch(all[i], root + all[i].path, { fid, name }, a.live, (k, c) => canonBytes(k, c, CANON));
        if (h !== null) hashes.push([rel(all[i].path), h]);
        await step("copied", i);
      }
    } catch (e) {
      if (e instanceof BranchStop && e.why === "moved") return fail(MOVED, T.moved);
      const reason = e instanceof BranchStop ? (e.why === "grant" ? T.grantChanged : T.changed(e.at ?? "")) : String((e as Error)?.message ?? e).slice(0, 200);
      return fail(reason, T.failed(reason, name));
    }
    await step("copied-all");
    const pages = hashPages(hashes, BRANCH_LIMITS, folders);
    if (!pages) return fail(T.hashBytes, T.failed(T.hashBytes, name));
    // (the branch's history begins: its base commit, the copies' canonical bytes checked against their hashes, before
    //  it is published; a failure here fails the branch, as a failed copy does)
    // (the root still this branch's, by fid, before it is read: a folder moved or replaced is git_branch's "moved", checked
    //  again after a failure, which a move during the snapshot causes)
    const ours = async () => { const at = await host.stat(root); return at?.kind === "folder" && at.fid === fid; };
    if (!(await ours())) return fail(MOVED, T.moved);
    try { await baseCommit(host, fid, name, new Map(hashes), CANON, a.actor ?? "agent"); }
    catch (e) {
      if (!(await ours())) return fail(MOVED, T.moved);
      const reason = String((e as Error)?.message ?? e).slice(0, 200);
      return fail(reason, T.failed(reason, name));
    }
    const published = await host.publishBranch(fid, name, pages, a.live, CANON as 2);
    if (published === "moved") return fail(MOVED, T.moved);
    if (published === "grant") return fail(T.grantChanged, T.failed(T.grantChanged, name));
    return { branch: `agent/${name}`, worktree: root + "/", files: hashes.length, bytes, next: T.next(name) };
  });
}
