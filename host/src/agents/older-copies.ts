// How large this host's own folder is, and the copies in it of conversations that go on elsewhere.
//
// As a conversation moves to another subscription its record is copied into that one's folder (accounts/<agent>-<id>), and what the
// one before has stays there. sizes() counts them (`upgrade --status`). olderCopies() says which of them may go, and removeOlder()
// removes just those (older-copies-run.ts calls them, where the host is told to). The rule:
//   - only in folders that this host made for a subscription; never in the person's own (~/.claude, ~/.codex), and through no link;
//   - never one that ANY conversation is on: who uses what is gathered first. Where several share a record (one was made from the other), all
//     of them have to be ready, or nothing of it goes;
//   - only a day after the last move, once a turn ended well on the new subscription since, and with none under way;
//   - the newest of the other copies stays;
//   - each of the rest goes only if a record in use begins with it, byte for byte, just before it's removed: then nothing is in it
//     that isn't in that one. One that differs stays, and is counted;
//   - what lies beside a record (<session>/: its subagents' records, large outputs) goes file by file with the same proof, held
//     against the same name beside the record in use. What isn't there too stays.
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync, realpathSync, unlinkSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";

type Agent = "claude" | "codex";
/** A subscription's folder. `made`: by this host, for it */
export type Place = { id: string; agent: Agent; dir: string; made: boolean };
/** A conversation, as its program names it; the subscription it's on, and whether a turn of it ended well there, the last one, since it moved there (`moved`, ms; none: it never did, or that isn't known) */
export type Record = { session: string; agent: Agent; on: string; settled: boolean; busy: boolean; moved?: number };
/** how long after a move nothing goes */
export const QUIET_MS = 86_400_000;
type Is = { file: string; bytes: number; mtime: number; dev: number; ino: number };
export type Older = Is & { /** the one that begins with it */ in: string; agent: Agent; session: string; /** the subscription in whose folder it lies */ of: string };
export type Olders = { go: Older[]; /** the newest other, of each conversation */ stays: { n: number; bytes: number }; /** without proof */ differs: { n: number; bytes: number } };

