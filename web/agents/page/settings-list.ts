// Every setting there is now, with the way to it: this browser's, the account's, each computer's, the chat's shown. A new
// setting gets its line here (test-settings-find.mjs asks for plain words people use). Going there opens the place it
// stands in, at it; nothing is changed by going.
import { hostRecords } from "../../workspace/hostlink/hosts";
import { hostsHidden } from "../../workspace/hostlink/sign-out";
import { openHostsDialog } from "./hosts";
import { hooks } from "./hooks";
import type { Setting } from "./settings-find";
import { state } from "./session";
import { hostAgents } from "./state";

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
export function allSettings(here: Setting[]): Setting[] {
  const l = [...here];
  // ---- the computers'
  for (const r of hostsHidden() ? [] : hostRecords()) {
    const at = (view: Parameters<NonNullable<typeof hostAgents>["panel"]>[1], name: string, also: string, where = `${r.name}, Details`) => l.push({ name, where, also: `computer host machine ${also}`, go: () => hostAgents?.panel(r.id, view) });
    if (!hostAgents) break;
    at("wakes", "Wakes a day", "agents wake-ups wakeups limit budget maximum often start themselves automatically watches sensors schedules cost money usage");
    at("wakes", "Pause all wake-ups", "stop wakes watches sensors schedules automatic resume quiet");
    at("agents", "Agents may read each other's chats", "permission private allow");
    at("agents", "Hold agents' messages to each other", "pause stop send permission write");
    at("details", "Works with your other hosts", "computers share notes board together connect");
    at("details", "Paired browsers", "remove browser phone device access devices");
    at("details", "Forget this host", "remove delete computer unpair disconnect");
    at("signins", "Sign-ins", "claude code codex account login log sign out subscription switch", r.name);
    at("updates", "Version and updates", "upgrade update install new program", r.name);
    for (const b of hooks.hostPanel) l.push({ name: b.label.replace(/…$/, ""), where: r.name, also: "computer host notes remember forget", go: () => b.run(r.id) });
  }
  // ---- the chat's shown
  const id = state.current, on = hostAgents?.about(id), its = on ? `“${on.title}”, this chat` : "This chat";
  if (on) l.push({ name: "Agent, model and thinking", where: its, also: "effort level claude codex open openrouter opus sonnet permission mode folder faster smarter cheaper temperature key", go: () => hostAgents!.settings(id) });
  const line = document.querySelector("#agent-opts .om-line");
  if (!on && shown(line)) l.push({ name: "Model settings", where: its, also: "thinking temperature steps web search key privacy training context openrouter agent effort", go: () => line.click() });
  const plus = document.getElementById("attach-add");
  if (shown(plus)) l.push({ name: "What this chat's agent may use", where: "+ by the message box", also: "permission permissions allow files folders places read change write access memory board ask safe", go: () => plus.click() });
  const t = state.threads.find((x) => x.id === id) ?? (on ? hostAgents!.here(id) : null);
  if (t) for (const m of hooks.sideMenuItems) if (/^Name and tags/.test(m.label) && !!m.host === !!on && (m.shows?.(t) ?? true)) l.push({ name: "Name and tags", where: its, also: "rename agent label call handle", go: () => m.run(t) });
  // ---- the account's, those its menu has now
  for (const [re, name, also] of [[/^Account/, "Account", "email address id name profile"], [/^Sync and storage/, "Sync and storage", "cloud space quota files offline"], [/^Browsers and recovery/, "Browsers and recovery", "recovery code devices encryption keys password lost"], [/^Sign out everywhere/, "Sign out everywhere", "log logout devices sessions security"], [/^Sign out$/, "Sign out", "log logout leave"], [/^Delete account/, "Delete account", "remove close erase"]] as const)
    if (lines().some((x) => re.test(x.textContent ?? ""))) l.push({ name, where: "Your account's menu", also, go: () => accountAt(re) });
  if (hostAgents) l.push({ name: "Add a host", where: "Your hosts", also: "computer machine pair connect install another new laptop server", go: () => openHostsDialog() });
  for (const [sel, name, also] of [["#usage-btn", "Usage and cost", "money spent tokens limits subscription price bill"], ["#side-memory", "Memory", "notes remember forget what agents know"], ["#activity-btn", "Activity", "running now watches sensors schedules jobs terminals approve"]] as const) {
    const b = document.querySelector(sel);
    if (b instanceof HTMLElement && !b.hidden) l.push({ name, where: "The sidebar", also, go: () => b.click() });
  }
  return l;
}
