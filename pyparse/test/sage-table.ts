// Prints the tables of design/sage-syntax-differences.md from the data of test/pyparse-sage.test.ts:
//   node dist/test/sage-table.js [../test/fixtures/pyparse-sage]      (from pyparse/)
import { readFileSync } from "fs";
import { join } from "path";
import { PegenError } from "../src/index";
import { parseSage } from "../src/sage";

const dir = process.argv[2] ?? "../test/fixtures/pyparse-sage";
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const bars = (s: string) => s.replace(/\|/g, "\\|");
const cell = (s: string) => "`" + bars(s.replace(/\n/g, " ⏎ ")) + "`";
const sage = new Map<string, string>(read("answers.json").map(([level, input, text]: any) => [`${level} ${input}`, text]));

function message(src: string, implicit: number): string {
  try {
    parseSage(src, "exec", { implicit });
  } catch (e) {
    if (e instanceof PegenError) return e.info.msg;
    throw e;
  }
  throw new Error(`not refused: ${src}`);
}

for (const g of read("differences.json")) {
  console.log(`\n### ${g.title}${g.own ? " (our choice)" : ""}\n${g.why}\n\n| Input | Sage 10.10 prints | Here |\n|---|---|---|`);
  const rows = g.rows.map(([level, input, meaning]: any) =>
    `| ${cell(input)} | ${cell(sage.get(`${level} ${input}`)!)} | ${meaning === null ? "refused: " + bars(message(input, level)) : cell(meaning)} |`);
  for (const r of new Set(rows)) console.log(r);
}
