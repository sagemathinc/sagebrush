// The person's own posts on the message board (P6; store.ts has the threads). Theirs are instructions, so what makes one is
// kept apart from everything an agent can write:
//   - Only a verb makes, changes or withdraws one, called by a paired device over its channel: `device` is that device's
//     key as the transport knows it, and without one nothing is made. No tool, wake, brief or file does.
//   - They're all in one file, <host>/board/person.json, with one MAC over the whole set (which posts, their texts, versions
//     and ends), this host's id, its place and a counter. A thread's file only names such a post by its id: its text and
//     whether it holds are always this file's word.
//   - The counter is also in <host>/state/board-seq.json. A file older than it (an old copy put back, which would bring a
//     withdrawn post back), one with a bad MAC, and one from another place (the folder copied to another computer, or beside
//     itself) isn't taken: its posts are listed as in doubt and hold for no one until the person keeps each, or withdraws it.
//   - A post holds from when it's made until its end date, its withdrawal, or the person marks its thread done. An agent
//     that calls the thread done changes nothing about it.
// The limit, said on the page where the person posts: agents that run as the person's own user could read the host's key
// and fake all of this. So a post is a message and no more: it approves no sensor, brief, credential or pairing.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readState, type StateFormat, writeState } from "../state-file.ts";

/** What a paired device's call says who it is with: the transport's word (CallContext.peer.id), never a parameter's. */
export type Device = { device: string };
export type PersonPost = {
  id: string;
  /** its thread, and that thread's title and scope (so a post whose thread's file wasn't written is still whole) */
  thread: string; title: string; scope: string;
  /** only these agents (handles); empty: every agent in the scope */
  to: string[];
  /** …and their conversations: it's theirs under any name, and nobody else's who has that name later */
  for?: string[];
  /** …and what each was called before, since it was made: only for a page that still shows that */
  once?: Record<string, string[]>;
  n: number; at: number; device: string; text: string;
  /** it holds until then */
  until?: number;
  /** 1, and one more at each change (when, by which device) */
  version: number; changed?: { at: number; device: string };
  /** it no longer holds: withdrawn, or its thread done, by the person */
  ended?: { at: number; device: string; how: "withdrawn" | "done" };
  /** the host can't vouch for it: it holds for no one until the person keeps it */
  doubt?: true;
};
type Kept = PersonPost & { forMac?: string };
type File = { host: string; place: string; /** how many times in a row only the place was another one */ moved?: number; seq: number; posts: Kept[]; mac: string };
export type R<T> = ({ ok: true } & T) | { ok: false; why: string };

export const PERSON_MAX = 5000;
/** earlier names kept of each agent that a post is for */
const ONCE = 20;
const ID = /^p[0-9a-f]{10}$/, THREAD = /^t[0-9a-f]{10}$/;
const mark = (x: any) => !!x && Number.isFinite(x.at) && typeof x.device === "string" && !!x.device;
const isPost = (p: any): p is PersonPost => !!p && ID.test(p.id) && THREAD.test(p.thread) && typeof p.title === "string" && typeof p.scope === "string" && Array.isArray(p.to) && p.to.every((h: unknown) => typeof h === "string") && (p.for === undefined || (Array.isArray(p.for) && p.for.every((c: unknown) => typeof c === "string"))) && (p.once === undefined || (!!p.once && typeof p.once === "object" && Object.values(p.once).every((l) => Array.isArray(l) && l.every((h) => typeof h === "string")))) && (p.forMac === undefined || typeof p.forMac === "string")
  && Number.isSafeInteger(p.n) && p.n > 0 && mark(p) && typeof p.text === "string" && (p.until === undefined || Number.isFinite(p.until)) && Number.isSafeInteger(p.version) && p.version > 0
  && (p.changed === undefined || mark(p.changed)) && (p.ended === undefined || (mark(p.ended) && ["withdrawn", "done"].includes(p.ended.how))) && (p.doubt === undefined || p.doubt === true);
