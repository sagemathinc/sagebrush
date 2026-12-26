// The Agents page: who is in a project, as this page has it from the person's hosts, and which of them one agent can write to.
// That itself is the hosts' to say (host/src/messages/messages.ts): both have a name, both are in the project, and they are
// on one computer or on two that work together.
import { calledTag, projectNames } from "../project-names";
import { linkOf, ourHosts } from "./host-live";
import { hostAgents } from "./state";

export type Agent = { chat: string; title: string; handle?: string; host: { id: string; name: string; state: "on" | "wait" | "off" }; running: boolean; waiting: boolean; /** when it was last written in; Infinity: no message sent yet */ updated: number };
/** The agents on hosts that are in a project, by their name. (One not made on its host yet too.) */
export function agentsIn(project: string): Agent[] {
  return (hostAgents?.hosts() ?? []).flatMap((h) => h.chats.filter((c) => c.tags?.includes(project)).map((c) => { const handle = hostAgents!.agentIn(c.id)?.handle; return { chat: c.id, title: c.title, ...(handle ? { handle } : {}), host: { id: h.id, name: h.name, state: h.state }, running: c.running, waiting: c.waiting, updated: c.updated }; }));
}
/** A project's coordinator, as the person chose it: null: none was. here: that agent. gone: it left the project, was
 *  removed or has no name, so there's none (as its hosts have it: host/src/global/coordinator.ts). Neither: not known now. */
export function coordinatorOf(project: string): { host: string; chat: string; name: string; here?: true; gone?: true } | null {
  const c = projectNames().find((p) => p.id === project)?.coordinator;
  if (!c) return null;
  // (an empty chat isn't in the lists, and is there all the same)
  const a = hostAgents?.agentIn(c.chat), on = hostAgents?.hosts().find((h) => h.id === c.host)?.state === "on";
  return { ...c, ...(a?.handle && a.tags.includes(project) ? { here: true as const } : a || on ? { gone: true as const } : {}) };
}
/** The hosts one works with now, by id, as it says; null: it can't say. */
export async function worksWith(host: string): Promise<Set<string> | null> {
  const r = ourHosts()?.find((h) => h.id === host), c = r && linkOf(r).client;
  if (!c) return null;
  try { const l = (await c.call("peer.list", {}, 4000)).result as { on?: boolean; relay?: boolean; hosts?: { id: string }[] } | undefined; return new Set(l?.on === true && l.relay === true && Array.isArray(l.hosts) ? l.hosts.map((h) => String(h?.id)) : []); } catch { return null; }
}
/** What an agent just put in a project can do there now, in a few words. */
export async function nowIn(chat: string, project: string): Promise<string> {
  const all = agentsIn(project), me = all.find((a) => a.chat === chat), P = calledTag(project);
  if (!me?.handle) return "Without a name it neither gets messages nor sends any: its ⋯, then Project…, gives it one.";
  const there = all.filter((a) => a.chat !== chat && a.handle && a.updated !== Infinity);
  if (!there.length) return "No other agent there has a name, so there's nobody to write to yet.";
  const later = me.updated === Infinity ? "From its first message on it can" : "It can now", far = there.filter((a) => a.host.id !== me.host.id), its = far.length ? await worksWith(me.host.id) : null;
  const near = there.filter((a) => a.host.id === me.host.id || its?.has(a.host.id)), off = there.filter((a) => !near.includes(a)), hosts = [...new Set(off.map((a) => a.host.name))].join(" and ");
  if (hostAgents?.about(chat)?.agent === "Open model") return `${near.length === 1 ? `@${near[0].handle}` : near.length ? `${near.length} agents there` : "None of the others"} can write to it now. An open model can't write to other agents.`;
  // (its host didn't say which others it works with)
  if (far.length && !its) return `${later} write to the agents of ${P} on ${me.host.name}, and to those on other computers that work with it.`;
  if (!off.length) return `${later} write to ${near.length === 1 ? `@${near[0].handle}, and @${near[0].handle} to it` : `the ${near.length} agents of ${P}, and they to it`}.`;
  return `${near.length ? `${later} write to ${near.length} of the ${there.length} other agents there` : "It can write to none of the others yet"}: ${me.host.name} doesn't work with ${hosts} now.`;
}
