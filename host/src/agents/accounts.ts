// The Claude Code and Codex sign-ins of this host, and which one a conversation's turn runs on. The person may have
// several (several Claude or ChatGPT subscriptions, each with its own config folder); the pool (../pool.ts) picks one
// before each turn:
//   - one Pool per agent program, of that program's subscriptions; with none listed, the program's own default sign-in;
//   - only among those not known to be signed out (all of them when none is signed in: the turn then says why). What's
//     known is asked again in the background, never while a turn waits;
//   - sticky per conversation (switching loses the prompt cache), as pool.ts's pick() decides;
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
//   - an added one has a folder of its own, <host>/accounts/<agent>-<random> (0700): its name is only its id, so a name
//     used again never finds an older one's files. The first one added lists the default sign-in too, in the same write:
//     adding never takes the computer's own out of use;
//   - signing in is the program's own, in a terminal on the host: signIn() says what to run. The caller gives an agent
//     and an id, never a program, a flag, a folder or a variable;
//   - signing out, or removing, ends the subscription's idle processes too (a process keeps its sign-in in memory), and
//     is refused while a turn runs on it;
//   - removing deletes only a folder the host made, and only once the program has signed out: on a Mac the secret may be
//     in the keychain, where deleting the folder would leave it.
// No credential, folder or program output is ever in an answer or the log: a view has the id, whether it's signed in and
// who as (programs.ts readStatus, which makes that text itself), and errors are this file's own sentences.
import { randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, rmdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ChatMeta } from "../chats/log.ts";
import { Pool } from "../pool.ts";
import { readState, type StateFormat, writeState } from "../state-file.ts";
import { AGENT_KINDS, agentName, type AgentKind, type AgentPrograms, type SignInStatus } from "./programs.ts";
import type { Account } from "./turn.ts";

export type AccountSpec = { id: string; agent: AgentKind; configDir?: string };
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const MAX_ACCOUNTS = 32;
const isSpec = (a: any): a is AccountSpec => !!a && typeof a === "object" && typeof a.id === "string" && ID_RE.test(a.id) && AGENT_KINDS.includes(a.agent)
  && (a.configDir === undefined || (typeof a.configDir === "string" && a.configDir.length > 0 && a.configDir.length <= 1024 && !a.configDir.includes("\0")));
export const ACCOUNTS: StateFormat<{ accounts: AccountSpec[] }> = {
  name: "accounts",
  version: 1,
  initial: () => ({ accounts: [] }),
  check(d: any) {
    if (!d || !Array.isArray(d.accounts) || d.accounts.length > MAX_ACCOUNTS || !d.accounts.every(isSpec)) throw new Error("accounts: a list of {id, agent, configDir?}");
    if (new Set(d.accounts.map((a: AccountSpec) => `${a.agent}/${a.id}`)).size !== d.accounts.length) throw new Error("accounts: an id is listed twice");
    return d;
  },
};

export const DEFAULT_ACCOUNT: Account = { id: "default" };
/** The name of a folder the host makes for an added sign-in (own.ts knows it as the host's by the same form). */
export const ACCOUNT_FOLDER_RE = /^(claude|codex)-[0-9a-f]{16}$/;
/** What's known of a sign-in is asked again after this long: signed in, and not. */
const ASK_IN_MS = 10 * 60_000, ASK_OUT_MS = 60_000;

/** A sign-in as the person's clients see it. */
export type AccountView = { id: string; signedIn: boolean; who?: string; removable: boolean; inUse: boolean };
/** A program and its sign-ins. `managed`: false for a program given as the host started (SB_CLAUDE, SB_CODEX), whose
 *  sign-in isn't the host's to change. */
export type AgentAccounts = { agent: AgentKind; name: string; installed: boolean; managed: boolean; accounts: AccountView[] };
/** A refusal in the host's own words: the only errors a client is told as they are. */
export class AccountError extends Error {}

export type AccountsOptions = {
  /** the programs, for their sign-in status and sign-out; without them nothing can be listed or changed */
  programs?: Pick<AgentPrograms, "find" | "statusAsync" | "signOutAsync" | "signInCommand">;
  /** whether a conversation's turn runs now */
  running?: (chat: string) => boolean;
  /** end the program's processes on this sign-in (one still in a turn ends with it) */
  drop?: (agent: AgentKind, id: string) => void;
  /** the list, or a sign-in, changed */
  changed?: () => void;
};

