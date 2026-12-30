// The LaTeX editor on a page of its own (/tex-frame/, web/latex/frame.html), for a .tex of a place (a host's folders,
// Cloud's My files) in the Agents page's pane: the same editor as /?tex=, without the notebook page around it (its
// 1.6 MB script, its workspace and its database, none of which such a document uses), so it opens as fast as its file
// can be read. The document is read and written by the page around this frame (place-ws.ts). That page may load this one
// before a file is chosen, so it's ready: everything here is fetched at once, and the file asked for (hello), which is
// answered when there is one.
import { mountPlaceTex } from "./boot-place";
import { followTheme, themedAround } from "../workspace/theme";
import { texSplit } from "../workspace/resize";
import { RUNNER_BROWSER } from "../notebook/runner-browser.js";

const SANDBOX = "/sagebrush-latex-sandbox.js", WORKER = "/sagebrush-latex-worker.js";
(globalThis as any).__sbTexSplit = texSplit;
const fid = new URLSearchParams(location.search).get("tex");
if (fid && /^[0-9a-f]{16}$/.test(fid) && parent !== window) {
  if (themedAround()) followTheme();
  const root = document.createElement("div");
  document.body.append(root);
  // (the engine's script, which the editor starts as a worker once it has the text)
  void fetch(WORKER).then((r) => r.arrayBuffer()).catch(() => {});
  // (Run's interpreter classes, as index.html's texSandbox has them where the page runs code in the runner: fetched at
  //  the first Run)
  void mountPlaceTex(root, fid, globalThis.crossOriginIsolated === true && RUNNER_BROWSER ? { load: () => import(SANDBOX) } : null, () => import(SANDBOX));
}
