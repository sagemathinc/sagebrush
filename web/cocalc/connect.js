// The per-project CoCalc entry's connection to the project's host: session.js's `connect` seam ({host, token, projectId}
// -> the files.project-<id> service's methods, each answering the service's reply or throwing its refusal, plus
// close()). A refusal of the connection's own sign-in carries `signIn: true` (conat-wire.js): every later call on that
// connection gets it, so the session connects again before its next call. The real one is S2's adapter over CoCalc's conat files client (web/cocalc/conat-files.js connectFiles, once
// the pinned client lands); until then every call is refused OFFLINE with a plain reason, so the entry says it can't
// reach the project's files instead of hanging. The swap is this file's one export.

const METHODS = ["read", "versions", "writeIfUnchanged", "create", "list", "rename", "trash", "mkdir", "unlink"];

/** The connection to the project's host (not yet available: every call refused OFFLINE). */
export function connect() {
  const refuse = async () => { throw Object.assign(new Error("Sagebrush can't reach this project's files yet"), { code: "OFFLINE", reason: "NO_CONNECT" }); };
  const c = { close() {} };
  for (const m of METHODS) c[m] = refuse;
  return c;
}
