// The notices of two optional packages (optional/pandas, optional/sklearn-datasets) for the notices file that the web site and
// the programs show, since they load those packages (scripts/third-party-notices.mjs): the texts are taken from the packages'
// NOTICE.md, and one that is missing there is an error.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const squeezed = (text) => text.replace(/\s+/g, " ").trim();
const DATA = "The optional package sklearn-datasets: the data (CC BY 4.0)";
const DATASETS = ["Iris", "Wine", "Breast Cancer Wisconsin (Diagnostic)", "Optical Recognition of Handwritten Digits"];

/** Those sections; `numpySection` is NOTICE.md's about NumPy, which has the licence that pandas' package names too. */
export function optionalNotices(root, numpySection) {
  const read = (dir) => readFileSync(join(root, "optional", dir, "NOTICE.md"), "utf8").replace(/\r\n/g, "\n");
  const lacks = (dir, what) => { throw new Error(`optional/${dir}/NOTICE.md lacks ${what}`); };
  const pandas = read("pandas"), sections = pandas.split(/\n(?=## )/).map((s) => s.trim());
  const licence = (s) => /^```\n([\s\S]*?)\n```$/m.exec(s)?.[1] ?? "";
  const numpy = sections.find((s) => s.startsWith("## NumPy ")) ?? "", klib = sections.find((s) => s.startsWith("## klib ")) ?? "";
  if (!/object_argsort/.test(numpy) || !/^Copyright .*NumPy Developers/m.test(licence(numpy))) lacks("pandas", "NumPy's licence for object_argsort");
  if (!squeezed(numpySection).includes(squeezed(licence(numpy)))) throw new Error("NOTICE.md's section NumPy hasn't the licence that optional/pandas/NOTICE.md gives");
  if (!/^Copyright .*Attractive Chaos/m.test(licence(klib)) || !/Permission is hereby granted[\s\S]*WITHOUT WARRANTY OF ANY KIND/.test(licence(klib))) lacks("pandas", "klib's licence");
  const data = read("sklearn-datasets"), address = "https://creativecommons.org/licenses/by/4.0/";
  if (!data.includes(address)) lacks("sklearn-datasets", "the address of the data's licence");
  const credits = DATASETS.map((name) => data.split("\n").find((l) => l.startsWith(`- **${name}:** `) && /https:\/\/doi\.org\/\S+\w/.test(l)) ?? lacks("sklearn-datasets", `the credit of ${name}`));
  // (the package's file has pandas' licence above klib's; here it isn't)
  const own = "(BSD 3-Clause, above)";
  if (!klib.includes(own)) lacks("pandas", `"${own}" in klib's section`);
  return [
    `### The optional package pandas: ${klib.slice(3).replace(own, "(BSD 3-Clause; the package has pandas' license in `py/pandas/_pd_license.py`)")}`,
    `\`object_argsort\` in the same package's \`py/pandas/_pd_rank.py\` is ported from ${/^## (NumPy \S+)/.exec(numpy)[1]}, under NumPy's license (BSD 3-Clause): it is in the section NumPy above.`,
    `### ${DATA}`,
    `The data of the four datasets is from the UCI Machine Learning Repository, under the Creative Commons Attribution 4.0\nInternational license (${address}). It is as scikit-learn ships it, with one change:\nit is written as Python string literals.`,
    credits.join("\n"),
  ].join("\n\n");
}
