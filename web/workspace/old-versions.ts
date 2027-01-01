// Which old versions of a volume stay, by the time the person chose, and what each of them needs (cloud-core.ts look, trim).
// Nothing here deletes anything: the store does, by a list of names made here, after its days and a last look (lastWord).
import type { Commit, Head, ObjectKind } from "./cloud-client";
import { CoreError, type Fetch, type Less, type Lost, type PackRoom, type Repo, type Snapshot, type Trimmed } from "./cloud-core";
import { sha256Hex } from "./sha256-hex";

/** How long old versions are kept: in ms; null: always. */
export type Keep = number | null;
const DAY = 86_400_000;
export const KEEPS = { always: null, year: 365 * DAY, "90 days": 90 * DAY, "30 days": 30 * DAY } as const;
/** What is filled in where a person is asked for the first time. Until they have chosen nothing is removed. */
export const KEEP_FIRST: keyof typeof KEEPS = "90 days";

/** Whether with this version others were taken out, for good: `lists` doesn't say that it was undone. */
const taken = (s: Snapshot, lists: readonly ListState[]) => { const l = lists.find((x) => x.snapshot === s.id); return s.oldest !== undefined && !(l && l.lapsed === "undone" && !l.gone); };
/** The versions there are, the newest first. `end`: where they end: with the volume's first one; behind the oldest one that was
 *  left when those before it were taken out, as a newer one says; or with a fault: one is missing and none says why. A removing
 *  that `lists` says was undone took nothing away. */
export type Versions = { all: Snapshot[]; end: "first" | "trimmed" | "fault" };
export async function versions(repo: Pick<Repo, "snapshot">, newest: string, fetch: Fetch, lists: readonly ListState[] = [], known: Map<string, Snapshot> = new Map()): Promise<Versions> {
  const all: Snapshot[] = [], had = new Set<string>();
  for (let id: string | undefined = newest; id; ) {
    if (had.has(id)) throw new CoreError("CorruptBlob", "a version that comes before itself");
    had.add(id);
    let s = known.get(id);
    if (!s) try { s = await repo.snapshot(id, fetch); } catch (e) {
      if (!(e instanceof CoreError) || e.kind !== "MissingBlob" || !all.length) throw e;
      // (some of those that went may be there still, and in any order: a hole among them is no fault)
      return { all, end: all.some((x) => taken(x, lists) && all.some((y) => y.id === x.oldest)) ? "trimmed" : "fault" };
    }
    known.set(id, s);
    all.push(s);
    id = s.parent;
  }
  return { all, end: "first" };
}

/** The store's own word: its time now, and when it got each version (by id), in ms. */
export type Dates = { now: number; of: ReadonlyMap<string, number> };

/**
 * Those of `all` that stay, the newest first: the newest, and every one that was the newest at some time within `keep` before
 * now. So what the files were on any day of that time can be had. A version ended when the one after it came: by the store's
 * date or by the one it says itself, whichever is later, so that no wrong clock makes one look older than it is. One without a
 * date, or without a later one after it, stays, and so do all after it.
 */
export function staying(all: readonly Snapshot[], keep: Keep, dates: Dates): Snapshot[] {
  if (keep === null) return [...all];
  if (!(Number.isSafeInteger(keep) && keep >= 0)) throw new Error("not a time to keep versions for");
  const from = dates.now - keep;
  let n = Math.min(1, all.length);
  for (let i = 1; i < all.length; i++) {
    // (by the order they were made in. Where many came at once from a second copy, one's follower may have the same date, or an
    //  earlier one: the first after it with a later date counts then)
    const date = (j: number) => dates.of.get(all[j].id), was = date(i) ?? Infinity;
    let j = i - 1;
    while (j > 0 && date(j)! <= was) j--;
    const next = date(j), came = next !== undefined && next > was ? next : undefined;
    if (came === undefined || Math.max(came, Math.min(all[i - 1].time_ms, dates.now)) > from) n = i + 1;
  }
  return all.slice(0, n);
}

