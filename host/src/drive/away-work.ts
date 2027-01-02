// What putting a folder away (away-run.ts) asks of the rest of this computer: each step's work is a process of its own (saver.ts), started and
// stopped by the drive (drive.ts aside), and the site is asked by away-site.ts. Here is only who does what, where it keeps what it needs
// meanwhile, and what an error means: whether it may be otherwise in a while, or a reason for the folder to stay.
import { type ChildProcess } from "node:child_process";
import { Database } from "bun:sqlite";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { KeyObject } from "node:crypto";
import type { AwayWhy } from "./away.ts";
import type { Compared } from "./away-compare.ts";
import type { AwayLook } from "./away-look.ts";
import { halfGone, ownGone, putFile, TAKEN } from "./away-place.ts";
import { copyKeys } from "./copy-keys.ts";
import { awayHost, type AwayDeps, type AwayHost } from "./away-run.ts";
import { awaySite, SiteError } from "./away-site.ts";
import { RATE_DEFAULT, RESTORE_RATE, type Drive } from "./drive.ts";
import type { Restored } from "./restore.ts";
import { listOf } from "./save.ts";
import type { Order, Refusal } from "./saver.ts";
import { settings } from "./settings.ts";
import { lineOf } from "./short-room.ts";
import type { HostKey } from "./signed.ts";
import { under } from "../files/place.ts";
import type { SpeedKind } from "./speed.ts";

const ID = /^[0-9a-f]{32}$/;
/** What the copy of a stored folder has: a list as save.ts keeps it, by the folder's id. It may be missing */
export const hasList = (dir: string, id: string) => join(dir, "drive", "away-lists", `${id}.sqlite`);
function keepList(from: string, to: string) {
  if (!existsSync(from)) return;
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 }); rmSync(to, { force: true });
  const db = new Database(from); try { db.query("VACUUM INTO ?").run(`${to}.part`); } catch (e) { rmSync(`${to}.part`, { force: true }); throw e; } finally { db.close(); }
  chmodSync(`${to}.part`, 0o600); renameSync(`${to}.part`, to);
}
/** At start: the lists that nothing asks for any more */
export function sweepLists(dir: string, needed: (id: string) => boolean) {
  let l: string[]; try { l = readdirSync(join(dir, "drive", "away-lists")); } catch { return; }
  for (const n of l) { const id = /^([0-9a-f]{32})\.sqlite(\.part)?$/.exec(n); if (id && (id[2] || !needed(id[1]))) try { rmSync(join(dir, "drive", "away-lists", n)); } catch {} }
}
/** the one file of the first small save */
export const FIRST = "sagebrush-first-save.txt";
/** What a process answered in place of its work */
class Refused extends Error { constructor(readonly refused: Refusal) { super(refused.message); } }
/** (a system's own error names a path: only its code is said) */
const words = (e: unknown): { why: AwayWhy; words: string; names?: string[] } => {
  if (e instanceof SiteError) return { why: e.code === "ended" || e.code === "going" ? "ended" : "disk", words: e.message };
  const r = e instanceof Refused ? e.refused : null, why: Record<string, AwayWhy> = { QuotaExceeded: "room", room: "disk", names: "names", taken: "taken", password: "password", ended: "ended", key: "ended", gone: "unread" };
  return { why: (r && why[r.code]) || "disk", words: r ? r.message : typeof (e as { code?: unknown })?.code === "string" ? `the disk: ${(e as { code: string }).code}` : (e as Error)?.message || "it couldn't be done here" };
};
/** No line, a site in trouble or one that is only read now, asked too often, everything here stopped for a while */
const later = (e: unknown): boolean => {
  if (e instanceof SiteError) return e.passing;
  if (!(e instanceof Refused)) return false;
  const { code, status } = e.refused;
  return code === "busy" || code === "reading" || (status !== undefined && (status === 0 || status === 429 || status >= 500));
};

