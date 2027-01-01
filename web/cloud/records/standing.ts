// The list written each hour of what stands: every account that isn't closed, open or blocked, and every share, open or
// taken down by us, with those of its versions that were refused, by hashes only.  A restore goes by the newest one: what a night has and the list hasn't is shut, as it may have been ended since.
// Shut isn't deleted: nothing is dropped before a person has seen the numbers and opened the site, and the night keeps it.
// (A list of what was ended would be shorter, but the site forgets that: it keeps the last 1000 deleted shares of an
// account, for 30 days.  What is missing from this list isn't there, whichever way it ended.)
// So a list that lacks something by mistake would shut it: each answer is checked row by row before it is signed, a list that
// isn't whole is never written, and the list says itself how many entries it has, and where it ends.
// Nothing calls this yet but its test.

import { fetched, LIST_MOST, NightError, opened, outside, sha256, step, storedThen, type Lock, type Reading, type Source, type Store } from "./night.ts";
import { numberOf, numberSql, open, Place, type Db, type Said } from "./signed.ts";

export { raiseNumber } from "./signed.ts";

type Row = Record<string, unknown>;
type Account = [hash: string, state: "open" | "blocked"];
/** (the refused versions, by hashes, where there are any) */
type Share = [hash: string, state: "open" | "taken", refused?: string[]];
/** Its text is this, as JSON: how many entries of each kind, the entries, sorted by their hashes, and the end */
export interface Standing { count: { accounts: number; blocked: number; shares: number; taken: number; refused: number }; accounts: Account[]; shares: Share[]; end: "standing" }
const counted = (accounts: Account[], shares: Share[]): Standing["count"] => ({ accounts: accounts.length, blocked: accounts.filter((a) => a[1] === "blocked").length, shares: shares.length, taken: shares.filter((s) => s[1] === "taken").length, refused: shares.reduce((n, s) => n + (s[2]?.length ?? 0), 0) });
/** With so many shares (about 8 MB) the list needs another form: in parts, as a night has them */
export const SHARES_MANY = 100_000;

const utf8 = (s: string) => new TextEncoder().encode(s);
const NAME = /^standing\/(\d{12})\.age$/, HASH = /^[0-9a-f]{64}$/;
const nameOf = (number: number) => `standing/${String(number).padStart(12, "0")}.age`;
/** The lists' numbers among these names, the newest first */
const numbersIn = (names: string[]) => names.map((n) => NAME.exec(n)).filter((m) => m !== null).map((m) => Number(m[1])).sort((a, b) => b - a);
export const shareHash = (id: string) => sha256(utf8("sagebrush-share\n" + id));
export const versionHash = (share: string, version: string) => sha256(utf8(`sagebrush-version\n${share}\n${version}`));

const SHARES = "FROM collections c LEFT JOIN accounts a ON a.account_id = c.owner WHERE a.deleting IS NULL";
/** Whether the database has the states of shares (migration 0030): it's asked before the batch, and again in it.  One of the
 * two columns alone, or another answer in the batch, and no list is written: it would call open what was taken down */
const STATES_SQL = "SELECT 'states' AS what, (SELECT COUNT(*) FROM pragma_table_info('collections') WHERE name = 'taken_at') AS taken, (SELECT COUNT(*) FROM pragma_table_info('versions') WHERE name = 'state') AS state";
function hasStates(rows: Row[] | undefined): boolean {
  const r = rows?.[0];
  if (rows?.length !== 1 || r?.what !== "states" || (r.taken !== 0 && r.taken !== 1) || r.taken !== r.state) throw new Error("the states of shares are half there");
  return r.taken === 1;
}
const REFUSED = "FROM versions v JOIN collections c ON c.id = v.collection LEFT JOIN accounts a ON a.account_id = c.owner WHERE a.deleting IS NULL AND v.state = 'refused'";
/** Asked together, in one batch, so that they are of one moment, and the number and the time are that moment's.  Each row
 * says what it is of */