const SESSION_RE = /^[0-9A-Za-z-]{8,64}$/, CHUNK = 1 << 20;
const list = (d: string) => { try { return readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const is = (file: string): Is | null => { try { const s = lstatSync(file); return s.isFile() ? { file, bytes: s.size, mtime: s.mtimeMs, dev: s.dev, ino: s.ino } : null; } catch { return null; } };
/** no link on the way to it */
const straight = (file: string) => { try { return realpathSync(file) === file; } catch { return false; } };
/** every file under a folder, through no link */
function* files(d: string, deep = 12): Generator<Is> {
  for (const e of list(d)) {
    if (e.isDirectory()) { if (deep) yield* files(join(d, e.name), deep - 1); } else if (e.isFile()) { const x = is(join(d, e.name)); if (x) yield x; }
  }
}
/** The records in a subscription's folder, each by its conversation's name. */
function* records(p: Pick<Place, "agent" | "dir">): Generator<{ session: string; at: Is }> {
  if (p.agent === "claude") {
    for (const d of list(join(p.dir, "projects"))) if (d.isDirectory()) for (const f of list(join(p.dir, "projects", d.name))) {
      const s = f.isFile() && f.name.endsWith(".jsonl") ? f.name.slice(0, -6) : "", at = SESSION_RE.test(s) ? is(join(p.dir, "projects", d.name, f.name)) : null;
      if (at) yield { session: s, at };
    }
  } else for (const at of files(join(p.dir, "sessions"), 4)) { const m = /^rollout-.*?([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/.exec(basename(at.file)); if (m) yield { session: m[1], at }; }
}
const total = (d: string) => { let n = 0; for (const f of files(d)) n += f.bytes; return n; };
const agentOf = (name: string): Agent | null => (/^(claude|codex)-/.exec(name)?.[1] as Agent | undefined) ?? null;

/** What takes the room in a host's folder. `older`: the records in accounts/ that another there is newer than, by their names alone. */
export function sizes(dir: string): { accounts: number; older: number; chats: number; search: number } {
  const newest = new Map<string, Is>(); let older = 0;
  for (const d of list(join(dir, "accounts"))) {
    const agent = d.isDirectory() ? agentOf(d.name) : null; if (!agent) continue;
    for (const { session, at } of records({ agent, dir: join(dir, "accounts", d.name) })) {
      const k = `${agent}/${session}`, was = newest.get(k);
      if (was) older += was.mtime > at.mtime ? at.bytes : was.bytes;
      if (!was || at.mtime >= was.mtime) newest.set(k, at);
    }
  }
  let search = 0; for (const n of ["index.db", "index.db-wal", "index.db-shm", "index.db-journal"]) search += is(join(dir, "search", n))?.bytes ?? 0;
  return { accounts: total(join(dir, "accounts")), older, chats: total(join(dir, "chats")), search };
}
const words = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.ceil(n / 1e6)} MB`);
export const sizeWords = (s: ReturnType<typeof sizes>) => `On this disk: conversations ${words(s.chats)}, the agents' own records of them ${words(s.accounts)}${s.older ? ` (${words(s.older)} of that are older copies, from before a conversation went on with another subscription)` : ""}, the search ${words(s.search)}.`;

/** Whether `whole` begins with all of `part`. Both opened without following a link, and the same files at the end as at the start. */
async function begins(part: Is, whole: Is): Promise<boolean> {
  if (part.bytes > whole.bytes || (part.dev === whole.dev && part.ino === whole.ino)) return false;
  let a = -1, b = -1;
  try {
    a = openSync(part.file, constants.O_RDONLY | constants.O_NOFOLLOW); b = openSync(whole.file, constants.O_RDONLY | constants.O_NOFOLLOW);
    const same = () => [[a, part], [b, whole]].every(([fd, x]) => { const s = fstatSync(fd as number), w = x as Is; return s.isFile() && s.dev === w.dev && s.ino === w.ino && s.size === w.bytes && s.mtimeMs === w.mtime; });
    const x = Buffer.allocUnsafe(CHUNK), y = Buffer.allocUnsafe(CHUNK);
    const full = (fd: number, to: Buffer, n: number, at: number) => { let got = 0; while (got < n) { const k = readSync(fd, to, got, n - got, at + got); if (!k) return false; got += k; } return true; };
    if (!same()) return false;
    for (let at = 0; at < part.bytes; ) {
      const n = Math.min(CHUNK, part.bytes - at);
      if (!full(a, x, n, at) || !full(b, y, n, at) || x.compare(y, 0, n, 0, n) !== 0) return false;
      at += n;
      // (records are long: the host's other work goes on in between)
      await new Promise((r) => setImmediate(r));
    }
    return same();
  } catch { return false; } finally { for (const fd of [a, b]) if (fd >= 0) try { closeSync(fd); } catch {} }
}
/** what lies beside a record of Claude Code's */
const beside = (record: string) => join(dirname(record), basename(record, ".jsonl"));

/** When a conversation's record was last written in any other subscription's folder than the one it's on. Null: in no other. */
export function elsewhere(places: Place[]): (agent: Agent, session: string, on: string) => number | null {
  const real = (d: string) => { try { return realpathSync(d); } catch { return null; } }, by = new Map<string, { dir: string; mtime: number }[]>(), dirs = new Map<string, string | null>(), seen = new Set<string>();
  for (const p of places) {
    const dir = real(p.dir); dirs.set(`${p.agent}/${p.id}`, dir);
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    for (const { session, at } of records({ agent: p.agent, dir })) { const k = `${p.agent}/${session}`; by.set(k, [...(by.get(k) ?? []), { dir, mtime: at.mtime }]); }
  }
  return (agent, session, on) => { const l = (by.get(`${agent}/${session}`) ?? []).filter((x) => x.dir !== dirs.get(`${agent}/${on}`)); return l.length ? Math.max(...l.map((x) => x.mtime)) : null; };
}

/** Which copies may go now. Nothing is changed. */
export async function olderCopies(places: Place[], chats: Record[], now = Date.now()): Promise<Olders> {
  const by = new Map<string, { p: Place; at: Is }[]>(), out: Olders = { go: [], stays: { n: 0, bytes: 0 }, differs: { n: 0, bytes: 0 } };
  // (two entries of one folder are one sign-in)
  const seen = new Set<string>();
  for (const p of places) {
    let real: string; try { real = realpathSync(p.dir); } catch { continue; }
    if (seen.has(real)) continue;
    seen.add(real);
    for (const { session, at } of records({ agent: p.agent, dir: real })) { if (!straight(at.file)) continue; const k = `${p.agent}/${session}`; by.set(k, [...(by.get(k) ?? []), { p: { ...p, dir: real }, at }]); }
  }
  const its = new Map<string, Record[]>(); for (const c of chats) { const k = `${c.agent}/${c.session}`; its.set(k, [...(its.get(k) ?? []), c]); }
  for (const [k, l] of its) {
    if (!l.every((c) => c.settled && !c.busy && c.moved !== undefined && now - c.moved >= QUIET_MS)) continue;
    const all = (by.get(k) ?? []).sort((x, y) => y.at.mtime - x.at.mtime), used = all.filter((x) => l.some((c) => c.on === x.p.id));
    // (one of them has no record where it is, or another one is newer: which of them is in use isn't sure)
    if (!l.every((c) => used.some((x) => x.p.id === c.on)) || all.some((x) => !used.includes(x) && x.at.mtime > used[0].at.mtime)) continue;
    const [next, ...rest] = all.filter((x) => !used.includes(x));
    if (next) { out.stays.n++; out.stays.bytes += next.at.bytes; }
    const one = async (at: Is, whole: (Is | null)[], of: string) => { for (const w of whole) if (w && await begins(at, w)) { out.go.push({ ...at, in: w.file, agent: l[0].agent, session: l[0].session, of }); return; } out.differs.n++; out.differs.bytes += at.bytes; };
    for (const { p, at } of rest) {
      if (!p.made) continue;
      await one(at, used.map((u) => u.at), p.id);
      if (l[0].agent === "claude") for (const f of files(beside(at.file))) await one(f, used.map((u) => is(join(beside(u.at.file), relative(beside(at.file), f.file)))), p.id);
    }
  }
  return out;
}
/** Those are removed, each held against the other once more right before. `chats`: the conversations as they are
 *  now, and `mayStill`: both asked last, right before each one goes. One that has gone back to that subscription, without a turn yet, uses it. */
export async function removeOlder(o: Olders, chats: () => Record[], mayStill: (file: string) => boolean, log: (s: string) => void = () => {}): Promise<{ n: number; bytes: number }> {
  const done = { n: 0, bytes: 0 };
  for (const x of o.go) {
    const now = is(x.file), whole = is(x.in);
    if (!straight(x.file) || !straight(x.in) || !now || !whole || now.ino !== x.ino || now.dev !== x.dev || now.bytes !== x.bytes || now.mtime !== x.mtime || !(await begins(now, whole))) continue;
    // (the comparing takes a while: from here on nothing else runs till it's gone)
    const last = is(x.file); if (!last || last.ino !== x.ino || last.mtime !== x.mtime || last.bytes !== x.bytes || !straight(x.file) || !mayStill(x.file)) continue;
    const its = chats().filter((c) => c.agent === x.agent && c.session === x.session); if (!its.length || its.some((c) => c.busy || !c.settled || c.on === x.of)) continue;
    try { unlinkSync(x.file); done.n++; done.bytes += x.bytes; } catch (e) { log(`[accounts] an older copy stays: ${(e as NodeJS.ErrnoException).code ?? "it couldn't be removed"}`); }
  }
  return done;
}
