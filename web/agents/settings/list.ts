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
  /** the chat shown, if it's this browser's own; its id; what its agent may do or use, to open. None: null */
  thread: Thread | null; chat: string | null;
  mayUse: { host: boolean; open: () => void } | null;
  /** the window an open model is chosen in, with its key: for the chat shown, else for a new one. null: its chat has one,
   *  or is on a computer */
  openModel: (() => void) | null;
  /** the account has a list of browsers and a recovery code now */
  recovery: boolean;
  /** brings the chat list and the account's menu in sight */
  side: () => void;
  addHost: () => void;
};
const shown = (e: Element | null): e is HTMLElement => e instanceof HTMLElement && !e.hidden && e.getClientRects().length > 0;
/** The account's menu, open at one of its lines: the person presses it. */
function accountAt(line: RegExp, side: () => void) {
  const b = document.querySelector<HTMLElement>(".sbacct-btn");
  if (!b) return;
  side();
  if (b.getAttribute("aria-expanded") !== "true") b.click();
  lines().find((x) => line.test(x.textContent ?? ""))?.focus();
}
const lines = () => [...document.querySelectorAll<HTMLElement>(".sbacct-menu [role=menuitem]")];

/** `here`: those in the Settings window itself, which go to their own place in it. */
export function allSettings(here: Setting[], { hosts, hostAgents, hostPanel, menu, thread, chat: id, mayUse, openModel, recovery, side, addHost }: Live): Setting[] {
  const l = [...here];
  // ---- the computers'
  for (const r of hosts) {
    const at = (view: Parameters<HostAgents["panel"]>[1], name: string, also: string, where = `${r.name}, Details`) => l.push({ name, where, also: `computer host machine ${also}`, go: () => hostAgents?.panel(r.id, view) });
    if (!hostAgents) break;
    at("wakes", "Wakes a day", "agents wake-ups wakeups limit budget maximum often start themselves automatically watches sensors schedules cost money usage");
    at("paid-wakes", "Wakes a day for each paid chat", "limit budget openrouter model cost money raise maximum");
    at("pause", "Pause all wake-ups", "stop wakes watches sensors schedules automatic resume quiet");
    at("agents", "Agents may read each other's chats", "permission private allow");
    at("hold", "Hold agents' messages to each other", "pause stop send permission write");
    at("message-limit", "Messages a day from each other computer", "limit maximum raise more agents wait send");
    at("hosts", "Works with your other computers", "hosts share notes board together connect");
    at("browsers", "Paired browsers", "remove browser phone device access devices");
    at("forget", "Forget a computer", "this remove delete unpair disconnect");
    at("signins", "Sign-ins", "claude code codex account login log sign out subscription switch", r.name);
    at("updates", "Version and updates", "upgrade update install new program", r.name);
    for (const b of hostPanel) l.push({ name: b.label.replace(/…$/, ""), where: r.name, also: "computer host notes remember forget", go: () => b.run(r.id) });
  }
  // ---- the chat's shown, a new one too
  const on = id === null ? null : hostAgents?.agentIn(id), its = on ? `“${on.title}”, this chat` : "This chat";
  if (id !== null) {
    if (on) l.push({ name: "Agent and model", where: its, also: "thinking effort level claude codex open openrouter api keys opus sonnet faster smarter cheaper", go: () => hostAgents!.settings(id) });
    const line = document.querySelector("#agent-opts .om-line");
    if (!on && shown(line)) l.push({ name: "Model settings", where: its, also: "thinking temperature steps web search api keys privacy training context openrouter effort", go: () => line.click() });
    if (mayUse?.host) l.push({ name: "What it may do", where: its, also: "permission permissions mode allow agent read change write files folders ask safe", go: mayUse.open });
    else if (mayUse) l.push({ name: "What it may use", where: its, also: "permission permissions allow agent read change write files folders places access memory board", go: mayUse.open });
    // (a line of the chat's own ⋯ menu: pressed there, for what it opens stands in the chat list)
    const row = () => document.querySelector<HTMLElement>(`#threads .thread[data-thread="${CSS.escape(id)}"]`), inMenu = (what: RegExp) => {
      side();
      row()?.parentElement?.querySelector<HTMLElement>(".thread-more")?.click();
      [...document.querySelectorAll<HTMLElement>(".tmenu button")].find((b) => what.test(b.textContent ?? ""))?.click();
    };
    const listed = !!row()?.getClientRects().length && !!row()!.parentElement?.querySelector(".thread-more");
    if (listed) l.push({ name: "Rename this chat", where: its, also: "title name call label agent", go: () => inMenu(/^Rename$/) });
    const t = thread ?? (hostAgents?.about(id) ? hostAgents.here(id) : null), tags = menu.filter((m) => /^Name and tags/.test(m.label));
    if (t) for (const m of tags) if (!!m.host === !!on && (m.shows?.(t) ?? true)) l.push({ name: "Name and tags", where: its, also: "agent handle messages write to each other", go: () => m.run(t) });
    // (with projects it's a line of that menu, by another name)
    if (!tags.length && listed && on) l.push({ name: "Name and project", where: its, also: "agent handle messages tags group", go: () => inMenu(/^Name and project/) });
    else if (!tags.length && listed) l.push({ name: "Project", where: its, also: "projects group", go: () => inMenu(/^Project/) });
  }
  if (openModel) l.push({ name: "Open model and its API key", where: id === null ? "A new chat in this browser" : its, also: "openrouter keys token own endpoint provider llm add change enter", go: openModel });
  // ---- the account's, those its menu has now
  for (const [re, name, also] of [[/^Account/, "Account", "email address id name profile"], [/^Sync and storage/, "Sync and storage", "cloud space quota files offline"], [/^Browsers and recovery/, "Browsers and recovery", "recovery code devices encryption keys password lost"], [/^Sign out everywhere/, "Sign out everywhere", "log logout devices sessions security"], [/^Sign out$/, "Sign out", "log logout leave"], [/^Delete account/, "Delete account", "remove close erase"]] as const)
    if ((name !== "Browsers and recovery" || recovery) && lines().some((x) => re.test(x.textContent ?? ""))) l.push({ name, where: "Your account's menu", also, go: () => accountAt(re, side) });
  if (hostAgents) l.push({ name: "Add a computer", where: "Your computers", also: "host machine pair connect install another new laptop server", go: addHost });
  for (const [sel, name, also] of [["#usage-btn", "Usage and cost", "money spent tokens limits subscription price bill"], ["#side-memory", "Memory", "notes remember forget what agents know"], ["#activity-btn", "Activity", "running now watches sensors schedules jobs terminals approve"]] as const) {
    const b = document.querySelector(sel);
    if (b instanceof HTMLElement && !b.hidden) l.push({ name, where: "The sidebar", also, go: () => b.click() });
  }
  const help = document.getElementById("side-help");
  if (help) l.push({ name: "Help", where: "The sidebar", also: "docs documentation manual", go: () => { side(); if (help.checkVisibility()) help.focus(); else help.click(); } });
  return l;
}
