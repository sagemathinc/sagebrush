// Which subscription a conversation's turn runs on. The person may sign in to several (several Claude or ChatGPT
// subscriptions, each with its own config folder); the pool (../pool.ts) picks one before each turn:
//   - one Pool per agent program, of that program's subscriptions; with none listed, the program's own default sign-in;
//   - sticky per conversation (switching loses the prompt cache), as pool.ts's pick() decides;
//   - what each program reports of a subscription's windows (Claude Code's rate_limit_event, Codex's
//     account/rateLimits/updated) goes to its pool as it comes (report()), so a limit's real reset is kept;
//   - a turn that ends limited by its subscription marks it limited, if the program didn't already say until when
//     (then five hours), so the next turn moves to another;
//   - when none can take a turn now, the conversation keeps its own (the turn then says why);
//   - a conversation switched to another program gets that program's subscription, never the other's;
//   - the pool's file failing to be written is logged, never a throw into a turn's ending.
// The list is the host's accounts.json (a versioned state file): [{id, agent, configDir?}].
import { join } from "node:path";
import type { ChatMeta } from "../chats/log.ts";
import { Pool } from "../pool.ts";
import { readState, type StateFormat } from "../state-file.ts";
import { AGENT_KINDS, type AgentKind } from "./programs.ts";
import type { Account } from "./turn.ts";

export type AccountSpec = { id: string; agent: AgentKind; configDir?: string };
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const isSpec = (a: any): a is AccountSpec => !!a && typeof a === "object" && typeof a.id === "string" && ID_RE.test(a.id) && AGENT_KINDS.includes(a.agent)
  && (a.configDir === undefined || (typeof a.configDir === "string" && a.configDir.length > 0 && a.configDir.length <= 1024 && !a.configDir.includes("\0")));
export const ACCOUNTS: StateFormat<{ accounts: AccountSpec[] }> = {
  name: "accounts",
  version: 1,
  initial: () => ({ accounts: [] }),
  check(d: any) {
    if (!d || !Array.isArray(d.accounts) || d.accounts.length > 32 || !d.accounts.every(isSpec)) throw new Error("accounts: a list of {id, agent, configDir?}");
    if (new Set(d.accounts.map((a: AccountSpec) => `${a.agent}/${a.id}`)).size !== d.accounts.length) throw new Error("accounts: an id is listed twice");
    return d;
  },
};

export const DEFAULT_ACCOUNT: Account = { id: "default" };

export function accountChoice(stateDir: string, log: (s: string) => void = () => {}) {
  const specs = readState(join(stateDir, "accounts.json"), ACCOUNTS).accounts;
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
  /** The pool's file not written: said in the log, never a throw (a turn's ending must go on). */
  const saving = (what: string, f: () => void) => { try { f(); } catch (e) { log(`the subscription pool couldn't be saved (${what}): ${(e as Error).message}`); } };
  return {
    /** The subscription for this conversation's next turn: always one of its program's (or the default sign-in). */
    account(meta: ChatMeta): Account {
      const pool = pools.get(meta.agent as AgentKind); // (an open model has no pool: the default)
      if (!pool) return DEFAULT_ACCOUNT;
      const mine = current.get(key(meta)), member = (id?: string) => !!id && pool.members.some((m) => m.id === id);
      let p: ReturnType<Pool["pick"]> = {};
      try { p = pool.pick(member(mine) ? mine : undefined); } catch (e) { log(`the subscription pool couldn't pick: ${(e as Error).message}`); }
      const id = "id" in p && member(p.id) ? p.id : member(mine) ? mine! : pool.members[0].id;
      current.set(key(meta), id);
      return toAccount(spec(meta.agent as AgentKind, id)!);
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
      if (!(m?.limited_until && m.limited_until > Date.now())) saving(`${meta.agent}/${id}`, () => pool.report(id, { status: "rejected" }));
      log(`the subscription ${id} (${meta.agent}) is limited: the next turns use another while there is one`);
    },
    accounts: () => specs.map((a) => ({ ...a })),
  };
}
export type AccountChoice = ReturnType<typeof accountChoice>;
