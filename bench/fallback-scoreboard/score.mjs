import { isDeepStrictEqual as same } from "node:util";

function close(want, got, rtol, atol) {
  if (Array.isArray(want))
    return Array.isArray(got) && want.length === got.length && want.every((w, i) => close(w, got[i], rtol, atol));
  return Number.isFinite(want) && Number.isFinite(got) && Math.abs(want - got) <= atol + rtol * Math.abs(want);
}

export function budgetFailure(row, actual) {
  const ms = row.compare === "timing(budget_ms)" ? actual.first_ms : actual.elapsed_ms.at(-1);
  if (row.budget_ms != null && (!Number.isFinite(ms) || ms < 0 || ms > row.budget_ms)) return "over time budget";
  if (row.budget_bytes != null && (!Number.isSafeInteger(actual.bytes) || actual.bytes < 0 ||
      actual.bytes < (row.min_bytes ?? 0) || actual.bytes > row.budget_bytes)) return "download budget";
  if (row.ready_budget_ms != null || row.restart) {
    if (!Number.isFinite(actual.ready_ms) || actual.ready_ms < 0 ||
        actual.ready_ms > Math.min(ms, row.ready_budget_ms ?? ms)) return "runtime ready time";
  }
  if (row.stop && !actual.interrupted) return "Stop did not interrupt";
}

export function score(row, expected, actual) {
  const timing = row.compare === "timing(budget_ms)";
  const reportOnly = timing && row.budget_ms == null;
  const fail = reason => ({ status: reportOnly ? "skip" : "fail", reason });
  if (actual.issue) {
    if (actual.issue === "timeout" || ["perf", "interrupt", "memory"].includes(row.category)) return fail(actual.issue);
    return { status: "skip", reason: actual.issue };
  }
  const numeric = /^numeric\(([^,]+),\s*([^)]+)\)$/.exec(row.compare);
  const image = row.compare === "image(width, height, nonblank)";
  if (!numeric && !image && !timing && !["exact-text", "error-class"].includes(row.compare))
    throw Error("Unknown comparison for " + row.id);
  const reason = budgetFailure(row, actual);
  if (reason) return fail(reason);
  if (actual.cells.length !== expected.cells.length) return fail("incomplete run");
  for (const [i, cell] of expected.cells.entries()) {
    const got = actual.cells[i];
    if (cell.length !== got.length) return fail("output count differs");
    for (const [j, want] of cell.entries()) {
      const value = got[j];
      if (value.image?.invalid) return fail(value.image.invalid);
      if (value.error !== want.error) return fail(`expected ${want.error ?? "output"}, got ${value.error ?? "output"}`);
      if (want.error && row.compare === "error-class") continue;
      if (numeric && "text/plain" in want) {
        const ref = JSON.parse(want["text/plain"]);
        let n;
        try { n = JSON.parse(value["text/plain"]); } catch { return fail("non-numeric output"); }
        if (!close(ref, n, Number(numeric[1]), Number(numeric[2]))) return fail("numeric mismatch");
      } else if (image && want.image) {
        if (!value.image?.nonblank || !same(want.image, value.image)) return fail("blank or wrong size");
      } else if (!same(want, value)) {
        const missing = Object.keys(want).find(k => k.startsWith("text/") && !(k in value));
        return fail(missing ? "missing " + missing : "output differs");
      }
    }
  }
  for (const [name, content] of Object.entries(expected.writes)) {
    if (actual.writes[name] == null) return fail("missing project file");
    if (actual.writes[name].invalid) return fail(actual.writes[name].invalid);
    if (!same(content, actual.writes[name])) return fail("project file differs");
  }
  if (timing && !Number.isFinite(actual.first_ms)) return { status: "skip", reason: "no first output time" };
  return { status: reportOnly ? "report" : "pass" };
}

export function table({ perf, started, sagebrush, chrome, oracle, rows }) {
  const base = perf ? "../../.." : "../..";
  const summary = (name, group) => {
    const counts = ["pass", "fail", "skip", "report"].map(s => group.filter(r => r.status === s).length);
    return `| ${name} | ${counts.join(" | ")} |`;
  };
  const detail = ({ id, category, status, reason, actual }) => {
    const ms = category === "cold-start" || category === "perf" ? actual.first_ms : actual.elapsed_ms?.at(-1);
    return `| ${category} | ${id} | ${status} | ${ms?.toFixed(1) ?? "–"} | ${actual.ready_ms?.toFixed(1) ?? "–"} | ${actual.bytes ?? "–"} | ${reason ?? ""} |`;
  };
  return [
    "# CPython fallback · " + started.slice(0, 10), "",
    `Sagebrush \`${sagebrush}\` · ${chrome} · Pyodide ${oracle.pyodide} · native CPython ${oracle.python}`, "",
    `[Browser results](python.json) · [Native outputs](${base}/rows/python/ORACLE.json) · [Gaps](${base}/gaps.md)`, "",
    "| Category | Pass | Fail | Skip | Report only |", "|---|---:|---:|---:|---:|",
    ...Object.entries(Object.groupBy(rows, r => r.category)).map(([k, v]) => summary(k, v)), summary("Total", rows), "",
    "Stop measures click to interruption. Memory measures the final cell. Startup and restart measure first visible output. Refusal measures time to the handled error after warmup. Bytes count encoded Pyodide transfers.", "",
    "| Category | Row | Result | ms | Ready ms | Bytes | Difference |", "|---|---|---|---:|---:|---:|---|", ...rows.map(detail), "",
  ].join("\n");
}
