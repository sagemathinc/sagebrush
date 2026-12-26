// What the person has open or running besides their agents' turns, for the Activity window (page/activity.ts): the
// notebooks with a kernel started, in the pane or behind another chat, and those each host runs that no page has open here
// (their browser was closed, or it's another browser of the person's); the terminals of each host; and the whiteboards open
// beside a chat or in Files. Each is shown where it is with Open; a notebook's cell is stopped there, its kernel shut down
// and a terminal ended: one another of the person's browsers opened can be ended here, never looked into. The notebooks and
// terminals of the hosts are asked for while the window is open; nothing of it is kept.
import { hostRecords } from "../../workspace/hostlink/hosts";
import { locations } from "../../workspace/locations";
import type { Thing } from "../activity/view";
import type { Answer } from "../window/computers";
import { leaveBoard } from "./board";
import { toast } from "./dom";
import { FILES, fileMode, goHome, showChat } from "./home";
import { openHostShell, openHostTerminal } from "./host-term";
import { hooks } from "./hooks";
import { openLocationFile } from "./location-file";
import { closedOf, renderArtifacts, runningNotebooks } from "./pane";
import { session, state } from "./session";
import { hostAgents, setOpenArtifact } from "./state";

type Call = <T>(host: string, method: string, params?: unknown) => Promise<Answer<T>>;
type Term = { id: string; run?: string; kind: string; since: number; attached: number; mine: boolean; device: string; folder?: string };
const isTerm = (t: Term) => [t?.id, t?.kind, t?.device].every((x) => typeof x === "string") && [t.since, t.attached].every(Number.isFinite);
type Kernel = { id: string; path: string; running: boolean };
const last = (path: string) => path.split("/").filter(Boolean).at(-1) ?? "/";
/** how many one host is taken at its word for */
const MOST = 100;

export function openThings(o: { call: Call; changed: () => void }) {
  const terms = new Map<string, (Term & { at: number })[]>(), kernels = new Map<string, Kernel[]>(), homes = new Map<string, string>();
  let looks = 0;
  /** The hosts asked anew. One that can't be asked now, or is too old to say: nothing of it is listed. */
  async function look() {
    const n = ++looks;
    await Promise.all(hostRecords().map(async (r) => {
      const [t, k] = await Promise.all([o.call<{ now?: number; terminals?: unknown }>(r.id, "term.list"), o.call<{ kernels?: unknown }>(r.id, "kernel.list")]);
      if (n !== looks) return;
      kernels.set(r.id, "ok" in k && Array.isArray(k.ok.kernels) ? (k.ok.kernels as Kernel[]).filter((x) => typeof x?.id === "string" && typeof x.path === "string").slice(0, MOST) : []);
      // (by this browser's clock, and as it was said first: an answer a little slower doesn't move it)
      const had = terms.get(r.id) ?? [], late = "ok" in t && Number.isFinite(t.ok.now) ? Date.now() - t.ok.now! : 0;
      terms.set(r.id, "ok" in t && Array.isArray(t.ok.terminals) ? (t.ok.terminals as Term[]).filter(isTerm).slice(0, MOST).map((x) => ({ ...x, at: had.find((y) => y.id === x.id && y.device === x.device && y.since === x.since)?.at ?? x.since + late })) : []);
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
  const SHUT = { label: "Shut down", title: "Ends its kernel. Its variables are gone, the notebook stays." };
  function notebooks(): Entry[] {
    const mine = runningNotebooks(), known = new Set(mine.map((m) => m.kernel)), words = (on: boolean, host?: string) => `${on ? "Running" : "Idle"} ${host === undefined ? "in this browser" : `on ${host}`}`;
    return [
      ...mine.map((m): Entry => ({
        key: `notebook ${m.key}`, kind: "Notebooks", title: m.title, on: m.running, words: words(m.running, m.host), ...beside(m.thread), open: true,
        stop: m.running ? { label: "Stop", title: "Stops the running cell. Variables stay." } : SHUT,
        show: () => showTab(m.thread, m.id),
        async end() { if (m.running) m.h.nb!.interrupt(); else m.h.nb!.stopKernel(); for (const f of hooks.notebooks) f(); return null; },
      })),
      // (one no page here has: its kernel can only be ended, whichever browser started it)
      ...hostRecords().flatMap((r) => (kernels.get(r.id) ?? []).filter((k) => !known.has(k.id)).map((k): Entry => ({
        key: `kernel ${r.id}/${k.id}`, kind: "Notebooks", title: last(k.path), on: k.running, words: words(k.running, r.name), open: true, stop: SHUT,
        async show() {
          const loc = locations().find((l) => l.id === `machine:${r.id}`), path = loc ? inHome(await homeOf(r.id), k.path) : null;
          if (!loc || !path) return void toast("That notebook can't be opened now: its host isn't connected.", 5000);
          await goHome();
          openLocationFile(loc, { path } as Parameters<typeof openLocationFile>[1]);
        },
        async end() { const a = await o.call(r.id, "kernel.stop", { id: k.id, any: true }); return "no" in a ? a.no : null; },
      }))),
    ];
  }
  function terminals(): Entry[] {
    return hostRecords().flatMap((r) => (terms.get(r.id) ?? []).map((t): Entry => {
      const shell = t.id === "main", signIn = t.kind === "sign-in", folder = t.mine ? t.folder : undefined;
      return {
        key: `terminal ${r.id}/${t.device}/${t.id}`, kind: "Terminals", title: shell ? "Shell" : signIn ? "Sign-in" : folder ? `Shell in ${last(folder)}` : "Shell in a folder",
        words: `on ${r.name}${shell || t.mine ? "" : ", in another browser"}`, at: t.at,
        stop: { label: "End", title: signIn ? "Stops the sign-in." : "Ends the shell, and what runs in it.", sure: signIn ? "Stop this sign-in?" : `End ${folder ? `the shell in ${last(folder)}` : "this shell"} on ${r.name}? What runs in it stops.` },
        // (another browser's own is its alone: it can only be ended)
        ...(shell ? { open: true, show: () => openHostShell(r) } : folder ? { open: true, async show() {
          const at = inHome(await homeOf(r.id), folder);
          if (at) openHostTerminal(r, t.id, at); else toast(`That terminal can't be opened now: ${r.name} isn't connected.`, 5000);
        } } : {}),
        async end() { const a = await o.call<{ ended: boolean }>(r.id, "term.end", { id: t.id, device: t.device, ...(t.run ? { run: t.run } : {}) }); return "no" in a ? a.no : a.ok.ended ? null : "It had ended already."; },
      };
    }));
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
  const all = (): Entry[] => [...notebooks(), ...terminals(), ...boards()];
  return {
    look,
    list: (): Thing[] => all().map(({ show: _, end: __, ...t }) => t),
    /** how many of this page's notebooks run a cell now (a host's others are known only as the window looks); and whether
     *  there's anything at all */
    running: () => runningNotebooks().filter((x) => x.running).length,
    any: () => all().length > 0,
    open: (key: string) => void all().find((x) => x.key === key)?.show?.(),
    /** what went wrong, if anything did. `label`: the button's, as it was pressed: one that says something else by now (the
     *  cell ended as Stop was pressed: it would shut its kernel down) does nothing */
    async stop(key: string, label: string): Promise<string | null> {
      const x = all().find((y) => y.key === key);
      if (!x?.end) return "It isn't there any more.";
      if (x.stop?.label !== label) return label === "Stop" ? "It had stopped already." : "It runs a cell now, so it wasn't shut down.";
      const no = await x.end();
      if (/^(terminal|kernel) /.test(key)) await look();
      return no;
    },
  };
}