const standingSql = (states: boolean) => [
  numberSql("standing"),
  "SELECT 'account' AS what, account_id, disabled IS NOT NULL AS blocked FROM accounts",
  // (an account that is being closed is here from the moment it asked)
  "SELECT 'closed' AS what, account_hash FROM tombstones",
  // (of an account that is being closed or emptied, none stands any more)
  `SELECT 'share' AS what, c.id, ${states ? "c.taken_at IS NOT NULL" : "0"} AS taken ${SHARES}`,
  `SELECT 'counts' AS what, (SELECT COUNT(*) FROM accounts) AS accounts, (SELECT COUNT(*) FROM tombstones) AS closed, (SELECT COUNT(*) ${SHARES}) AS shares, ${states ? `(SELECT COUNT(*) ${REFUSED})` : "0"} AS refused`,
  states ? `SELECT 'refused' AS what, v.collection, v.hash ${REFUSED}` : "SELECT 'refused' AS what WHERE 0",
  STATES_SQL,
];
/** One answer's names: as many rows as were counted, each of this kind, whole, and there once */
function names(rows: Row[], what: string, column: string, count: unknown): string[] {
  const out = rows.map((r) => { const v = r.what === what ? r[column] : null; if (typeof v !== "string" || !v) throw new Error("a row of another form"); return v; });
  if (out.length !== count || new Set(out).size !== out.length) throw new Error("not as many as there are");
  return out;
}
/** Whole, and as it was made: so many entries as it says, each hash once and in order, each with its state, and the end */
function checked(l: Standing): Standing {
  const no = () => new Error("not a list of what stands"), rising = (hs: unknown[]) => hs.every((h, i) => typeof h === "string" && HASH.test(h) && (i === 0 || (hs[i - 1] as string) < h));
  if (!l || typeof l !== "object" || Object.keys(l).join() !== "count,accounts,shares,end" || l.end !== "standing" || !Array.isArray(l.accounts) || !Array.isArray(l.shares)) throw no();
  if (!l.accounts.every((a) => Array.isArray(a) && a.length === 2 && (a[1] === "open" || a[1] === "blocked")) || !rising(l.accounts.map((a) => a[0]))) throw no();
  if (!l.shares.every((s) => Array.isArray(s) && (s[1] === "open" || s[1] === "taken") && (s.length === 2 || (s.length === 3 && Array.isArray(s[2]) && s[2].length > 0 && rising(s[2])))) || !rising(l.shares.map((s) => s[0]))) throw no();
  if (JSON.stringify(l.count) !== JSON.stringify(counted(l.accounts, l.shares))) throw no();
  return l;
}