export type AwayWork = Pick<Drive, "aside" | "asideRules">;
export function awayDeps(o: { drive: AwayWork; dir: string; host: string; key: HostKey; origin: string; keys: KeyObject[]; name: string; home: string; halted?: () => boolean; busy?: AwayDeps["busy"]; signed?: AwayDeps["signed"]; chain?: AwayDeps["chain"]; knows?: AwayDeps["knows"]; stands?: AwayDeps["stands"]; hostKey?: string; log?: (s: string) => void; every?: number }): AwayDeps {
  const all = join(o.dir, "drive", "away"), own = (id: string) => { if (!ID.test(id)) throw new Error("not a folder's id"); const d = join(all, id); mkdirSync(d, { recursive: true, mode: 0o700 }); return d; };
  let child: ChildProcess | null = null;
  try { mkdirSync(all, { recursive: true, mode: 0o700 }); } catch {}
  // (what this host was fetching when it was ended)
  try { for (const id of readdirSync(all)) if (ID.test(id)) for (const n of readdirSync(join(all, id))) if (/^(file|sample)-\w{6}$/.test(n)) { try { halfGone(readFileSync(join(all, id, n, "beside"), "utf8")); } catch {} ownGone(join(all, id, n)); } } catch {}
  const run = async <T>(order: Order, x: { signal?: AbortSignal; volume?: string; grant?: string; gently?: boolean; tell?: (done: number, of: number) => void; seen?: (files: number, bytes: number) => void; speed?: SpeedKind } = {}): Promise<T> => {
    let mine: ChildProcess | null = null;
    try {
      const r = await o.drive.aside(order, { site: o.origin, volume: x.volume, grant: x.grant, signal: x.signal, seen: x.seen, speed: x.speed, progress: (p) => x.tell?.(p.bytes, p.ofBytes), started: (c) => { child = mine = c; if (x.gently) gently(c); } });
      if ("failed" in r) throw new Refused(r.failed);
      return r.done as T;
    } finally { if (child === mine) child = null; }
  };
  const about = (folder: string) => ({ name: o.name.slice(0, 80).toWellFormed(), folder, home: o.home });
  const gently = (c: ChildProcess | null) => { if (c?.stdin?.writable) c.stdin.write('{"gently":true}\n'); };
  /** where it's sent to or fetched from, as fast as the line allows */
  const line = (volume: string, back = false) => ({ volume, rate: back ? RESTORE_RATE : RATE_DEFAULT, way: "all" as const });
  const look = (folder: string, x: { signal?: AbortSignal; seen?: (files: number, bytes: number) => void } = {}) => run<AwayLook>({ awayLook: { folder, rules: o.drive.asideRules() } }, x);
  return {
    file: join(o.dir, "drive", "away.json"), look, halted: o.halted, busy: o.busy ?? (() => []), room: async (l) => ({ needs: l.bytes, free: null }),
    disk: (folder) => { try { const f = statfsSync(folder); return { free: f.bavail * f.bsize, line: lineOf(f.blocks * f.bsize) }; } catch { return null; } },
    host: o.host, origin: o.origin, keys: o.keys, signed: o.signed, chain: o.chain, knows: o.knows, stands: o.stands, hostKey: o.hostKey, log: o.log, every: o.every,
    work: {
      // (a folder of its own, made and removed here: nothing is written into the person's)
      async first({ place: p, folder, value, signal, gently }) {
        const at = mkdtempSync(join(tmpdir(), "sagebrush-first-")), x = { signal, gently, volume: p.volume, grant: p.grant };
        try {
          writeFileSync(join(at, FIRST), value);
          const s = await run<{ snapshot: string | null }>({ job: { host: o.host, folder: at, password: p.password, rules: { git: true, skip: [], never: [], homes: [] }, state: own(p.folder), goes: true, whole: { leave: [] }, about: about(folder) }, ...line(p.volume) }, x);
          if (!s.snapshot) throw new Error("nothing was saved");
          const c = await run<Compared>({ compare: { folder: at, password: p.password, version: s.snapshot, leave: [], sums: true }, ...line(p.volume, true) }, x);
          if (!c.same || c.store?.keys.length !== 1) throw new Error("the first small save isn't there as it was saved");
          return { path: FIRST, version: s.snapshot, head: c.store.head.sum, key: c.store.keys[0] };
        } finally { rmSync(at, { recursive: true, force: true }); }
      },
      async save({ place: p, folder, leave, trees, signal, tell, gently }) {
        const { never, homes } = o.drive.asideRules();
        const s = await run<{ snapshot: string | null; more?: true }>({ job: { host: o.host, folder, password: p.password, rules: { git: true, skip: [], never, homes }, state: own(p.folder), /* (the first small save, and what went between two rounds) */ goes: true, whole: { leave, trees }, about: about(folder) }, ...line(p.volume) }, { signal, tell, gently, volume: p.volume, grant: p.grant, speed: "put" });
        if (!s.snapshot) throw new Error("nothing was saved");
        return { version: s.snapshot, more: !!s.more };
      },
      compare: ({ place: p, folder, version, leave, trees, look: as, sums, pick, signal, tell, gently }) => run({ compare: { folder, password: p.password, version, leave, trees, sums, pick }, ...(as ? { as: { id: as.id, rules: o.drive.asideRules() } } : {}), ...line(p.volume, true) }, { signal, tell, gently, volume: p.volume, grant: p.grant }),
      sample: ({ place: p, folder, version, picked, signal, tell, gently }) => run({ sample: { folder, password: p.password, version, picked, place: own(p.folder) }, ...line(p.volume, true) }, { signal, tell, gently, volume: p.volume, grant: p.grant }),
      list: ({ place: p, signal, gently }) => run({ list: true, ...line(p.volume, true) }, { signal, gently, volume: p.volume, grant: p.grant }),
      names: ({ place: p, version, find, after, most, signal, tell, gently }) => run({ names: { password: p.password, version, find, after, most }, ...line(p.volume, true) }, { signal, tell, gently, volume: p.volume, grant: p.grant }),
      async file({ place: p, version, file, to, signal, tell, gently }) {
        const { never, homes } = o.drive.asideRules(), up = realpathSync(dirname(to)), real = join(up, basename(to));
        if (lstatSync(real, { throwIfNoEntry: false })) throw new Error(TAKEN);
        if (never.some((n) => under(real, n)) || settings(real, homes)) throw new Error("No file is put there: that's Sagebrush's own folder, or among a home folder's settings.");
        // (brought into this host's own folder first, and from there to its place whole)
        const at = mkdtempSync(join(own(p.folder), "file-"));
        try {
          await run<Restored>({ restore: { folder: join(at, "it"), password: p.password, never: [], homes: [], generation: 0, whole: { version }, only: [file] }, ...line(p.volume, true) }, { signal, tell, gently, volume: p.volume, grant: p.grant });
          putFile(join(at, "it"), file, real, (beside) => writeFileSync(join(at, "beside"), beside, { flush: true }));
        } finally { try { ownGone(at); rmdirSync(own(p.folder)); } catch {} }
      },
      async back({ place: p, to, at, version, goOn, leaves, signal, tell, gently }) {
        const { never, homes } = o.drive.asideRules();
        const r = await run<Restored>({ restore: { folder: to, password: p.password, never, homes, generation: 0, whole: { version, goOn, at, leaves } }, ...line(p.volume, true) }, { signal, tell, gently, volume: p.volume, grant: p.grant, speed: "back" });
        return { trees: r.treesAt };
      },
      async known({ place: p, to, version, signal, gently }) {
        const { never, homes } = o.drive.asideRules();
        const r = await run<Restored>({ restore: { folder: to, password: p.password, never, homes, generation: 0, whole: { version, trees: true } }, ...line(p.volume, true) }, { signal, gently, volume: p.volume, grant: p.grant });
        const { made = [], without = [] } = r.trees ?? {}, named = (l: string[]) => l.slice(0, 3).map((x) => (x ? JSON.stringify(x) : "the folder itself")).join(", ") + (l.length > 3 ? "…" : "");
        const said = [...(made.length ? [`git had forgotten a worktree in it and knows it again (${named(made)})`] : []), ...(without.length ? [`git doesn't know a worktree in it any more (${named(without)}): its repository isn't where it was, or no longer has a commit or a staged file that was only in this one, or its branch is open elsewhere. Nothing was changed in that repository`] : [])];
        if (said.length) return { words: `All its files are back, but ${said.join("; and ")}.` };
      },
      gently: (on) => { if (on) gently(child); },
      // (this program's own list and pieces of that one folder's copy, by the id that it made itself; never the folder)
      tidy(id, keep) {
        if (!ID.test(id)) return;
        // (without it, what's gone with the folder is asked about where a folder around it is saved)
        if (keep) try { keepList(listOf(join(all, id)), hasList(o.dir, id)); } catch (e) { o.log?.(`no list of what a stored folder has: ${(e as Error).message}`); }
        else rmSync(hasList(o.dir, id), { force: true });
        try { rmSync(join(all, id), { recursive: true, force: true }); } catch {}
      },
    },
    site: awaySite({ origin: o.origin, host: o.host, key: o.key }),
    keeps: () => ({ saved: false, free: o.drive.asideRules().own === null }),
    passing: (e) => later(e) || (e instanceof Refused && !!o.halted?.()), said: words,
  };
}
/** null: this computer can't put folders away (no second copy's key is known here, or no site) */
export const openAway = (o: Omit<Parameters<typeof awayDeps>[0], "origin" | "keys"> & { origin: string | null; keys?: KeyObject[] }): AwayHost | null => {
  // (none for this site: folders can't be put away yet, and nothing here is started)
  const keys = o.keys ?? (o.origin ? copyKeys(o.origin) : []);
  return o.origin && keys.length ? awayHost(awayDeps({ ...o, origin: o.origin, keys })) : null;
};
