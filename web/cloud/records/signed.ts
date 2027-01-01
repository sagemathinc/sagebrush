// What says that a night, or the hour's list, is the site's own: a signature (Ed25519) by a key used for nothing else, over
// its kind, its site, its time, a number that only grows, and its text.  Encryption doesn't say it: whoever has the public
// key can encrypt.  The form of the signature and of the number is decided here only (sign, open, nextNumber).

/** a night, or the hour's list of what stands: the site's; and the copier's word to the site that it has a night (word.ts), by
 * the copier's own key and with that night's number.  "folder": one saved folder ahead of the night (folder.ts), the site's; and
 * "here", the copier's word that it has that one, with its number */
export type Kind = "night" | "standing" | "folder" | "copied" | "here";
export interface Head { v: 1; kind: Kind; site: string; at: string; number: number }
export interface Said extends Head { text: string }

const utf8 = (s: string) => new TextEncoder().encode(s) as Uint8Array<ArrayBuffer>;
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const AT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/, SITE = /^https:\/\/[a-z0-9.-]+$/;

/** What each begins with: the site's records, and each of the copier's two words by a name of its own, so that none is ever taken for another */
const NAMES: Record<Kind, string> = { night: "sagebrush-records-v1", standing: "sagebrush-records-v1", folder: "sagebrush-records-v1", copied: "sagebrush-copy-has-night-v1", here: "sagebrush-copy-has-folder-v1" };
/** The head's one spelling, checked field by field; the text follows it, so nothing of one can be read as the other */
function covered(h: Head, text: string): Uint8Array<ArrayBuffer> {
  if (h.v !== 1 || !Object.hasOwn(NAMES, h.kind) || !SITE.test(h.site) || !AT.test(h.at) || !Number.isSafeInteger(h.number) || h.number < 1) throw new Error("a malformed head");
  return utf8(`${NAMES[h.kind]}\n${h.kind}\n${h.site}\n${h.at}\n${h.number}\n${text}`);
}

/** key: the private key, PKCS #8 in base64.  Gives a line with the signature, then the bytes it is over, as they are */
export async function sign(key: string, head: Head, text: string): Promise<Uint8Array<ArrayBuffer>> {
  const k = await crypto.subtle.importKey("pkcs8", unb64(key), "Ed25519", false, ["sign"]), body = covered(head, text);
  const sig = utf8(b64(new Uint8Array(await crypto.subtle.sign("Ed25519", k, body))) + "\n"), out = new Uint8Array(SIG + body.length);
  out.set(sig); out.set(body, SIG);
  return out;
}

/** A key the site signed with: its public half (32 bytes in base64) and when it was good.  A restored site makes a new one;
 * the old one ends with a time and with the last number of each kind it signed: a time alone isn't enough, as whoever has the
 * old key also writes the time */
export interface Key { /** what it may sign; not given: every kind */ kinds?: Kind[]; publicKey: string; from: string; ended: null | ({ at: string } & Record<Exclude<Kind, "copied" | "here">, number> & { copied?: number; here?: number }) }
/** a signature in base64 and the end of its line */
const SIG = 89, FORM = /^([a-z0-9-]{1,40})\n(night|standing|folder|copied|here)\n([^\n]*)\n([^\n]*)\n([1-9]\d{0,15})\n/;

/** The text, if one of these keys signed it while it was good, as this kind, for this site; else it refuses.  Anybody may
 * have made what comes in here: the signature is checked over the bytes as they are, and nothing of them is read before */
export async function open(keys: Key[], want: { kind: Kind; site: string }, signed: Uint8Array): Promise<Said> {
  const line = String.fromCharCode(...signed.subarray(0, SIG)), body = signed.slice(SIG);
  if (!/^[A-Za-z0-9+/]{86}==\n$/.test(line)) throw new Error("not a signed list");
  const sig = unb64(line.slice(0, SIG - 1)), by: Key[] = [];
  for (const key of keys) if (await crypto.subtle.verify("Ed25519", await crypto.subtle.importKey("raw", unb64(key.publicKey), "Ed25519", false, ["verify"]), sig, body)) by.push(key);
  if (!by.length) throw new Error("not signed by a key of this site's");
  const all = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body), m = FORM.exec(all);
  if (!m || m[1] !== NAMES[m[2] as Kind]) throw new Error("a malformed head");
  const said: Said = { v: 1, kind: m[2] as Kind, site: m[3], at: m[4], number: Number(m[5]), text: all.slice(m[0].length) };
  covered(said, "");
  if (said.kind !== want.kind) throw new Error(`signed as "${said.kind}", not as "${want.kind}"`);
  if (said.site !== want.site) throw new Error(`of ${said.site}, not of ${want.site}`);
  const able = by.filter((k) => !k.kinds || k.kinds.includes(said.kind));
  if (!able.length) throw new Error(`signed by a key that isn't for "${said.kind}"`);
  if (!able.some((k) => said.at >= k.from && (!k.ended || (said.at <= k.ended.at && said.number <= (k.ended[said.kind] ?? 0))))) throw new Error("signed by a key that wasn't good then, or had ended");
  OPENED.set(said, { kind: said.kind, number: said.number });
  return said;
}
/** What `open` gave, as it was: only by these is a number raised */
const OPENED = new WeakMap<Said, { kind: Kind; number: number }>();

