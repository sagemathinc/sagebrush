// The second machine's look at the copy, once a day, with keys of its own: of the files' store it can list and read, of the
// records' store list, read and delete one version.  It has no key that opens a night, so it goes by names, sizes and what
// a night says in the clear (files.ts).  It says what is missing, by name; whoever runs it brings `alarm` to a person.
//
// It is also the only program that removes anything: old nights, old hours' lists and lists of one folder (folder.ts), one named version at a time, and only
// while newer ones are whole and were read back today.  When the nightly run stands still nothing is removed, however old.
// Nothing calls this yet but its test.

import { back, kept, type Copy } from "./copier.ts";
import { again, isVolume, linesOf, volumePlace, waiting, type Keys, type Line, type Wait } from "./files.ts";
import { NightError, nightsIn, outside, sha256 } from "./night.ts";

export interface Shelf {
  names(prefix: string): AsyncIterable<{ name: string; size: number; at: Date }>;
  get(name: string, most: number): Promise<Uint8Array | null>;
  /** this name's one version, for good.  The store refuses it while it is locked */
  remove(name: string): Promise<void>;
}
/** What it noted of each night when that was new: a file's hash by its name (kept on its own machine) */
export type Notes = Record<string, string>;

const DAY = 24 * 3600_000, HOUR = 3600_000, MOST = 256 << 20;
/** one missed night is said the same day */
const LATE_MS = 26 * HOUR, LIST_LATE_MS = 3 * HOUR;
/** nothing younger is removed, and at most so many nights in a day */
const OLD_MS = 15 * DAY, STILL_MS = 2 * DAY, NIGHTS_A_DAY = 3;

export interface Count { night: number | null; volumes: number; files: number; missing: string[]; removed: string[]; alarm: string[]; notes: Notes;
  /** more than a day's work: none was removed, until a person has looked at these names and gives `yes` */
  held: { names: string[]; yes: string }[] }

