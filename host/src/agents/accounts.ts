// Which subscription a conversation's turn runs on. The person may sign in to several (several Claude or ChatGPT
// subscriptions, each with its own config folder); the pool (../pool.ts) picks one before each turn:
//   - one Pool per agent program, of that program's subscriptions; with none listed, the program's own default sign-in;
//   - sticky per conversation (switching loses the prompt cache), as pool.ts's pick() decides;
//   - a turn that ends limited by its subscription marks it limited (until its window resets: five hours when the
//     program didn't say), so the next turn moves to another;
//   - when none can take a turn now, the conversation keeps its own (the turn then says why).
// The list is the host's accounts.json (a versioned state file): [{id, agent, configDir?}].
import { join } from "node:path";
import type { ChatMeta } from "../chats/log.ts";
import { Pool } from "../pool.ts";
import { readState, type StateFormat } from "../state-file.ts";
import { AGENT_KINDS, type AgentKind } from "./programs.ts";
import type { Account } from "./turn.ts";

export type AccountSpec = { id: string; agent: AgentKind; configDir?: string };
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const isSpec = (a: any): a is AccountSpec => !!a && typeof a === "object" && ID_RE.test(a.id) && AGENT_KINDS.includes(a.agent)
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
  const current = new Map<string, string>();
  const spec = (k: AgentKind, id: string) => specs.find((a) => a.agent === k && a.id === id);
  const toAccount = (s: AccountSpec): Account => ({ id: s.id, ...(s.configDir ? { configDir: s.configDir } : {}) });
  return {
    /** The subscription for this conversation's next turn. */
    account(meta: ChatMeta): Account {
      const pool = pools.get(meta.agent);
      if (!pool) return DEFAULT_ACCOUNT;
      const p = pool.pick(current.get(meta.id));
      const id = "id" in p ? p.id : current.get(meta.id) ?? pool.members[0].id;
      current.set(meta.id, id);
      return toAccount(spec(meta.agent, id)!);
    },
    /** Its turn ended limited by that subscription. */
    limited(meta: ChatMeta) {
      const pool = pools.get(meta.agent), id = current.get(meta.id);
      if (!pool || !id) return;
      pool.report(id, { status: "rejected" });
      log(`the subscription ${id} (${meta.agent}) is limited: the next turns use another while there is one`);
    },
    accounts: () => specs.map((a) => ({ ...a })),
  };
}
export type AccountChoice = ReturnType<typeof accountChoice>;
