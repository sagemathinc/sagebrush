// The verbs of the host's Claude Code and Codex sign-ins (agents/accounts.ts), for the person's clients; a peer host
// can't call them, and no agent has a tool for them.
//   accounts.list {}                  -> {agents: [{agent, name, installed, managed, accounts: [{id, key, signedIn, unknown?, who?, removable, inUse}]}]}
//                                       (unknown: the program couldn't say whether it's signed in; never told as signed out)
//   accounts.add {agent, name?}       -> {id}               (not signed in yet: that's done in a terminal on the host)
//   accounts.signout {agent, id, key} -> {signedOut: true}
//   accounts.remove {agent, id, key}  -> {removed: true, folderLeft?: true}    (signed out, and its folder deleted; folderLeft: it
//                                       couldn't be)
// `key` (of the list): the sign-in the person chose; another one under the same name since is refused, so a call sent
// again never signs out, or deletes, a newer one.
// After a change every client is told accounts.changed {} (nothing in it: a client asks for the list again).
// No answer has a credential, a folder or a program's output. An error that isn't one of the host's own refusals is told
// without its words (they may name a folder); the log has its code.
import { AccountError, type AccountChoice } from "../agents/accounts.ts";
import { AGENT_KINDS, type AgentKind } from "../agents/programs.ts";
import { ERR } from "../protocol.ts";
import { obj, str, VerbError, type VerbTable } from "../verbs.ts";

const only = (raw: unknown, ...fields: string[]) => {
  const o = obj(raw);
  for (const k of Object.keys(o)) if (!fields.includes(k)) throw new VerbError(ERR.BAD_PARAMS, `there's no field ${k.slice(0, 40)}`);
  return o;
};
const agentOf = (o: Record<string, unknown>): AgentKind => {
  if (!AGENT_KINDS.includes(o.agent as AgentKind)) throw new VerbError(ERR.BAD_PARAMS, `agent: ${AGENT_KINDS.join(" or ")}`);
  return o.agent as AgentKind;
};
const one = (raw: unknown) => { const o = only(raw, "agent", "id", "key"); return { agent: agentOf(o), id: str(o, "id", { max: 64 }), key: str(o, "key", { max: 64 }) }; };

export function registerAccountVerbs(t: VerbTable, accounts: Pick<AccountChoice, "list" | "add" | "signOut" | "remove">, log: (s: string) => void = () => {}) {
  const told = async <T>(what: string, f: () => Promise<T>): Promise<T> => {
    try { return await f(); } catch (e) {
      if (e instanceof AccountError) throw new VerbError(ERR.NOT_ALLOWED, e.message);
      log(`[accounts] ${what} failed (${String((e as NodeJS.ErrnoException)?.code ?? "no code").slice(0, 40)})`);
      throw new VerbError(ERR.INTERNAL, "the host couldn't do that: its log says more");
    }
  };
  t.register({ name: "accounts.list", params: (raw) => (only(raw), {}), handler: () => told("the list", async () => ({ agents: await accounts.list() })) });
  t.register({
    name: "accounts.add",
    params: (raw) => { const o = only(raw, "agent", "name"); return { agent: agentOf(o), name: str(o, "name", { max: 100, def: "" }) }; },
    handler: (p) => told(`adding a ${p.agent} sign-in`, () => accounts.add(p.agent, p.name)),
  });
  t.register({ name: "accounts.signout", params: one, handler: (p) => told(`signing ${p.agent} out`, async () => { await accounts.signOut(p.agent, p.id, p.key); return { signedOut: true }; }) });
  t.register({ name: "accounts.remove", params: one, handler: (p) => told(`removing a ${p.agent} sign-in`, async () => ({ removed: true, ...((await accounts.remove(p.agent, p.id, p.key)).folderLeft ? { folderLeft: true } : {}) })) });
}
