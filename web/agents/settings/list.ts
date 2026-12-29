// Every setting there is now, with the way to it: this browser's, the account's, each computer's, the chat's shown. A new
// setting gets its line here (test-settings-find.mjs asks for plain words people use). Going there opens the place it
// stands in, at it; nothing is changed by going.
import type { HostRecord } from "../../workspace/hostlink/hosts";
import type { SideMenuItem, HostButton } from "../page/hooks";
import type { HostAgents } from "../page/state";
import type { Thread } from "../../workspace/agent-chat/events";
import type { Setting } from "./find";

/** What the page has now (page/settings.ts): this file is one of its own, fetched when Settings is first opened. */
export type Live = {
  /** the computers this browser is paired with; none while nobody is known to be signed in */
  hosts: HostRecord[];
  hostAgents: HostAgents | null;
  hostPanel: HostButton[]; menu: SideMenuItem[];
  /** the chat shown, if it's this browser's own; its id */
  thread: Thread | null; chat: string;
  addHost: () => void;
};
const shown = (e: Element | null): e is HTMLElement => e instanceof HTMLElement && !e.hidden && e.getClientRects().length > 0;
/** The account's menu, open at one of its lines: the person presses it. */
function accountAt(line: RegExp) {
  const b = document.querySelector<HTMLElement>(".sbacct-btn");
  if (!b) return;
  if (b.getAttribute("aria-expanded") !== "true") b.click();
  lines().find((x) => line.test(x.textContent ?? ""))?.focus();
}
const lines = () => [...document.querySelectorAll<HTMLElement>(".sbacct-menu [role=menuitem]")];

/** `here`: those in the Settings window itself, which go to their own place in it. */
export function allSettings(here: Setting[], { hosts, hostAgents, hostPanel, menu, thread, chat: id, addHost }: Live): Setting[] {
  const l = [...here];
  // ---- the computers'
  for (const r of hosts) {
    const at = (view: Parameters<HostAgents["panel"]>[1], name: string, also: string, where = `${r.name}, Details`) => l.push({ name, where, also: `computer host machine ${also}`, go: () => hostAgents?.panel(r.id, view) });
    if (!hostAgents) break;
    at("wakes", "Wakes a day", "agents wake-ups wakeups limit budget maximum often start themselves automatically watches sensors schedules cost money usage");
    at("paid-wakes", "Wakes a day for each paid chat", "limit budget openrouter model cost money raise maximum");
    at("wakes", "Pause all wake-ups", "stop wakes watches sensors schedules automatic resume quiet");
    at("agents", "Agents may read each other's chats", "permission private allow");
    at("agents", "Hold agents' messages to each other", "pause stop send permission write");
    at("details", "Works with your other hosts", "computers share notes board together connect");
    at("details", "Paired browsers", "remove browser phone device access devices");
    at("details", "Forget this host", "remove delete computer unpair disconnect");
    at("signins", "Sign-ins", "claude code codex account login log sign out subscription switch", r.name);
    at("updates", "Version and updates", "upgrade update install new program", r.name);
    for (const b of hostPanel) l.push({ name: b.label.replace(/…$/, ""), where: r.name, also: "computer host notes remember forget", go: () => b.run(r.id) });
  }
  // ---- the chat's shown
  const on = hostAgents?.about(id), its = on ? `“${on.title}”, this chat` : "This chat";
  if (on) l.push({ name: "Agent, model and thinking", where: its, also: "effort level claude codex open openrouter opus sonnet permission mode folder faster smarter cheaper temperature key", go: () => hostAgents!.settings(id) });
  const line = document.querySelector("#agent-opts .om-line");
  if (!on && shown(line)) l.push({ name: "Model settings", where: its, also: "thinking temperature steps web search key privacy training context openrouter agent effort", go: () => line.click() });
  const plus = document.getElementById("attach-add");
  if (shown(plus)) l.push({ name: "What this chat's agent may use", where: "+ by the message box", also: "permission permissions allow files folders places read change write access memory board ask safe", go: () => plus.click() });
  const t = thread ?? (on ? hostAgents!.here(id) : null);
  if (t) for (const m of menu) if (/^Name and tags/.test(m.label) && !!m.host === !!on && (m.shows?.(t) ?? true)) l.push({ name: "Name and tags", where: its, also: "rename agent label call handle", go: () => m.run(t) });
  // (with projects it's a line of the chat's own menu, by another name: pressed there)
  const more = menu.some((m) => /^Name and tags/.test(m.label)) ? null : document.querySelector(`#threads .thread[data-thread="${CSS.escape(id)}"]`)?.parentElement?.querySelector<HTMLElement>(".thread-more");
  const inMenu = () => { more!.click(); [...document.querySelectorAll<HTMLElement>(".tmenu button")].find((b) => /^(Name and project|Project)/.test(b.textContent ?? ""))?.click(); };
  if (more && on) l.push({ name: "Name and project", where: its, also: "rename agent label call handle tags group", go: inMenu });
  else if (more) l.push({ name: "Project", where: its, also: "projects group", go: inMenu });
  // ---- the account's, those its menu has now
  for (const [re, name, also] of [[/^Account/, "Account", "email address id name profile"], [/^Sync and storage/, "Sync and storage", "cloud space quota files offline"], [/^Browsers and recovery/, "Browsers and recovery", "recovery code devices encryption keys password lost"], [/^Sign out everywhere/, "Sign out everywhere", "log logout devices sessions security"], [/^Sign out$/, "Sign out", "log logout leave"], [/^Delete account/, "Delete account", "remove close erase"]] as const)
    if (lines().some((x) => re.test(x.textContent ?? ""))) l.push({ name, where: "Your account's menu", also, go: () => accountAt(re) });
  if (hostAgents) l.push({ name: "Add a host", where: "Your hosts", also: "computer machine pair connect install another new laptop server", go: addHost });
  for (const [sel, name, also] of [["#usage-btn", "Usage and cost", "money spent tokens limits subscription price bill"], ["#side-memory", "Memory", "notes remember forget what agents know"], ["#activity-btn", "Activity", "running now watches sensors schedules jobs terminals approve"]] as const) {
    const b = document.querySelector(sel);
    if (b instanceof HTMLElement && !b.hidden) l.push({ name, where: "The sidebar", also, go: () => b.click() });
  }
  return l;
}