const FILE_STATE: StateFormat<File | null> = {
  name: "the person's board posts", version: 1, initial: () => null,
  check: (d: any) => {
    if (!d || typeof d.host !== "string" || typeof d.place !== "string" || (d.moved !== undefined && !Number.isSafeInteger(d.moved)) || !Number.isSafeInteger(d.seq) || d.seq < 1 || typeof d.mac !== "string" || !Array.isArray(d.posts) || !d.posts.every(isPost)) throw new Error("not {host, place, seq, posts, mac}");
    if (new Set(d.posts.map((p: PersonPost) => p.id)).size !== d.posts.length) throw new Error("two posts with one id");
    return d as File;
  },
};
const SEQ_STATE: StateFormat<number> = { name: "the board's counter", version: 1, initial: () => 0, check: (d) => { if (!Number.isSafeInteger(d) || (d as number) < 1) throw new Error("not a count"); return d as number; } };

/** Where this folder is, so a copy of it is told from it: this computer's own id where it has one, and the folder's number
 *  on its disk (a copy, or a backup restored, gets another). A whole disk copied keeps both: that isn't seen. */
export function placeOfFolder(dir: string): string {
  let machine = "";
  for (const f of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) if (!machine) try { machine = readFileSync(f, "utf8").trim(); } catch {}
  return createHash("sha256").update(JSON.stringify(["board place, v1", machine, String(statSync(dir, { bigint: true }).ino)])).digest("hex");
}

export type PersonOptions = {
  /** the board's folder, and the counter's file, which is in another */
  dir: string; seqFile: string;
  macKey: Uint8Array;
  /** this host's id */
  host: string;
  place?: string;
  log?: (s: string) => void;
  now?: () => number;
};
export type Person = ReturnType<typeof openPerson>;

