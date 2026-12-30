// The Agents page: who is in a project, as this page has it from the person's hosts, and which of them one agent can write to.
// That itself is the hosts' to say (host/src/messages/messages.ts): both have a name, both are in the project, and they are
// on one computer or on two that work together.
import type { Thread } from "../../workspace/agent-chat/events";
import type { EndKind } from "../../workspace/agent-chat/turn-end";
import { calledTag, projectNames } from "../project-names";
import { hooks } from "./hooks";
import { linkOf, ourHosts } from "./host-live";
import { ago } from "./questions";
import { hostAgents } from "./state";
import { stoppedHere, stopWords } from "./stopped";

export type Activity = { running: boolean; waiting: boolean; updated: number; questions: { id?: string; text: string }[]; /** how its last turn ended, if not well */ stopped?: { kind: EndKind; says: string; at: number; again?: number } | null };

export function localActivity(t: Thread, running: boolean): Activity {
  const turn = t.entries.findLast((e) => e.kind === "turn");
  const asks = turn && !turn.outcome && !turn.away ? Object.values(turn.attention ?? {}).filter((a) => a.state === "open") : [];
  return { running, stopped: running ? null : stoppedHere(t), waiting: !!asks.length, questions: asks.map((a) => ({ text: a.title })), updated: (running ? turn?.started : turn?.finished) ?? 0 };
}

/** How an agent is, in a word or two, and a line on it: what it asks the person, what it was told as it stopped, or what
 *  its host (`chat`: whose agent) says of wake-ups that haven't reached it. `holds`: something holds those. */
export function activity(a: Activity, off: boolean, chat = "") {
  const past = (at: number) => { const t = ago(at); return t === "just now" ? t : `${t} ago`; };
  const q = a.questions.find((x) => x.id) ?? a.questions[0];
  const last = Number.isFinite(a.updated) && a.updated > 0 ? past(a.updated) : "", when = last && `, last active ${last}`;
  const stop = off || a.waiting || a.running ? null : a.stopped, wait = off || a.waiting || stop?.says || !chat ? null : hooks.wakesWait(chat);
  const status = off ? "offline" + when : a.waiting ? "waiting for you" : a.running ? "running" : stop ? stopWords(stop, stop.at > 0 ? `, ${past(stop.at)}` : "") : last ? "idle" + when : "not started", line = off ? "" : a.waiting ? q?.text ?? "" : stop?.says ? `“${stop.says}”` : wait?.words ?? "";
  return { status, line, holds: !!wait?.holds, stopped: !!stop, question: !off && a.waiting ? q?.id : undefined, tip: [status, line].filter(Boolean).join("\n") };
}

export type Agent = Activity & { chat: string; title: string; handle?: string; host: { id: string; name: string; state: "on" | "wait" | "off" } };
/** The agents on hosts that are in a project: all their hosts have in it, as list_agents says them to the agents there, also
 *  those with an empty chat, which the list leaves out. (One not made on its host yet too.) */
export function agentsIn(project: string): Agent[] {
  return (hostAgents?.hosts(true) ?? []).flatMap((h) => h.chats.filter((c) => c.tags?.includes(project)).map((c) => ({ ...c, chat: c.id, host: { id: h.id, name: h.name, state: h.state } })));
}
/** A project's coordinator, as the person chose it: null: none was. here: that agent. gone: it left the project, was
 *  removed or has no name, so there's none (as its hosts have it: host/src/global/coordinator.ts). Neither: not known now. */
export function coordinatorOf(project: string, hosts = hostAgents?.hosts()): { host: string; chat: string; name: string; here?: true; gone?: true } | null {
  const c = projectNames().find((p) => p.id === project)?.coordinator;
  if (!c) return null;
  // (an empty chat isn't in the lists, and is there all the same)
  const a = hostAgents?.agentIn(c.chat), on = hosts?.find((h) => h.id === c.host)?.state === "on";
  return { ...c, ...(a?.handle && a.tags.includes(project) ? { here: true as const } : a || on ? { gone: true as const } : {}) };
}
/** The hosts one works with now, by id, as it says; null: it can't say. */
export async function worksWith(host: string): Promise<Set<string> | null> {
  const r = ourHosts()?.find((h) => h.id === host), c = r && linkOf(r).client;
  if (!c) return null;
  try { const l = (await c.call("peer.list", {}, 4000)).result as { on?: boolean; relay?: boolean; hosts?: { id: string }[] } | undefined; return new Set(l?.on === true && l.relay === true && Array.isArray(l.hosts) ? l.hosts.map((h) => String(h?.id)) : []); } catch { return null; }
}
/** Whether an open model answers there: it gets messages, and can write none. */
export const openModel = (chat: string) => hostAgents?.label(chat)?.agent === "Open model";
/** What an agent just put in a project can do there now, in a few words. */
export async function nowIn(chat: string, project: string): Promise<string> {
  const all = agentsIn(project), me = all.find((a) => a.chat === chat), P = calledTag(project);
  if (!me) return "";
  // (a host from before every agent had a name)
  if (!me.handle && me.updated !== Infinity) return `It has no name for messages yet, so it neither gets nor sends any: its ⋯, then Name and project…, gives it one.`;
  const there = all.filter((a) => a.chat !== chat && a.handle && a.updated !== Infinity);
  if (!there.length) return "No other agent is there yet, so there's nobody to write to.";
  const later = me.updated === Infinity ? "From its first message on it can" : "It can now", far = there.filter((a) => a.host.id !== me.host.id), its = far.length ? await worksWith(me.host.id) : null;
  const near = there.filter((a) => a.host.id === me.host.id || its?.has(a.host.id)), off = there.filter((a) => !near.includes(a)), hosts = [...new Set(off.map((a) => a.host.name))].join(" and ");
  if (openModel(chat)) return `${near.length === 1 ? `@${near[0].handle}` : near.length ? `${near.length} agents there` : "None of the others"} can write to it now. An open model can't write to other agents.`;
  // (its host didn't say which others it works with)
  if (far.length && !its) return `${later} write to the agents of ${P} on ${me.host.name}, and to those on other hosts that work with it.`;
  if (!off.length) return `${later} write to ${near.length === 1 ? `@${near[0].handle}, and @${near[0].handle} to it` : `the ${near.length} agents of ${P}, and they to it`}.`;
  return `${near.length ? `${later} write to ${near.length} of the ${there.length} other agents there` : "It can write to none of the others yet"}: ${me.host.name} doesn't work with ${hosts} now.`;
}
