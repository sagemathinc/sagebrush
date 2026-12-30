// The Agents page: a project's own window, from its name in the chat list: agents/projects/window.ts, a file fetched as it's
// first opened, and what it's given of this page.
import type { Thread } from "../../workspace/agent-chat/events";
import { calledTag, projectNames } from "../project-names";
import { toast } from "./dom";
import { showChat } from "./home";
import { hooks } from "./hooks";
import { openMemoryWindow } from "./memory";
import { activity, agentsIn, coordinatorOf, localActivity, openModel, worksWith } from "./project-who";
import { coordinate, dialog, nameAgent, rename } from "./projects";
import { isRunning, state } from "./session";
import { leadSign } from "./sidebar";
import { hostAgents } from "./state";

type Window = typeof import("../projects/window");
let file: Promise<Window | null> | null = null, asked = 0;
export async function openProjectPage(id: string) {
  const mine = ++asked, m = await (file ??= (import(new URL("./project-window.js", import.meta.url).href) as Promise<Window>).catch(() => (file = null)));
  // (another one asked for since, or this one gone)
  if (mine !== asked || !projectNames().some((p) => p.id === id)) return;
  if (!m) { toast("The project's window couldn't be loaded. Check your connection, then click its name again.", 6000); return; }
  m.openWindow(id, {
    activity, agentsIn, coordinatorOf, localActivity, openModel, worksWith, coordinate, dialog, nameAgent, rename, calledTag, projectNames, leadSign, openMemoryWindow, showChat, isRunning,
    hosts: () => hostAgents, threads: () => state.threads as Thread[],
    onList: (f) => { const all = [hooks.sideRender, hooks.wakes]; for (const l of all) l.push(f); return () => { for (const l of all) { const i = l.indexOf(f); if (i >= 0) l.splice(i, 1); } }; },
  });
}
