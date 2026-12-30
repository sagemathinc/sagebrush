// The code of a document of one of the person's hosts, run on that host: what the editor's page has in place of the
// browser's Sage. The kernel itself is the page around's (web/agents/page/tex-kernel.ts), which has the connection to
// the host; here is a stand-in for its worker, whose messages go to that page (place-ws.ts).
import type { PlaceBridge } from "./place-ws";

/** The document's code on its host. */
export type There = {
  /** the host's name */
  label: string;
  /** whether its code runs there now; else in this browser */
  on: boolean;
  /** the person's choice, kept for this document in this browser */
  choose(on: boolean): void;
  /** whether this document has said, in this browser, whose rights its code has there; and that it has now */
  said: boolean;
  tellSaid(): void;
  /** Run was pressed: its tab stays, whatever is opened next */
  pressed(): void;
  /** the interpreter's classes, fetched at the first Run */
  module(): Promise<{ WorkerKernel: unknown }>;
  worker(): PlaceWorker;
  /** told what it says of itself: how the connection is ("" when well), something the person should know, and that this
   *  document's code runs in this browser from now on (why, or "": the person said so) */
  tell: { status(t: string): void; say(t: string): void; here(why: string): void } | null;
  /** a Run was under way as this page was loaded again, and was ended */
  cut(): Promise<boolean>;
};
export type PlaceWorker = { postMessage(m: unknown): void; interrupt(upTo: number): void; terminate(): void; onmessage: ((e: { data: unknown }) => void) | null; onerror: ((e: { message: string; whole?: string }) => void) | null; /** a Stop it didn't obey, or before it ran: it has ended */ onended?: (message: string) => void };

export function placeThere(bridge: PlaceBridge, runs: { label: string; here: boolean; said?: boolean; load: string }, module: () => Promise<any>): There {
  const tell = (d: Record<string, unknown>) => bridge.code({ ...d, load: runs.load });
  let last = 0, now: { n: number; w: PlaceWorker } | null = null;
  const there: There = {
    label: runs.label, on: !runs.here, said: runs.said === true, tell: null, module, cut: () => bridge.cut(),
    choose(on) { there.on = on; tell({ op: "here", on: !on }); },
    pressed() { tell({ op: "pressed" }); },
    tellSaid() { there.said = true; tell({ op: "said" }); },
    worker() {
      // (nothing is asked of the host before something is run: another in the place of one that ended waits for that)
      const n = ++last;
      let begun = false;
      const w: PlaceWorker = {
        onmessage: null, onerror: null,
        postMessage(m) {
          const x = m as { code?: unknown } | null;
          if (!x || typeof x !== "object" || "init" in x || (!begun && x.code === undefined)) return;
          if (!begun) { begun = true; now = { n, w }; }
          tell({ op: "post", n, m });
        },
        interrupt(upTo) { if (begun) tell({ op: "stop", n, upTo }); },
        terminate() { if (now?.w === w) now = null; if (begun) tell({ op: "end", n }); },
      };
      return w;
    },
  };
  bridge.onCode((d) => {
    if (d.load !== runs.load) return;
    if (d.said === true) { there.said = true; return; } // (in another tab)
    if (typeof d.here === "string") { there.on = false; there.tell?.here(d.here); return; }
    if (!now || d.n !== now.n) return;
    const { w } = now;
    if (d.m) w.onmessage?.({ data: d.m });
    else if (d.failed) w.onerror?.(d.failed);
    else if (typeof d.ended === "string") w.onended?.(d.ended);
    else if (typeof d.status === "string") there.tell?.status(d.status);
    else if (typeof d.say === "string") there.tell?.say(d.say);
  });
  return there;
}
