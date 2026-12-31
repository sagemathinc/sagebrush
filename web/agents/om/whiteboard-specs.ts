// The five whiteboard tools as an agent is told them: the same ones in the browser (file-tools.ts) and on a host
// (host/src/tools/whiteboard-tools.ts), by the same names. What each does is in board/agent-ops.ts.
import type { ToolSpec } from "./harness";

/** The smallest whiteboard, as an agent writes a new one. */
export const BOARD_FORM = `{"format":"sagebrush-board","version":1,"title":"…","nodes":[{"id":"a","title":"…","text":"Markdown, $x^2$"},{"id":"b","code":"print(1)"}],"edges":[{"from":"a","to":"b"}]}`;

const S = { type: "string" }, I = { type: "integer", minimum: 1 };
export const WHITEBOARD_PLACE = { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" }, color: S, in: S, page: I };
/** A whiteboard's (.board.json), item by item (whiteboard-tools.ts; board/agent-ops.ts). */
export const WHITEBOARD_TOOLS: ToolSpec[] = [
  { name: "whiteboard_read", args: { path: S, page: I, id: S, offset: { type: "integer", minimum: 0 } }, required: ["path"], doc: "A whiteboard (.board.json) as text: its items with their ids, places and texts, and its arrows. id: one item, whole." },
  { name: "whiteboard_add", changes: true, args: { path: S, kind: { type: "string", enum: ["note", "formula", "code", "arrow", "frame"] }, text: S, title: S, from: S, to: S, mode: S, ...WHITEBOARD_PLACE }, required: ["path", "kind"], doc: "Add one item to a whiteboard; answers its id. text: a note's Markdown, a formula's LaTeX, the code, an arrow's label. An arrow goes from one id to another. in: a frame's id. Leave out x and y unless the person says where: the board finds a place." },
  { name: "whiteboard_change", changes: true, args: { path: S, id: S, text: S, title: S, mode: S, ...WHITEBOARD_PLACE }, required: ["path"], doc: "Change an item of a whiteboard by its id: only the fields you give. x, y move it; in puts it in a frame (\"\": out of it). Without id, title is the whiteboard's own." },
  { name: "whiteboard_delete", changes: true, args: { path: S, ids: { type: "array", items: S }, with_contents: { type: "boolean" }, page: I }, required: ["path", "ids"], doc: "Delete items of a whiteboard by their ids, and their arrows. with_contents: a frame with what's in it." },
  { name: "whiteboard_run", args: { path: S, id: S, page: I }, required: ["path", "id"], doc: "Run a whiteboard's code item on a copy, after the ones before it, and get its output. The whiteboard isn't changed." },
];