/**
 * Those of `all` that the volume has: up to the oldest that was left, by the newest removing that wasn't undone. What came
 * before that one is in no index any more, whether the store has deleted it yet or not. A removing that the store knows nothing
 * of takes nothing away here: then looking through those versions fails, and nothing is made.
 */
export function there(all: readonly Snapshot[], lists: readonly ListState[]): Snapshot[] {
  for (const s of all) {
    const i = taken(s, lists) && lists.some((x) => x.snapshot === s.id) ? all.findIndex((x) => x.id === s.oldest) : -1;
    if (i >= 0) return all.slice(0, i + 1);
  }
  return [...all];
}

const sum = <T,>(l: readonly T[], f: (x: T) => number) => l.reduce((n, x) => n + f(x), 0);
/** What comes free when only `room`'s needed packs stay: whole packs. A pack that is needed in part stays as it is. */
export const frees = (room: readonly PackRoom[]) => sum(room.filter((r) => r.used === 0), (r) => r.bytes);

/** How large the volume was at a person's last press, and what every list since then took together, the newest included. */
export type Since = { files: number; bytes: number; lost_files: number; lost_bytes: number };
/** Files that only versions that are to go have. `large`: a person is asked first: so many; or more than half of what there was, by
 *  files or by size, is lost or changed from one version to the next, or from the newest that goes to the newest there is, or by all the
 *  lists since the last press; or there are no files now. */
export type Only = { files: number; bytes: number; large: boolean; places: Lost[]; since: Since };
export const LARGE = { files: 1000, bytes: 100_000_000 };
const half = (l: Less) => l.less_files * 2 > l.files || l.less_bytes * 2 > l.bytes;
/** What only `go` have, when `stay` were looked through (Repo.look). `last`: by the list before this one; null: there was none. */
async function only(repo: Repo, go: readonly Snapshot[], stay: readonly Snapshot[], fetch: Fetch, last: Since | null = null, asks = false, press = false): Promise<Only> {
  const now = await repo.less!(stay[0].id, stay[0].id, fetch), here = { files: now.files, bytes: now.bytes, lost_files: 0, lost_bytes: 0 };
  if (!go.length) return { files: 0, bytes: 0, large: false, places: [], since: last ?? here };
  const places = await repo.lost!(go.map((s) => s.id), stay[0].id, stay.at(-1)!.id, fetch), files = sum(places, (p) => p.files), bytes = sum(places, (p) => p.bytes);
  const was = await repo.less!(go[0].id, stay[0].id, fetch), at = last ?? { files: was.files, bytes: was.bytes, lost_files: 0, lost_bytes: 0 };
  const since = { ...at, lost_files: at.lost_files + files, lost_bytes: at.lost_bytes + bytes };
  let large = asks || files >= LARGE.files || bytes >= LARGE.bytes || now.files === 0 || half(was)
    || half({ files: at.files, bytes: at.bytes, less_files: since.lost_files, less_bytes: since.lost_bytes }) || now.files * 2 < at.files || now.bytes * 2 < at.bytes;
  for (let i = 0; i < go.length && !large; i++) large = half(await repo.less!(go[i].id, (go[i - 1] ?? stay.at(-1)!).id, fetch));
  // (a yes to this list is a press: from then on it's counted anew)
  return { files, bytes, large, places, since: large || press ? here : since };
}

/** What the old versions take, for the page. `now`: the packs that the files as they are need; `old`: the others; `frees`: what
 *  each choice would free, how many versions go, and the files that no other version has. */
