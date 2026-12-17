import { isDeepStrictEqual as same } from "node:util";

function close(want, got, rtol, atol) {
  if (Array.isArray(want))
    return Array.isArray(got) && want.length === got.length && want.every((w, i) => close(w, got[i], rtol, atol));
  return Number.isFinite(want) && Number.isFinite(got) && Math.abs(want - got) <= atol + rtol * Math.abs(want);
}

export function score(row, expected, actual) {
  const timing = row.compare === "timing(budget_ms)";
  const reportOnly = timing && row.budget_ms == null;
  const fail = reason => ({ status: reportOnly ? "skip" : "fail", reason });
  if (actual.issue) return actual.issue === "timeout" ? fail("timeout") : { status: "skip", reason: actual.issue };
  const numeric = /^numeric\(([^,]+),\s*([^)]+)\)$/.exec(row.compare);
  const image = row.compare === "image(width, height, nonblank)";
  if (!numeric && !image && !timing && !["exact-text", "error-class"].includes(row.compare))
    throw Error("Unknown comparison for " + row.id);
  const ms = timing ? actual.first_ms : actual.elapsed_ms.at(-1);
  if (row.budget_ms != null && (!Number.isFinite(ms) || ms > row.budget_ms)) return fail("over time budget");
  if (row.stop && !actual.interrupted) return fail("Stop did not interrupt");
  if (actual.cells.length !== expected.cells.length) return fail("incomplete run");
  for (const [i, cell] of expected.cells.entries()) {
    const got = actual.cells[i];
    if (cell.length !== got.length) return fail("output count differs");
    for (const [j, want] of cell.entries()) {
      const value = got[j];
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
    if (!same(content, actual.writes[name])) return fail("project file differs");
  }
  if (timing && !Number.isFinite(ms)) return { status: "skip", reason: "no first output time" };
  return { status: reportOnly ? "report" : "pass" };
}

export function table({ started, sagebrush, chrome, oracle, rows }) {
  const summary = (name, group) => {
    const counts = ["pass", "fail", "skip", "report"].map(s => group.filter(r => r.status === s).length);
    return `| ${name} | ${counts.join(" | ")} |`;
  };
  const detail = ({ id, category, status, reason, actual }) => {
    const ms = category === "cold-start" ? actual.first_ms : actual.elapsed_ms?.at(-1);
    return `| ${category} | ${id} | ${status} | ${ms?.toFixed(1) ?? "–"} | ${reason ?? ""} |`;
  };
  return [
    "# CPython fallback · " + started.slice(0, 10), "",
    `Sagebrush \`${sagebrush}\` · ${chrome} · Pyodide ${oracle.pyodide} · native CPython ${oracle.python}`, "",
    "[Browser results](python.json) · [Native outputs](../../rows/python/ORACLE.json) · [Gaps](../../gaps.md)", "",
    "| Category | Pass | Fail | Skip | Report only |", "|---|---:|---:|---:|---:|",
    ...Object.entries(Object.groupBy(rows, r => r.category)).map(([k, v]) => summary(k, v)), summary("Total", rows), "",
    "Times measure the final cell through completion. Stop starts at the click. Cold starts measure language selection to first output on fresh pages with an empty and then a primed HTTP cache.", "",
    "| Category | Row | Result | ms | Difference |", "|---|---|---|---:|---|", ...rows.map(detail), "",
  ].join("\n");
}
