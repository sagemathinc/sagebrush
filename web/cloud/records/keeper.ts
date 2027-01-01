// The copier as it runs all the time, on a machine of its own (../portable/second-copy.ts starts it): each minute the folders that
// were put away (folder.ts), each hour the hour's list, and each night once the site has finished it (copier.ts).  The three go
// on beside each other, and one that fails is tried again and holds up no other.  Being cut off at any moment costs nothing:
// each begins again from what the two stores have.
//
// It hides nothing: that part isn't in this program.
//
// What a person must hear is in `alarms`; what it did last in `status`, which is written after each round, so that whoever watches the
// machine sees by its time that the program still runs.  Neither names a person.

import { copyHours, copyNight, type Copy, type Hash, type Nights } from "./copier.ts";
import type { Buckets, Wait } from "./files.ts";
import { copyFolders, type Right } from "./folder.ts";
import { readSoon, type Early } from "./soon.ts";
import { NightError, nightsIn, type Lock } from "./night.ts";

export interface Parts {
  buckets: Buckets; nights: Nights; files: Copy; records: Copy; lock: Lock; hash: Hash; wait?: Wait;
  /** how the site stands: "open", "shut", or why it can't be said */
  look(): Promise<string>;
  key: string; site: string; copied(word: Uint8Array): Promise<unknown>; here(word: Uint8Array): Promise<unknown>;
}
/** One of the three: when it last went well, what stopped it since, and since when that is so */
interface Round { good: number; failed: { since: number; why: string } | null }
export interface Status {
  v: 1; at: number; began: number; site: string;
  /** since when it can't be said how the site stands */
  unclear: number | null;
  /** when it was last seen to be shut */
  shut: number;
  /** `early`: pieces read while their folder was still arriving */
  folders: Round & { waits: { number: number; since: number; why: string }[]; copied: number; early: number };
  hours: Round & { newest: number };
  /** `number`: the newest that is all copied; `since`: when a newer one was last seen to come; `tell`: what that night said for a person */
  night: Round & { number: number; since: number; tell: string[] };
}
const MIN = 60_000, HOUR = 60 * MIN, SOON_MS = 45_000;
/** A folder's person waits before their computer; the site's lists come each hour and each night */
export const EVERY = { folders: MIN, hours: 10 * MIN, night: 10 * MIN }, LATE = { folder: 30 * MIN, round: 30 * MIN, hours: 3 * HOUR, night: 26 * HOUR, unclear: 30 * MIN };

export const fresh = (now: number): Status => { const r = (): Round => ({ good: now, failed: null }); return { v: 1, at: now, began: now, site: "not asked yet", unclear: null, shut: 0, folders: { ...r(), waits: [], copied: 0, early: 0 }, hours: { ...r(), newest: now }, night: { ...r(), number: 0, since: now, tell: [] } }; };
/** What was written down before a new start, if it can be used: a time or a number that isn't one, and it begins anew */
export function statusFrom(text: string | null, now: number): Status {
  const f = fresh(now);
  try {
    const s = JSON.parse(text ?? "") as Status, n = (x: unknown) => { if (!Number.isSafeInteger(x) || (x as number) < 0 || (x as number) > now) throw new Error(); return x as number; };
    if (s.v !== 1 || !Array.isArray(s.night.tell) || !s.night.tell.every((x) => typeof x === "string") || !Number.isSafeInteger(s.night.number) || s.night.number < 0) return f;
    const why = (x: unknown) => { if (typeof x !== "string") throw new Error(); return x; }, r = (x: Round): Round => ({ good: n(x.good), failed: x.failed === null ? null : { since: n(x.failed.since), why: why(x.failed.why) } });
    return { ...f, unclear: s.unclear === null ? null : n(s.unclear), shut: n(s.shut), folders: { ...f.folders, ...r(s.folders), waits: s.folders.waits.map((w) => { if (!Number.isSafeInteger(w.number)) throw new Error(); return { number: w.number, since: n(w.since), why: why(w.why) }; }) }, hours: { ...r(s.hours), newest: n(s.hours.newest) }, night: { ...r(s.night), number: s.night.number, since: n(s.night.since), tell: s.night.tell } };
  } catch { return f; }
}

