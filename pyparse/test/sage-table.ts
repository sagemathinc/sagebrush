// Prints the tables of design/sage-syntax-differences.md from the data of test/pyparse-sage.test.ts:
//   node dist/test/sage-table.js [--text] [../test/fixtures/pyparse-sage]      (from pyparse/)
//   --text: the second list, of preparse's text (test/pyparse-sage-text.test.ts)
import { readFileSync } from "fs";
import { join } from "path";
import { PegenError } from "../src/index";
import { parseSage } from "../src/sage";

const args = process.argv.slice(2), text = args[0] === "--text";
if (text) args.shift();
const dir = args[0] ?? "../test/fixtures/pyparse-sage";
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const bars = (s: string) => s.replace(/\|/g, "\\|");
const cell = (s: string) => "`" + bars(s.replace(/\r/g, " ␍").replace(/\n/g, " ⏎ ")) + "`";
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

if (text) {
  const key = (options: any, input: string) => JSON.stringify([options, input]);
  const texts = new Map<string, string>();
  for (const [level, input, s] of read("answers.json")) texts.set(key(level ? { implicit: level } : {}, input), s);
  for (const [input, options, s] of read("text-answers.json")) texts.set(key(options, input), s);
  for (const g of read("text-differences.json")) {
    console.log(`\n### ${g.title}${g.own ? " (our choice)" : ""}\n${g.why}\n\n| Input | Sage 10.10 prints | Here |\n|---|---|---|`);
    const rows = g.rows.map(([options, input, ours]: any) => {
      const { implicit, ...o } = options; // (the levels mostly give the same row)
      return `| ${cell(input)}${Object.keys(o).map((k) => ` ${k}`).join("")} | ${cell(texts.get(key(options, input))!)} | ${cell(ours)} |`;
    });
    for (const r of new Set(rows)) console.log(r);
  }
} else for (const g of read("differences.json")) {
  console.log(`\n### ${g.title}${g.own ? " (our choice)" : ""}\n${g.why}\n\n| Input | Sage 10.10 prints | Here |\n|---|---|---|`);
  const rows = g.rows.map(([level, input, meaning]: any) =>
    `| ${cell(input)} | ${cell(sage.get(`${level} ${input}`)!)} | ${meaning === null ? "refused: " + bars(message(input, level)) : cell(meaning)} |`);
  for (const r of new Set(rows)) console.log(r);
}