export async function writeStanding(o: {
  ask(sql: string[]): Promise<Row[][]>; hash: Source["hash"]; store: Store; lock: Lock; db: Db; signingKey: string; site: string;
}): Promise<{ number: number; at: string; note: string | null }> {
  const bad = (what: string) => `the hour's list wasn't written: ${what}`;
  if ((await sha256(utf8(o.lock.recipient))) !== o.lock.fingerprint) throw new NightError("the records' public key isn't the one this release knows: nothing was written");
  const place = await step(bad("the share database couldn't be asked"), () => Place.take(o.db, "standing"));
  if (!place) throw new NightError(bad("another one is being written"));
  try {
    const { list, number, at } = await step(bad("the accounts and shares couldn't be read whole"), async () => {
      const states = hasStates((await o.ask([STATES_SQL]))[0]), sql = standingSql(states), answers = await o.ask(sql), [num, accounts, closed, shares, counts, refused, still] = answers, [n] = counts;
      if (answers.length !== sql.length || num.length !== 1 || counts.length !== 1 || hasStates(still) !== states) throw new Error("other answers than were asked for");
      const { number, ms } = numberOf(num[0]), ids = names(accounts, "account", "account_id", n.accounts), gone = new Set(names(closed, "closed", "account_hash", n.closed)), entries: Account[] = [], on = new Map<string, Share>();
      if (![...gone].every((h) => HASH.test(h)) || !accounts.every((a) => a.blocked === 0 || a.blocked === 1) || !shares.every((s) => s.taken === 0 || s.taken === 1) || refused.length !== n.refused) throw new Error("a row of another form");
      for (const [i, id] of ids.entries()) {
        const h = await o.hash(id);
        if (!gone.has(h)) entries.push([h, accounts[i].blocked ? "blocked" : "open"]);
      }
      for (const [i, id] of names(shares, "share", "id", n.shares).entries()) on.set(id, [await shareHash(id), shares[i].taken ? "taken" : "open"]);
      for (const r of refused) {
        const share = on.get(r.collection as string);
        if (r.what !== "refused" || !share || typeof r.hash !== "string" || !r.hash) throw new Error("a row of another form");
        (share[2] ??= []).push(await versionHash(r.collection as string, r.hash));
      }
      // (sorted: their order says nothing of who came when)
      const all = [...on.values()], first = (a: [string, ...unknown[]], b: [string, ...unknown[]]) => (a[0] < b[0] ? -1 : 1);
      entries.sort(first); all.sort(first); for (const s of all) s[2]?.sort();
      const out: Standing = { count: counted(entries, all), accounts: entries, shares: all, end: "standing" };
      return { list: checked(out), number, at: new Date(ms).toISOString() };
    });
    const newest = async () => Math.max(0, ...numbersIn(await step(bad("the lists in the store couldn't be listed"), () => o.store.names("standing/"))).slice(0, 1));
    const said = await step(bad("it couldn't be signed"), () => place.sign(o.signingKey, { v: 1, kind: "standing", site: o.site, at, number }, JSON.stringify(list), newest));
    if ("refused" in said) throw new NightError(bad(said.refused), said.person);
    const bytes = await step(bad("it couldn't be encrypted"), () => o.lock.encrypt(o.lock.recipient, said.signed));
    if (bytes.length > LIST_MOST) throw new NightError(bad("it is larger than a restore opens"));
    if (!place.sure) throw new NightError(bad("it took too long, and another one may have been begun"));
    await step(bad("it couldn't be stored, or its answer was lost"), () => o.store.add(nameOf(number), bytes));
    return { number, at, note: list.count.shares < SHARES_MANY ? null : `The hour's list has ${list.count.shares} shares: it needs another form, in parts (web/cloud/records/standing.ts).` };
  } finally {
    await place.leave();
  }
}

async function read(o: Reading, number: number): Promise<{ said: Said; list: Standing }> {
  const name = nameOf(number), b = await fetched(o, name, LIST_MOST);
  if (!b) throw new NightError("it isn't there");
  const signed = await opened(o, name, b);
  const said = await open(o.keys, { kind: "standing", site: o.site }, signed);
  if (said.number !== number) throw new Error(`it is list ${said.number}`);
  await storedThen(o, name, said.at);
  return { said, list: await outside("it isn't a list of what stands", () => checked(JSON.parse(said.text))) };
}

/**
 * The newest list that can be used, what a person must be told (`tell`), and what they must say yes to before it is used
 * (`ask`).  `names`: every name in the store under "standing/".  Without a usable list it refuses: a restore doesn't guess what was ended.  It refuses as well if the one
 * before it says a later time: then the numbers don't say which is newer.
 */