export type OldRoom = { now: number; old: number; end: Versions["end"]; frees: Record<Exclude<keyof typeof KEEPS, "always">, { bytes: number; versions: number; only: Only }> };
export async function oldRoom(repo: Repo, v: Versions, lists: readonly ListState[], dates: Dates, fetch: Fetch, told: (done: number, of: number) => void = () => {}): Promise<OldRoom | null> {
  if (!repo.look || !repo.lost || !repo.less || !v.all.length || v.end === "fault") return null;
  const all = there(v.all, lists), names = ["30 days", "90 days", "year"] as const, upTo = names.map((k) => staying(all, KEEPS[k], dates).length);
  const out = { end: v.end, frees: {} } as OldRoom;
  for (let i = 0; i < upTo[2]; i++) {
    const room = await repo.look([all[i].id], fetch);
    told(i + 1, upTo[2]);
    if (i === 0) { out.old = frees(room); out.now = sum(room, (r) => r.bytes) - out.old; }
    for (const [j, k] of names.entries()) if (upTo[j] === i + 1) out.frees[k] = { bytes: frees(room), versions: all.length - i - 1, only: await only(repo, all.slice(i + 1), all.slice(0, i + 1), fetch) };
  }
  return out;
}

// ---- taking them out: a new state of the volume whose index hasn't got what only they need, and a list of what that is

/** What the store is to delete once its days are over: names, no contents. The store finds the sizes itself. */
export type List = { v: 1; vid: string; line: string; chain: { generation: string; epoch: number }; from: number; why: "keep" | "now"; n: number; packs: string[]; snapshots: string[]; index: string[]; before: string[]; stays: number; loose: number; since: Since; lost: { files: number; bytes: number; large: boolean } };
type Signed = { signer: string; sig: string };
/** `snapshot`: the version it was made with. */
export type ListState = { id: string; snapshot: string; why: string; made: number; from: number; bytes: number; packs: number; versions: number; state: "asks" | "waiting" | "deleting" | "done" | "lapsed"; waits?: string[]; not_before?: number; lapses?: number; lapsed?: string; ended?: number; gone?: true };
/** What the store says beside the lists: whose volume it is, which line of it, and its dates in ms. */
export type Lists = { account: string; chain?: List["chain"]; line: string; now: number; lists: ListState[]; dates: Record<string, number>; strays?: string[]; last?: Last | null };
/** The newest list that was taken and not undone, its exact bytes, as it was signed; `yes`: the press, where it asked for one. */
export type Last = Signed & { text: string; yes?: Signed };
export interface Store {
  head(vid: string): Promise<Head>;
  lists(vid: string): Promise<Lists>;
  push(vid: string, base: number, o: { bytes: number; key_gen?: number; frees?: { bytes: number; send: number } }): Promise<{ push_id: string; lease_ms: number }>;
  renew(vid: string, push: string): Promise<{ lease_ms: number }>;
  putObject(vid: string, push: string, name: string, bytes: Uint8Array): Promise<void>;
  commit(vid: string, c: Commit & Signed & { takes: string }): Promise<{ generation: number }>;
  /** what a list names, as far as the store has it still */
  names(vid: string, id: string): Promise<Names>;
  go(vid: string, id: string, a: { generation: number; etag: string } & Signed): Promise<{ list: ListState; left: number }>;
  isLong(vid: string, kind: ObjectKind, id: string, bytes: number): Promise<boolean>;
}
/** `repo`: opened for this alone, and `fetch` reads from the store each time, not from anything kept here. */
export type Volume = { store: Store; vid: string; repo: Repo; fetch: Fetch; signer: string; sign(text: string): Promise<string>; signed(text: string, signer: string, sig: string): Promise<boolean>; now?: () => number };
export const listText = (account: string, l: List, sha: string, signer: string) => ["sagebrush-trim-v1", account, l.vid, l.line, l.from, sha, signer].join("\n");
export const goText = (account: string, vid: string, line: string, id: string, h: Pick<Head, "generation" | "etag">, signer: string) => ["sagebrush-trim-go-v1", account, vid, line, id, h.generation, h.etag, signer].join("\n");

/** How long old versions are kept, or (`until`) that those from before then may go now: as a browser signed it. In seconds, as the
 *  server has it. `rests`: that browser isn't the account's any more, and nothing goes by it. */
