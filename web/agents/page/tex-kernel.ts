// The code of a .tex on one of the person's hosts, run on that host: the kernel its editor's frame talks to
// (web/latex/there.ts, by the frame's messages: place-views.ts). It is a notebook's (host-kernel.ts), over this page's one
// connection to the host, in the .tex's own folder. Nothing is started before the first Run. A Run is the whole document,
// from a clean start, so a kernel from before this page was loaded is ended, not taken back.
import { askInMiddle, type Asked } from "./ask-in-middle";
import { forget, HostKernelWorker, installProgram, runsHere, setRunsHere, STOPPED, stopThere, takeBack, type HostPlace } from "./host-kernel";

const WHAT = "a LaTeX document's code";
export type TexKernel = {
  /** what the frame is told of it as it's loaded, each time: whatever ran for the page it had before is ended. `load`: this
   *  page's own mark, on every message either way, as each numbers its interpreters from 1 */
  hello(): { label: string; here: boolean; said: boolean; load: string };
  /** a message of the frame's */
  got(d: Record<string, unknown>): void;
  /** whether a Run was under way as this page was loaded again: it was ended */
  cut(): Promise<boolean>;
  dispose(): void;
};
// (the documents that have said, at a Run on their host, whose rights their code has: the newest 1000, in this browser)
const SAID = "sb-tex-said";
const saidOf = (): string[] => { try { const v = JSON.parse(localStorage.getItem(SAID) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
const said = (at: string) => saidOf().includes(at);
const say = (at: string) => { if (!said(at)) try { localStorage.setItem(SAID, JSON.stringify([...saidOf(), at].slice(-1000))); } catch { /* no room: said again */ } };

/** `tell`: to the frame; `shown`: whether the document is on the screen, to be asked about; `ran`: some of its code has
 *  run there, and may have written files; `pressed`: Run was pressed. */
export function texKernel(o: { place: HostPlace; path: string; tell(m: Record<string, unknown>): void; shown(): boolean; ran(): void; pressed(): void }): TexKernel {
  const { place, path } = o, { label } = place;
  let alive = true, ask: Asked | null = null;
  // (the frame numbers its interpreters: what's said of one that ended is nobody's)
  let w: HostKernelWorker | null = null, n = 0, load = "", lost = false;
  /** it has said it's ready, so something of the person's may run on it */
  let up = false;
  /** a Stop that couldn't get there: said once it can */
  let stop: number | null = null;
  const busy = new Set<number>();
  const send = (m: Record<string, unknown>) => { if (alive) o.tell({ load, n, ...m }); };
  const end = () => { ask?.close(); const x = w; w = null; up = false; stop = null; busy.clear(); x?.terminate(); };
  const here = () => { setRunsHere(place, path, true); if (alive) o.tell({ load, here: "" }); };
  const question = (q: Omit<Parameters<typeof askInMiddle>[0], "here">) => { ask?.close(); const a = (ask = askInMiddle({ ...q, here })); return a.answer.finally(() => { if (ask === a) ask = null; }); };

  function start() {
    end();
    const x: HostKernelWorker = (w = new HostKernelWorker({
      place, path, what: WHAT,
      status: (t) => { if (w !== x) return; send({ status: t }); if (!t && stop !== null) stopIt(stop); },
      say: (t) => { if (w === x) send({ say: t }); },
      ended() {},
      cannot: async (t, old) => {
        // (it runs in the browser then, as before hosts ran it: said, not asked)
        if (old) { if (alive && w === x) o.tell({ load, here: t }); return true; }
        if (!o.shown()) return false;
        await question({ title: `This can't run on ${label}`, text: t, yes: "", go: null });
        return true;
      },
      install: async (t, offer) => o.shown() && question({ title: `Set up Sagebrush on ${label}?`, text: t, yes: `Install and run (${Math.round(offer.size / 1e6)} MB)`, go: (far, going) => installProgram(place, far, going) }),
      // (all its runs are the one document's)
      cellOf: () => "run",
    }));
    x.onmessage = ({ data }) => {
      const m = data as { ready?: unknown; id?: unknown; done?: unknown; skipped?: unknown };
      if (w !== x) return;
      if (m.ready) up = true;
      const over = typeof m.id === "number" && !!(m.done || m.skipped) && busy.delete(m.id);
      if (over && !busy.size) stop = null;
      send({ m });
      if (over) o.ran();
    };
    x.onerror = ({ message, whole }) => { if (w !== x) return; w = null; up = false; stop = null; busy.clear(); send({ failed: { message, whole } }); };
  }
  function stopIt(upTo: number) {
    const x = w;
    if (!x) return;
    stop = null;
    // (the program there isn't ready yet: it's ended. What was sent to it already may have begun: only what surely wasn't is
    //  said not to have run)
    if (x.unsent || !up) { const words = x.unsent ? "Stopped before it ran" : "Stopped while it was starting"; end(); send({ ended: words }); return; }
    if (!x.reachable) { stop = upTo; send({ say: `${label} can't be reached now: the code stops once it's back.` }); return; }
    const ids = [...busy];
    x.interrupt(upTo);
    // (two seconds after the host's answer: host-kernel.ts Stop)
    x.follow(() => ids.some((id) => busy.has(id)), () => { if (w !== x) return; end(); send({ ended: STOPPED }); });
  }

  const cut = (async () => {
    let cut = false;
    for (let k; alive && (k = await takeBack(place, path)); ) {
      cut ||= !!k.runs?.length;
      forget(place, path, k.id);
      void stopThere(place, k.id).finally(k.release);
    }
    return cut;
  })().catch(() => false);

  // (another tab has said it meanwhile)
  const elsewhere = (e: StorageEvent) => { if (e.key === SAID && load && said(`${place.id} ${path}`)) o.tell({ load, said: true }); };
  window.addEventListener("storage", elsewhere);

  return {
    hello() {
      lost = busy.size > 0;
      end();
      n = 0; load = crypto.randomUUID();
      return { label, here: runsHere(place, path), said: said(`${place.id} ${path}`), load };
    },
    cut: async () => lost || (await cut),
    got(d) {
      if (!alive || !load || d.load !== load) return;
      if (d.op === "pressed") return o.pressed();
      if (d.op === "said") return say(`${place.id} ${path}`);
      if (d.op === "here") { setRunsHere(place, path, d.on === true); return; }
      if (!Number.isSafeInteger(d.n) || (d.n as number) < n) return;
      if (d.op === "post" && d.m && typeof d.m === "object") {
        if (d.n !== n) { n = d.n as number; start(); }
        const m = d.m as { id?: unknown; code?: unknown; interact?: unknown };
        if (w && typeof m.id === "number" && (m.code !== undefined || m.interact !== undefined)) busy.add(m.id);
        w?.postMessage(d.m);
      } else if (d.n !== n) return;
      else if (d.op === "stop" && Number.isSafeInteger(d.upTo)) stopIt(d.upTo as number);
      else if (d.op === "end") end();
    },
    dispose() { alive = false; window.removeEventListener("storage", elsewhere); end(); },
  };
}
