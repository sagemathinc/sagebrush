// run_notebook, run_file and latex_build for an open model: the verbs Claude and Codex in this browser have
// (page/linux.ts answers them all), as tool specs, and their results as text a model reads: each cell's output with
// its error, a script's output, a LaTeX build's problems by line and its pages. No DOM here.
import { ends, RESULT_MAX, type ToolOut, type ToolSpec } from "./harness";

const S = { type: "string" };
/** The longest a run may take (the verbs' own most), and how long one is given when the model doesn't say. */
export const RUN_SECONDS = 600;
const TIME = { type: "integer", minimum: 1, maximum: RUN_SECONDS };
export const RUN_SPECS: ToolSpec[] = [
  { name: "run_notebook", changes: true, args: { path: S, timeout_s: TIME }, required: ["path"], doc: `Run a notebook in this browser (browser:/x.ipynb) from its first cell to its last, in a fresh interpreter, beside the chat where the person sees it: its outputs are saved in it, and you get each cell's. It stops at the first error. At most ${RUN_SECONDS} s (timeout_s: less). Run a notebook you wrote or changed.` },
  { name: "run_file", changes: true, args: { path: S, timeout_s: TIME }, required: ["path"], doc: `Run a Python (.py) or Sage (.sage) script in this browser (browser:/x.py), in its own folder, with a fresh interpreter: you get what it prints. At most ${RUN_SECONDS} s; longer work: run_python.` },
  { name: "latex_build", changes: true, args: { path: S, pages: { type: "array", items: { type: "integer", minimum: 1 }, minItems: 1, maxItems: 4 }, timeout_s: TIME }, required: ["path"], doc: `Build a LaTeX document in this browser (browser:/x.tex: articles, Beamer slides, SageTeX with its code run), as Sagebrush shows it: you get its errors and warnings, by line. Build after every change to a .tex file and fix what it says.` },
];
export const RUNS = new Set(RUN_SPECS.map((t) => t.name));
/** …as told to a model that sees pictures: the pages come with the report. */
export const withPages = (specs: ToolSpec[]): ToolSpec[] => specs.map((t) => (t.name !== "latex_build" ? t : { ...t, doc: `${t.doc} You see its first page as a picture, or the pages you ask for (pages: [2, 3], at most 4): look at them.` }));
export const RUN_RULE = "Run what you make: a notebook with run_notebook, a script with run_file, a LaTeX document with latex_build.";

/** What a run answered (web/workspace/run-verbs.ts), or why it didn't. */
export type RunAnswer = { result?: Record<string, unknown>; error?: { code: string; message: string } };
type Cell = { n: number; status: string; out?: string; images?: { count?: number } };
type Problem = { severity?: string; line?: number | null; message?: string; file?: string };
type Page = { n?: number; png?: string };

const secs = (ms: unknown) => (typeof ms === "number" ? `, ${(ms / 1000).toFixed(1)} s` : "");
const some = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** What a run couldn't use or change, if anything. */
function refusedOf(r: Record<string, unknown>): string {
  const x = r.refused as { paths?: string[]; more?: string; outside?: string } | undefined;
  const all = [...(x?.paths ?? []).slice(0, 10), ...(x && (x.paths?.length ?? 0) > 10 ? [`and ${x.paths!.length - 10} more`] : []), ...(x?.more ? [x.more] : []), ...(x?.outside ? [x.outside] : [])];
  return all.length ? `\nNot changed by the run (it may not): ${all.join(", ")}` : "";
}
/** Outputs, each whole while they fit `room` together; the long ones share what the short ones leave. */
function share(outs: string[], room: number): string[] {
  let left = room, n = outs.length;
  const most = new Map<number, number>();
  for (const i of outs.map((_, i) => i).sort((a, b) => outs[a].length - outs[b].length)) { const m = Math.min(outs[i].length, Math.floor(left / n--)); most.set(i, m); left -= m; }
  return outs.map((o, i) => (o.length <= most.get(i)! ? o : most.get(i)! < 80 ? "[output left out here: read the notebook]" : ends(o, most.get(i)!)));
}