export async function count(o: { files: Pick<Copy, "names">; records: Shelf; notes: Notes; now: Date; remove: boolean; yes?: string[]; wait?: Wait }): Promise<Count> {
  const wait = o.wait ?? waiting;
  const out: Count = { night: null, volumes: 0, files: 0, missing: [], removed: [], alarm: [], notes: {}, held: [] }, t = o.now.getTime();
  const shelf = new Map<string, { size: number; at: number }>(), have = new Map<string, number>();
  await outside("the records' store couldn't be listed", () => again(wait, async () => { shelf.clear(); for await (const x of o.records.names("")) shelf.set(x.name, { size: x.size, at: x.at.getTime() }); }));
  await outside("the copy couldn't be listed", () => again(wait, async () => { have.clear(); for await (const x of o.files.names("")) have.set(x.name, x.size); }));
  const { listed, begun, missing: gaps } = nightsIn([...shelf.keys()]), of = (n: number) => `night/${String(n).padStart(12, "0")}/`;
  if (!listed.length) { out.alarm.push("There is no finished night in the copy."); return out; }
  const night = (out.night = listed[0]), since = (n: number) => t - shelf.get(`${of(n)}list.age`)!.at, hours = (ms: number) => Math.floor(ms / HOUR);
  if (since(night) > LATE_MS) out.alarm.push(`The newest night, ${night}, is ${hours(since(night))} hours old: one was missed. Its lock ends after 14 days.`);
  if (since(night) < 0) out.alarm.push(`The newest night, ${night}, is of a time to come: a clock is wrong.`);
  if (begun.length) out.alarm.push(`Begun and not finished: night ${begun.join(", ")}.`);
  if (gaps) out.alarm.push(`${gaps} night${gaps === 1 ? "" : "s"} between the first and the last ${gaps === 1 ? "is" : "are"} missing.`);
  if (listed.filter((n) => since(n) < DAY).length > 2) out.alarm.push("More nights came in a day than the schedule makes: somebody else may have added them.");

  // the newest night, read back whole, each file as it was when it was new
  // (one that can't be read is said below like one that isn't there: the rest is counted all the same)
  const read = (name: string): Promise<Uint8Array | null> => again(wait, () => o.records.get(name, MOST)).catch(() => null);
  const whole = async (n: number): Promise<Map<string, Uint8Array> | null> => {
    const all = new Map<string, Uint8Array>();
    let good = true;
    for (const name of [...shelf.keys()].filter((x) => x.startsWith(of(n))).sort()) {
      const b = await read(name), sum = b && (await sha256(b));
      if (!b || !sum) { out.alarm.push(`${name} is listed and can't be read.`); good = false; continue; }
      if (o.notes[name] && o.notes[name] !== sum) { out.alarm.push(`${name} isn't what it was when it was new.`); good = false; }
      out.notes[name] = o.notes[name] ?? sum;
      if (!name.endsWith(".age")) all.set(name, b);
    }
    for (const name of Object.keys(o.notes)) if (name.startsWith(of(n)) && !shelf.has(name)) { out.alarm.push(`${name} was there and is missing.`); good = false; }
    return good ? all : null;
  };
  const newest = await whole(night);
  // (an older one: what was noted of it and isn't there, though nobody here removed it)
  for (const name of Object.keys(o.notes)) if (/^night\//.test(name) && !name.startsWith(of(night)) && !shelf.has(name)) out.alarm.push(`${name} was there and is missing.`);
  if (newest) {
    const says = newest.get(`${of(night)}keys`);
    if (!says) out.alarm.push(`Night ${night} says nothing of the files.`);
    else await outside(`what night ${night} says of the files can't be read`, async () => {
      const text = (b: Uint8Array) => new TextDecoder("utf-8", { fatal: true }).decode(b), keys = JSON.parse(text(says)) as Keys, opens = new Map(keys.volumes.map((v) => [v[0], v[2]])), deleted = new Set(keys.deleted.filter(([v, at]) => !have.has(back(v, at))).map((d) => d[0])), seen = new Set<string>();
      const heads = new Set([...have.keys()].filter((n) => n.startsWith("heads/")).map((n) => n.slice(0, n.lastIndexOf("/") + 13)));
      const parts = [...newest].filter(([name]) => /\/files-\d{6}$/.test(name));
      if (keys.night !== night) out.alarm.push(`${of(night)}keys is of another night.`);
      if (parts.length !== keys.parts) out.alarm.push(`Night ${night} has ${parts.length} of the ${keys.parts} files in which it says what people's files are.`);
      for (const [name, b] of parts) for (const s of linesOf(text(b), night, Number(name.slice(-6))) ?? (out.alarm.push(`${name} is of another night, or cut.`), [])) {
        const l = JSON.parse(s) as Line, place = isVolume(l) ? volumePlace(l.volume) : l.place;
        if (isVolume(l) && deleted.has(l.volume)) continue;
        for (const f of l.files) {
          const k = kept(place, f), size = have.get(k.name);
          if (seen.has(k.name)) continue;
          seen.add(k.name); out.files++;
          if (size === undefined) out.missing.push(`${place}${f[0]}`); else if (k.sealed ? size < f[1] : size !== f[1]) out.missing.push(`${place}${f[0]} (another size)`);
        }
        if (!isVolume(l)) continue;
        if (heads.has(`heads/${l.volume}/${String(night).padStart(12, "0")}`)) out.volumes++;
        else out.missing.push(`volume ${l.volume}: no HEAD for night ${night}${l.why ? `, as ${l.why}` : opens.get(l.volume) !== "yes" ? `, as ${opens.get(l.volume) ?? "its keys aren't in the records"}` : ""}`);
      }
    });
    if (out.missing.length) out.alarm.push(`Missing in the copy, ${out.missing.length}: ${out.missing.slice(0, 20).join("; ")}${out.missing.length > 20 ? "; …" : ""}.`);
  }

  // the hours' lists
  const lists = [...shelf.keys()].map((n) => /^standing\/(\d{12})\.age$/.exec(n)).filter((m) => m !== null).map((m) => ({ name: m[0], n: Number(m[1]) })).sort((a, b) => b.n - a.n);
  let list = false;
  if (!lists.length) out.alarm.push("There is no hour's list in the copy: a restore would stop.");
  else {
    const age = t - shelf.get(lists[0].name)!.at;
    if (age > LIST_LATE_MS) out.alarm.push(`The newest hour's list is ${hours(age)} hours old.`);
    const b = await read(lists[0].name), sum = b && (await sha256(b));
    list = !!sum && age <= STILL_MS && (!o.notes[lists[0].name] || o.notes[lists[0].name] === sum);
    if (sum) out.notes[lists[0].name] = o.notes[lists[0].name] ?? sum;
    if (!list && age <= STILL_MS) out.alarm.push(`${lists[0].name} can't be read back as it was.`);
  }
  // (what was noted of a name that is still there is kept; of one that is missing too, until a person has seen it)
  for (const [n, s] of Object.entries(o.notes)) if (shelf.has(n) || !out.removed.includes(n)) out.notes[n] ??= s;
  if (!o.remove) return out;

  // (one that the store refuses is said, and what else was found with it; a night's list goes first, so nothing after it is tried)
  const remove = async (names: string[]): Promise<void> => {
    for (const n of names) {
      let first = true;
      // (a lost answer: before it's tried again, whether it's still there)
      try {
        await again(wait, async () => {
          let there = first;
          if (!first) for await (const x of o.records.names(n)) if (x.name === n) there = true;
          first = false;
          if (there) await o.records.remove(n);
        });
      } catch (e) { out.alarm.push(e instanceof NightError ? `Not removed: ${e.message}.` : `${n} is old and couldn't be removed.`); return; }
      out.removed.push(n); delete out.notes[n];
    }
  };
  /** How many of these, the oldest first, may go: all, if it's a day's work; else those that a person's yes was for.  What
   * came due since then waits for the next day */
  const may = async (names: string[], few: boolean, what: string): Promise<number> => {
    if (few) return names.length;
    const sum = (k: number) => sha256(new TextEncoder().encode(names.slice(0, k).join("\n")));
    if (o.yes?.length) for (let k = names.length; k > 0; k--) if (o.yes.includes(await sum(k))) return k;
    const yes = await sum(names.length);
    out.held.push({ names, yes });
    out.alarm.push(`${what} are due at once, more than a day's work: none was removed. A person must look at their names first; the yes for just these is ${yes}.`);
    return 0;
  };
  if (newest && since(night) >= 0 && since(night) <= STILL_MS) {
    // (three newer ones that are finished, and all of a night's files must be old: its list goes first, so that what is left is no night)
    const old = [...new Set([...listed.slice(3), ...begun.filter((n) => n < listed[Math.min(2, listed.length - 1)])])].filter((n) => listed.filter((x) => x > n).length >= 3 && [...shelf].every(([name, x]) => !name.startsWith(of(n)) || t - x.at > OLD_MS)).sort((a, b) => a - b);
    const files = old.map((n) => [...shelf.keys()].filter((x) => x.startsWith(of(n))).sort((a, b) => Number(b.endsWith("list.age")) - Number(a.endsWith("list.age")) || (a < b ? -1 : 1)));
    let k = await may(files.flat(), old.length <= NIGHTS_A_DAY, `${old.length} old nights`);
    for (const f of files) if ((k -= f.length) >= 0) await remove(f);
    // (of one folder, from between two nights: three nights that came after it have it by now, or say why not)
    const third = shelf.get(`${of(listed[2] ?? 0)}list.age`)?.at ?? -Infinity, single = new Map<string, string[]>();
    for (const n of [...shelf.keys()].sort()) { const m = /^folder\/\d{12}\//.exec(n); if (m) single.set(m[0], [...(single.get(m[0]) ?? []), n]); }
    const age = (l: string[]) => l.map((n) => shelf.get(n)!.at), gone = [...single.values()].filter((l) => age(l).every((x) => t - x > OLD_MS && x < third)).map((l) => l.sort((a, b) => Number(b.endsWith("list.age")) - Number(a.endsWith("list.age"))));
    const came = [...single.values()].filter((l) => age(l).some((x) => t - x < DAY)).length;
    k = await may(gone.flat(), gone.length <= 3 * Math.max(10, came), `${gone.length} old lists of one folder`);
    for (const f of gone) if ((k -= f.length) >= 0) await remove(f);
  }
  if (list) {
    const old = lists.slice(1).filter((l) => t - shelf.get(l.name)!.at > OLD_MS), came = lists.filter((l) => t - shelf.get(l.name)!.at < DAY).length;
    const files = old.map((l) => l.name).reverse();
    for (const f of files.slice(0, await may(files, old.length <= 3 * Math.max(1, came), `${old.length} old hours' lists`))) await remove([f]);
  }
  return out;
}
