// The Agents page: who is in a project, as this page has it from the person's hosts, and which of them one agent can write to.
// That itself is the hosts' to say (host/src/messages/messages.ts): both have a name, both are in the project, and they are
// on one computer or on two that work together.
import type { Thread } from "../../workspace/agent-chat/events";
import { againAt, END_ROW, type EndKind, hereEnd, sentence } from "../../workspace/agent-chat/turn-end";
import { calledTag, projectNames } from "../project-names";
import { hooks } from "./hooks";
import { linkOf, ourHosts } from "./host-live";
import { ago } from "./questions";
import { hostAgents } from "./state";

/** Use the turn's own time. A title edit or a new question can change updated. */
const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const date = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
export type Activity = {
  running: boolean; waiting: boolean; updated: number; activeSince?: number; lastReply?: string; wakes?: string[];
  questions: { id?: string; text: string }[];
  stopped?: { kind: EndKind; says: string; /** when it goes on by itself */ again?: number } | null;
};

/** How the last turn of an agent in this browser ended, if not well, nor by the person's Stop. */
export function stoppedHere(t: Thread): { kind: EndKind; says: string; at: number; again?: number } | null {
  const turn = t.entries.findLast((e) => e.kind === "turn");
  return turn && turn.outcome === "error" && !turn.retried && !turn.away && turn.cut?.by !== "person" ? { kind: turn.error ? hereEnd(turn.error.code, turn.error.message) : "unknown" as const, says: sentence(turn.error?.message), at: turn.finished ?? turn.started } : null;
}
/** …said of it anywhere but in its chat. */
export const stopWords = (s: { kind: EndKind; again?: number }, when = "") => `Stopped: ${END_ROW[s.kind]}${when}${s.again ? `. ${goesOn(s.again)}` : ""}`;
export const goesOn = (at: number) => `It goes on by itself ${againAt(at)}`;

export function localActivity(t: Thread, running: boolean): Activity {
  const turn = t.entries.findLast((e) => e.kind === "turn");
  const asks = turn && !turn.outcome && !turn.away ? Object.values(turn.attention ?? {}).filter((a) => a.state === "open") : [];
  const reply = !running && turn?.parts.findLast((p) => p.kind === "message" && p.text.trim());
  const activeSince = running ? turn?.started : turn?.finished;
  return { running, stopped: running ? null : stoppedHere(t), waiting: !!asks.length, questions: asks.map((a) => ({ text: a.title })), activeSince, updated: activeSince ?? 0,
    lastReply: reply && reply.kind === "message" ? reply.text.trim().split(/[\r\n]/, 1)[0].slice(0, 180) : undefined, wakes: [] };
}

/** `chat`: whose it is, for what its host says of wake-ups that haven't reached it: that stands in its line, unless it asks
 *  the person something (`holds`: something holds them). */
export function activity(a: Activity, off: boolean, chat = "") {
  const q = a.questions.find((x) => x.id) ?? a.questions[0];
  const at = a.activeSince && new Date(a.activeSince), today = new Date();
  const since = at && Number.isFinite(at.getTime()) ? ` since ${at.toDateString() === today.toDateString() ? "" : at.getFullYear() === today.getFullYear() ? date.format(at) + ", " : at.toLocaleDateString() + ", "}${time.format(at)}` : "";
  const last = Number.isFinite(a.updated) && a.updated > 0 ? ago(a.updated) : "";
  const when = last ? `, last active ${last}${last === "just now" ? "" : " ago"}` : "";
  const status = off ? "not connected" + when : a.waiting ? "waiting for you" : a.running ? "running" + since
    : a.stopped ? stopWords(a.stopped, since.replace(" since", ",")).replace("S", "s")
    : since ? "idle" + since : !last || a.wakes ? "not started" : "idle" + when;
  const wait = off || a.waiting || !chat ? null : hooks.wakesWait(chat);
  const line = off ? "" : a.waiting ? q?.text ?? "" : a.stopped?.says && !a.running ? `“${a.stopped.says}”` : wait ? wait.words : a.running ? "" : a.lastReply ?? "";
  const wake = off ? "" : !a.wakes ? "wake sources unknown" : a.wakes.length ? "wakes on " + a.wakes.join(", ") : "nothing wakes it: write to it";
  return { status, line, holds: !!wait?.holds, wake, question: !off && a.waiting ? q?.id : undefined, tip: [status, line, wake].filter(Boolean).join("\n") };
}

export type Agent = Activity & { chat: string; title: string; handle?: string; host: { id: string; name: string; state: "on" | "wait" | "off" } };
/** The agents on hosts that are in a project: all their hosts have in it, as list_agents says them to the agents there, also
 *  those with an empty chat, which the list leaves out. (One not made on its host yet too.) */
export function agentsIn(project: string): Agent[] {
  return (hostAgents?.hosts(true) ?? []).flatMap((h) => h.chats.filter((c) => c.tags?.includes(project)).map((c) => ({ ...c, chat: c.id, host: { id: h.id, name: h.name, state: h.state } })));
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
  if (!me) return "";
  // (a host from before every agent had a name)
  if (!me.handle && me.updated !== Infinity) return `It has no name for messages yet, so it neither gets nor sends any: its ⋯, then Name and project…, gives it one.`;
  const there = all.filter((a) => a.chat !== chat && a.handle && a.updated !== Infinity);
  if (!there.length) return "No other agent is there yet, so there's nobody to write to.";
  const later = me.updated === Infinity ? "From its first message on it can" : "It can now", far = there.filter((a) => a.host.id !== me.host.id), its = far.length ? await worksWith(me.host.id) : null;
  const near = there.filter((a) => a.host.id === me.host.id || its?.has(a.host.id)), off = there.filter((a) => !near.includes(a)), hosts = [...new Set(off.map((a) => a.host.name))].join(" and ");
  if (hostAgents?.about(chat)?.agent === "Open model") return `${near.length === 1 ? `@${near[0].handle}` : near.length ? `${near.length} agents there` : "None of the others"} can write to it now. An open model can't write to other agents.`;
  // (its host didn't say which others it works with)
  if (far.length && !its) return `${later} write to the agents of ${P} on ${me.host.name}, and to those on other computers that work with it.`;
  if (!off.length) return `${later} write to ${near.length === 1 ? `@${near[0].handle}, and @${near[0].handle} to it` : `the ${near.length} agents of ${P}, and they to it`}.`;
  return `${near.length ? `${later} write to ${near.length} of the ${there.length} other agents there` : "It can write to none of the others yet"}: ${me.host.name} doesn't work with ${hosts} now.`;
}
