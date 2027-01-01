// `sagebrush-host agent new NAME …`, `agent new --from LIST.json` and `agent list`, asked of the host that runs here
// (make-agents.ts does it).
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { adminCall } from "../release/ask.ts";
import { expand, takeOpts } from "../release/service.ts";
import { defaultDir } from "../release/upgrade.ts";
import { GAP_MS, numbers, withNumber } from "./make-agents.ts";

export const USAGE = "agent new NAME [--n 7-10] [--on claude|codex|open] [--title T] [--folder F] [--model M] [--effort E] [--account A] [--tags a,b] [--first FILE | --first-text TEXT], agent new --from LIST.json (either with --dry-run), or agent list [--json]";
const FIELDS = ["n", "on", "title", "folder", "model", "effort", "account", "tags"];

const read = (file: string, what: string) => { try { return readFileSync(file, "utf8"); } catch (e) { throw new Error(`${what}: ${file} couldn't be read (${(e as NodeJS.ErrnoException).code ?? "no code"})`); } };
/** An entry as a person writes it, as the host takes it: `first` is a file here (from the folder `at`), `first_text` the
 *  text itself, and tags may be one text with commas. A file named with {n} is one for each number. */
function entries(x: any, at: (p: string) => string): unknown[] {
  if (!x || typeof x !== "object" || Array.isArray(x)) return [x];
  const { first, first_text, tags, ...rest } = x, one = { ...rest, ...(tags === undefined ? {} : { tags: typeof tags === "string" ? tags.split(",").map((t) => t.trim()).filter(Boolean) : tags }) };
  if (first !== undefined && first_text !== undefined) throw new Error("the first message: a file or a text, not both");
  if (first === undefined) return [first_text === undefined ? one : { ...one, first: first_text }];
  if (typeof first !== "string") throw new Error("first: a file's name");
  if (x.n === undefined || !first.includes("{n}")) return [{ ...one, first: read(at(first), "the first message") }];
  if (typeof x.name === "string" && !x.name.includes("{n}")) throw new Error("with {n} in it, the name needs it too");
  return numbers(x.n).map((n) => ({ ...one, n, first: read(at(withNumber(first, n)), "the first message") }));
}

export async function makeAgentsCli(argv: string[]): Promise<void> {
  const { got, multi, rest: [what, ...rest] } = takeOpts(argv, ["--dir", "--from", "--first", "--first-text", "--accounts", ...FIELDS.map((f) => `--${f}`)], ["--dry-run", "--json"]);
  const dir = expand(String(got["--dir"] ?? defaultDir())), usage = (why: string): never => { throw new Error(`${why}: ${USAGE}`); };
  const twice = Object.keys(multi).find((k) => multi[k].length > 1), odd = rest.find((r) => r.startsWith("-"));
  if (odd) usage(`there's no option ${odd.split("=")[0]}`);
  if (twice) usage(`${twice} is there twice`);
  const none = `Sagebrush isn't running on ${dir.replace(homedir(), "~")}, or it doesn't know this command yet: start it, or upgrade it, and try again`;

  if (what === "list") {
    if (rest.length || Object.keys(got).some((k) => !["--dir", "--json"].includes(k))) usage("only --json");
    const r = await adminCall(dir, "agents", { list: true }) ?? (() => { throw new Error(none); })();
    if (!r.ok) throw new Error(r.error);
    const l = r.list ?? [];
    if (got["--json"]) return console.log(JSON.stringify(l, null, 2));
    if (!l.length) return console.log("No agents here yet.");
    const rows = [["NAME", "STATE", "RUNS ON", "PROJECTS", "TITLE"], ...l.map((a) => [a.name ? `@${a.name}` : a.conversation, a.state, `${a.on}${a.model ? `, ${a.model}` : ""}`, a.tags.join(","), a.title])];
    const wide = rows[0].map((_, i) => Math.max(...rows.map((x) => x[i].length)));
    return console.log(rows.map((x) => x.map((s, i) => (i === x.length - 1 ? s : s.padEnd(wide[i]))).join("  ").trimEnd()).join("\n"));
  }

  if (got["--json"]) usage("--json is for agent list");
  if (got["--accounts"] !== undefined && got["--account"] !== undefined) usage("--account is there twice");
  let list: unknown[];
  if (got["--from"] !== undefined) {
    const other = Object.keys(got).find((k) => !["--dir", "--from", "--dry-run"].includes(k));
    if (rest.length || other) usage("with --from, everything else is in the list");
    const file = expand(String(got["--from"]));
    let l: unknown;
    // (JSON.parse's own words may quote the file)
    try { l = JSON.parse(read(file, "the list")); } catch (e) { throw e instanceof SyntaxError ? new Error(`${file} isn't JSON: a list like [{"name": "tests{n}", "n": "7-10", "first_text": "You are tests{n}."}]`) : e; }
    if (!Array.isArray(l)) throw new Error(`${file}: a list of agents, in [ ]`);
    list = l.flatMap((x, i) => { try { return entries(x, (p) => resolve(dirname(file), p.replace(/^~(?=$|\/)/, homedir()))); } catch (e) { throw new Error(`entry ${i + 1}: ${(e as Error).message}`); } });
  } else {
    if (rest.length !== 1) usage("one name");
    const x: Record<string, unknown> = { name: rest[0] };
    for (const f of FIELDS) if (got[`--${f}`] !== undefined) x[f] = got[`--${f}`];
    if (got["--accounts"] !== undefined) x.account = got["--accounts"];
    if (x.folder) x.folder = expand(String(x.folder));
    if (got["--first"] !== undefined) x.first = got["--first"];
    if (got["--first-text"] !== undefined) x.first_text = got["--first-text"];
    list = entries(x, expand);
  }
  const dry = !!got["--dry-run"];
  if (!dry) console.log(`Making them, the first messages ${GAP_MS / 1000} seconds apart…`);
  const r = await adminCall(dir, "agents", { make: list, dry }, 7_200_000);
  if (!r) throw new Error(`${none}. If it stopped meanwhile, run this again once it's up: those made already are left alone`);
  if (!r.ok) throw new Error(r.error);
  const said = { made: dry ? "would be made" : "made", finished: dry ? "would be finished" : "finished (it was half made)", there: "there already: left alone", failed: dry ? "can't be made" : "not made, or not all of it" };
  const made = r.agents ?? [];
  for (const m of made) console.log(`@${m.name}  ${said[m.did]}${m.began ? (dry ? ", with its first message" : ", at work on its first message") : ""}${m.why ? `: ${m.why}` : ""}${m.conversation ? `  (${m.conversation})` : ""}`);
  if (made.some((m) => m.did === "made" || m.did === "finished") && list.some((x) => (x as { folder?: unknown } | null)?.folder)) console.log("An agent works in its folder once it's told to keep to one (its mode, on the Agents page). Until then it works in Sagebrush's own folder: name the folder in its first message.");
  if (dry) console.log("Nothing was changed.");
  if (made.some((m) => m.did === "failed")) process.exitCode = 1;
}
