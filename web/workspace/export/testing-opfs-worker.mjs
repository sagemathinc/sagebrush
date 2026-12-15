// A bun Worker over the OPFS stand-in, for the stand-in's own unit rows (test-export-unit.mjs; not shipped): two of
// these ask for one file's sync handle at once (exactly one may get it), and one is terminated while holding it (the
// handle is released, as Chromium releases a dead worker's).
//   { op: "init", root } -> { ok }   (the stand-in installed over `root`)
//   { op: "open", name } -> { ok } or { ok: false, name: the DOMException's name };   { op: "close" } -> { ok }
import { installOpfs } from "./testing-opfs.mjs";

let handle = null;
onmessage = async (ev) => {
  const { op, name, root } = ev.data;
  try {
    if (op === "init") installOpfs(root);
    else if (op === "open") handle = await (await (await navigator.storage.getDirectory()).getFileHandle(name)).createSyncAccessHandle();
    else if (op === "close") { handle?.close(); handle = null; }
    postMessage({ ok: true });
  } catch (e) { postMessage({ ok: false, name: e?.name ?? String(e) }); }
};
