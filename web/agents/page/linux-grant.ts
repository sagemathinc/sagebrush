// The grant for Claude and Codex in the browser (page/linux.ts answers the calls; web/workspace/agent-frame-host.ts checks
// each against it): the tools the guest's MCP servers list, and the lines its instructions get about them. No DOM here.
import { BROWSER_PLACE } from "../../workspace/address";
import type { ToolGrant, ToolSchema } from "../../workspace/agent-frame-host";
import type { Grant } from "../../workspace/agent-grant";
import type { PairState, RunSide } from "../../workspace/agent-pair";
import { FIND_RULE } from "../../workspace/message-link";
import { FIND_MESSAGE } from "../find-message";
import { FILE_TOOLS, FILES_INSTRUCTION } from "../om/file-tools";
import { CONTEXT_RULE } from "../om/context-note";
import { placeMap } from "../om/place-map";

export const RUN_TOOLS: ToolSchema[] = [
  { name: "run_notebook", description: "Run a notebook in this browser (its path, /x.ipynb or browser:/x.ipynb), cell by cell, in the notebook beside the chat (opened there if it isn't): its outputs are shown and saved, and returned here.", inputSchema: { type: "object", properties: { path: { type: "string" }, timeout_s: { type: "integer", minimum: 1, maximum: 600 } }, required: ["path"], additionalProperties: false } },
  { name: "run_file", description: "Run a Python (.py) or Sage (.sage) script in this browser (its path) in Sagebrush's sandbox in the page; its output is returned. (MATLAB or Magma code: a notebook of that mode, with run_notebook.)", inputSchema: { type: "object", properties: { path: { type: "string" }, timeout_s: { type: "integer", minimum: 1, maximum: 600 } }, required: ["path"], additionalProperties: false } },
  { name: "latex_build", description: "Build a LaTeX document in this browser (.tex: articles, Beamer slides, SageTeX with its Sage code run) as Sagebrush shows it beside the chat. Returns the build's report (its errors and warnings, by line) and up to 4 rendered pages as images. Build after writing a .tex file and fix what the report says.", inputSchema: { type: "object", properties: { path: { type: "string" }, pages: { type: "array", items: { type: "integer", minimum: 1, maximum: 10000 }, minItems: 1, maxItems: 4 }, timeout_s: { type: "integer", minimum: 1, maximum: 600 } }, required: ["path"], additionalProperties: false } },
];
/** How things here are done, and Sagebrush's functions: the open models' own tool (om/py-tools.ts), its words for an agent
 *  whose code runs elsewhere. */
