// The verbs of the host's Claude Code and Codex sign-ins (agents/accounts.ts), for the person's clients; a peer host
// can't call them, and no agent has a tool for them.
//   accounts.list {}                  -> {agents: [{agent, name, installed, size?, managed, ways?, accounts: [{id, key, signedIn, unknown?, who?, removable, inUse}]}]}
//                                       (usage {five?, week?: {used 0..1, resets}, limited?, at?}, times in ms: how much of it is used, as last
//                                       reported (pool.ts usedOf); {}: nothing yet. An older host has no such field, an older page passes it by)
//                                       (size: not installed: how many bytes installing it downloads;
//                                       unknown: the program couldn't say whether it's signed in; never told as signed out)
//   host.facts {}                     -> {agents: [as accounts.list, each and each sign-in with asking?, unknown?], devices, left, chain?: [as device.list], ends: true, its: true, container?: true}
//                                       (container: it says that it runs in one. Nothing may be looser for that)
//                                       all a host's own window shows, at once: the sign-ins as last heard (asking: not
//                                       yet), asked again behind the answer. accounts.list waits for the programs
//   accounts.choice {ask?, move?, connectors?, remote?} -> {ask, move, connectors, remote}   (what's chosen for the subscriptions here, changed first by what's given. ask:
//                                       Claude Code and Codex are asked how much each is used, on until turned off; move: a chat goes to
//                                       another one while its own has room, off until turned on; connectors: agents get what the person
//                                       connected to their Claude and ChatGPT accounts, on until turned off, and in a container off until
//                                       turned on, from each agent's next turn; remote: Claude Code's Remote Control may be on in the agents here, the
//                                       same. An older host has no such verb, or no such field)
//   accounts.who {identity}           -> {who?} (a past turn, even after sign-out, till that sign-in is removed)
//   accounts.add {agent, name?}       -> {id}               (not signed in yet: that's done in a terminal on the host)
//   accounts.signout {agent, id, key} -> {signedOut: true}
//   accounts.remove {agent, id, key}  -> {removed: true, folderLeft?: true}    (signed out, and its folder deleted; folderLeft: it
//                                       couldn't be)
// `key` (of the list): the sign-in the person chose; another one under the same name since is refused, so a call sent
// again never signs out, or deletes, a newer one.
// After a change, or when something is otherwise than last heard, every client is told accounts.changed {} (nothing in it: a client asks for the list again).
// When only how much of some is used changed: accounts.used {accounts: [{agent, id, key, usage}]}, which has it all: nothing is asked for it.
// No answer has a credential, a folder or a program's output. An error that isn't one of the host's own refusals is told
// without its words (they may name a folder); the log has its code.
import { AccountError, type AccountChoice } from "../agents/accounts.ts";
import { AGENT_KINDS, type AgentKind } from "../agents/programs.ts";
import { ERR } from "../protocol.ts";
import { inContainer } from "../release/advice.ts";
import { obj, str, VerbError, type CallContext, type VerbTable } from "../verbs.ts";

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

export function registerAccountVerbs(t: VerbTable, accounts: Pick<AccountChoice, "who" | "list" | "now" | "add" | "signOut" | "remove" | "choice">, log: (s: string) => void = () => {}, devices: (ctx: CallContext) => { devices: unknown[] } = () => ({ devices: [] })) {
  const told = async <T>(what: string, f: () => Promise<T>): Promise<T> => {
    try { return await f(); } catch (e) {
      if (e instanceof AccountError) throw new VerbError(ERR.NOT_ALLOWED, e.message);
      log(`[accounts] ${what} failed (${String((e as NodeJS.ErrnoException)?.code ?? "no code").slice(0, 40)})`);
      throw new VerbError(ERR.INTERNAL, "Sagebrush couldn't do that: its log says more");
    }
  };
  t.register({ name: "accounts.who", params: (raw) => str(only(raw, "identity"), "identity", { max: 32 }), handler: (id) => ({ who: accounts.who(id) }) });
  t.register({ name: "accounts.list", params: (raw) => (only(raw), {}), handler: () => told("the list", async () => ({ agents: await accounts.list() })) });
  t.register({ name: "host.facts", params: (raw) => (only(raw), {}), handler: (_p, ctx) => told("Sagebrush's facts", async () => ({ agents: accounts.now(), ...devices(ctx), ends: true, its: true, ...(inContainer() ? { container: true } : {}) })) });
  t.register({
    name: "accounts.choice",
    params: (raw) => { const o = only(raw, "ask", "move", "connectors", "remote"); for (const k of ["ask", "move", "connectors", "remote"]) if (o[k] !== undefined && typeof o[k] !== "boolean") throw new VerbError(ERR.BAD_PARAMS, `${k}: true or false`); return o as { ask?: boolean; move?: boolean; connectors?: boolean; remote?: boolean }; },
    handler: (c) => told("the choice for the subscriptions", async () => accounts.choice(c)),
  });
  t.register({
    name: "accounts.add",
    params: (raw) => { const o = only(raw, "agent", "name"); return { agent: agentOf(o), name: str(o, "name", { max: 100, def: "" }) }; },
    handler: (p) => told(`adding a ${p.agent} sign-in`, () => accounts.add(p.agent, p.name)),
  });
  t.register({ name: "accounts.signout", params: one, handler: (p) => told(`signing ${p.agent} out`, async () => { await accounts.signOut(p.agent, p.id, p.key); return { signedOut: true }; }) });
  t.register({ name: "accounts.remove", params: one, handler: (p) => told(`removing a ${p.agent} sign-in`, async () => ({ removed: true, ...((await accounts.remove(p.agent, p.id, p.key)).folderLeft ? { folderLeft: true } : {}) })) });
}
