// The reactive notebook's analyzer for notebooks shown on the Agents page (beside a chat, or running on a host): the
// same as the notebook page's (index.html, web/analyze-worker.ts as /sagebrush-analyze.js), one worker for the page,
// started on first use. And whether notebooks are reactive here: always, unless the person turned it off for this
// browser (?reactive=0 on the notebook page: localStorage "sagebrush-reactive" = "0"); William, Dec 18: "reactive
// execution should always be enabled unless there is some very, very good reason that it can't be (e.g., a user
// somehow explicitly turned it off)".
//
// Reactive execution doesn't run anything on its own: a Run (the person's) runs the cells it needs and then the cells
// that depend on what changed. An agent's edits to the file never run code (the pane never calls applyEdits).
let worker: Worker | null = null, seq = 0;
const waiting = new Map<number, (r: any) => void>();
export const analyzer = {
  analyze(code: string, mode: string) { return this.ask({ code, mode }); },
  rename(request: unknown) { return this.ask({ rename: request }).then((r: any) => r.sources); },
  ask(msg: Record<string, unknown>): Promise<any> {
    if (!worker) {
      worker = new Worker(new URL("/sagebrush-analyze.js", location.href));
      worker.onmessage = (ev: MessageEvent) => { const f = waiting.get(ev.data.id); waiting.delete(ev.data.id); f?.(ev.data); };
      // (a failed analyzer: what waits gets an error, never nothing, and the next request starts a new one)
      worker.onerror = (e: ErrorEvent) => {
        worker?.terminate();
        worker = null;
        const w = [...waiting.values()];
        waiting.clear();
        for (const f of w) f({ error: { kind: "analyzer", message: e?.message || "the analyzer failed" }, sources: null });
      };
    }
    return new Promise((resolve) => { const id = ++seq; waiting.set(id, resolve); worker!.postMessage({ id, ...msg }); });
  },
};
export function reactiveHere(): boolean {
  try { return localStorage.getItem("sagebrush-reactive") !== "0"; } catch { return true; }
}
