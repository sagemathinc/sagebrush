// What the person has open or running besides their agents' turns, for the Activity window (page/activity.ts): the
// notebooks with a kernel started, here, in this browser's other tabs and on each host; the terminals of each host; and
// the whiteboards open beside a chat or in Files, and those of other tabs whose code runs or has. Each is shown where it
// is with Open, and ended there: a terminal another of the person's browsers opened can be ended here, never looked into,
// and what another tab has can be stopped, not shown. Asked while the window is open; nothing of it is kept.
import { answerPresence, endPresence, gatherPresence, type KernelEnd, type Proc } from "../../shell/presence";
import { locations } from "../../workspace/locations";
import type { Thing } from "../activity/view";
import type { Answer } from "../window/computers";
import { toast } from "./dom";
import { fileMode, FILES, goHome, leavePlaces, showChat, toFront } from "./home";
import { openHostShell, openHostTerminal } from "./host-term";
import { hooks } from "./hooks";
import { ourHosts } from "./host-live";
import { endedHere } from "./host-kernel";
import { notesTyped, openLocationFile } from "./location-file";
import { closedOf, hostKey, renderArtifacts, runningNotebooks } from "./pane";
import { session, state } from "./session";
import { hostAgents, hosts, setOpenArtifact } from "./state";

type Call = <T>(host: string, method: string, params?: unknown) => Promise<Answer<T>>;
type Term = { id: string; run?: string; kind: string; since: number; attached: number; mine: boolean; device: string; folder?: string };
const isTerm = (t: Term) => [t?.id, t?.kind, t?.device].every((x) => typeof x === "string") && [t.since, t.attached].every(Number.isFinite);
type Kernel = { id: string; path: string; running: boolean };
const isKernel = (k: Kernel) => typeof k?.id === "string" && typeof k.path === "string";
const last = (path: string) => path.split("/").filter(Boolean).at(-1) ?? "/";
/** how many of a kind one host is taken at its word for */
const MOST = 100;
const ENDS: Record<KernelEnd, string> = { Stop: "Stops the running cell. Variables stay.", Restart: "Starts it afresh. Its variables are gone, the notebook stays.", "Shut down": "Ends its kernel. Its variables are gone, the notebook stays." };
const CHANGED = "It has changed since. Look again.";

