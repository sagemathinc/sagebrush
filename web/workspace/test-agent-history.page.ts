// The page of test-agent-history.mjs: a real workspace (api.ts, this browser's IndexedDB), "This browser" as a location
// over it, the agents' TimeTravel hook, the notebook's history classes and the agents' file tools, from one bundle.
export { Workspace, NB_HISTORY_HOOK } from "./api";
export { browserLocation } from "./location-browser";
export { installAgentHistory, takeMissed } from "./agent-history";
export { authorOf, authorProblem, authorText, stepText, versionLine } from "./author";
export { NotebookHistory, AUTHORED_PAYLOAD_MAX, authoredTooLarge } from "../notebook/history.js";
export { IdbPatchStore, openHistoryDb } from "../notebook/stores.js";
export { PATCH_PAYLOAD_MAX } from "./e2e/doc-payload";
export { fileTools } from "../agents/om/file-tools";
export { authorFor, missedNotice } from "../agents/om/open-model";
