// Live data on the command line (src/live-data.ts): what the page does for a
// notebook, the host does here, with its own network.  Only seaborn.dataset:
// the one URL its checked name makes (seabornDatasetUrl), a plain GET with no
// redirect followed, cut past SEABORN_MAX_BYTES, within LIVE_DEADLINE_MS, and
// each dataset's text kept for the process's life, so a dataset is read once.
// FRED needs the reader's key, which only the web app holds: unavailable here.
//
// Python waits synchronously, so the fetch runs in a child process of this
// same Node (spawnSync), which writes the body to its stdout: exit 0, the
// body; 3, a 404; anything else (a network error, another status, a body past
// the cap), unavailable; killed at the deadline, a timeout.  Never in a graded
// run, as in a notebook (src/notebook-session.ts).

import { spawnSync } from "child_process";
import { checkAnswer, checkParams, datasetText, seabornDatasetUrl, LIVE_DEADLINE_MS, SEABORN_MAX_BYTES, type LiveAnswer, type LiveOp, type LiveParams } from "./live-data";
import { INTR, INTR_GRADING } from "./runtime/interrupt";

const FETCH = `(async () => {
  const [url, max, ms] = process.argv.slice(1);
  let r;
  try {
    r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(+ms) });
  } catch {
    process.exit(4);
  }
  if (r.status === 404) process.exit(3);
  if (r.status !== 200 || !r.body) process.exit(4);
  const out = [];
  let n = 0;
  try {
    for await (const c of r.body) {
      n += c.length;
      if (n > +max) process.exit(5);
      out.push(c);
    }
  } catch {
    process.exit(4);
  }
  process.stdout.write(Buffer.concat(out), () => process.exit(0));
})();`;

/** One fetch of `url`: its bytes, or the closed error.  (Replaced in tests: no network there.) */
export type FetchOnce = (url: string) => Uint8Array | { error: "not_found" | "unavailable" | "timeout" };
export const fetchOnce: FetchOnce = (url) => {
  const r = spawnSync(process.execPath, ["-e", FETCH, url, String(SEABORN_MAX_BYTES), String(LIVE_DEADLINE_MS - 5000)], {
    stdio: ["ignore", "pipe", "ignore"],
    timeout: LIVE_DEADLINE_MS,
    killSignal: "SIGKILL",
    maxBuffer: SEABORN_MAX_BYTES + 1,
    windowsHide: true,
  });
  if (r.error && (r.error as NodeJS.ErrnoException).code === "ETIMEDOUT") return { error: "timeout" };
  if (r.status === 3) return { error: "not_found" };
  if (r.error || r.status !== 0 || !r.stdout) return { error: "unavailable" };
  return new Uint8Array(r.stdout);
};

const kept = new Map<string, string>();
const KEPT = 16;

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
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  }
  return a;
}

/** R.host.live_data for the command line's hosts (src/cli.ts, src/kernel.ts): the request as lib/_sbdata_live.py
 * sends it, checked, then answered; the answer's JSON. */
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
  return JSON.stringify(nodeLiveData(op as LiveOp, c.params, fetch));
}