export function openThings(o: { call: Call; changed: () => void }) {
  const kernels = new Map<string, Kernel[]>(), terms = new Map<string, (Term & { at: number })[]>(), homes = new Map<string, string>();
  let looks = 0, tabs: Proc[] = [];
  /** The hosts asked anew. One that can't be asked now, or is too old to say: nothing of it is listed. */
  async function look() {
    const n = ++looks, ended = [...endedHere];
    await Promise.all([gatherPresence(() => []).then((r) => { if (n === looks) tabs = r.procs.filter((p) => (p.kind === "notebook" || p.kind === "board") && typeof p.kernel?.key === "string"); }), ...(ourHosts() ?? []).map(async (r) => {
      const [k, t] = await Promise.all([o.call<{ kernels?: unknown }>(r.id, "kernel.list"), o.call<{ now?: number; terminals?: unknown }>(r.id, "term.list")]);
      if (n !== looks) return;
      kernels.set(r.id, "ok" in k && Array.isArray(k.ok.kernels) ? (k.ok.kernels as Kernel[]).filter(isKernel).slice(0, MOST) : []);
      // (by this browser's clock, and as it was said first: an answer a little slower doesn't move it)
      const had = terms.get(r.id) ?? [], late = "ok" in t && Number.isFinite(t.ok.now) ? Date.now() - t.ok.now! : 0;
      terms.set(r.id, "ok" in t && Array.isArray(t.ok.terminals) ? (t.ok.terminals as Term[]).filter(isTerm).slice(0, MOST).map((x) => ({ ...x, at: had.find((y) => y.id === x.id && y.device === x.device && y.since === x.since)?.at ?? x.since + late })) : []);
    })]);
    if (n === looks) {
      // A fresh list wins, even if the host refused a Stop. Keep ignoring entries stopped during this look.
      for (const id of ended) endedHere.delete(id);
      o.changed();
    }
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
    leavePlaces(thread === FILES.id ? fileMode : thread === state.current && !fileMode);
    if (thread === FILES.id) return void goHome(true, id);
    if (hostAgents?.about(thread)) hostAgents.open(thread); else await showChat(thread);
    // (shown once its chat is: one that was left asks first)
    for (let i = 0; i < 100 && (state.current !== thread || fileMode); i++) await new Promise((r) => setTimeout(r, 50));
    if (state.current === thread && !fileMode) { setOpenArtifact(id); toFront(thread, id); renderArtifacts(); }
  }

  /** `here`: this page's own, whose state is known at once */
  type Entry = Thing & { here?: true; show?: () => unknown; end?: () => Promise<string | null> };
  function notebooks(): Entry[] {
    const mine = runningNotebooks(), known = new Set(mine.map((m) => m.kernel));
    const thing = (key: string, title: string, running: boolean, where: string | undefined, more: Partial<Entry>): Entry => ({
      key: `notebook ${key}`, kind: "Notebooks", title, on: running, words: `${running ? "Running" : "Idle"} ${where ? `on ${where}` : "in this browser"}`, open: true,
      stop: { label: "Shut down", title: ENDS["Shut down"] }, ...more,
    });
    return [
      ...mine.map((m) => thing(m.key, m.title, m.running, m.host, {
        ...beside(m.thread), here: true, ...(m.running ? { stop: { label: "Stop", title: ENDS.Stop } } : {}), show: () => showTab(m.thread, m.id),
        async end() { if (m.running) m.h.nb!.interrupt(); else m.h.nb!.stopKernel(); for (const f of hooks.notebooks) f(); return null; },
      })),
      // (those no page has open here: their browser was closed, or it's another browser of the person's. They can only be
      //  ended, whichever browser started them)
      ...(ourHosts() ?? []).flatMap((r) => (kernels.get(r.id) ?? []).filter((k) => !known.has(k.id) && !endedHere.has(k.id)).map((k) => thing(`${r.id}/${k.id}`, last(k.path), k.running, r.name, {
        async show() {
          const loc = locations().find((l) => l.id === `machine:${r.id}`), path = loc ? inHome(await homeOf(r.id), k.path) : null;
          if (!loc || !path) return toast("That notebook can't be opened now: its computer isn't connected.", 5000);
          await goHome();
          openLocationFile(loc, { path } as Parameters<typeof openLocationFile>[1]);
        },
        async end() { const a = await o.call(r.id, "kernel.stop", { id: k.id, any: true }); return "no" in a ? a.no : null; },
      }))),
      ...elsewhere("notebook"),
    ];
  }
  function terminals(): Entry[] {
    return (ourHosts() ?? []).flatMap((r) => (terms.get(r.id) ?? []).map((t): Entry => {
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
  /** What another tab of this browser runs, or has run: a notebook, or a whiteboard's code. */
  const elsewhere = (kind: Proc["kind"]): Entry[] => {
    // (a whiteboard in this page's own pane answers as a page of its own: it has a row already)
    const own = new Set([...hosts.values()].map((h) => h.code?.()?.tab));
    return tabs.filter((p) => p.kind === kind && !own.has(p.tab)).map((p): Entry => {
      const k = p.kernel!, running = k.state === "running", end = k.end && Object.hasOwn(ENDS, k.end) ? k.end : null;
      return {
        key: `${kind} tab ${p.tab}/${k.key}`, kind: kind === "board" ? "Whiteboards" : "Notebooks", title: last(p.path ?? p.name).replace(/\.board\.json$/i, ""), on: running, words: `${running ? "Running" : "Idle"} in another tab`,
        ...(end ? { stop: { label: end, title: kind === "board" ? "Stops the code that runs." : ENDS[end] }, end: async () => ((await endPresence(p.tab, k.key, end)) ? null : CHANGED) } : {}),
      };
    });
  };
  /** The person's own tabs of whiteboards: those in Files, then beside this browser's chats, the newest first, and the hosts'. */
  function boards(): Entry[] {
    return [...new Set([FILES.id, ...state.threads.map((t) => t.id).reverse(), ...(hostAgents?.ids() ?? [])])].flatMap((id) => {
      const t = id === FILES.id ? FILES : hostAgents?.has(id) ? hostAgents.here(id) : session.chat(id), shut = t && closedOf(t);
      return (t?.artifacts ?? []).filter((a) => a.kind === "board" && a.path && !a.turn_id && !shut!.has(a.id)).map((a): Entry => {
        const c = hosts.get(hostKey(id, a.id))?.code?.(), on = c?.state === "running";
        return {
          key: `board ${id}/${a.id}`, kind: "Whiteboards", title: last(a.path!).replace(/\.board\.json$/i, ""), words: [c?.state && (on ? "Running" : "Idle"), id === FILES.id && "in Files"].filter(Boolean).join(" "), ...beside(id), here: true, open: true, show: () => showTab(id, a.id),
          ...(c?.state ? { on } : {}), ...(on ? { stop: { label: "Stop", title: "Stops the code that runs." }, end: async () => { c!.stop(); return null; } } : {}),
        };
      });
    }).concat(elsewhere("board"));
  }
  // (…and of this page's own, for the others: those a host runs are listed by the host)
  const since = Math.round(performance.timeOrigin);
  answerPresence(() => [
    ...runningNotebooks().filter((m) => !m.host).map((m): Proc => { const state = m.running ? "running" : "idle"; return { tab: "", kind: "notebook", name: m.title, path: m.path, state, since, kernel: { state, key: m.key, end: m.running ? "Stop" : "Shut down" } }; }),
    // (named before a sign-out in another tab: hostlink/going.ts)
    ...notesTyped().map((name): Proc => ({ tab: "", kind: "board", name, state: "typing", since })),
  ], (key, how) => {
    const m = runningNotebooks().find((x) => x.key === key && !x.host);
    if (m && how === "Stop" && m.running) { m.h.nb!.interrupt(); return true; }
    if (m && how === "Shut down" && !m.running) { m.h.nb!.stopKernel(); return true; }
    return false;
  });
  const all = (): Entry[] => [...notebooks(), ...terminals(), ...boards()];
  return {
    look,
    list: (): Thing[] => all().map(({ show: _, end: __, here: ___, ...t }) => t),
    /** how many notebooks run a cell now, other tabs' not counted (they're asked only while the window is open); and whether there's anything at all */
    running: () => notebooks().filter((x) => x.on && !x.key.startsWith("notebook tab ")).length,
    any: () => all().length > 0,
    open: (key: string) => void all().find((x) => x.key === key)?.show?.(),
    /** what went wrong, if anything did. `label`: the button's, as it was pressed: one that says something else by now (the
     *  cell ended as Stop was pressed: it would shut its kernel down) does nothing */
    async stop(key: string, label: string): Promise<string | null> {
      const x = all().find((y) => y.key === key);
      if (!x?.end) return "It isn't there any more.";
      if (x.stop?.label !== label) return label === "Stop" ? "It had stopped already." : label === "Shut down" ? "It runs a cell now, so it wasn't shut down." : CHANGED;
      const no = await x.end();
      // (its button waits for what a host or another tab says it has now)
      const looked = look();
      if (!x.here) await looked;
      return no;
    },
  };
}
