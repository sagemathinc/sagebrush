// What the person has open or running besides their agents' turns, for the Activity window (page/activity.ts): the
// notebooks with a kernel started, in the pane or behind another chat, and the whiteboards open beside a chat or in Files.
// Each is shown where it is with Open; a notebook's cell is stopped there, and its kernel shut down.
import type { Thing } from "../activity/view";
import { leaveBoard } from "./board";
import { FILES, fileMode, goHome, showChat } from "./home";
import { hooks } from "./hooks";
import { closedOf, renderArtifacts, runningNotebooks } from "./pane";
import { session, state } from "./session";
import { hostAgents, setOpenArtifact } from "./state";

const last = (path: string) => path.split("/").filter(Boolean).at(-1) ?? "/";
const chatTitle = (id: string) => (id === FILES.id ? undefined : hostAgents?.about(id)?.title ?? state.threads.find((t) => t.id === id)?.title);
const beside = (thread: string) => { const t = chatTitle(thread); return t ? { chat: t } : {}; };
/** A tab beside a chat, or in Files: shown. */
async function showTab(thread: string, id: string) {
  // (the board gone from over it, as for a chat)
  leaveBoard(thread === FILES.id ? fileMode : thread === state.current && !fileMode);
  if (thread === FILES.id) return void goHome(true, id);
  if (hostAgents?.about(thread)) hostAgents.open(thread); else await showChat(thread);
  // (shown once its chat is: one that was left asks first)
  for (let i = 0; i < 100 && (state.current !== thread || fileMode); i++) await new Promise((r) => setTimeout(r, 50));
  if (state.current === thread && !fileMode) { setOpenArtifact(id); renderArtifacts(); }
}

type Entry = Thing & { show: () => unknown; end?: () => void };
const notebooks = (): Entry[] => runningNotebooks().map((m) => ({
  key: `notebook ${m.key}`, kind: "Notebooks", title: m.title, on: m.running, words: `${m.running ? "Running" : "Idle"} in this browser`, ...beside(m.thread),
  stop: m.running ? { label: "Stop", title: "Stops the running cell. Variables stay." } : { label: "Shut down", title: "Ends its kernel. Its variables are gone, the notebook stays." },
  show: () => showTab(m.thread, m.id), end: () => { if (m.running) m.h.nb!.interrupt(); else m.h.nb!.stopKernel(); for (const f of hooks.notebooks) f(); },
}));
/** The person's own tabs of whiteboards: those in Files, then beside this browser's chats, the newest first, and the hosts'. */
function boards(): Entry[] {
  return [...new Set([FILES.id, ...state.threads.map((t) => t.id).reverse(), ...(hostAgents?.ids() ?? [])])].flatMap((id) => {
    const t = id === FILES.id ? FILES : hostAgents?.has(id) ? hostAgents.here(id) : session.chat(id), shut = t && closedOf(t);
    return (t?.artifacts ?? []).filter((a) => a.kind === "board" && a.path && !a.turn_id && !shut!.has(a.id)).map((a): Entry => ({
      key: `board ${id}/${a.id}`, kind: "Whiteboards", title: last(a.path!).replace(/\.board\.json$/i, ""), words: id === FILES.id ? "in Files" : "", ...beside(id), show: () => showTab(id, a.id),
    }));
  });
}
const all = (): Entry[] => [...notebooks(), ...boards()];
/** The list, to be shown. */
export const things = (): Thing[] => all().map(({ show: _, end: __, ...t }) => t);
/** How many notebooks run a cell now. */
export const runningCells = () => notebooks().filter((x) => x.on).length;
export const openThing = (key: string) => void all().find((x) => x.key === key)?.show();
export const stopThing = (key: string) => all().find((x) => x.key === key)?.end?.();