export type Choice = { target: "files"; n: number; keep: number | null; signer: string; sig: string; rests?: true };
export const keepText = (account: string, n: number, keep: number | null, signer: string) => ["sagebrush-keep-v1", account, "files", n, keep ?? "always", signer].join("\n");
export const nowText = (account: string, n: number, until: number, signer: string) => ["sagebrush-keep-now-v1", account, "files", n, until, signer].join("\n");
export const yesText = (account: string, vid: string, line: string, id: string, signer: string) => ["sagebrush-trim-yes-v1", account, vid, line, id, signer].join("\n");

export const FAULT = "a version of My files is missing in Cloud, and nothing says why. No old version is removed until that is clear";
async function opened(o: Volume): Promise<{ head: Head & { snapshot: string }; said: Lists; v: Versions } | null> {
  // (HEAD first: an Undo after this moves it, and the commit is refused. One before is in what the lists say)
  const head = await o.store.head(o.vid), said = await o.store.lists(o.vid);
  if (head.snapshot === null) return null;
  await o.repo.loadIndex(head.index, o.fetch, head);
  return { head: { ...head, snapshot: head.snapshot }, said, v: await versions(o.repo, head.snapshot, o.fetch, said.lists) };
}

/** Somebody saves while this looks: begun anew on the HEAD there is now, where what was looked through before is known and only the
 *  new version is read. So many times in a row at most; then it's for another day. */
const AGAIN = 20;
const overtaken = (e: unknown) => ["conflict", "moved"].includes((e as { code?: string }).code ?? "");

/** What a list names. */
export type Names = Record<"packs" | "snapshots" | "index", string[]>;
/** Lists that ended before all of theirs was deleted, and weren't undone: no index names that any more, and it still lies there. */
export const unfinished = (lists: readonly ListState[]) => lists.filter((x) => x.state === "lapsed" && !(x.lapsed === "undone" && !x.gone));
/** The volume without the versions older than `keep`, as a save to be stored, and the names of what is left over then. */
export type Sorted = { t: Trimmed; names: Names; stays: number; loose: number; only: Only };
/**
 * Every version that stays looked through, by the index `had` that `repo` has loaded, and the volume without the others: a new
 * state whose index names only packs that one of them needs. `left`: what unfinished lists named, as far as it is there still.
 * null: there is nothing to take out. With `unused`, packs that no version needs are something too, when no version goes: what is
 * left of a save that was never finished.
 */
export async function sortOut(repo: Repo, had: readonly string[], v: Versions, lists: readonly ListState[], left: readonly Names[], keep: Keep, dates: Dates, fetch: Fetch, opts: { device: string; now: number; unused?: boolean; last?: Since | null; asks?: boolean; press?: boolean; strays?: readonly string[] }): Promise<Sorted | null> {
  if (!repo.look || !repo.lost || !repo.less || !repo.trim) throw new CoreError("Unsupported", "old versions can't be removed here");
  if (v.end === "fault") throw new CoreError("MissingBlob", FAULT);
  const all = there(v.all, lists), stay = staying(all, keep, dates), out = all.slice(stay.length);
  const some = out.length > 0 || left.some((x) => x.packs.length + x.snapshots.length + x.index.length);
  if (!some && !opts.unused) return null;
  let room: PackRoom[] = [];
  for (const s of stay) room = await repo.look([s.id], fetch);
  if (!some && !room.some((r) => r.used === 0)) return null;
  const lost = await only(repo, out, stay, fetch, opts.last, opts.asks, opts.press);
  const t = await repo.trim(stay.map((s) => s.id), fetch, { device: opts.device, time_ms: Math.max(opts.now, v.all[0].time_ms + 1) });
  // What the old index has and the new one hasn't, and what was left, each looked at anew: never what a look into the store shows.
  const packs = new Set(room.map((r) => r.id)), stays = new Set([t.snapshot, ...t.index, ...stay.map((s) => s.id)]);
  const names = { packs: t.gone.map((r) => r.id), snapshots: out.map((s) => s.id), index: had.filter((id) => !stays.has(id)) };
  for (const x of left) {
    names.packs.push(...x.packs.filter((id) => !packs.has(id)));
    names.snapshots.push(...x.snapshots.filter((id) => !stays.has(id)));
    names.index.push(...x.index.filter((id) => !stays.has(id)));
  }
  // (what a save that didn't finish left, and no version comes from)
  const from = new Set(v.all.flatMap((s) => [s.id, s.parent, s.oldest])), loose = (opts.strays ?? []).filter((id) => !from.has(id) && !names.snapshots.includes(id));
  names.snapshots.push(...loose);
  const once = (l: string[]) => [...new Set(l)];
  return { t, names: { packs: once(names.packs), snapshots: once(names.snapshots), index: once(names.index) }, stays: stay.length, loose: loose.length, only: lost };
}

