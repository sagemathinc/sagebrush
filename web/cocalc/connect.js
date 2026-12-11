// The per-project CoCalc entry's connection to the project's host: session.js's `connect` seam ({host, token, projectId}
// -> the page contract's file methods (on the project's fs.project-<id> subject), each answering or throwing, plus
// close()). The real one is S2's adapter over CoCalc's fs API (web/cocalc/fs-files.js, plan v3.26 section 2.6); until
// its transport lands every call is refused OFFLINE with a plain reason, so the entry says it can't reach the project's
// files instead of hanging. The swap is this file's one export.
// (the swap: `export const connect = makeConnect({ connectWire, fsCalls })`, web/cocalc/fs-files.js over
//  web/cocalc/conat-wire.js, once that module lands)

const METHODS = ["read", "versions", "writeIfUnchanged", "create", "list", "rename", "trash", "mkdir", "unlink"];

/** The connection to the project's host (not yet available: every call refused OFFLINE). */
export function connect() {
  const refuse = async () => { throw Object.assign(new Error("Sagebrush can't reach this project's files yet"), { code: "OFFLINE", reason: "NO_CONNECT" }); };
  const c = { close() {} };
  for (const m of METHODS) c[m] = refuse;
  return c;
}
