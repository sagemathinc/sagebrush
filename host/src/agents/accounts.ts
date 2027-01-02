// The Claude Code and Codex sign-ins of this host, and which one a conversation's turn runs on. The person may have
// several (several Claude or ChatGPT subscriptions, each with its own config folder); the pool (../pool.ts) picks one
// before each turn:
//   - one Pool per agent program, of that program's subscriptions; with none listed, the program's own default sign-in;
//   - only among those not known to be signed out (all of them when none is signed in: the turn then says why). What's
//     known is asked again in the background, never while a turn waits;
//   - sticky per conversation (switching loses the prompt cache), as pool.ts's pick() decides: it moves of itself only to one
//     whose week has much more to lose, more easily once its cache is gone, and never while it left something running;
//   - how much each Claude subscription is used is asked of Claude Code itself (get_usage: no turn), also of one never used
//     here, for other hosts and programs use them too: as the host starts, after a sign-in, and while agents work;
//   - what each program reports of a subscription's windows (Claude Code's rate_limit_event, Codex's
//     account/rateLimits/updated) goes to its pool as it comes (report()), so a limit's real reset is kept;
//   - a turn that ends limited by its subscription marks it limited, if the program didn't already say until when
//     (then five hours), so the next turn moves to another;
//   - when none can take a turn now, the conversation keeps its own (the turn then says why);
//   - a conversation switched to another program gets that program's subscription, never the other's;
//   - the pool's file failing to be written is logged, never a throw into a turn's ending.
// The list is the host's accounts.json (a versioned state file): [{id, agent, configDir?}]; one without a folder is the
// program's own default sign-in on this computer.
// The person's clients list, add, sign out and remove them (verbs/accounts.ts):
//   - an added one has a folder of its own, <host>/accounts/<agent>-<random> (0700), with a file in it that says the host
//     made it: its name is only its id, so a name used again never finds an older one's files. The first one added lists the default sign-in too, in the same write:
//     adding never takes the computer's own out of use;
//   - signing in is the program's own, in a terminal on the host: signIn() says what to run. The caller gives an agent
//     and an id, never a program, a flag, a folder or a variable;
//   - signing out, or removing, ends the subscription's idle processes too (a process keeps its sign-in in memory), and
//     is refused while a turn runs on it; no turn starts on it meanwhile;
//   - removing deletes only a folder the host made, and only once the program has signed out: on a Mac the secret may be
//     in the keychain, where deleting the folder would leave it. Something else in its place (a link) is never followed;
//   - two entries of one folder are one sign-in: in use, signed out and limited together.
// No credential, folder or program output is ever in an answer or the log: a view has the id, whether it's signed in and
// who as (programs.ts readStatus, which makes that text itself), and errors are this file's own sentences.
import { createHash, randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { ChatMeta } from "../chats/log.ts";
import { limitedUntil, limitWindows, MOVE_COLD, MOVE_WARM, nearlyFull, Pool, type Used, usedOf, weekScore } from "../pool.ts";
import { readState, type StateFormat, writeState } from "../state-file.ts";
import { inContainer } from "../release/advice.ts";
import { AGENT_KINDS, agentName, SIGN_IN_WAYS, type SignInWay, type AgentKind, type AgentPrograms, type SignInStatus } from "./programs.ts";
import { askLimits as askProgram } from "./ask-limits.ts";
import { claudeModel } from "./claude-models.ts";
import type { Account } from "./turn.ts";
import { PaidBy, type SubSaid } from "./paid-by.ts";
import { WeekBook } from "./week-book.ts";

export type AccountSpec = { id: string; agent: AgentKind; configDir?: string };
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const MAX_ACCOUNTS = 32;
const isSpec = (a: any): a is AccountSpec => !!a && typeof a === "object" && typeof a.id === "string" && ID_RE.test(a.id) && AGENT_KINDS.includes(a.agent)
  && (a.configDir === undefined || (typeof a.configDir === "string" && a.configDir.length > 0 && a.configDir.length <= 1024 && !a.configDir.includes("\0")));
export const ACCOUNTS: StateFormat<{ accounts: AccountSpec[]; identities?: Record<string, string>; signIns?: Record<string, string[]> }> = {
  name: "accounts",
  version: 1,
  initial: () => ({ accounts: [] }),
  check(d: any) {
    if (!d || !Array.isArray(d.accounts) || d.accounts.length > MAX_ACCOUNTS || !d.accounts.every(isSpec)) throw new Error("accounts: a list of {id, agent, configDir?}");
    if (new Set(d.accounts.map((a: AccountSpec) => `${a.agent}/${a.id}`)).size !== d.accounts.length) throw new Error("accounts: an id is listed twice");
    if (d.identities !== undefined && (!d.identities || typeof d.identities !== "object" || Array.isArray(d.identities) || !Object.entries(d.identities).every(([id, who]) => /^[a-f0-9]{32}$/.test(id) && typeof who === "string"))) throw new Error("accounts: invalid sign-in identities");
    if (d.signIns !== undefined && (!d.signIns || typeof d.signIns !== "object" || Array.isArray(d.signIns) || !Object.entries(d.signIns).every(([id, of]) => /^[a-f0-9]{32}$/.test(id) && Array.isArray(of) && of.every((x) => typeof x === "string")))) throw new Error("accounts: invalid sign-ins of an identity");
    return d;
  },
};

/** Which sign-in each conversation's turns run on, kept over a restart of the host. `key`: which sign-in the id was (keyOf). */
type Mine = { chat: string; agent: AgentKind; id: string; key: string; /** it was begun on this one by choice: it stays while there's room */ chosen?: true };
export const CHAT_ACCOUNTS: StateFormat<{ chats: Mine[] }> = {
  name: "chat-accounts",
  version: 1,
  initial: () => ({ chats: [] }),
  check(d: any) {
    if (!d || !Array.isArray(d.chats) || !d.chats.every((c: any) => c && AGENT_KINDS.includes(c.agent) && [c.chat, c.id, c.key].every((x) => typeof x === "string"))) throw new Error("chats: a list of {chat, agent, id, key}");
    return d;
  },
};

/** What the person chose for their subscriptions here. `ask`: Claude Code and Codex are asked how much each is used; `move`: a chat goes
 *  to another one of itself while its own has room, when that one's week has more to lose. */
export type SubscriptionChoice = { ask: boolean; move: boolean; /** agents get what the person connected to their Claude and ChatGPT accounts (mail, documents); not chosen: but in a container */ connectors?: boolean; /** …and Claude Code's Remote Control may be on in them: the same */ remote?: boolean };
/** (a version from before `connectors` or `remote` leaves it out when it writes this file: after going back to one and on again, it's as not chosen) */
export const SUBSCRIPTIONS: StateFormat<SubscriptionChoice> = {
  name: "subscriptions",
  version: 1,
  initial: () => ({ ask: true, move: false }),
  check(d: any) {
    if (!d || typeof d.ask !== "boolean" || typeof d.move !== "boolean") throw new Error("subscriptions: {ask, move}");
    for (const k of ["connectors", "remote"] as const) if (d[k] !== undefined && typeof d[k] !== "boolean") throw new Error(`subscriptions: ${k}`);
    return { ask: d.ask, move: d.move, ...(d.connectors === undefined ? {} : { connectors: d.connectors }), ...(d.remote === undefined ? {} : { remote: d.remote }) };
  },
};

type Names = { identities: Record<string, string>; /** the sign-ins (agent/id) a name was seen on */ signIns: Record<string, string[]> };

export const DEFAULT_ACCOUNT: Account = { id: "default" };
/** The name of a folder the host makes for an added sign-in, and the file in it that says so (the folder's name). */
const FOLDER_RE = /^(claude|codex)-[0-9a-f]{16}$/, MARK = ".sagebrush-host-account";
const isFolder = (p: string) => { try { return lstatSync(p).isDirectory(); } catch { return false; } };
const isThere = (p: string) => { try { lstatSync(p); return true; } catch { return false; } };
function makeFolder(p: string) { mkdirSync(p, { mode: 0o700 }); writeFileSync(join(p, MARK), `${basename(p)}\n`, { mode: 0o600, flag: "wx" }); }
/** Whether the host made this folder for a sign-in: its name's form and the file in it (or nothing in it), never the
 *  name alone, and never a link. Only such a one is ever deleted, here or by uninstall (release/own.ts). */
export function isAccountFolder(p: string): boolean {
  if (!FOLDER_RE.test(basename(p)) || !isFolder(p)) return false;
  try {
    const m = join(p, MARK);
    if (!isThere(m)) return readdirSync(p).length === 0;
    const l = lstatSync(m);
    return l.isFile() && l.size < 100 && readFileSync(m, "utf8") === `${basename(p)}\n`;
  } catch { return false; }
}
/** What's known of a sign-in is asked again after this long: signed in, and not. */
const ASK_IN_MS = 10 * 60_000, ASK_OUT_MS = 60_000;
/** How much each subscription is used is asked again after this long while turns run, or one ended within it; and after this
 *  long on a day with turns. One that couldn't say is asked again after twice as long each time, up to the longer one. */
const LIMITS_WORK_MS = 10 * 60_000, LIMITS_DAY_MS = 3_600_000, DAY_MS = 24 * LIMITS_DAY_MS, LIMITS_AT_ONCE = 2;
/** The prompt cache of a conversation is gone this long after its last turn. */
const CACHE_MS = 3_600_000;
/** Shown to a client as last heard, it's asked again behind that, but not within this of the last time. */
const BEHIND_MS = 5000;
/** What was reported of a subscription is told to the clients this long after. */
const TELL_MS = 500;

/** A sign-in as the person's clients see it. `unknown`: the program couldn't say whether it's signed in (it failed, or was
 *  too slow), and nothing was known of it before. `key`: which sign-in it is, whatever its name: one added under a removed one's name has another. */
export type AccountView = { id: string; key: string; signedIn: boolean; unknown?: true; who?: string; removable: boolean; inUse: boolean; chats?: string[]; /** how much of it is used (pool.ts); {}: its program has said nothing of that yet */ usage: Used; /** now() only: the program is being asked */ asking?: true };
/** A program and its sign-ins. `managed`: false for a program given as the host started (SB_CLAUDE, SB_CODEX), whose
 *  sign-in isn't the host's to change. */
const waysOf = (k: AgentKind) => (k === "claude" ? SIGN_IN_WAYS : undefined), waysSaid = (k: AgentKind) => { const ways = waysOf(k); return ways ? { ways } : {}; };
export type AgentAccounts = { agent: AgentKind; name: string; installed: boolean; /** not installed: how many bytes installing it downloads */ size?: number; managed: boolean; /** more than one way to sign in: their names, for term.open */ ways?: readonly string[]; accounts: AccountView[]; /** now() only: the program is still looked for */ asking?: true };
/** A refusal in the host's own words: the only errors a client is told as they are. */
export class AccountError extends Error {}

export type AccountsOptions = {
  /** the programs, for their sign-in status and sign-out; without them nothing can be listed or changed */
  programs?: Pick<AgentPrograms, "find" | "findAsync" | "statusAsync" | "signOutAsync" | "signInCommand"> & Partial<Pick<AgentPrograms, "size" | "limitsAsync">>;
  /** the folder turns run in: what a listed folder that isn't a whole path is from, as the programs read it */
  work?: string;
  /** whether a conversation's turn runs now */
  running?: (chat: string) => boolean;
  /** whether its program still runs something the agent began */
  holds?: (agent: AgentKind, chat: string) => boolean;
  /** end the program's processes on this sign-in (one still in a turn ends with it) */
  drop?: (agent: AgentKind, id: string) => void;
  /** end the terminals still signing these in, and wait until what ran in them is gone: before a sign-in is signed out or
   *  removed, so that none is completed after it. False: something of them still runs */
  endSignIns?: (agent: AgentKind, ids: string[]) => Promise<boolean>;
  /** the list, or a sign-in, changed */
  changed?: () => void;
  /** only how much of these is used did */
  used?: (l: UsedNow[]) => void;
  /** how a sign-in's program is asked for its limits, after how long, and how often it's looked whether one is to be (tests) */
  limits?: { ask?: typeof askProgram; firstMs?: number; everyMs?: number; oldMs?: number };
};
/** A sign-in's week, for a client (verbs/usage.ts): `of`: the same on every host for the same subscription. */
export type WeekOf = { agent: AgentKind; id: string; who?: string; of?: string; limited?: number; /** …which is the host's guess */ unsaid?: true; gone?: true; /** since when its program was asked for its number in vain */ failing?: number; /** when its 5-hour number last rose */ rose?: number; samples: [number, number, number][] };
/** A sign-in's week heard longer ago than this is asked for; one that doesn't answer, less and less often. */
const OLD_MS: Record<AgentKind, number> = { codex: 10 * 60_000, claude: 30 * 60_000 };
/** How much of a sign-in is used now, and which one that is (AccountView's id and key). */
export type UsedNow = { agent: AgentKind; id: string; key: string; usage: Used };

export function accountChoice(stateDir: string, log: (s: string) => void = () => {}, o: AccountsOptions = {}) {
  const file = join(stateDir, "accounts.json"), root = join(stateDir, "accounts");
  const saved = readState(file, ACCOUNTS);
  let names: Names = { identities: saved.identities ?? {}, signIns: saved.signIns ?? {} };
  let specs = saved.accounts.map((a) => (a.configDir ? { ...a, configDir: resolve(o.work ?? ".", a.configDir) } : a));
  /** a program's own sign-in on this computer, while none is listed for it */
  const own: Record<AgentKind, AccountSpec> = { claude: { id: DEFAULT_ACCOUNT.id, agent: "claude" }, codex: { id: DEFAULT_ACCOUNT.id, agent: "codex" } };
  const listed = (k: AgentKind) => { const mine = specs.filter((a) => a.agent === k); return mine.length ? mine : [own[k]]; };
  const pools = new Map<AgentKind, Pool>();
  for (const k of AGENT_KINDS) {
    const ids = specs.filter((a) => a.agent === k).map((a) => a.id);
    if (ids.length) pools.set(k, new Pool(join(stateDir, `pool-${k}.json`), ids));
  }
  /** what the programs said of the limits of a sign-in of their own, while none is listed: the first one added must not
   *  lose it */
  const alone: Record<AgentKind, Pool> = { claude: new Pool(null, [DEFAULT_ACCOUNT.id]), codex: new Pool(null, [DEFAULT_ACCOUNT.id]) };
  const poolOf = (k: AgentKind) => pools.get(k) ?? alone[k];
  const weeks = new WeekBook(join(stateDir, "week-usage.json"), log);
  const paidBy = new PaidBy(join(stateDir, "paid-by.json"), log);
  const noteWeek = (k: AgentKind, id: string, heard: boolean) => weeks.note(`${k}/${id}`, poolOf(k).members.find((m) => m.id === id), heard);
  // (a conversation's subscription, per program: a conversation switched to the other program never carries one over)
  const current = new Map<string, string>();
  /** …and those that were begun on theirs by choice (beginOn) */
  const chosenOn = new Set<string>();
  const key = (meta: ChatMeta) => `${meta.agent}/${meta.id}`;
  const spec = (k: AgentKind, id: string) => listed(k).find((a) => a.id === id);
  /** Where a sign-in really is: two entries of one place are one sign-in. */
  const placeOf = (s: AccountSpec) => {
    const d = s.configDir ?? (s.agent === "codex" ? process.env.CODEX_HOME ?? join(homedir(), ".codex") : process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"));
    try { return `${s.agent}/${realpathSync(d)}`; } catch { return `${s.agent}/${resolve(o.work ?? ".", d)}`; }
  };
  const same = (s: AccountSpec) => { const p = placeOf(s); return listed(s.agent).filter((x) => x === s || placeOf(x) === p); };
  /** The ids of one sign-in: its limits are said of each. */
  const together = (k: AgentKind, id: string) => { const s = spec(k, id); return s ? same(s).map((x) => x.id) : [id]; };
  // (one sign-in listed twice is noted once, under its first name)
  for (const k of pools.keys()) for (const s of listed(k)) if (same(s)[0] === s) noteWeek(k, s.id, false);
  /** what each conversation's last turn ran on (a place) */
  const turnOn = new Map<string, string>();
  const toAccount = (s: AccountSpec): Account => ({ id: s.id, ...(s.configDir ? { configDir: s.configDir } : {}) });
  /** The one variable that makes the program use this sign-in's folder. */
  const envOf = (s: AccountSpec): Record<string, string> => (s.configDir ? (s.agent === "codex" ? { CODEX_HOME: s.configDir } : { CLAUDE_CONFIG_DIR: s.configDir }) : {});
  /** The pool's file not written: said in the log, never a throw (a turn's ending must go on). */
  const saving = (what: string, f: () => void) => { try { f(); } catch (e) { log(`the subscription pool couldn't be saved (${what}): ${(e as Error).message}`); } };

  // ---- signed in or not, as last heard
  // (signedIn absent: asked, and the program didn't say)
  type Known = { paid?: true; signedIn?: boolean; who?: string; at: number };
  const known = new Map<string, Known>(), asking = new Map<string, Promise<SignInStatus>>(), paidAsked = new Map<string, number>();
  const kid = (s: AccountSpec) => `${s.agent}/${s.id}`;
  /** the programs being asked how much is used (by place), and when each sign-in's last was, with how many in a row said nothing */
  const asksNow = new Map<string, { off: AbortController; done: Promise<unknown> }>(), tried = new Map<string, { at: number; fails: number; /** of the first of those in a row that failed */ since?: number }>();
  /** the most each said of its 5 hours, and when that last rose */
  const fives = new Map<string, { used: number; resets: number; rose?: number }>();
  /** What was said of this sign-in is no longer of the account it has: its week begins anew, and its 5 hours. */
  const weekLeft = (id: string) => { weeks.left(id); fives.delete(id); const at = id.indexOf("/"); paidBy.left(id.slice(0, at), id.slice(at + 1)); };
  /** Being signed out or removed (places): no new turn starts on it. */
  const leaving = new Set<string>();
  /** Ask the program (one question at a time per sign-in). An answer about one changed meanwhile isn't kept. */
  function ask(s: AccountSpec): Promise<SignInStatus> {
    const id = kid(s), have = asking.get(id);
    if (have) return have;
    const p = (async () => {
      let st: SignInStatus = { signedIn: false, unknown: true };
      try { if (o.programs) st = await o.programs.statusAsync(s.agent, envOf(s)); } catch {}
      if (asking.get(id) === p) {
        asking.delete(id);
        if (listed(s.agent).includes(s)) usedBy(s, st);
        // (a program that failed to say changes nothing of what was known)
        const was = known.get(id);
        if (st.unknown && was?.signedIn !== undefined) st = { signedIn: was.signedIn, ...(was.who ? { who: was.who } : {}), ...(was.paid ? { paid: true as const } : {}) };
        if (listed(s.agent).includes(s)) known.set(id, { ...(st.unknown ? {} : { signedIn: st.signedIn, ...(st.who ? { who: st.who } : {}), ...(st.paid ? { paid: true as const } : {}) }), at: Date.now() });
      }
      return st;
    })();
    asking.set(id, p);
    return p;
  }
  /** How much is used is of the account that's signed in, not of the place it's in: another one there starts with nothing
   *  known. By the account's own mark, kept as a hash with its numbers; a program that doesn't say one is taken to have
   *  another after it was signed out, or (`anew`) signed in again. */
  function usedBy(s: AccountSpec, st: SignInStatus, anew = false) {
    if (st.unknown) return;
    usesUp(s, st, anew);
    if (st.signedIn && st.mark && !st.paid) paidBy.said(s.agent, s.id, st.mark, !!st.whole);
  }
  function usesUp(s: AccountSpec, st: SignInStatus, anew: boolean) {
    const pool = poolOf(s.agent), m = pool.members.find((x) => x.id === s.id);
    if (!m) return;
    const marked = !!m.whose && !m.whose.startsWith("?");
    const now = !st.signedIn ? undefined : st.mark ?? `?${st.who ?? ""}`;
    // (it was asked how much is used before it was known whose it is: that's who it was, or nobody)
    const last = limitsLast.get(placeOf(s));
    if (last && last.whose === undefined) last.whose = now ?? "";
    const other = now === undefined ? !marked : m.whose !== undefined && now !== m.whose || anew && !st.mark;
    if (!other && (now === undefined || now === m.whose)) return;
    if (other) another(placeOf(s));
    const was = shown(s.agent, s.id);
    if (other) { asksNow.get(placeOf(s))?.off.abort(); for (const x of same(s)) tried.delete(kid(x)); }
    saving(kid(s), () => { if (other) { pool.reset(s.id); weekLeft(kid(s)); } const mine = pool.members.find((x) => x.id === s.id); if (mine && now !== undefined) { mine.whose = now; pool.save(); } });
    if (shown(s.agent, s.id) !== was) tellUsed([[s.agent, s.id]]);
  }
  /** What a conversation's next turn may run on, by the sign-ins alone: its own; and another only if that is known to be a
   *  subscription. A key is paid by the piece: a conversation is on one by the person's choice, or where there's nothing else.
   *  One that came to a key without that choice goes back to a subscription. None: its own is signed out, and no other will do. */
  function mayRun(k: AgentKind, chat: string): AccountSpec[] {
    const there = listed(k).filter((s) => !leaving.has(placeOf(s)) && folderOf(s) !== "replaced");
    const c = (s: AccountSpec) => known.get(kid(s)), is = (s: AccountSpec) => c(s)?.signedIn === true;
    const free = there.filter((s) => c(s)?.signedIn !== false), subs = free.filter((s) => is(s) && !c(s)!.paid);
    const id = current.get(chat), own = free.find((s) => s.id === id);
    if (own && is(own) && c(own)!.paid) return chosenOn.has(chat) || !subs.length ? [own] : subs;
    if (own) return [own, ...subs.filter((s) => s !== own)];
    if (subs.length || (id !== undefined && spec(k, id))) return subs;
    // (a new one, and no subscription known: one not known yet before a key, and first those that ever said how much is used)
    const open = free.filter((s) => !is(s)), heard = open.filter((s) => poolOf(k).members.some((m) => m.id === s.id && (m.seven_day || m.five_hour)));
    return heard.length ? heard : open.length ? open : free;
  }
  /** What was heard, or is on its way, is no longer so. */
  const forgetKnown = (s: AccountSpec) => { known.delete(kid(s)); asking.delete(kid(s)); };
  /** Ask again, in the background, of the program's sign-ins last heard of long ago (nothing to choose with only one). */
  function refreshOld(k: AgentKind) {
    const mine = specs.filter((s) => s.agent === k);
    if (!o.programs || mine.length < 2) return;
    for (const s of mine) {
      const c = known.get(kid(s));
      if (!c || Date.now() - c.at > (c.signedIn ? ASK_IN_MS : ASK_OUT_MS)) void ask(s);
    }
  }
  for (const k of AGENT_KINDS) refreshOld(k);

  // ---- how much of each Claude subscription is used, asked without a turn
  const began = Date.now(), overAt = new Map<string, number>();
  let lastTurn = 0;
  // (a file that can't be read: nothing moves of itself, and nothing is asked)
  const choiceFile = join(stateDir, "subscriptions.json");
  // (one that can't be read: what reaches further is off)
  let choice: SubscriptionChoice = { ask: false, move: false, connectors: false, remote: false };
  try { choice = readState(choiceFile, SUBSCRIPTIONS); } catch (e) { log(`what was chosen for the subscriptions couldn't be read: ${(e as Error).message}`); }
  /** by place: when it was asked, and how long till it's asked again after a failure */
  const limitsOf = new Map<string, { at: number; wait: number }>();
  /** …and those asked now, or waiting to be: never two questions at once for one */
  const limitsOut = new Set<string>();
  /** …and which sign-in it was asked of: another one there since, or none, and the answer is dropped */
  const inThere = new Map<string, number>(), another = (p: string) => inThere.set(p, (inThere.get(p) ?? 0) + 1);
  /** …and when, and of whose, the last question went out: one account isn't asked twice within 10 minutes, whatever is pressed */
  const limitsLast = new Map<string, { at: number; whose?: string }>();
  const limitsLine: AccountSpec[] = [];
  let limitsNow = 0;
  const mayAsk = (s: AccountSpec, p: string) => choice.ask && listed("claude").includes(s) && known.get(kid(s))?.signedIn !== false && folderOf(s) !== "replaced" && !leaving.has(p);
  async function askLimits(s: AccountSpec, p: string) {
    const of = inThere.get(p), was = limitsOf.get(p) ?? { at: 0, wait: 0 };
    const l = await o.programs!.limitsAsync!(envOf(s)).catch(() => null), windows = limitWindows(l);
    // (these numbers are another account's than the one that's there by now: its own are asked)
    if (inThere.get(p) !== of) { limitsOf.delete(p); setTimeout(() => learn(LIMITS_WORK_MS), 0); return; }
    if (!windows.length) { was.wait = Math.min(LIMITS_DAY_MS, 2 * Math.max(was.wait, LIMITS_WORK_MS)); return; }
    was.wait = 0;
    if (!mayAsk(s, p)) return;
    for (const w of windows) reported("claude", s.id, w);
  }
  function limitsNext() {
    while (limitsNow < LIMITS_AT_ONCE && limitsLine.length) {
      const s = limitsLine.shift()!;
      const p = placeOf(s);
      // (it may have waited: signed out meanwhile, say)
      if (!mayAsk(s, p)) { limitsOut.delete(p); limitsOf.delete(p); continue; }
      const last = limitsLast.get(p), whose = poolOf("claude").members.find((m) => m.id === s.id)?.whose, now = Date.now();
      if (last && last.whose === whose && now - last.at < LIMITS_WORK_MS - 1000) { limitsOut.delete(p); limitsOf.set(p, { at: last.at, wait: limitsOf.get(p)?.wait ?? 0 }); continue; }
      limitsLast.set(p, { at: now, whose });
      limitsNow++;
      void askLimits(s, p).catch(() => {}).finally(() => { limitsNow--; limitsOut.delete(p); limitsNext(); });
    }
  }
  /** Ask those last asked longer ago than `ms` (nothing to choose with only one, and nothing to ask of one signed out). */
  function learn(ms: number) {
    const mine = specs.filter((s) => s.agent === "claude"), now = Date.now();
    if (!o.programs?.limitsAsync || mine.length < 2) return;
    for (const s of mine) {
      const p = placeOf(s), a = limitsOf.get(p), over = (poolOf("claude").members.find((m) => m.id === s.id)?.seven_day?.resets_at ?? 0) * 1000;
      // (a week that was over since is asked for without waiting the hour out)
      if (!mayAsk(s, p) || limitsOut.has(p) || (a && now - a.at < Math.max(ms, a.wait) && !(over > a.at && over <= now))) continue;
      limitsOf.set(p, { at: now, wait: a?.wait ?? 0 });
      limitsOut.add(p);
      limitsLine.push(s);
    }
    limitsNext();
  }
  const working = () => [...turnOn.keys()].some((c) => o.running?.(c));
  /** Turns begun on each and not reported yet, as far as they may be told of: a typical one's share each. */
  function reserve(k: AgentKind, pool: Pool, but: string) {
    const typical = pool.cost().typical, on = new Map<string, number>();
    for (const [c, p] of turnOn) if (c !== but && o.running?.(c)) on.set(p, (on.get(p) ?? 0) + 1);
    for (const m of pool.members) { const s = spec(k, m.id); m.reserved = s ? (on.get(placeOf(s)) ?? 0) * typical : 0; }
  }

  // ---- as last heard, for a client that shows them at once (now()): a program takes seconds to say it
  const there = new Map<AgentKind, { installed: boolean; managed: boolean; at: number }>();
  const installs = new Map<AgentKind, number>();
  async function lookFor(k: AgentKind) {
    const n = installs.get(k), f = (await o.programs?.findAsync(k)) ?? null;
    // (installed while it was looked for: what was found may be from before)
    if (installs.get(k) !== n) return lookFor(k);
    there.set(k, { installed: !!f, managed: f?.how !== "given", at: Date.now() });
    return f;
  }
  /** what a client shows of a sign-in's usage: the percentages as they're shown, full only when it's all used */
  const shown = (k: AgentKind, id: string) => { const u = usedOf(poolOf(k).members.find((m) => m.id === id)); return JSON.stringify([[u.five, u.week].map((w) => w && [w.used >= 1 ? 100 : Math.min(99, Math.round(w.used * 100)), w.resets]), u.limited, u.unsaid, u.model]); };
  const moved = new Set<string>();
  let telling: ReturnType<typeof setTimeout> | undefined;
  /** The clients are told how much of these is used, with the numbers: nobody asks for the list, nor anything of the
   *  programs, because one moved. (The windows of one report come one by one: once for them.) */
  function tellUsed(l: [AgentKind, string][]) {
    for (const [k, id] of l) moved.add(`${k}/${id}`);
    if (telling) return;
    telling = setTimeout(() => {
      telling = undefined;
      const l = AGENT_KINDS.flatMap((agent) => listed(agent).filter((s) => moved.has(kid(s))).map((s): UsedNow => ({ agent, id: s.id, key: keyOf(s), usage: usageOf(s) })));
      moved.clear();
      if (l.length) o.used?.(l);
    }, TELL_MS);
    telling.unref?.();
  }
  /** Something was said of how much of a sign-in is used (of one place's every entry). */
  function reported(agent: AgentKind, id: string, info: unknown) {
    const was = shown(agent, id), all = together(agent, id);
    for (const x of all) saving(`${agent}/${x}`, () => poolOf(agent).report(x, info));
    noteWeek(agent, all[0], (info as { rateLimitType?: unknown } | null)?.rateLimitType === "seven_day");
    const five = poolOf(agent).members.find((m) => m.id === all[0])?.five_hour, k = `${agent}/${all[0]}`, had = fives.get(k);
    // (it goes back by a percent now and then: up again from there is no use)
    if (five) { const next = !had || Math.abs(five.resets_at - had.resets) > 3600; if (next || five.utilization > had.used) fives.set(k, { used: five.utilization, resets: five.resets_at, ...(had && five.utilization > 0 ? { rose: Date.now() } : {}) }); }
    if (shown(agent, id) !== was) tellUsed(all.map((x) => [agent, x]));
  }
  const usageOf = (s: AccountSpec) => usedOf(poolOf(s.agent).members.find((m) => m.id === s.id));
  const viewOf = (s: AccountSpec, managed: boolean) => {
    const chats = runningOn(s);
    return { id: s.id, key: keyOf(s), removable: managed && ["ours", "gone", "replaced"].includes(folderOf(s)), inUse: !!chats.length, ...(chats.length && listed(s.agent).length > 1 ? { chats } : {}), usage: usageOf(s) };
  };
  const sized = (k: AgentKind, here: boolean) => { const size = here ? undefined : o.programs?.size?.(k); return size ? { size } : {}; };
  const heard = (): AgentAccounts[] => AGENT_KINDS.map((agent) => {
    const t = there.get(agent);
    if (!t) return { agent, name: agentName(agent), installed: false, managed: true, accounts: [], asking: true };
    return { agent, name: agentName(agent), installed: t.installed, ...sized(agent, t.installed), managed: t.managed, ...waysSaid(agent), accounts: listed(agent).map((s): AccountView => {
      const c = known.get(kid(s)), v = viewOf(s, t.managed);
      return { ...v, signedIn: t.installed && c?.signedIn === true, ...(t.installed && c?.signedIn && c.who ? { who: c.who } : {}), ...(!t.installed || c?.signedIn !== undefined ? {} : c ? { unknown: true } : { asking: true }) };
    }) };
  });
  /** (who is in use changes with the turns: every client hears those anyway; of what's used they're told by report()) */
  const said = (a: AgentKind) => JSON.stringify(heard().find((x) => x.agent === a), (k, v) => (k === "inUse" || k === "chats" || k === "usage" ? undefined : v));
  let behind: Promise<void> | null = null;
  /** Ask the programs again, one round at a time; the clients are told only if something is otherwise than they were
   *  told. */
  function askBehind() {
    const old = (at?: number) => !at || Date.now() - at > BEHIND_MS;
    if (behind || !AGENT_KINDS.some((k) => old(there.get(k)?.at) || (there.get(k)!.installed && listed(k).some((s) => old(known.get(kid(s))?.at))))) return;
    behind = Promise.all(AGENT_KINDS.map(async (k) => {
      const was = said(k);
      if (await lookFor(k)) await Promise.all(listed(k).filter((s) => old(known.get(kid(s))?.at)).map(ask));
      if (said(k) !== was) o.changed?.();
    })).then(() => {}, (e) => log(`[accounts] the programs couldn't be asked: ${(e as NodeJS.ErrnoException)?.code ?? "no code"}`)).finally(() => { behind = null; });
  }

  // ---- how much is used of those no agent here has worked on lately: their programs are asked, one after the other
  let looks = false, stopped = false, look: ReturnType<typeof setTimeout> | undefined;
  async function askWeek(s: AccountSpec, bin: string) {
    const id = kid(s), p = placeOf(s), t = tried.get(id), old = o.limits?.oldMs ?? OLD_MS[s.agent], now = Date.now(), w = weeks.of(id);
    // (Codex says whose they are only when it's asked: once at least)
    if (now - (w?.at ?? 0) < old && (s.agent !== "codex" || w?.of) || (t && now - t.at < old * 2 ** Math.min(t.fails, 5))) return;
    if (known.get(id)?.signedIn === undefined) await ask(s);
    const c = known.get(id);
    const may = () => !stopped && choice.ask && !leaving.has(p) && listed(s.agent).includes(s) && !["gone", "replaced"].includes(folderOf(s)) && known.get(id)?.signedIn === true;
    if (!may() || c?.who === "an API key") return;
    // (Claude Code asks its server for it: not twice within 10 minutes for one account, whatever is pressed)
    if (s.agent === "claude") {
      const last = limitsLast.get(p), whose = poolOf("claude").members.find((m) => m.id === s.id)?.whose;
      if (last && last.whose === whose && Date.now() - last.at < LIMITS_WORK_MS) return;
      limitsLast.set(p, { at: Date.now(), whose });
    }
    const off = new AbortController(), done = (o.limits?.ask ?? askProgram)(s.agent, bin, envOf(s), stateDir, off.signal).catch(() => null);
    asksNow.set(p, { off, done });
    const r = await done;
    asksNow.delete(p);
    // (stopped for another sign-in, say: that one is asked anew)
    if (off.signal.aborted) return;
    const said = !!r?.infos.length;
    for (const x of same(s)) tried.set(kid(x), { at: Date.now(), fails: said ? 0 : (t?.fails ?? 0) + 1, ...(said ? {} : { since: t?.since ?? now }) });
    if (!said || !may()) return;
    // (another account's than before: nothing that was said of that one is this one's)
    if (r!.mark && weeks.marked(id, r!.mark)) for (const x of same(s)) { saving(kid(x), () => poolOf(s.agent).reset(x.id)); fives.delete(kid(x)); paidBy.left(x.agent, x.id); }
    for (const x of r!.infos) reported(s.agent, s.id, x);
    if (r!.mark) weeks.marked(id, r!.mark);
    if (r!.mark) for (const x of same(s)) paidBy.said(x.agent, x.id, r!.mark, !!r!.whole);
  }
  async function askWeeks() {
    if (looks || stopped || !choice.ask) return;
    looks = true;
    try {
      for (const k of AGENT_KINDS) {
        // (of several Claude subscriptions, each is asked above: learn)
        if (k === "claude" && o.programs?.limitsAsync && listed(k).length > 1) continue;
        const f = await o.programs?.findAsync(k);
        // (one given to the host as it started isn't asked: its sign-in isn't the host's)
        if (f && f.how !== "given") for (const s of [...listed(k)]) if (same(s)[0] === s) await askWeek(s, f.bin);
      }
    } catch (e) { log(`[accounts] how much is used couldn't be asked: ${(e as NodeJS.ErrnoException)?.code ?? "no code"}`); }
    finally { looks = false; }
  }
  if (o.programs) {
    const again = (ms: number) => { look = setTimeout(() => void askWeeks().then(() => { if (!stopped) again(o.limits?.everyMs ?? 5 * 60_000); }), ms); look.unref?.(); };
    again(o.limits?.firstMs ?? 60_000);
  }

  // ---- the person's changes, one at a time
  let line: Promise<unknown> = Promise.resolve();
  const inLine = <T>(f: () => Promise<T>): Promise<T> => { const p = line.then(f, f); line = p.catch(() => {}); return p; };
  const refuse = (why: string): never => { throw new AccountError(why); };
  const runningOn = (s: AccountSpec) => { const p = placeOf(s); return [...turnOn].filter(([c, x]) => x === p && o.running?.(c)).map(([c]) => c); };
  /** The program, if the host may change its sign-ins. */
  const mayChange = async (k: AgentKind) => {
    const f = (await o.programs?.findAsync(k)) ?? null;
    if (!f) return refuse(`${agentName(k)} isn't installed here yet: a chat with it offers to install it`);
    if (f.how === "given") return refuse(`${agentName(k)} here was given to Sagebrush when it started: its sign-in isn't Sagebrush's to change`);
  };
  /** What's where the host would have made this sign-in's folder (right in <host>/accounts): the folder it made
   *  ("ours"), nothing ("gone"), a folder it didn't make, or something else, a link say. "listed": the entry's folder is
   *  elsewhere, or it has none. */
  const folderOf = (s: AccountSpec): "listed" | "ours" | "gone" | "theirs" | "replaced" => {
    const d = s.configDir;
    if (!d || dirname(d) !== root || !FOLDER_RE.test(basename(d))) return "listed";
    if (isThere(root) && !isFolder(root)) return "replaced";
    return !isThere(d) ? "gone" : isAccountFolder(d) ? "ours" : isFolder(d) ? "theirs" : "replaced";
  };
  /** One the host made and someone deleted is made again before a program uses it (it would make its own, unmarked). */
  const ready = (s: AccountSpec) => { if (folderOf(s) === "gone") try { mkdirSync(root, { recursive: true, mode: 0o700 }); makeFolder(s.configDir!); } catch (e) { log(`[accounts] the folder of the ${s.agent} sign-in ${s.id} couldn't be made (${(e as NodeJS.ErrnoException).code})`); } };
  const write = (next: AccountSpec[], as = names) => { if (!next.every(isSpec)) refuse("a sign-in's folder has too long a path to be kept: nothing was changed"); writeState(file, ACCOUNTS, { accounts: next, ...as }); names = as; specs = next; saved.accounts = next; };
  // A turn keeps only a random reference. The host's private account state remembers each distinct display string once
  // (what the page's list of sign-ins shows, never a token or an account's id), and whose it was: it outlives a
  // sign-out, and goes with the last sign-in that had it. Only the person's client can ask for it.
  function identityOf(s: AccountSpec) {
    const c = known.get(kid(s)), { identities, signIns } = names;
    if (!c?.signedIn || !c.who) return;
    const id = Object.keys(identities).find((id) => identities[id] === c.who) ?? randomBytes(16).toString("hex"), of = signIns[id] ?? [];
    if (of.includes(kid(s))) return id;
    const next: Names = { identities: { ...identities, [id]: c.who }, signIns: { ...signIns, [id]: [...of, kid(s)] } };
    try { writeState(file, ACCOUNTS, { accounts: saved.accounts, ...next }); }
    catch { log("[accounts] couldn't save the turn's sign-in identity"); return identities[id] && id; }
    names = next;
    return id;
  }
  /** The names without those only this sign-in had (`who`: its name now, for one kept before it was written whose it was). */
  function namesWithout(s: AccountSpec, who?: string): Names {
    const next: Names = { identities: {}, signIns: {} };
    for (const [id, name] of Object.entries(names.identities)) {
      const was = names.signIns[id], of = was?.filter((x) => x !== kid(s)) ?? [];
      if (was ? was.length && !of.length : name === who) continue;
      next.identities[id] = name;
      if (of.length) next.signIns[id] = of;
    }
    return next;
  }
  /** Do `f` while no turn can start on this sign-in; refused if one runs on it. */
  async function leave<T>(s: AccountSpec, f: () => Promise<T>): Promise<T> {
    if (runningOn(s).length) refuse(`"${s.id}" is in use: a chat is working on it now`);
    const p = placeOf(s);
    leaving.add(p);
    try {
      const its = asksNow.get(p);
      if (its) { its.off.abort(); await its.done; }
      if ((await o.endSignIns?.(s.agent, same(s).map((x) => x.id))) === false) refuse(`a terminal still signing in to "${s.id}" couldn't be ended: nothing was changed`);
      return await f();
    } finally { leaving.delete(p); }
  }
  /** Sign out with the program, its idle processes ended first; whatever comes after, it's known to be signed out. */
  async function signedOut(s: AccountSpec) {
    if (folderOf(s) === "replaced") refuse(`the folder of "${s.id}" isn't the one Sagebrush made: nothing was changed`);
    ready(s);
    const all = same(s);
    another(placeOf(s));
    for (const x of all) o.drop?.(x.agent, x.id);
    const done = await o.programs!.signOutAsync(s.agent, envOf(s));
    for (const x of all) forgetKnown(x);
    if (!done) refuse(`${agentName(s.agent)} couldn't sign "${s.id}" out: nothing was changed`);
    const pool = poolOf(s.agent);
    // (whoever signs in here next has limits of their own)
    for (const x of all) { known.set(kid(x), { signedIn: false, at: Date.now() }); saving(kid(x), () => pool.reset(x.id)); weekLeft(kid(x)); }
    o.changed?.();
  }
  /** (its folder's name is random; a hash of it says nothing of where it is) */
  const keyOf = (s: AccountSpec) => createHash("sha256").update(`${s.agent}\0${s.configDir ?? ""}`).digest("hex").slice(0, 16);
  // (kept over a restart: a conversation stays on its subscription, and is told why when it's moved off it. An id that is
  //  another sign-in by now isn't its own. A file that can't be read, or is a newer host's, is left as it is: a host starts
  //  without it)
  const chatsFile = join(stateDir, "chat-accounts.json");
  let keeps = true;
  try {
    for (const c of readState(chatsFile, CHAT_ACCOUNTS).chats) { const s = spec(c.agent, c.id); if (s && keyOf(s) === c.key) { current.set(`${c.agent}/${c.chat}`, c.id); if (c.chosen === true) chosenOn.add(`${c.agent}/${c.chat}`); } }
  } catch (e) { keeps = false; log(`which subscription each conversation is on couldn't be read, and isn't kept: ${(e as Error).message}`); }
  function keepCurrent() {
    if (!keeps) return;
    const chats = [...current].flatMap(([c, id]): Mine[] => { const at = c.indexOf("/"), agent = c.slice(0, at) as AgentKind, s = spec(agent, id); return s ? [{ chat: c.slice(at + 1), agent, id, key: keyOf(s), ...(chosenOn.has(c) ? { chosen: true as const } : {}) }] : []; });
    try { writeState(chatsFile, CHAT_ACCOUNTS, { chats }); } catch (e) { log(`which subscription each conversation is on couldn't be saved: ${(e as Error).message}`); }
  }
  /** `was`: the key of the one the person chose (the verbs always give it: an id alone may be another's by now). */
  const find = (k: AgentKind, id: string, was?: string) => {
    const s = spec(k, id) ?? refuse(`there's no ${agentName(k)} sign-in "${id}" here`);
    if (was !== undefined && was !== keyOf(s)) refuse(`"${id}" is another sign-in now, added under the same name: look again`);
    return s;
  };

  if (o.programs?.limitsAsync) {
    learn(0);
    const t = setInterval(() => { const ago = working() ? 0 : Date.now() - lastTurn; if (ago < DAY_MS) learn(ago < LIMITS_WORK_MS ? LIMITS_WORK_MS - 1000 : LIMITS_DAY_MS - 1000); }, LIMITS_WORK_MS);
    t.unref?.();
  }

  return {
    /** What's chosen for the subscriptions here, changed first by what's given. */
    choice(c: Partial<SubscriptionChoice> = {}): Required<SubscriptionChoice> {
      const to = c.connectors ?? choice.connectors, far = c.remote ?? choice.remote, next: SubscriptionChoice = { ask: c.ask ?? choice.ask, move: c.move ?? choice.move, ...(to === undefined ? {} : { connectors: to }), ...(far === undefined ? {} : { remote: far }) };
      if (next.ask !== choice.ask || next.move !== choice.move || next.connectors !== choice.connectors || next.remote !== choice.remote) {
        writeState(choiceFile, SUBSCRIPTIONS, next);
        choice = next;
        log(`subscriptions: how much each is used is ${next.ask ? "" : "not "}asked, chats ${next.move ? "" : "don't "}move to another while theirs has room${to === undefined ? "" : `, what's connected to their accounts is ${to ? "" : "not "}used`}${far === undefined ? "" : `, Remote Control ${far ? "may" : "can't"} be on in them`}`);
        learn(LIMITS_WORK_MS); o.changed?.();
      }
      return { ...choice, connectors: choice.connectors ?? !inContainer(), remote: choice.remote ?? !inContainer() };
    },
    /** Whether this conversation's turns are known to be paid by the piece, by an API key: not on a subscription, nor while it isn't known. */
    byThePiece(meta: Pick<ChatMeta, "id" | "agent">): boolean {
      const k = meta.agent as AgentKind; if (!AGENT_KINDS.includes(k)) return false;
      const l = listed(k), on = current.get(key(meta as ChatMeta)), s = l.find((x) => x.id === on) ?? (l.length === 1 ? l[0] : undefined), c = s && known.get(`${k}/${s.id}`);
      // (not known since the host's start: asked now, and it holds from the answer on)
      if (s && !c && Date.now() - (paidAsked.get(kid(s)) ?? 0) > 600_000) { paidAsked.set(kid(s), Date.now()); void ask(s).catch(() => {}); }
      return c?.signedIn === true && c.paid === true;
    },
    /** The subscription for this conversation's next turn: always one of its program's (or the default sign-in). */
    account(meta: ChatMeta, /** its provider's filter stopped it, and the person hasn't seen to that: it moves to no other by itself */ stay = false): Account {
      const k = meta.agent as AgentKind, pool = pools.get(k);
      if (!AGENT_KINDS.includes(k)) { turnOn.delete(meta.id); return DEFAULT_ACCOUNT; } // (an open model has no sign-in)
      const on = (s: AccountSpec) => { ready(s); if (current.get(key(meta)) !== s.id) { current.set(key(meta), s.id); chosenOn.delete(key(meta)); keepCurrent(); } turnOn.set(meta.id, placeOf(s)); const c = known.get(kid(s)), sub = c?.paid ? undefined : paidBy.of(k, same(s)[0].id); return { ...toAccount(s), ...(sub ? { sub } : {}) }; };
      // (one with something else, a link say, in its folder's place is no sign-in: no turn runs there)
      const there = listed(k).filter((s) => folderOf(s) !== "replaced"), free = there.filter((s) => !leaving.has(placeOf(s)));
      // (said in the conversation; the message is dropped, so it can be sent again)
      if (!free.length) return refuse(there.length ? `${agentName(k)} is being signed out here: send it again in a moment` : `the folder of ${agentName(k)}'s sign-in here isn't the one it made: remove that sign-in, and add it again`);
      if (!pool) return on(free[0]);
      refreshOld(k);
      lastTurn = Date.now();
      if (k === "claude") learn(LIMITS_WORK_MS);
      const mine = current.get(key(meta)), isFree = (id?: string) => !!id && free.some((s) => s.id === id);
      const may = mayRun(k, key(meta)), usable = (id?: string) => may.some((s) => s.id === id);
      const now = Date.now(), model = k === "claude" ? claudeModel(meta.model) : undefined, cold = now - (overAt.get(meta.id) ?? began) >= CACHE_MS;
      let p: ReturnType<Pool["pick"]> = {}, better = false;
      try {
        reserve(k, pool, meta.id);
        const cur = usable(mine) ? mine : undefined, stays = pool.pick(cur, now, usable, undefined, model);
        p = !choice.move || chosenOn.has(key(meta)) ? stays : pool.pick(cur, now, usable, cold ? MOVE_COLD : MOVE_WARM, model);
        better = cur !== undefined && "id" in stays && stays.id === cur && "id" in p && p.id !== cur;
        if (better && o.holds?.(k, meta.id)) { p = stays; better = false; }
        if (stay && cur !== undefined && usable(cur)) { p = { id: cur }; better = false; }
        // (the pool takes any of its own when it's left with none)
        if ("id" in p && !usable(p.id)) { p = {}; better = false; }
      } catch (e) { log(`the subscription pool couldn't pick: ${(e as Error).message}`); }
      // (none can take a turn now: its own, but never one signed out while another is there, nor one on its way out)
      const kept = usable(mine) ? mine : undefined, next = "next" in p && usable(p.next) ? p.next : undefined;
      // (its own on its way out, or not the folder it was, and nothing it may move to: the message is dropped, as above)
      if (!may.length && mine && spec(k, mine) && !isFree(mine)) return refuse(there.some((s) => s.id === mine) ? `${agentName(k)} is being signed out here: send it again in a moment` : `the folder of ${agentName(k)}'s sign-in here isn't the one it made: remove that sign-in, and add it again`);
      // (its own signed out, and nothing it may move to: it stays, and its program says so)
      const chosen = spec(k, "id" in p ? p.id : kept ?? next ?? may[0]?.id ?? (isFree(mine) ? mine! : free[0].id))!;
      const account = on(chosen);
      if (listed(k).length > 1) {
        account.subscription = { id: chosen.id, identity: identityOf(chosen) };
        // (moved off its own by a sign-out, or by a limit: said in the conversation)
        if (mine && mine !== chosen.id && spec(k, mine) && usable(chosen.id) && (known.get(`${k}/${mine}`)?.signedIn === false || leaving.has(placeOf(spec(k, mine)!)))) account.signedOutFrom = mine;
        const previous = kept && kept !== chosen.id ? pool.members.find((m) => m.id === kept) : undefined;
        if (previous && "id" in p) {
          const nearly = nearlyFull(previous, pool.cost(), now, model);
          if (better) {
            const to = pool.members.find((m) => m.id === chosen.id)!;
            account.betterThan = { id: previous.id, left: 1 - (to.seven_day!.resets_at * 1000 > now ? to.seven_day!.utilization : 0), ...(to.seven_day!.resets_at * 1000 > now ? { resets: to.seven_day!.resets_at * 1000 } : {}) };
            // (what it reread is in its next turn's own usage: so the rule can be measured)
            log(`[accounts] ${meta.id} moves from ${previous.id} to ${chosen.id}: weeks ${[previous, to].map((m) => `${((m.seven_day?.utilization ?? 0) * 100).toFixed(1)}%/${weekScore(m, now)?.toFixed(5)}`).join(" -> ")}, 5 hours ${[previous, to].map((m) => `${((m.five_hour?.utilization ?? 0) * 100).toFixed(1)}%`).join(" -> ")}, its cache ${cold ? "gone" : "there"}`);
          } else if (limitedUntil(previous, now)) account.limitedFrom = previous.id;
          else if (nearly) account.nearlyFrom = { id: previous.id, ...nearly };
        }
      }
      return account;
    },
    /** Whether a new conversation may begin on this sign-in: throws why not. */
    mayBegin(agent: AgentKind, id: string) {
      const s = find(agent, id);
      if (folderOf(s) === "replaced" || known.get(kid(s))?.signedIn === false) refuse(`"${id}" isn't signed in here`);
    },
    /** A new conversation begins on this one, chosen for it, and stays on it while there's room, whatever another's week has
     *  to lose. */
    beginOn(agent: AgentKind, chat: string, id: string) { this.mayBegin(agent, id); current.set(`${agent}/${chat}`, id); chosenOn.add(`${agent}/${chat}`); keepCurrent(); },
    /** What the program said of a subscription's windows (as it says it, any time). */
    report: reported,
    /** When the subscription this turn used has room again, as its program said: the latest reset of what is used up. (A
     *  different subscription may have room sooner) */
    limitReset(meta: ChatMeta): number | undefined {
      const k = meta.agent as AgentKind, id = current.get(key(meta));
      if (!id || !AGENT_KINDS.includes(k)) return;
      const pool = poolOf(k), member = pool.members.find((m) => m.id === id);
      return member && pool.reportedReset(member);
    },
    /** Its turn ended limited by that subscription: marked limited, unless the program already said until when. */
    limited(meta: ChatMeta) {
      const id = current.get(key(meta));
      if (!id || !AGENT_KINDS.includes(meta.agent as AgentKind)) return;
      const pool = poolOf(meta.agent as AgentKind);
      const m = pool.members.find((x) => x.id === id);
      if (!m) return;
      if (!limitedUntil(m)) reported(meta.agent as AgentKind, id, { status: "rejected" });
      log(`the subscription ${id} (${meta.agent}) is limited: the next turns use another while there is one`);
    },
    /** The week of every subscription signed in to here, and of those that were in the last day, with when each number was
     *  heard. Without samples: its program has said nothing of it. */
    weeks(now = Date.now(), /** …of so many days */ days = 1): { now: number; since: number; subs: WeekOf[] } {
      const seen = new Set<string>(), subs: WeekOf[] = [];
      for (const k of AGENT_KINDS) for (const s of listed(k)) {
        const c = known.get(kid(s)), w = weeks.of(kid(s), now, days), p = placeOf(s);
        // (two entries of one folder are one; a key has no weekly limit)
        if (seen.has(p) || c?.who === "an API key" || (!w && c?.signedIn !== true)) continue;
        seen.add(p);
        const u = usageOf(s), t = tried.get(kid(s)), rose = fives.get(kid(s))?.rose;
        subs.push({ agent: k, id: s.id, ...(c?.signedIn && c.who ? { who: c.who } : {}), ...(w?.of ? { of: w.of } : {}), ...(c?.signedIn === false ? { gone: true as const } : u.limited && !u.model ? { limited: u.limited, ...(u.unsaid ? { unsaid: true as const } : {}) } : {}), ...(t?.since !== undefined && t.since > (w?.at ?? 0) ? { failing: t.since } : {}), ...(rose ? { rose } : {}), samples: w?.samples ?? [] });
      }
      for (const g of weeks.gone(now, days)) { const [k, id] = g.sub.split("/"); subs.push({ agent: k as AgentKind, id, ...(g.of ? { of: g.of } : {}), gone: true, samples: g.samples }); }
      return { now, since: weeks.since, subs };
    },
    /** What the numbers in the turns' records stand for: for the person's own clients only. */
    subs: (numbers: Iterable<string>): Record<string, SubSaid> => paidBy.says(numbers),
    /** The host stops: nothing is asked any more. */
    stop() { stopped = true; clearTimeout(look); for (const x of asksNow.values()) x.off.abort(); },
    /** Until when nothing it may run on takes a turn, by what the subscriptions said of their use; null: one does, or nobody knows. */
    usedUpTill(meta: ChatMeta): number | null {
      const k = meta.agent as AgentKind, id = current.get(key(meta));
      if (!id || !AGENT_KINDS.includes(k)) return null;
      const now = Date.now(), may = mayRun(k, key(meta)), l = poolOf(k).members.filter((m) => may.some((s) => s.id === m.id)).map((m) => limitedUntil(m, now) ?? 0);
      return l.length && l.every((t) => t > now) ? Math.min(...l) : null;
    },
    who: (id: string) => Object.hasOwn(names.identities, id) ? names.identities[id] : undefined,
    /** …when a turn of its can run again (ms): now, if another subscription has room. null: its program didn't say until when
     *  this one is limited, and there's no other. One that's only nearly full has room. Asked before `limited` marks it so for a while of our own guessing. */
    freeAt(meta: ChatMeta): number | null {
      const k = meta.agent as AgentKind, id = current.get(key(meta));
      if (!id || !AGENT_KINDS.includes(k)) return null;
      const pool = poolOf(k), mine = together(k, id), now = Date.now(), may = mayRun(k, key(meta));
      const at = pool.members.filter((m) => may.some((s) => s.id === m.id))
        .map((m) => {
          const at = limitedUntil(m, now);
          if (m.limited_until && m.limited_until > now) return Math.max(at ?? now, pool.resetAt(m) ?? Infinity);
          // (a window that's all used, by the numbers alone, holds it till its reset; its own, refused with none, till nobody knows when)
          return at ?? (mine.includes(m.id) ? Infinity : now);
        });
      const first = Math.min(...at);
      return Number.isFinite(first) ? first : null;
    },
    accounts: () => specs.map((a) => ({ ...a })),
    /** Every sign-in's folder, the programs' own too. `made`: by this host, for it. */
    folders: () => AGENT_KINDS.flatMap((k) => [...new Set([...listed(k), own[k]])].map((s) => { const dir = placeOf(s).slice(k.length + 1); return { id: s.id, agent: k, dir, made: s.configDir !== undefined && resolve(s.configDir, "..") === resolve(root) && isAccountFolder(s.configDir) }; })),
    /** The sign-in a conversation is on, with that program. */
    isOn: (k: AgentKind, chat: string) => current.get(`${k}/${chat}`),
    /** A conversation's turn ended: its prompt cache lasts from now. */
    ended(chat: string) { const now = Date.now(); overAt.set(chat, now); lastTurn = now; },
    /** A conversation is gone. */
    forget(chat: string) { turnOn.delete(chat); overAt.delete(chat); for (const k of AGENT_KINDS) chosenOn.delete(`${k}/${chat}`); if (AGENT_KINDS.filter((k) => current.delete(`${k}/${chat}`)).length) keepCurrent(); },

    /** Every program and its sign-ins, each asked now whether it's signed in. */
    async list(): Promise<AgentAccounts[]> {
      return Promise.all(AGENT_KINDS.map(async (agent) => {
        const f = await lookFor(agent), managed = f?.how !== "given";
        const accounts = await Promise.all(listed(agent).map(async (s): Promise<AccountView> => {
          const st: SignInStatus = f ? await ask(s) : { signedIn: false };
          const v = viewOf(s, managed);
          return { id: v.id, key: v.key, signedIn: st.signedIn, ...(st.unknown ? { unknown: true as const } : {}), ...(st.signedIn && st.who ? { who: st.who } : {}), removable: v.removable, inUse: v.inUse, ...(v.chats ? { chats: v.chats } : {}), usage: v.usage };
        }));
        return { agent, name: agentName(agent), installed: !!f, ...sized(agent, !!f), managed, ...waysSaid(agent), accounts };
      }));
    },
    /** The same at once, as last heard (`asking`: not heard yet), and asked again behind it: `changed` when that finds
     *  something else. */
    now(): AgentAccounts[] { askBehind(); return heard(); },
    /** This host has just installed the program: now() says so from here on, and its sign-ins are asked for. */
    installed(k: AgentKind) {
      installs.set(k, (installs.get(k) ?? 0) + 1);
      there.set(k, { installed: true, managed: true, at: Date.now() });
      // (a round at work may be past this program already: another follows it)
      if (behind) void behind.then(askBehind); else askBehind();
    },
    /** A new sign-in, not signed in yet, in a folder of its own. `name`: the person's; its id is made from it. */
    add: (agent: AgentKind, name = ""): Promise<{ id: string }> => inLine(async () => {
      await mayChange(agent);
      const mine = specs.filter((s) => s.agent === agent);
      const now = mine.length ? specs : [...specs, own[agent]];
      if (now.length >= MAX_ACCOUNTS) refuse(`there are ${MAX_ACCOUNTS} sign-ins here, the most that are kept: remove one first`);
      const taken = (id: string) => now.some((s) => s.agent === agent && s.id === id);
      const base = name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[-_]+|[-_]+$/g, "").slice(0, 30) || agent;
      let id = base;
      for (let n = 2; id === DEFAULT_ACCOUNT.id || taken(id); n++) id = `${base}-${n}`;
      const dir = join(root, `${agent}-${randomBytes(8).toString("hex")}`);
      const s: AccountSpec = { id, agent, configDir: dir };
      // (everything that can fail comes before the list is written, which is what adds it)
      if (!isSpec(s)) refuse("Sagebrush's folder has too long a path for another sign-in: nothing was added");
      let first: Pool | null = null;
      if (!pools.has(agent)) try { first = new Pool(join(stateDir, `pool-${agent}.json`), [own[agent].id, id]); first.members[0] = { ...first.members[0], ...alone[agent].members[0] }; } catch (e) { log(`[accounts] pool-${agent}.json can't be read (${(e as Error).name})`); refuse(`what Sagebrush noted of ${agentName(agent)}'s limits can't be read (pool-${agent}.json): nothing was added`); }
      mkdirSync(root, { recursive: true, mode: 0o700 });
      if (!isFolder(root)) refuse("Sagebrush's folder for sign-ins isn't a folder of its own: nothing was added");
      try { makeFolder(dir); write([...now, s]); } catch (e) { try { if (isAccountFolder(dir)) rmSync(dir, { recursive: true }); } catch {} throw e; }
      known.set(kid(s), { signedIn: false, at: Date.now() });
      const pool = pools.get(agent);
      if (pool) saving(kid(s), () => pool.add(id));
      // (written now: what was only in memory till here, a limit of the computer's own, outlives a restart from here on)
      else { pools.set(agent, first!); saving(kid(s), () => first!.save()); }
      log(`[accounts] added the ${agent} sign-in ${id}`);
      o.changed?.();
      return { id };
    }),
    /** Signed out, with the program's own sign-out. */
    signOut: (agent: AgentKind, id: string, was?: string): Promise<void> => inLine(async () => {
      const s = find(agent, id, was);
      await mayChange(agent);
      await leave(s, () => signedOut(s));
      log(`[accounts] signed the ${agent} sign-in ${id} out`);
    }),
    /** Signed out, off the list, its names forgotten, and its folder deleted (`folderLeft`: that couldn't be done). */
    remove: (agent: AgentKind, id: string, was?: string): Promise<{ folderLeft: boolean }> => inLine(async () => {
      const s = find(agent, id, was);
      await mayChange(agent);
      const at = folderOf(s);
      if (at === "listed" || at === "theirs") refuse(`"${id}" wasn't added here: only a sign-in added here can be removed`);
      let folderLeft = false;
      const who = known.get(kid(s))?.who;
      await leave(s, async () => {
        // (with something else in its folder's place there's nothing of this sign-in to sign out, or delete; and another
        //  entry of the same folder goes on using it)
        const only = same(s).length === 1;
        if (at !== "replaced" && only) await signedOut(s);
        // (off the list first: a crash here leaves a folder nothing uses, never an entry without one)
        write(specs.filter((x) => x !== s), namesWithout(s, who));
        forgetKnown(s);
        for (const [c, x] of [...current]) if (x === id && c.startsWith(`${agent}/`)) current.delete(c);
        keepCurrent();
        const pool = pools.get(agent);
        weekLeft(kid(s));
        if (specs.some((x) => x.agent === agent)) saving(kid(s), () => pool!.remove(id)); else pools.delete(agent);
        try { if (only && folderOf(s) === "ours") rmSync(s.configDir!, { recursive: true, force: true }); } catch { folderLeft = true; }
      });
      log(`[accounts] removed the ${agent} sign-in ${id}${folderLeft ? "; its folder couldn't be deleted" : ""}`);
      o.changed?.();
      return { folderLeft };
    }),
    /** What a terminal on this host runs to sign this one in, or null (no such sign-in, or not the host's to change). For
     *  the host's own terminal only: never in an answer. */
    signIn(agent: AgentKind, id: string, way?: string): { argv: string[]; env: Record<string, string> } | null {
      const s = spec(agent, id);
      if (!s || leaving.has(placeOf(s)) || folderOf(s) === "replaced" || (o.programs?.find(agent)?.how ?? "given") === "given") return null;
      if (way !== undefined && !waysOf(agent)?.some((w) => w === way)) return null;
      const argv = o.programs!.signInCommand(agent, way as SignInWay | undefined);
      if (argv) ready(s);
      return argv && { argv, env: envOf(s) };
    },
    /** Its turn ended with its program saying that it isn't signed in: asked now, so the next turn takes another sign-in
     *  if there's one, and the clients see it. */
    signedOut(meta: ChatMeta) {
      const id = current.get(key(meta)), s = id && AGENT_KINDS.includes(meta.agent as AgentKind) ? spec(meta.agent as AgentKind, id) : undefined;
      if (s && o.programs) void ask(s).then(() => o.changed?.());
    },
    /** A sign-in terminal ended: ask again now, and tell the clients. It may be signed in with another account than before:
     *  Codex's processes, which keep the one before in memory, are let go (one in a turn once that ends), at once, for the
     *  person's next message may come before the answer, or the program can't say. Claude Code reads it again by itself.
     *  True: it's signed in. */
    async refresh(agent: AgentKind, id: string): Promise<boolean> {
      const s = spec(agent, id);
      // (what's being asked now may be of the account before)
      if (s) { asksNow.get(placeOf(s))?.off.abort(); for (const x of same(s)) tried.delete(kid(x)); }
      // (one that was signed in stays so if the program can't say; any other may be by now, so it isn't passed over)
      if (s) another(placeOf(s));
      if (s) { for (const x of same(s)) { const c = known.get(kid(x)); forgetKnown(x); if (c?.signedIn) known.set(kid(x), { signedIn: true, ...(c.paid ? { paid: true } : {}), at: 0 }); if (agent === "codex") o.drop?.(x.agent, x.id); } }
      const now = s ? await ask(s) : null;
      if (s && now) for (const y of same(s)) usedBy(y, now, true);
      if (s && now?.signedIn && agent === "claude") { limitsOf.delete(placeOf(s)); learn(LIMITS_WORK_MS); }
      o.changed?.();
      return now?.signedIn === true;
    },
  };
}
export type AccountChoice = ReturnType<typeof accountChoice>;