export const SEARCH_TOOL: ToolSchema = { name: "search", description: `How anything in Sagebrush is done ("whiteboard", "post on the message board", "sage notebook"), and its functions by what they do ("count primes", "plot a curve"), for the code of a notebook here.`, inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false } };
export const RUN_NAMES = new Set(RUN_TOOLS.map((t) => t.name));
export const RUN_INSTRUCTION = "Run what you make with run_notebook (a notebook), run_file (a .py or .sage script) and latex_build (a .tex document): they take a file in this browser, by its path (/notes/x.ipynb, or browser:/notes/x.ipynb). After you change a .tex file, build it and fix what the report says; after you change a notebook, run it or check it with notebook_check.";
/** The grant, as the frame lists it to the guest's MCP servers. more: the person's memory and board (page/global.ts). */
export function linuxGrant(more: { tools: ToolSchema[]; instruction: string } = { tools: [], instruction: "" }): ToolGrant {
  const tools: ToolSchema[] = [...FILE_TOOLS, FIND_MESSAGE].map((t) => ({ name: t.name, description: t.doc, inputSchema: { type: "object", properties: t.args, required: t.required, additionalProperties: false } }));
  return { tools: [...tools, ...RUN_TOOLS, SEARCH_TOOL, ...more.tools], instructions: `${placeMap({ memory: more.tools.length > 0 })}\n${FILES_INSTRUCTION} ${CONTEXT_RULE} ${RUN_INSTRUCTION} ${FIND_RULE}${more.instruction}` };
}
/** A run verb's arguments, checked before the verbs see them. */
export function runArgs(name: string, a: Record<string, unknown>): { path: string; timeout_s?: number; pages?: number[] } {
  if (typeof a.path !== "string" || !a.path || a.path.length > 4096) throw new Error("path must be a file's path in this browser");
  let path = a.path.startsWith(`${BROWSER_PLACE}:`) ? a.path.slice(BROWSER_PLACE.length + 1) : a.path;
  if (!path.startsWith("/")) throw new Error(`${name} takes a file in this browser: /x or ${BROWSER_PLACE}:/x`);
  path = path.replace(/\/{2,}/g, "/");
  if (a.timeout_s !== undefined && !(Number.isSafeInteger(a.timeout_s) && (a.timeout_s as number) >= 1 && (a.timeout_s as number) <= 600)) throw new Error("timeout_s must be 1 to 600 seconds");
  if (name === "latex_build") {
    if (!/\.tex$/i.test(path)) throw new Error("latex_build builds a .tex file");
    // (as the executor takes them (run-holder.ts runParams): 1 to 4 page or frame numbers, each 1 to 10,000)
    if (a.pages !== undefined && !(Array.isArray(a.pages) && a.pages.length >= 1 && a.pages.length <= 4 && a.pages.every((n) => Number.isSafeInteger(n) && n >= 1 && n <= 10000))) throw new Error("pages: 1 to 4 page numbers, each 1 to 10,000");
  }
  if (Object.keys(a).some((k) => !["path", "timeout_s", ...(name === "latex_build" ? ["pages"] : [])].includes(k))) throw new Error(`${name} takes path${name === "latex_build" ? ", pages" : ""} and timeout_s only`);
  return { path, ...(a.timeout_s !== undefined ? { timeout_s: a.timeout_s as number } : {}), ...(a.pages !== undefined ? { pages: a.pages as number[] } : {}) };
}
/** The run verbs' side for an agent in the browser's run (page/linux.ts linuxRun): "May run code" with `folders` of this
 *  browser's files, bound to the chat's running turn. The grant is in force only while the page's agents are (`open`),
 *  that turn runs (`signal`, aborted when the turn ends, by Stop, its finish or the frame going) and the person still
 *  has the files open to the chat (`may`): once it isn't, the run is told (onChange) and ends at its next step, as a
 *  pairing's run ends when its grant does. Files only read: its code changes none, nor from when they became so. */
export function frameRunSide(o: { actor: string; agent: string; signal: AbortSignal; open(): boolean; folders: string[]; may(): "off" | "read" | "write"; changed(f: () => void): () => void; context?: { conversation: string; turnId: string }; done(v: unknown): void }): RunSide {
  const now = Date.now();
  let grant: Grant = { id: "linux-frame", agent: o.agent, client: /codex/.test(o.actor) ? "codex" : "claude-code", folders: o.folders, write: o.may() === "write", run: true, expires: null, created: now, lastUsed: now };
  const first = grant;
  // (only ever narrowed while it runs)
  const on = () => { const l = o.may(); if (grant.write && l !== "write") grant = { ...grant, write: false }; return !o.signal.aborted && o.open() && l !== "off"; };
  return {
    grant: first, agent: first.agent, actor: o.actor, now: () => Date.now(),
    current: (g) => g === first && on(),
    live: { state: (): PairState => (on() ? "granted" : "closed"), grant: () => (on() ? grant : null), closeReason: () => (o.signal.aborted ? "the turn ended" : "") },
    onChange: (cb) => { const f = () => cb(); o.signal.addEventListener("abort", f, { once: true }); const off = o.changed(f); return () => { off(); o.signal.removeEventListener("abort", f); }; },
    reply: (result) => o.done({ result }),
    fail: (code, message) => o.done({ error: { code, message } }),
    ...(o.context ? { context: o.context } : {}),
  };
}
