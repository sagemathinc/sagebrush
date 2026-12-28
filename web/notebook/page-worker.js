// Python's worker for the pages of this site that show notebooks beside other things (the Agents page, web/agents): in
// the runner's sandboxed frame, as on the notebook page and under the same conditions (web/index.html RUNNER;
// design/runner.md). A person's own notebook runs in a plain worker where the frame can't be had, and the page says so;
// an agent's Python doesn't run then, and the agent is told why.
import { RunnerWorker } from "./runner-worker.js";
import { RUNNER_BROWSER } from "./runner-browser.js";
import { createRunnerPill, givenUp } from "./runner-pill.js";
import { inApp } from "../tauri-ipc.ts";

/** Without the frame by design: the desktop app, and the tests' ?runner=0 on this computer's own addresses. */
const byDesign = () => inApp() || (new URLSearchParams(location.search).get("runner") === "0" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname));
const inFrame = () => globalThis.crossOriginIsolated === true && RUNNER_BROWSER;
// (set once the frame's page couldn't be had: while this browser says it is offline, the interpreters made after it
// don't wait for it again; online, each tries it anew)
let gaveUp = false;
const waitsOffline = () => gaveUp && navigator.onLine === false;

const plain = (base, name) => new Worker(new URL("sagebrush-worker.js", base), { type: "module", name });
const framed = (base, name, fallback) => new RunnerWorker(new URL("runner/", base).href, { name, fallback });

/** A new interpreter's worker, named `name`; `base`: the site's address, where its files are (from any page of it). */
export function pageWorker(base, name = "") {
  if (byDesign() || !inFrame()) return plain(base, name);
  if (waitsOffline()) return Object.assign(plain(base, name), { gaveUp: true });
  return framed(base, name, () => ((gaveUp = true), plain(base, name)));
}
/** Whether what `kernel` runs next runs in the frame (or without it by design): where not, only a person's own Run does. */
export function sandboxed(kernel) {
  const w = kernel?.worker?.raw ?? kernel?.worker;
  return byDesign() || (w ? !!w.frame && !givenUp(w) : inFrame() && !waitsOffline());
}

const ONLY = "not run: an agent's Python runs only in its sandbox";
const REFUSED = {
  none: `${ONLY}, which this page can't start in this browser. What helps: the person opens Sagebrush in a current Chrome, Edge, Firefox or Safari. Go on without running code, and say so.`,
  offline: `${ONLY}, which can't be loaded while this browser is offline. What helps: the person is online again. Until then go on without running code, and say so.`,
  away: `${ONLY}, which couldn't be loaded from the site just now. What helps: run it again in a minute, or the person loads the page again.`,
};
/** What runs nothing: each run is answered as not run, `refused` saying why. */
class Refusing {
  constructor(refused) { this.refused = refused; this.onmessage = null; this.onerror = null; }
  postMessage(m) {
    const say = (d) => setTimeout(() => this.onmessage?.({ data: d }));
    if (m?.init !== undefined) return say({ ready: true, version: "" });
    if (m?.id === undefined) return;
    if (m.code === undefined) return say({ id: m.id, skipped: true });
    say({ id: m.id, stream: "stderr", text: this.refused + "\n", notRun: true });
    say({ id: m.id, done: true, error: true, ms: 0 });
  }
  terminate() { this.onmessage = null; }
}
/** An agent's interpreter: in the frame, or nothing runs (`refusal`). */
export function agentWorker(base, name = "") {
  if (byDesign()) return plain(base, name);
  if (!inFrame()) return new Refusing(REFUSED.none);
  return framed(base, name, () => new Refusing(navigator.onLine === false ? REFUSED.offline : REFUSED.away));
}
/** Why an agent's `worker` runs nothing, or "". */
export const refusal = (worker) => worker?.refused ?? worker?.inner?.refused
  ?? (worker?.frame && worker.failed ? `${ONLY}, which couldn't start (${worker.failed}). What helps: run it again, or the person loads the page again.` : "");

/** The line that says so (runner-pill.js), in `mount` before `before`, while it is so of `kernel`. */
export const pageWorkerLine = (kernel, mount, before = null) =>
  createRunnerPill({ mount, before, enabled: false }).watch(kernel, (w) => w instanceof RunnerWorker && !w.inner);