/**
 * The versions older than `by.keep` taken out: the volume is saved once more, on the HEAD that was read, without them (sortOut).
 * With the same commit goes the list of what is left over: nothing is deleted before the store's days are over and a browser
 * has given its last word (lastWord). null: there is nothing to take out. A commit in between is the store's to refuse (409):
 * then this is begun anew.
 */
export async function takeOut(o: Volume, by: By): Promise<{ generation: number; list: string; only: Only } | null> {
  for (let i = 1; ; i++) try { return await takenOut(o, by); } catch (e) { if (!overtaken(e) || i === AGAIN) throw e; }
}
const AHEAD = 3_600_000, MARGIN = 2000;
/** What the last list says of those before it, if one of the account's browsers signed it. Where there was one, by the versions, and it
 *  doesn't come, or isn't signed, or was to be asked and has no yes, a person is asked. */
async function lastTaken(o: Volume, said: Lists, v: Versions): Promise<Since | null | "asks"> {
  const { last } = said;
  if (!last) return v.all.some((s) => taken(s, said.lists)) ? "asks" : null;
  try {
    const l = JSON.parse(last.text) as List, id = await sha256Hex(new TextEncoder().encode(last.text)), n = l.since;
    if (l.vid !== o.vid || !(await o.signed(listText(said.account, l, id, last.signer), last.signer, last.sig))) return "asks";
    if (l.lost.large && !(last.yes && (await o.signed(yesText(said.account, o.vid, l.line, id, last.yes.signer), last.yes.signer, last.yes.sig)))) return "asks";
    return [n.files, n.bytes, n.lost_files, n.lost_bytes].every((x) => Number.isSafeInteger(x) && x >= 0) ? n : "asks";
  } catch { return "asks"; }
}
/** `until`: a person's press, its time by the store: what was new then, or right before it, stays. */
type By = { until?: number; why: List["why"]; n: number; keep: Keep; unused?: boolean; chain: List["chain"]; device: string };
async function takenOut(o: Volume, by: By): Promise<{ generation: number; list: string; only: Only } | null> {
  const at = await opened(o), now = o.now ?? Date.now;
  if (!at) return null;
  const { head, said, v } = at, left: Names[] = [];
  for (const x of unfinished(said.lists)) left.push(await o.store.names(o.vid, x.id));
  const last = await lastTaken(o, said, v), asks = last === "asks" || Math.abs(now() - said.now) > DAY || v.all[0].time_ms > said.now + AHEAD;
  const r = await sortOut(o.repo, head.index, v, said.lists, left, by.keep, { now: by.until === undefined ? said.now : Math.min(said.now, by.until - MARGIN), of: new Map(Object.entries(said.dates)) }, o.fetch, { device: by.device, now: now(), unused: by.unused, last: last === "asks" ? null : last, asks, press: by.why === "now", strays: said.strays });
  if (!r) return null;
  const { t, only: lost } = r;
  const l: List = { v: 1, vid: o.vid, line: said.line, chain: by.chain, from: head.generation, why: by.why, n: by.n, ...r.names, before: [], stays: r.stays, loose: r.loose, since: lost.since, lost: { files: lost.files, bytes: lost.bytes, large: lost.large } };
  const bytes = new TextEncoder().encode(JSON.stringify(l)), takes = await sha256Hex(bytes);
  const objects = [...t.objects, { sha256: takes, bytes }], send = sum(objects, (x) => x.bytes.length);
  const under = t.key_gen === undefined ? {} : { key_gen: t.key_gen };
  // (one that frees more than it writes is let in where there is no room, too)
  const freed = sum(t.gone, (r) => r.bytes), push = await o.store.push(o.vid, head.generation, { bytes: send, ...under, ...(send <= freed ? { frees: { bytes: freed, send } } : {}) });
  let renew = now() + push.lease_ms / 3;
  for (const x of objects) {
    if (now() >= renew) renew = now() + (await o.store.renew(o.vid, push.push_id)).lease_ms / 3;
    await o.store.putObject(o.vid, push.push_id, x.sha256, x.bytes);
  }
  const { generation } = await o.store.commit(o.vid, { push_id: push.push_id, base_generation: head.generation, snapshot: t.snapshot, index: t.index, packs: t.packs, declared_bytes: t.declared_bytes, on_conflict: "reject", ...under, ...(t.before ? { before: t.before } : {}), takes, signer: o.signer, sig: await o.sign(listText(said.account, l, takes, o.signer)) });
  return { generation, list: takes, only: lost };
}