/** A run's answer as the model reads it, in at most `max` characters. */
export function runText(name: string, path: string, a: RunAnswer, max = RESULT_MAX): ToolOut {
  if (a.error || !a.result) return { text: String(a.error?.message ?? "It didn't answer."), isError: true };
  const r = a.result, isError = r.ok !== true;
  if (r.ended === "stopped") return { text: "The run was stopped before its end.", isError: true };
  if (r.ended === "revoked") return { text: "The run ended: the person changed which files this chat may use while it ran.", isError: true };
  if (r.ended === "timeout") return { text: `The run was ended at its time limit, and nothing it did was kept. A run here has at most ${RUN_SECONDS} s (timeout_s): make it smaller, or compute with run_python, which has no limit.`, isError: true };
  const foot = refusedOf(r), body = max - foot.length;
  if (name === "run_file") {
    const out = String(r.stdout ?? ""), err = String(r.stderr ?? ""), head = `${isError ? "Failed" : "Ran"}: ${path}${secs(r.ms)}`;
    const [o, e] = share([out, err], body - head.length - 40);
    return { text: `${head}\n${o}${e ? `${o && !o.endsWith("\n") ? "\n" : ""}[errors]\n${e}` : o ? "" : "(it printed nothing)"}${foot}`, ...(isError ? { isError } : {}) };
  }
  if (name === "run_notebook") {
    const cells = Array.isArray(r.cells) ? r.cells as Cell[] : [], ran = cells.filter((c) => c.status !== "skipped"), left = cells.length - ran.length;
    const bad = ran.find((c) => c.status === "error");
    const kept = r.saved === "saved" ? "Its outputs are saved in it: read it again before you edit it." : r.saved === undefined ? "" : "Its outputs are not saved in it (it ran on a copy).";
    const head = `${bad ? `Code cell ${bad.n} failed` : isError ? "Failed" : "Ran"}: ${path}, ${ran.length} of ${some(cells.length, "code cell")}${secs(r.ms)}. ${kept}`.trimEnd();
    const plots = (c: Cell) => (c.images?.count ? ` (${some(c.images.count, "picture")}: read the notebook to see ${c.images.count === 1 ? "it" : "them"})` : "");
    const marks = ran.map((c) => `\n\n[${c.n}] ${c.status}${c.out ? "" : ", no output"}${plots(c)}${c.out ? "\n" : ""}`), end = left ? `\n\nNot run: the ${some(left, "cell")} after it.` : "";
    const outs = share(ran.map((c) => c.out ?? ""), Math.max(0, body - head.length - end.length - marks.join("").length));
    return { text: `${head}${marks.map((m, i) => m + (ran[i].out ? outs[i] : "")).join("")}${end}${foot}`, ...(isError ? { isError } : {}) };
  }
  // (a build whose document couldn't be made has no report, only why)
  const rep = r.report as { problems?: Problem[]; class?: string; frames?: unknown[] } | null | undefined, sage = r.sagetex as { ran?: number; failed?: number } | undefined;
  const probs = [...(rep?.problems ?? [])].sort((a, b) => Number(b.severity === "error") - Number(a.severity === "error")), errors = probs.filter((p) => p.severity === "error").length;
  const pages = (Array.isArray(r.pages) ? r.pages as Page[] : []).filter((p) => typeof p.png === "string" && p.png.length < 1 << 20).slice(0, 4);
  const head = [
    `${rep ? "Built" : "Not built"}: ${path}${secs(r.ms)}${rep ? `, ${probs.length ? [errors ? some(errors, "error") : "", probs.length - errors ? some(probs.length - errors, "warning") : ""].filter(Boolean).join(" and ") : "no errors or warnings"}` : ""}.${!rep && r.reason ? ` ${String(r.reason).slice(0, 1000)}` : ""}`,
    rep?.class === "beamer" && rep.frames ? `${some(rep.frames.length, "slide")}.` : "",
    sage?.ran ? `Its code: ${sage.ran} run${sage.failed ? `, ${sage.failed} failed` : ""}.` : "",
    Array.isArray(r.overflow) && r.overflow.length ? `More than fits on: ${rep?.class === "beamer" ? "slide" : "page"} ${r.overflow.join(", ")}.` : "",
  ].filter(Boolean).join(" ");
  let text = head, shown = 0;
  for (const p of probs) {
    const l = `\n${p.severity ?? "error"}${p.file ? ` in ${p.file}` : ""}${p.line ? `, line ${p.line}` : ""}: ${String(p.message ?? "").slice(0, 600)}`;
    if (text.length + l.length > body - 60) break;
    text += l; shown++;
  }
  if (shown < probs.length) text += `\n[… ${some(probs.length - shown, "more problem")}: fix these first]`;
  return { text: text + foot, ...(isError ? { isError } : {}), ...(pages.length ? { images: pages.map((p) => (p.png!.startsWith("data:") ? p.png! : `data:image/png;base64,${p.png}`)) } : {}) };
}
