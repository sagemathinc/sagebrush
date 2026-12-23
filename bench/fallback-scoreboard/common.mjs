import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const here = fileURLToPath(new URL(".", import.meta.url)), root = join(here, "../..");
export const dir = join(here, "rows/python");
export const json = (file) => JSON.parse(readFileSync(file, "utf8"));
export const hash = (data) => createHash("sha256").update(data).digest("hex");

export function pin() {
  const page = readFileSync(join(root, "web/fallback/index.html"), "utf8");
  const [, base, file, integrity] = page.match(/pyodide: \{\s+base: "([^"]+)"[^]*?lock: \["(pyodide-lock.json)", "(sha384-[^"]+)"\]/);
  return { base, file, integrity };
}

export const perfRow = row => ["perf", "interrupt", "memory"].includes(row.category);

export function rows() {
  const order = ["imports", "numpy", "pandas", "matplotlib", "scipy", "sympy", "files", "interrupt", "memory", "cold-start", "perf"];
  const categories = readdirSync(dir).filter(f => f.endsWith(".json") && f !== "ORACLE.json").map(f => f.slice(0, -5));
  const seen = new Set();
  return categories.sort((a, b) => order.indexOf(a) - order.indexOf(b)).flatMap(category =>
    json(join(dir, category + ".json")).map(row => {
      if (typeof row.id !== "string" || !/^[a-z][a-z0-9-]*$/.test(row.id) || seen.has(row.id) || !Array.isArray(row.code) ||
          !row.code.length || !row.code.every(c => typeof c === "string" && c.trim())) throw Error("Bad row " + row.id);
      if (row.budget_ms != null && (!Number.isFinite(row.budget_ms) || row.budget_ms < 0))
        throw Error("Invalid timing budget for " + row.id);
      for (const key of ["budget_bytes", "min_bytes", "ready_budget_ms"])
        if (row[key] != null && (!Number.isSafeInteger(row[key]) || row[key] < 0))
          throw Error("Invalid " + key + " for " + row.id);
      if ("min_bytes" in row && (!Number.isSafeInteger(row.min_bytes) ||
          row.budget_bytes == null || row.min_bytes > row.budget_bytes))
        throw Error("Invalid download range for " + row.id);
      seen.add(row.id);
      for (const path of [...Object.keys(row.files ?? {}), ...(row.writes ?? [])])
        if (!/^[\w-][\w.-]*$/.test(path)) throw Error("Expected a project filename");
      return { category, ...row };
    }));
}
