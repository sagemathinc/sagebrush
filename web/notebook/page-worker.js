// Python's worker for the pages of this site that show notebooks beside other things (the Agents page, web/agents): in
// the runner's sandboxed frame, as on the notebook page and under the same conditions (web/index.html RUNNER;
// design/runner.md).
import { RunnerWorker } from "./runner-worker.js";
import { RUNNER_BROWSER } from "./runner-browser.js";
import { createRunnerPill } from "./runner-pill.js";
import { inApp } from "../tauri-ipc.ts";

const inFrame = () => !(new URLSearchParams(location.search).get("runner") === "0" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) && globalThis.crossOriginIsolated === true && RUNNER_BROWSER && !inApp();
// (set once the frame's page couldn't be had: the interpreters made after it don't wait for it again, until this browser
// says it is online)
let gaveUp = false;
globalThis.addEventListener?.("online", () => { gaveUp = false; });

/** A new interpreter's worker, named `name`; `base`: the site's address, where its files are (from any page of it). */
export function pageWorker(base, name = "") {
  const plain = () => new Worker(new URL("sagebrush-worker.js", base), { type: "module", name });
  if (!inFrame()) return plain();
  if (gaveUp) return Object.assign(plain(), { gaveUp: true });
  return new RunnerWorker(new URL("runner/", base).href, { name, fallback: () => ((gaveUp = true), plain()) });
}
/** The line that says so (runner-pill.js), in `mount` before `before`, while it is so of `kernel`. */
export const pageWorkerLine = (kernel, mount, before = null) =>
  createRunnerPill({ mount, before, enabled: false }).watch(kernel, (w) => w instanceof RunnerWorker && !w.inner);