export async function newestStanding(o: Reading & { names: string[]; now: Date; night: { at: string; ended: string } }): Promise<{ said: Said; list: Standing; tell: string[]; ask: string[] }> {
  const numbers = numbersIn(o.names), tell: string[] = [], ask: string[] = [];
  let newest: { said: Said; list: Standing } | null = null;
  for (const number of numbers) {
    let one: { said: Said; list: Standing };
    try { one = await read(o, number); } catch (e) {
      tell.push(`List ${number} ${newest ? "is older and" : "is newer and"} can't be used: ${(e as Error).message}.`);
      continue;
    }
    if (!newest) { newest = one; continue; }
    if (one.said.at > newest.said.at) throw new Error(`Lists ${number} and ${newest.said.number} contradict each other: the later number has the earlier time. The restore stops here.`);
    break;
  }
  if (!newest) throw new Error(["No list of what stands can be used: the restore stops here.", ...tell].join(" "));
  // (the oldest are cleared away, so what is missing is only said from the first that is there)
  const gaps = numbers.slice(1).map((n, i) => [n + 1, numbers[i] - 1]).filter(([a, b]) => a <= b).reverse().map(([a, b]) => (a === b ? `${a}` : `${a} to ${b}`));
  if (gaps.length) tell.push(`Missing between the lists: ${gaps.join(", ")}. They were never finished, or were taken away.`);
  const { at } = newest.said, hours = (o.now.getTime() - Date.parse(at)) / 3600_000;
  const newer = (Date.parse(at) - Date.parse(o.night.ended)) / 86_400_000;
  if (newer < 0) ask.push(`The list (${at}) is older than the night (${o.night.ended}): what was made or ended between them isn't known. Go by it all the same?`);
  if (newer > 2) ask.push(`The list (${at}) is ${Math.floor(newer)} days newer than the night (${o.night.ended}). Is this the night to put back?`);
  if (hours > 2) tell.push(`The list is ${Math.floor(hours)} hours old: what was ended since ${at} isn't known.`);
  if (hours < -0.1) tell.push(`The list's time, ${at}, is still to come: one of the clocks is wrong.`);
  return { ...newest, tell, ask };
}

interface Made { hash: string; created: number }
/** What becomes of what a night has.  All of it is put back.  "open" says only that the list has nothing against it: what the
 * night itself holds back stays so, and nothing is shown before a person has opened the site.  "blocked", "taken" (down, by
 * us) and "shut" stay closed until an admin opens them; "held" waits, an account until an admin has looked, a share until its owner has signed in */
export interface Fate {
  accounts: { open: string[]; blocked: string[]; shut: string[]; held: string[] }; shares: { open: string[]; taken: string[]; shut: string[]; held: string[] };
  /** versions of the night's shares that were refused, by their hashes: they stay refused */
  refused: string[];
  /** the numbers, which a person sees before the site is opened; and what they must say yes to */
  numbers: string[]; ask: string[];
}
/** `created` is in whole seconds, by the clock of whoever made it, not the list's: this near to the list's time, it doesn't say which came first */
const NEAR_S = 60;

/**
 * By the list, of all a night has.  What isn't on the list is shut if it was there before the list was made; what was made
 * less than a minute before it, or after it, is held.  `ask`: a list that is whole and far too short would shut nearly everything.
 */
export function fate(said: Pick<Said, "at">, list: Standing, night: { accounts: Made[]; shares: Made[] }): Fate {
  const at = Math.floor(Date.parse(said.at) / 1000), accounts = new Map(list.accounts), shares = new Map(list.shares.map((s) => [s[0], s])), missing = (m: Made) => (m.created < at - NEAR_S ? "shut" : "held");
  const out: Fate = { accounts: { open: [], blocked: [], shut: [], held: [] }, shares: { open: [], taken: [], shut: [], held: [] }, refused: [], numbers: [], ask: [] }, { accounts: a, shares: s } = out;
  for (const m of night.accounts) a[accounts.get(m.hash) ?? missing(m)].push(m.hash);
  for (const m of night.shares) { const on = shares.get(m.hash); s[on?.[1] ?? missing(m)].push(m.hash); out.refused.push(...(on?.[2] ?? [])); }
  out.numbers.push(`Of the night's ${night.accounts.length} accounts: ${a.open.length} open, ${a.blocked.length} blocked, ${a.shut.length} shut, ${a.held.length} held for an admin.`,
    `Of the night's ${night.shares.length} shares: ${s.open.length} open, ${s.taken.length} taken down, ${s.shut.length} shut, ${s.held.length} held for their owners. ${out.refused.length} of their versions were refused.`);
  // (one or two are an ordinary day's; all of them never are)
  const unusual = (n: number, of: number) => n > 0 && (n === of || (n > 2 && n * 20 > of));
  if (unusual(a.shut.length, night.accounts.length)) out.ask.push(`The list shuts ${a.shut.length} of the night's ${night.accounts.length} accounts. Is that right?`);
  if (unusual(s.shut.length, night.shares.length)) out.ask.push(`The list shuts ${s.shut.length} of the night's ${night.shares.length} shares. Is that right?`);
  return out;
}