export function accountChoice(stateDir: string, log: (s: string) => void = () => {}, o: AccountsOptions = {}) {
  const file = join(stateDir, "accounts.json"), root = join(stateDir, "accounts");
  let specs = readState(file, ACCOUNTS).accounts;
  const pools = new Map<AgentKind, Pool>();
  for (const k of AGENT_KINDS) {
    const ids = specs.filter((a) => a.agent === k).map((a) => a.id);
    if (ids.length) pools.set(k, new Pool(join(stateDir, `pool-${k}.json`), ids));
  }
  // (a conversation's subscription, per program: a conversation switched to the other program never carries one over)
  const current = new Map<string, string>();
  const key = (meta: ChatMeta) => `${meta.agent}/${meta.id}`;
  const spec = (k: AgentKind, id: string) => specs.find((a) => a.agent === k && a.id === id);
  const toAccount = (s: AccountSpec): Account => ({ id: s.id, ...(s.configDir ? { configDir: s.configDir } : {}) });
  /** The one variable that makes the program use this sign-in's folder. */
  const envOf = (s: AccountSpec): Record<string, string> => (s.configDir ? (s.agent === "codex" ? { CODEX_HOME: s.configDir } : { CLAUDE_CONFIG_DIR: s.configDir }) : {});
  /** The pool's file not written: said in the log, never a throw (a turn's ending must go on). */
  const saving = (what: string, f: () => void) => { try { f(); } catch (e) { log(`the subscription pool couldn't be saved (${what}): ${(e as Error).message}`); } };

  // ---- signed in or not, as last heard
  type Known = { signedIn: boolean; at: number };
  const known = new Map<string, Known>(), asking = new Map<string, Promise<SignInStatus>>();
  const kid = (s: AccountSpec) => `${s.agent}/${s.id}`;
  /** Being signed out or removed: no new turn starts on it. */
  const leaving = new Set<string>();
  /** Ask the program (one question at a time per sign-in). An answer about one changed meanwhile isn't kept. */
  function ask(s: AccountSpec): Promise<SignInStatus> {
    const id = kid(s), have = asking.get(id);
    if (have) return have;
    const p = (async () => {
      let st: SignInStatus = { signedIn: false };
      try { if (o.programs) st = await o.programs.statusAsync(s.agent, envOf(s)); } catch {}
      if (asking.get(id) === p) {
        asking.delete(id);
        if (specs.includes(s)) known.set(id, { signedIn: st.signedIn, at: Date.now() });
      }
      return st;
    })();
    asking.set(id, p);
    return p;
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

  // ---- the person's changes, one at a time
  let line: Promise<unknown> = Promise.resolve();
  const inLine = <T>(f: () => Promise<T>): Promise<T> => { const p = line.then(f, f); line = p.catch(() => {}); return p; };
  const refuse = (why: string): never => { throw new AccountError(why); };
  const inUse = (s: AccountSpec) => [...current].some(([c, id]) => id === s.id && c.startsWith(`${s.agent}/`) && !!o.running?.(c.slice(s.agent.length + 1)));
  /** The program, if the host may change its sign-ins. */
  const mayChange = (k: AgentKind) => {
    const f = o.programs?.find(k) ?? null;
    if (!f) return refuse(`${agentName(k)} isn't installed on this host yet: the first chat with it installs it`);
    if (f.how === "given") return refuse(`${agentName(k)} here was given to the host when it started: its sign-in isn't the host's to change`);
  };
  /** A folder the host made for a sign-in: right in <host>/accounts, by its name's form. */
  const isOurs = (s: AccountSpec) => !!s.configDir && dirname(s.configDir) === root && ACCOUNT_FOLDER_RE.test(s.configDir.slice(root.length + 1));
  const realFolder = (p: string) => { try { return lstatSync(p).isDirectory(); } catch { return false; } };
  const write = (next: AccountSpec[]) => { writeState(file, ACCOUNTS, { accounts: next }); specs = next; };
  /** Sign out with the program; the processes on it end first, and again after (a turn may have started one meanwhile). */
  async function signedOut(s: AccountSpec) {
    if (inUse(s)) refuse(`"${s.id}" is in use: a chat is working on it now`);
    leaving.add(kid(s));
    try {
      o.drop?.(s.agent, s.id);
      if (!(await o.programs!.signOutAsync(s.agent, envOf(s)))) refuse(`${agentName(s.agent)} couldn't sign "${s.id}" out: nothing was changed`);
    } finally { leaving.delete(kid(s)); o.drop?.(s.agent, s.id); forgetKnown(s); }
  }
  const find = (k: AgentKind, id: string) => spec(k, id) ?? refuse(`there's no ${agentName(k)} sign-in "${id}" on this host`);

  return {
    /** The subscription for this conversation's next turn: always one of its program's (or the default sign-in). */
    account(meta: ChatMeta): Account {
      const k = meta.agent as AgentKind, pool = pools.get(k); // (an open model has no pool: the default)
      if (!pool) { if (AGENT_KINDS.includes(k)) current.set(key(meta), DEFAULT_ACCOUNT.id); return DEFAULT_ACCOUNT; }
      refreshOld(k);
      const mine = current.get(key(meta)), member = (id?: string) => !!id && pool.members.some((m) => m.id === id);
      const usable = (id: string) => known.get(`${k}/${id}`)?.signedIn !== false && !leaving.has(`${k}/${id}`);
      let p: ReturnType<Pool["pick"]> = {};
      try { p = pool.pick(member(mine) ? mine : undefined, Date.now(), usable); } catch (e) { log(`the subscription pool couldn't pick: ${(e as Error).message}`); }
      // (none can take a turn now: its own, but never one signed out or on its way out while another is there)
      const own = member(mine) && usable(mine!) ? mine : undefined, next = "next" in p && member(p.next) ? p.next : undefined;
      const id = "id" in p && member(p.id) ? p.id : own ?? next ?? pool.members[0].id;
      current.set(key(meta), id);
      return toAccount(spec(k, id)!);
    },
    /** What the program said of a subscription's windows (as it says it, any time). */
    report(agent: AgentKind, id: string, info: unknown) {
      const pool = pools.get(agent);
      if (pool) saving(`${agent}/${id}`, () => pool.report(id, info));
    },
    /** Its turn ended limited by that subscription: marked limited, unless the program already said until when. */
    limited(meta: ChatMeta) {
      const pool = pools.get(meta.agent as AgentKind), id = current.get(key(meta));
      if (!pool || !id) return;
      const m = pool.members.find((x) => x.id === id);
      if (!m) return;
      if (!(m.limited_until && m.limited_until > Date.now())) saving(`${meta.agent}/${id}`, () => pool.report(id, { status: "rejected" }));
      log(`the subscription ${id} (${meta.agent}) is limited: the next turns use another while there is one`);
    },
    accounts: () => specs.map((a) => ({ ...a })),
    /** A conversation is gone. */
    forget(chat: string) { for (const k of AGENT_KINDS) current.delete(`${k}/${chat}`); },

    /** Every program and its sign-ins, each asked now whether it's signed in. */
    async list(): Promise<AgentAccounts[]> {
      return Promise.all(AGENT_KINDS.map(async (agent) => {
        const f = o.programs?.find(agent) ?? null, managed = f?.how !== "given";
        const mine = specs.filter((s) => s.agent === agent), all = mine.length ? mine : [{ id: DEFAULT_ACCOUNT.id, agent }];
        const accounts = await Promise.all(all.map(async (s): Promise<AccountView> => {
          const st = f ? await ask(s) : { signedIn: false };
          return { id: s.id, signedIn: st.signedIn, ...(st.signedIn && st.who ? { who: st.who } : {}), removable: managed && isOurs(s), inUse: inUse(s) };
        }));
        return { agent, name: agentName(agent), installed: !!f, managed, accounts };
      }));
    },
    /** A new sign-in, not signed in yet, in a folder of its own. `name`: the person's; its id is made from it. */
    add: (agent: AgentKind, name = ""): Promise<{ id: string }> => inLine(async () => {
      mayChange(agent);
      const mine = specs.filter((s) => s.agent === agent);
      const now = mine.length ? specs : [...specs, { id: DEFAULT_ACCOUNT.id, agent }];
      if (now.length >= MAX_ACCOUNTS) refuse(`this host has ${MAX_ACCOUNTS} sign-ins, the most it keeps: remove one first`);
      const taken = (id: string) => now.some((s) => s.agent === agent && s.id === id);
      const base = name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[-_]+|[-_]+$/g, "").slice(0, 30) || agent;
      let id = base;
      for (let n = 2; id === DEFAULT_ACCOUNT.id || taken(id); n++) id = `${base}-${n}`;
      const dir = join(root, `${agent}-${randomBytes(8).toString("hex")}`);
      mkdirSync(root, { recursive: true, mode: 0o700 });
      if (!realFolder(root)) refuse("the host's folder for sign-ins isn't a folder of its own: nothing was added");
      mkdirSync(dir, { mode: 0o700 });
      const s: AccountSpec = { id, agent, configDir: dir };
      try { write([...now, s]); } catch (e) { try { rmdirSync(dir); } catch {} throw e; }
      known.set(kid(s), { signedIn: false, at: Date.now() });
      const pool = pools.get(agent);
      if (pool) saving(kid(s), () => pool.add(id)); else pools.set(agent, new Pool(join(stateDir, `pool-${agent}.json`), specs.filter((x) => x.agent === agent).map((x) => x.id)));
      log(`[accounts] added the ${agent} sign-in ${id}`);
      o.changed?.();
      return { id };
    }),
    /** Signed out, with the program's own sign-out. */
    signOut: (agent: AgentKind, id: string): Promise<void> => inLine(async () => {
      const s = spec(agent, id) ?? (id === DEFAULT_ACCOUNT.id && !pools.has(agent) ? { id, agent } : find(agent, id));
      mayChange(agent);
      await signedOut(s);
      // (whoever signs in here next has limits of their own)
      const pool = pools.get(agent);
      if (pool) { known.set(kid(s), { signedIn: false, at: Date.now() }); saving(kid(s), () => { pool.remove(id); pool.add(id); }); }
      log(`[accounts] signed the ${agent} sign-in ${id} out`);
      o.changed?.();
    }),
    /** Signed out, off the list, and its folder deleted. */
    remove: (agent: AgentKind, id: string): Promise<void> => inLine(async () => {
      const s = find(agent, id);
      mayChange(agent);
      if (!isOurs(s)) refuse(`"${id}" wasn't added here: only a sign-in added here can be removed`);
      await signedOut(s);
      // (a turn that started on it while the program signed out: it stays until that ends)
      if (inUse(s)) refuse(`"${id}" was signed out, but a chat began working on it: remove it once that's done`);
      // (off the list first: a crash here leaves a folder nothing uses, never an entry without one)
      write(specs.filter((x) => x !== s));
      forgetKnown(s);
      for (const [c, x] of [...current]) if (x === id && c.startsWith(`${agent}/`)) current.delete(c);
      const pool = pools.get(agent);
      if (specs.some((x) => x.agent === agent)) saving(kid(s), () => pool!.remove(id)); else pools.delete(agent);
      let left = "";
      try { if (realFolder(root) && realFolder(s.configDir!)) rmSync(s.configDir!, { recursive: true, force: true }); } catch { left = "; its folder couldn't be deleted"; }
      log(`[accounts] removed the ${agent} sign-in ${id}${left}`);
      o.changed?.();
    }),
    /** What a terminal on this host runs to sign this one in, or null (no such sign-in, or not the host's to change). For
     *  the host's own terminal only: never in an answer. */
    signIn(agent: AgentKind, id: string): { argv: string[]; env: Record<string, string> } | null {
      const s = spec(agent, id) ?? (id === DEFAULT_ACCOUNT.id && !pools.has(agent) ? { id, agent } : undefined);
      if (!s || leaving.has(kid(s)) || (o.programs?.find(agent)?.how ?? "given") === "given") return null;
      const argv = o.programs!.signInCommand(agent);
      return argv && { argv, env: envOf(s) };
    },
    /** A sign-in terminal ended: ask again now, and tell the clients. */
    async refresh(agent: AgentKind, id: string): Promise<void> {
      const s = spec(agent, id);
      if (s) { forgetKnown(s); await ask(s); }
      o.changed?.();
    },
  };
}
export type AccountChoice = ReturnType<typeof accountChoice>;