export function openPerson(o: PersonOptions) {
  const log = o.log ?? (() => {}), now = o.now ?? Date.now, path = join(o.dir, "person.json"), none = !existsSync(o.dir), place = o.place ?? (none ? "" : placeOfFolder(o.dir));
  // (every field in one fixed order, as JSON, after a label of its own: one text for one set, and nothing else the host
  //  signs can pass for it)
  const at = (m?: { at: number; device: string }) => (m ? [m.at, m.device] : null);
  const macOf = (f: Omit<File, "mac">, whole = false) => createHmac("sha256", Buffer.from(o.macKey)).update(JSON.stringify(["board posts by the person, v1", f.host, f.place, f.moved ?? 0, f.seq,
    f.posts.map((p) => [p.id, p.thread, p.title, p.scope, p.to, p.n, p.at, p.device, p.text, p.until ?? null, p.version, at(p.changed), p.ended ? [...at(p.ended)!, p.ended.how] : null, p.doubt === true, ...(whole && p.for ? [p.for] : [])])])).digest("hex");
  // (whom a post is for is under a code of its own, beside it: an earlier host, which knows only the names, reads the rest as
  //  it always did, and keeps this where it changes something else)
  const forMac = (p: PersonPost) => createHmac("sha256", Buffer.from(o.macKey)).update(JSON.stringify(["whom a board post by the person is for, v1", o.host, p.id, p.scope, p.to, p.for])).digest("hex");
  const same = (a: string, b: string) => { const x = Buffer.from(a, "hex"), y = Buffer.from(b, "hex"); return x.length === 32 && y.length === 32 && timingSafeEqual(x, y); };

  let posts = new Map<string, PersonPost>(), seq = 0, /** why nothing can be written, or null */ stuck: string | null = null, /** why what's here is in doubt, or null */ doubt: string | null = null;
  let kept = 0, moved = 0;
  try { kept = readState(o.seqFile, SEQ_STATE); } catch (e) { doubt = "the board's counter can't be read"; log(`[board] ${(e as Error).message}`); }
  try {
    const f = existsSync(path) ? readState(path, FILE_STATE) : null;
    if (f) {
      const whole = same(macOf(f, true), f.mac);
      if (!whole && !same(macOf(f), f.mac)) doubt = "the file with your posts was changed outside this host";
      else if (f.host !== o.host) doubt = "the host's folder was copied or restored from elsewhere";
      else if (f.place !== place) {
        moved = (f.moved ?? 0) + 1;
        doubt = "the host's folder was copied or restored from elsewhere" + (f.seq === kept && moved > 1 ? `. That's ${moved} starts in a row with nothing else changed: this computer may give the folder a new number at each start (some containers do), and then every start asks this` : "");
      }
      // (the file is written first, then the counter: one step ahead is a stop between the two)
      else if (f.seq < kept || (!doubt && kept < f.seq - 1)) doubt = "the file with your posts is an older copy, or its counter is";
      seq = Math.max(f.seq, kept);
      posts = new Map(f.posts.map(({ forMac: m, ...p }) => {
        // (its recipients aren't those it was signed with: an earlier host gave it to others, or it was changed outside. Whose
        //  names those are is looked up again once the person keeps it)
        if (p.for && !whole && !same(m ?? "", forMac(p))) { const { for: _f, ...rest } = p; return [p.id, { ...rest, doubt: true as const }]; }
        return [p.id, doubt ? { ...p, doubt: true as const } : p];
      }));
    } else if (kept) { doubt = "the file with your posts is gone"; seq = kept; }
  } catch (e) { stuck = `the file with your posts can't be read, and is left as it is (${(e as Error).message})`; log(`[board] ${(e as Error).message}`); }
  // (there was no room to make it: nothing is known of where it will be)
  if (none) { stuck = "this host had no room for the board as it started: make some, then start it again"; seq = 0; }
  // (it stopped between the two writes last time: the counter catches up, so that the set before isn't one step behind)
  if (!doubt && !stuck && kept < seq) try { writeState(o.seqFile, SEQ_STATE, seq); } catch (e) { log(`[board] ${(e as Error).message}`); }
  if (doubt) log(`[board] the person's posts: ${doubt}: they hold for no one until the person keeps them`);

  /** Write the whole set, then the counter, then keep it. */
  function save(next: Map<string, PersonPost>) {
    const f = { host: o.host, place, ...(moved ? { moved } : {}), seq: seq + 1, posts: [...next.values()].map((p): Kept => (p.for ? { ...p, forMac: forMac(p) } : p)) };
    writeState(path, FILE_STATE, { ...f, mac: macOf(f) });
    posts = next;
    seq = f.seq;
    if (![...next.values()].some((p) => p.doubt)) doubt = null;
    // (a counter that can't be written now is one behind, which the next start takes for a stop between the two; the next
    //  write is refused until it can be)
    try { writeState(o.seqFile, SEQ_STATE, seq); stuck = null; } catch (e) { stuck = `the board's counter can't be written (${(e as Error).message})`; log(`[board] ${stuck}`); }
  }
  const no = (why: string) => ({ ok: false as const, why });
  const put = (p: PersonPost) => save(new Map(posts).set(p.id, p));
  const holds = (p: PersonPost) => !p.ended && !p.doubt && (p.until === undefined || p.until > now());
  /** Why a change can't be made now, or null (a counter that couldn't be written is tried again first). */
  function blocked(by: Device): string | null {
    if (!by || typeof by.device !== "string" || !by.device) return "only a device you paired with this computer can do that";
    if (stuck && seq) try { writeState(o.seqFile, SEQ_STATE, seq); stuck = null; } catch {}
    return stuck;
  }

  return {
    /** Make one: its thread, title and scope are the board's to give (store.ts). */
    add(input: { id?: string; thread: string; title: string; scope: string; to: string[]; for?: string[]; n: number; text: string; until?: number }, by: Device): R<{ post: PersonPost }> {
      const why = blocked(by);
      if (why) return no(why);
      // (full: the one that ended longest ago goes, if that was a while ago)
      if (posts.size >= PERSON_MAX) {
        const old = [...posts.values()].filter((p) => p.ended && !p.doubt && p.ended.at < now() - 90 * 86_400_000).sort((a, b) => a.ended!.at - b.ended!.at)[0];
        if (!old) return no(`the board holds the ${PERSON_MAX.toLocaleString("en-US")} posts of yours it can: withdraw some`);
        posts = new Map(posts);
        posts.delete(old.id);
      }
      let id = "";
      do id = `p${randomBytes(5).toString("hex")}`; while (posts.has(id));
      const p: PersonPost = { id, thread: input.thread, title: input.title, scope: input.scope, to: [...input.to], ...(input.for?.length ? { for: [...input.for] } : {}), n: input.n, at: now(), device: by.device, text: input.text, ...(input.until !== undefined ? { until: input.until } : {}), version: 1 };
      put(p);
      return { ok: true, post: p };
    },
    /** Change its words, whom it's for, or its end date (null: none). */
    change(id: string, what: { text?: string; to?: string[]; for?: string[]; until?: number | null }, by: Device): R<{ post: PersonPost }> {
      const why = blocked(by), p = posts.get(id);
      if (why) return no(why);
      if (!p) return no("there's no such post of yours");
      if (p.ended || p.doubt) return no(p.doubt ? "this host can't vouch for it: keep it or withdraw it first" : "it no longer holds: post a new one");
      const { until, for: whose, ...rest } = p, f = what.to ? what.for : whose, u = what.until === undefined ? until : what.until ?? undefined;
      const next: PersonPost = { ...rest, ...(what.text !== undefined ? { text: what.text } : {}), ...(what.to ? { to: [...what.to] } : {}), ...(f?.length ? { for: [...f] } : {}), ...(u !== undefined ? { until: u } : {}), version: p.version + 1, changed: { at: now(), device: by.device } };
      put(next);
      return { ok: true, post: next };
    },
    /** Those that still hold say whom they're for by the names those agents have now: it's the same post, for the same
     *  ones. (An earlier host knows them by nothing else.) nameOf: a conversation's name now. The threads it changed. */
    follow(nameOf: (conversation: string) => string | undefined): PersonPost[] {
      const l = [...posts.values()].flatMap((p) => { const to = !p.ended && !p.doubt && p.for?.length === p.to.length ? p.for.map((c, i) => nameOf(c) ?? p.to[i]) : p.to; const once = { ...p.once };
        to.forEach((h, i) => { const c = p.for?.[i]; if (c && h !== p.to[i]) once[c] = [...(once[c] ?? []).filter((x) => x !== p.to[i]), p.to[i]].slice(-ONCE); });
        return to.some((h, i) => h !== p.to[i]) ? [{ ...p, to, once }] : []; });
      if (!l.length || stuck) return [];
      const next = new Map(posts);
      for (const p of l) next.set(p.id, p);
      save(next);
      return l;
    },
    /** One in doubt, as it reads now, is the person's after all; or one by a device no longer paired still holds, now by this one. */
    keep(id: string, by: Device, again = false, whose?: string[]): R<{ post: PersonPost }> {
      const why = blocked(by), p = posts.get(id);
      if (why) return no(why);
      if (!p) return no("there's no such post of yours");
      if (!p.doubt && p.ended) return no("it no longer holds: post a new one");
      // (one marked as ended: its end is kept, unless the person says it holds again, a choice of its own)
      const { doubt: _d, ended, ...rest } = p, next: PersonPost = { ...rest, ...(p.doubt && !p.for && whose?.length ? { for: [...whose] } : {}), ...(ended && !again ? { ended } : {}), version: p.version + (p.doubt ? 1 : 0), changed: { at: now(), device: by.device } };
      put(next);
      return { ok: true, post: next };
    },
    /** These no longer hold. */
    end(ids: string[], how: "withdrawn" | "done", by: Device): R<{ n: number }> {
      const why = blocked(by);
      if (why) return no(why);
      const next = new Map(posts);
      let n = 0;
      for (const id of ids) { const p = next.get(id); if (!p || (p.ended && !p.doubt)) continue; const { doubt: _d, ended: _e, ...rest } = p; next.set(id, { ...rest, ended: { at: now(), device: by.device, how } }); n++; }
      if (n) save(next);
      return { ok: true, n };
    },
    /** Their words with what's masked in them (store.ts learn); in the file, as it's next written. */
    mask(f: (s: string) => string) { posts = new Map([...posts].map(([id, p]) => [id, { ...p, title: f(p.title), text: f(p.text) }])); },
    get: (id: string) => posts.get(id),
    all: () => [...posts.values()],
    holds,
    /** why the posts here are in doubt, or can't be changed, for the person */
    trouble: () => stuck ?? doubt ?? ([...posts.values()].some((p) => p.doubt) ? "this host couldn't vouch for some of your posts when it last started" : null),
  };
}
