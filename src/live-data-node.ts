// Live data on the command line (src/live-data.ts): what the page does for a
// notebook, the host does here, with its own network.  Only seaborn.dataset:
// the one URL its checked name makes (seabornDatasetUrl), a plain GET with no
// redirect followed, cut past SEABORN_MAX_BYTES, within LIVE_DEADLINE_MS, and
// each dataset's text kept for the process's life, so a dataset is read once.
// FRED needs the reader's key, which only the web app holds: unavailable here.
//
// Python waits synchronously, so the fetch runs in a worker thread of this
// process, started from this CLI's own entry as its other workers are (the
// Node bundle and Bun's compiled one alike: src/cli.ts dispatches on
// workerData.sagebrushLiveFetch), which writes its checked answer to a shared
// buffer, as the page's does.  Here the run waits on it as a notebook's worker
// waits on the page's (waitForAnswer): a Ctrl-C wins (KeyboardInterrupt), and
// past the deadline it is a timeout.  Never in a graded run, as in a notebook
// (src/notebook-session.ts).

import { Worker, workerData } from "worker_threads";
import { checkAnswer, checkParams, datasetText, seabornDatasetUrl, waitForAnswer, writeAnswer, LIVE_DEADLINE_MS, LIVE_MAX_BYTES, SEABORN_MAX_BYTES, type LiveAnswer, type LiveOp, type LiveParams } from "./live-data";
import { consumeCtrlC, INTR, INTR_GRADING } from "./runtime/interrupt";

/** One fetch of `url`: its bytes, or the closed error.  (Replaced in tests: no network there.) */
export type FetchOnce = (url: string) => Uint8Array | { error: "not_found" | "unavailable" | "timeout" | "interrupted" };

/** The file a fetch's worker starts from: this CLI's entry, as src/cli.ts's cliEntry finds it; null if none. */
function entry(): string | null {
  return workerData?.sagebrushCli?.entry ?? require.main?.filename ?? process.argv[1] ?? null;
}

/** fetchOnce, with where its worker starts and how long it may take given (the tests'). */
export function fetchWith(url: string, o: { entry?: string | null; deadlineMs?: number } = {}): ReturnType<FetchOnce> {
  const from = o.entry === undefined ? entry() : o.entry;
  if (!from || typeof SharedArrayBuffer !== "function") return { error: "unavailable" };
  const buffer = new SharedArrayBuffer(8 + LIVE_MAX_BYTES);
  let worker: Worker;
  try {
    worker = new Worker(from, { workerData: { sagebrushLiveFetch: { url, buffer } }, stdout: true, stderr: true });
  } catch {
    return { error: "unavailable" };
  }
  worker.unref();
  worker.on("error", () => {});
  try {
    const a = waitForAnswer(buffer, INTR, o.deadlineMs ?? LIVE_DEADLINE_MS, undefined, 100, "seaborn.dataset");
    if ("error" in a) return { error: a.error === "not_found" || a.error === "timeout" || a.error === "interrupted" ? a.error : "unavailable" };
    return new TextEncoder().encode((a.ok as { text: string }).text);
  } finally {
    worker.terminate().catch(() => {});
  }
}

export const fetchOnce: FetchOnce = (url) => fetchWith(url);

/** The fetch's worker (workerData.sagebrushLiveFetch): the URL's body, checked as a dataset's answer, written to the
 * buffer the run waits on; any failure, unavailable; a 404, not_found. */
export async function liveFetchWorker(d: { url: string; buffer: SharedArrayBuffer }) {
  let a: LiveAnswer = { error: "unavailable" };
  try {
    const r = await fetch(d.url, { redirect: "error", signal: AbortSignal.timeout(LIVE_DEADLINE_MS) });
    if (r.status === 404) a = { error: "not_found" };
    else if (r.status === 200 && r.body) {
      const parts: Uint8Array[] = [];
      let n = 0;
      let over = false;
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.length;
        if (n > SEABORN_MAX_BYTES) {
          over = true;
          reader.cancel().catch(() => {});
          break;
        }
        parts.push(value);
      }
      if (!over) {
        const bytes = new Uint8Array(n);
        let at = 0;
        for (const p of parts) {
          bytes.set(p, at);
          at += p.length;
        }
        const text = datasetText(bytes);
        if (text !== null) a = checkAnswer({ ok: { text } }, "seaborn.dataset");
      }
    }
  } catch {
    a = { error: "unavailable" };
  }
  writeAnswer(d.buffer, a);
}

// (the datasets' text kept, at most, in UTF-16 units: more than all of seaborn's datasets together, so a process
// reads each once; past it the oldest is read again when asked)
const KEPT = 64 << 20;
const kept = new Map<string, string>();
let keptLength = 0;

/** The answer to a checked request, fetched with `fetch` (the host's network by default). */
export function nodeLiveData(op: LiveOp, params: LiveParams, fetch: FetchOnce = fetchOnce): LiveAnswer {
  if (op !== "seaborn.dataset" || !("name" in params)) return { error: "unavailable" };
  const name = params.name;
  const had = kept.get(name);
  if (had !== undefined) return { ok: { text: had } };
  const got = fetch(seabornDatasetUrl(name));
  if (!(got instanceof Uint8Array)) return got;
  const text = datasetText(got);
  if (text === null) return { error: "unavailable" };
  const a = checkAnswer({ ok: { text } }, op);
  if ("ok" in a) {
    kept.set(name, text);
    keptLength += text.length;
    for (const [k, v] of kept) {
      if (keptLength <= KEPT || k === name) break;
      kept.delete(k);
      keptLength -= v.length;
    }
  }
  return a;
}

/** R.host.live_data for the command line's hosts (src/cli.ts, src/kernel.ts): the request as lib/_sbdata_live.py
 * sends it, checked, then answered; the answer's JSON.  A Ctrl-C while it waited is consumed here, so it is the
 * KeyboardInterrupt _sbdata_live raises, not another at the next check. */
export function hostLiveData(op: unknown, params: unknown, fetch: FetchOnce = fetchOnce): string {
  const no = JSON.stringify({ error: "unavailable" });
  if (typeof op !== "string" || typeof params !== "string" || params.length > 4096) return no;
  if ((Atomics.load(INTR, 0) & INTR_GRADING) !== 0) return no;
  let p: unknown;
  try {
    p = JSON.parse(params);
  } catch {
    return no;
  }
  const c = checkParams(op, p);
  if ("refused" in c) return no;
  const a = nodeLiveData(op as LiveOp, c.params, fetch);
  if ("error" in a && a.error === "interrupted") consumeCtrlC(INTR);
  return JSON.stringify(a);
}