/** The next number of its kind (each kind has its own), never given twice: one statement of the share database raises and reads it, with the
 * database's own time.  In one batch with what the number is for, a later number means a later state.  A number that was
 * spoiled is refused, never begun anew: a person looks for the highest that was used */
export const numberSql = (kind: Kind) => `INSERT INTO meta (k, v) VALUES ('records_${kind}', '1') ON CONFLICT(k) DO UPDATE SET v = CAST(CAST(v AS INTEGER) + 1 AS TEXT) WHERE v NOT GLOB '*[^0-9]*' AND v <> '' RETURNING 'number' AS what, v, CAST(unixepoch('subsec') * 1000 AS INTEGER) AS ms`;
export function numberOf(row: unknown): { number: number; ms: number } {
  const r = row as { what?: unknown; v?: unknown; ms?: unknown } | null | undefined, number = Number(r?.v);
  if (r?.what !== "number" || typeof r.v !== "string" || !Number.isSafeInteger(number) || number < 1 || !Number.isSafeInteger(r.ms)) throw new Error("no number for these records");
  return { number, ms: r.ms as number };
}
export interface Db { prepare(sql: string): { first(): Promise<unknown> } }
export const nextNumber = async (db: Db, kind: Kind): Promise<number> => numberOf(await db.prepare(numberSql(kind)).first()).number;
const HELD_MS = 10 * 60_000, NOW = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";
/**
 * One writer of a kind at a time, by a place in the share database (what is in it: until when it is held).  It is taken before
 * the number.  Signing is a step within it: the place is held anew, then the store's newest number is looked up, and only a
 * number above it is signed, while nobody else can have the place.  So numbers are signed in their order, although a writer
 * may stand still at any point: one that was overtaken signs nothing.
 *
 * The numbers may go back as well: the database was put back to an earlier day, or the site restored.  Then too none is signed
 * that isn't above the newest stored, until `raiseNumber`.  The newest is the highest in the names there, as the writer can't
 * open a list: whoever can add a name can stop it so, and only that.  So a person must hear of this refusal the same day (`person`)
 */
export class Place {
  private constructor(private readonly db: Db, private readonly key: string, private until: string, private since: number) {}
  /** null: another writer has it */
  static async take(db: Db, kind: Kind): Promise<Place | null> {
    const key = `records_${kind}_writer`, since = Date.now();
    const r = await db.prepare(`INSERT INTO meta (k, v) VALUES ('${key}', CAST(${NOW} + ${HELD_MS} AS TEXT)) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE CAST(v AS INTEGER) <= ${NOW} RETURNING v`).first();
    return r ? new Place(db, key, until(r), since) : null;
  }
  /** Held for as long again; false: another writer has taken it (one that ran out and that nobody took is still its own) */
  async renew(): Promise<boolean> {
    const since = Date.now(), r = await this.db.prepare(`UPDATE meta SET v = CAST(max(${NOW} + ${HELD_MS}, CAST(v AS INTEGER) + 1) AS TEXT) WHERE k = '${this.key}' AND v = '${this.until}' RETURNING v`).first();
    if (!r) return false;
    this.until = until(r); this.since = since;
    return true;
  }
  /** Whether a good part of the time is still left, by this side's clock, counted from before it was asked for */
  get sure(): boolean { const t = Date.now() - this.since; return t >= 0 && t < HELD_MS / 2; }
  /** Given back, if it is still its own; one that can't be ends by itself */
  async leave(): Promise<void> {
    try { await this.db.prepare(`DELETE FROM meta WHERE k = '${this.key}' AND v = '${this.until}' RETURNING k`).first(); } catch { /* (it runs out) */ }
  }
  /** The one place where something is signed. `newest`: the highest number in the store, looked up now */
  async sign(key: string, head: Head, text: string, newest: () => Promise<number>): Promise<{ signed: Uint8Array } | { refused: string; person: boolean }> {
    const other = { refused: "another one was begun meanwhile", person: false };
    if (!(await this.renew())) return other;
    const top = await newest();
    if (head.number <= top) return { refused: behind(head.number, top), person: true };
    return this.sure ? { signed: await sign(key, head, text) } : other;
  }
}
export const behind = (number: number, top: number) => `its number, ${number}, isn't above the newest one's, ${top}. A person must look today: if the database was put back, its number has to be raised (raiseNumber); if not, somebody else may have put ${top} there`;
const until = (r: unknown): string => {
  const v = (r as { v?: unknown }).v;
  if (typeof v !== "string" || !/^\d+$/.test(v)) throw new Error("no place for these records");
  return v;
};
/** The step of whoever put the database back: the next number of its kind is above this list's.  Only a list that `open` gave
 * will do, never a number from a name, which anybody may have written there.  It mends a spoiled number too, and lowers none */
export async function raiseNumber(db: Db, by: Said): Promise<void> {
  const o = OPENED.get(by);
  if (!o) throw new Error("a number is raised only by a list that was opened, and is signed");
  await db.prepare(`INSERT INTO meta (k, v) VALUES ('records_${o.kind}', '${o.number}') ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE v GLOB '*[^0-9]*' OR v = '' OR CAST(v AS INTEGER) < ${o.number} RETURNING v`).first();
}