/** Every version that is left looked through by the index `repo` has loaded, that of the HEAD of this minute, with every save
 *  since: neither it nor any of them is among the `listed`, nor is a pack it names, whether that is needed or not; and each that is
 *  needed is in the store, `isLong` as it says. Anything else is thrown. */
export async function lookAgain(repo: Repo, index: readonly string[], v: Versions, lists: readonly ListState[], listed: Names, isLong: (r: PackRoom) => boolean | Promise<boolean>, fetch: Fetch): Promise<void> {
  if (!repo.look) throw new CoreError("Unsupported", "old versions can't be removed here");
  if (v.end === "fault" || !v.all.length) throw new CoreError("MissingBlob", FAULT);
  const stay = there(v.all, lists), packs = new Set(listed.packs), named = new Set([...index, ...stay.map((s) => s.id)]);
  let room: PackRoom[] = [];
  for (const s of stay) room = await repo.look([s.id], fetch);
  if (room.some((r) => packs.has(r.id)) || [...listed.snapshots, ...listed.index].some((x) => named.has(x))) throw new CoreError("Unsupported", "Cloud's files need what is on the list again. Nothing was removed");
  for (const r of room) if (r.used > 0 && !(await isLong(r))) throw new CoreError("MissingBlob", `data/${r.id}`);
}

/**
 * The last word on a list, right before its names are deleted: every version that stays is looked through once more by the index
 * of the HEAD in force, and each pack that one of them needs is in the store, as long as the index says. Then that HEAD is
 * signed, and the store deletes, a step at a time. Anything that can't be read, and nothing is signed. A HEAD that has moved
 * meanwhile is the store's to refuse (409): then all of it is looked at again, the new versions too, and that HEAD is signed.
 */
export async function lastWord(o: Volume, id: string): Promise<ListState> {
  // (packs found whole in the store by this look: no list names them, so they stay found)
  const found = new Set<string>();
  const whole = async (r: PackRoom) => found.has(r.id) || ((await o.store.isLong(o.vid, "data", r.id, r.bytes)) && !!found.add(r.id));
  for (let was = Infinity, moved = 0; ; ) {
    const at = await opened(o);
    if (!at) throw new CoreError("MissingBlob", FAULT);
    const { account, line } = at.said;
    await lookAgain(o.repo, at.head.index, at.v, at.said.lists, await o.store.names(o.vid, id), whole, o.fetch);
    const said = { generation: at.head.generation, etag: at.head.etag, signer: o.signer, sig: await o.sign(goText(account, o.vid, line, id, at.head, o.signer)) };
    try {
      for (;;) {
        const { list, left } = await o.store.go(o.vid, id, said);
        if (!left || list.state !== "deleting") return list;
        if (left >= was) throw new Error("the store deletes no more of the list");
        [was, moved] = [left, 0];
      }
    } catch (e) { if (!overtaken(e) || ++moved === AGAIN) throw e; }
  }
}