export class Keeper {
  constructor(private readonly o: Parts, readonly status: Status, private readonly now: () => number = Date.now) {}
  private readonly right: Right = new Map(); private readonly early: Early = new Map();
  private readonly shut = async () => (await this.look()) !== "open";
  private async look(): Promise<string> {
    const s = await this.o.look().catch(() => "no answer"), known = s === "open" || s === "shut";
    this.status.site = s; this.status.unclear = known ? null : (this.status.unclear ?? this.now());
    if (s === "shut") this.status.shut = this.now();
    return s;
  }
  /** (while the site isn't open nothing is done, and that isn't a failure of ours: `unclear` counts for itself) */
  private async round(r: Round, f: () => Promise<void>): Promise<void> {
    if ((await this.look()) === "open") {
      try { await f(); r.good = this.now(); r.failed = null; }
      catch (e) { if (this.status.site === "open") r.failed = { since: r.failed?.since ?? this.now(), why: e instanceof NightError ? e.message : "something failed" }; }
    }
    this.status.at = this.now();
  }
  folders(): Promise<void> {
    const s = this.status.folders, { o } = this;
    return this.round(s, async () => {
      const { copied, waits } = await copyFolders({ ...o, right: this.right, early: this.early, shut: this.shut, say: { key: o.key, site: o.site, now: () => new Date(this.now()), post: (w) => o.here(w) } });
      s.copied += copied.length;
      s.waits = waits.map((w) => ({ ...w, since: s.waits.find((x) => x.number === w.number)?.since ?? this.now() }));
      // (a head start only: what goes wrong here is said when the folder's own turn comes.  Not for long, as a list may come meanwhile)
      const till = this.now() + SOON_MS;
      s.early += await readSoon({ ...o, shut: this.shut, now: () => new Date(this.now()), early: this.early, go: () => this.now() < till }).catch(() => 0);
    });
  }
  hours(): Promise<void> { const s = this.status.hours; return this.round(s, async () => { if (await copyHours(this.o)) s.newest = this.now(); }); }
  /** The newest night, if the copy hasn't all of it yet */
  night(): Promise<void> {
    const s = this.status.night, { o } = this;
    return this.round(s, async () => {
      let names: string[];
      try { names = await o.nights.names("night/"); } catch { throw new NightError("the site's nights couldn't be listed"); }
      const newest = nightsIn(names).listed[0] ?? 0;
      if (newest === s.number) return;
      const did = await copyNight({ ...o, shut: this.shut, mayHide: false, say: { key: o.key, site: o.site, now: () => new Date(this.now()), post: (w) => o.copied(w) } });
      // (a smaller number: the site was put back, or somebody took nights away)
      s.tell = [...(did.night < s.number ? [`The site's newest night is ${did.night}, and it was ${s.number} before.`] : []), ...did.tell];
      s.number = did.night; s.since = this.now();
    });
  }
  /** What a person must hear now, in words.  While the site is shut on purpose nothing is late */
  alarms(): string[] {
    const { status: s } = this, t = this.now(), out: string[] = [], ago = (ms: number) => (ms >= 2 * HOUR ? `${Math.floor(ms / HOUR)} hours` : `${Math.floor(ms / MIN)} minutes`);
    if (s.unclear !== null && t - s.unclear >= LATE.unclear) out.push(`For ${ago(t - s.unclear)} it can't be said whether the site is open (${s.site}): nothing is copied.`);
    if (s.site === "open") {
      for (const [name, r] of [["the folders that were put away", s.folders], ["the hours' lists", s.hours], ["the night", s.night]] as const) if (r.failed && t - r.failed.since >= LATE.round) out.push(`Copying ${name} has failed for ${ago(t - r.failed.since)}: ${r.failed.why}.`);
      const quiet = t - Math.max(s.folders.good, s.shut);
      if (!s.folders.failed && quiet >= LATE.round) out.push(`Copying the folders that were put away hasn't come to an end for ${ago(quiet)}: a large one is on its way, or something doesn't answer.`);
      for (const w of s.folders.waits) if (t - w.since >= LATE.folder) out.push(`Folder list ${w.number} has waited for ${ago(t - w.since)}, and somebody waits for it: ${w.why}.`);
      if (t - s.hours.newest >= LATE.hours) out.push(`No hour's list has come from the site for ${ago(t - s.hours.newest)}.`);
      if (t - s.night.since >= LATE.night) out.push(`No night has been copied for ${ago(t - s.night.since)}.`);
    }
    return [...out, ...s.night.tell.map((x) => `Night ${s.night.number}: ${x}`)];
  }
}

/** Until `stop` says so, the three beside each other, each again so long after it began; `after` each round, and each minute also while none
 * comes to an end */
export async function keep(k: Keeper, o: { after(): Promise<void>; stop: () => boolean; sleep: (ms: number) => Promise<void>; now?: () => number }): Promise<void> {
  const now = o.now ?? Date.now;
  const rounds = (["folders", "hours", "night"] as const).map(async (what) => {
    while (!o.stop()) {
      const t = now();
      await k[what]();
      await o.after();
      if (!o.stop()) await o.sleep(Math.max(1000, EVERY[what] - (now() - t)));
    }
  });
  await Promise.all([...rounds, (async () => { while (!o.stop()) { await o.sleep(MIN); await o.after(); } })()]);
}
