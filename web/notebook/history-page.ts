// What /sagebrush-history.js holds: the notebooks' TimeTravel (history.js), and what the Agents page shows this browser's own
// with (../agents/past-panel.ts), which loads with it, once it's asked for.
export * from "./history.js";
export { openPast } from "../agents/notebook-past";
export { pastPanel } from "../agents/past-panel";
