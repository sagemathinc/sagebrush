// What the person has open or running besides their agents' turns, for the Activity window (page/activity.ts): the
// notebooks with a kernel started, in the pane, behind another chat, or on a host with no page here that has it; and the
// whiteboards open beside a chat or in Files. Each is shown where it is with Open; a notebook's cell is stopped there, and
// its kernel shut down. The hosts are asked while the window is open; nothing of it is kept.
import { hostRecords } from "../../workspace/hostlink/hosts";
import { locations } from "../../workspace/locations";
import type { Thing } from "../activity/view";
import type { Answer } from "../window/computers";
import { leaveBoard } from "./board";
import { toast } from "./dom";
import { FILES, fileMode, goHome, showChat } from "./home";
import { hooks } from "./hooks";
import { openLocationFile } from "./location-file";
import { closedOf, renderArtifacts, runningNotebooks } from "./pane";
import { session, state } from "./session";
import { hostAgents, setOpenArtifact } from "./state";

type Call = <T>(host: string, method: string, params?: unknown) => Promise<Answer<T>>;
type Kernel = { id: string; path: string; running: boolean };
const isKernel = (k: Kernel) => typeof k?.id === "string" && typeof k.path === "string";
const last = (path: string) => path.split("/").filter(Boolean).at(-1) ?? "/";
/** how many of a kind one host is taken at its word for */
const MOST = 100;

export function openThings(o: { call: Call; changed: () => void }) {
  const kernels = new Map<string, Kernel[]>(), homes = new Map<string, string>();
  let looks = 0;
  /** The hosts asked anew. One that can't be asked now, or is too old to say: nothing of it is listed. */
  async function look() {
    const n = ++looks;
    await Promise.all(hostRecords().map(async (r) => {
      const k = await o.call<{ kernels?: unknown }>(r.id, "kernel.list");
      if (n !== looks) return;
      kernels.set(r.id, "ok" in k && Array.isArray(k.ok.kernels) ? (k.ok.kernels as Kernel[]).filter(isKernel).slice(0, MOST) : []);
    }));
    if (n === looks) o.changed();
  }
  const homeOf = async (host: string) => {
    if (!homes.has(host)) { const h = await o.call<{ home?: unknown }>(host, "fs.home"); if ("ok" in h && typeof h.ok.home === "string") homes.set(host, h.ok.home.replace(/\/+$/, "")); }
    return homes.get(host);
  };
  /** A path of the host's as Files has it, from its home folder; null outside it. */
  const inHome = (home: string | undefined, path: string) => (home === undefined ? null : path === home ? "/" : path.startsWith(`${home}/`) ? path.slice(home.length) : null);

  const chatTitle = (id: string) => (id === FILES.id ? undefined : hostAgents?.about(id)?.title ?? session.chat(id)?.title);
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

  type Entry = Thing & { show?: () => unknown; end?: () => Promise<string | null> };
  function notebooks(): Entry[] {
    const mine = runningNotebooks(), known = new Set(mine.map((m) => m.kernel));
    const thing = (key: string, title: string, running: boolean, where: string | undefined, more: Partial<Entry>): Entry => ({
      key: `notebook ${key}`, kind: "Notebooks", title, on: running, words: `${running ? "Running" : "Idle"} ${where ? `on ${where}` : "in this browser"}`, open: true,
      stop: { label: "Shut down", title: "Ends its kernel. Its variables are gone, the notebook stays." }, ...more,
    });
    return [
      ...mine.map((m) => thing(m.key, m.title, m.running, m.host, {
        ...beside(m.thread), ...(m.running ? { stop: { label: "Stop", title: "Stops the running cell. Variables stay." } } : {}), show: () => showTab(m.thread, m.id),
        async end() { if (m.running) m.h.nb!.interrupt(); else m.h.nb!.stopKernel(); for (const f of hooks.notebooks) f(); return null; },
      })),
      // (those no page has open here: their browser was closed, or it's another browser of the person's. They can only be
      //  ended, whichever browser started them)
      ...hostRecords().flatMap((r) => (kernels.get(r.id) ?? []).filter((k) => !known.has(k.id)).map((k) => thing(`${r.id}/${k.id}`, last(k.path), k.running, r.name, {
        async show() {
          const loc = locations().find((l) => l.id === `machine:${r.id}`), path = loc ? inHome(await homeOf(r.id), k.path) : null;
          if (!loc || !path) return toast("That notebook can't be opened now: its host isn't connected.", 5000);
          await goHome();
          openLocationFile(loc, { path } as Parameters<typeof openLocationFile>[1]);
        },
        async end() { const a = await o.call(r.id, "kernel.stop", { id: k.id, any: true }); return "no" in a ? a.no : null; },
      }))),
    ];
  }
  /** The person's own tabs of whiteboards: those in Files, then beside this browser's chats, the newest first, and the hosts'. */
  function boards(): Entry[] {
    return [...new Set([FILES.id, ...state.threads.map((t) => t.id).reverse(), ...(hostAgents?.ids() ?? [])])].flatMap((id) => {
      const t = id === FILES.id ? FILES : hostAgents?.has(id) ? hostAgents.here(id) : session.chat(id), shut = t && closedOf(t);
      return (t?.artifacts ?? []).filter((a) => a.kind === "board" && a.path && !a.turn_id && !shut!.has(a.id)).map((a): Entry => ({
        key: `board ${id}/${a.id}`, kind: "Whiteboards", title: last(a.path!).replace(/\.board\.json$/i, ""), words: id === FILES.id ? "in Files" : "", ...beside(id), open: true, show: () => showTab(id, a.id),
      }));
    });
  }
  const all = (): Entry[] => [...notebooks(), ...boards()];
  return {
    look,
    list: (): Thing[] => all().map(({ show: _, end: __, ...t }) => t),
    /** how many notebooks run a cell now; and whether there's anything at all */
    running: () => notebooks().filter((x) => x.on).length,
    any: () => all().length > 0,
    open: (key: string) => void all().find((x) => x.key === key)?.show?.(),
    /** what went wrong, if anything did */
    async stop(key: string): Promise<string | null> {
      const x = all().find((y) => y.key === key);
      if (!x?.end) return "It isn't there any more.";
      const no = await x.end();
      if (x.kind !== "Whiteboards") await look();
      return no;
    },
  };
}
