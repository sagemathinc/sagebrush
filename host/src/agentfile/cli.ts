// `sagebrush-host agent export CHAT [FILE]`: an agent of the host that runs here as a file (make.ts). `agent import FILE`:
// such a file (format.ts) taken in by it. With only the file it says what's in it and changes nothing. To take it in, the
// person says what a file can't be believed on: whether it's their own (then what "the person" says in it counts as their
// words, and the agent may do here what their other agents may) or another's; and of their own, whether the old agent is
// stopped, so that two never go on as one.
import { homedir } from "node:os";
import { resolve } from "node:path";
import { adminCall } from "../release/ask.ts";
import { command } from "../release/advice.ts";
import { expand, takeOpts } from "../release/service.ts";
import { defaultDir } from "../release/upgrade.ts";
import { nameFor } from "./files.ts";
import { look, type Look, openFile } from "./read.ts";

const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} kB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`);
const PROGRAM = { claude: "Claude Code", codex: "Codex" };
function said(l: Look): string {
  const m = l.manifest, a = m.agent, files = Object.keys(m.files).filter((n) => n.startsWith("files/")).length;
  return [
    `${a.title || "An agent"}${a.name ? ` (@${a.name.replace(/^@/, "")})` : ""}`,
    `  runs on       ${PROGRAM[a.program]}${a.model ? `, ${a.model}` : ""}${a.effort ? `, thinking level ${a.effort}` : ""}`,
    `  from          ${m.from.kind}${m.from.name ? ` (${m.from.name})` : ""}${m.made ? `, made ${new Date(m.made).toISOString().slice(0, 10)}` : ""}`,
    `  messages      ${l.messages} to the agent, with its answers`,
    ...(l.first ? [`  first         ${l.first}`, `  last          ${l.last}`] : []),
    `  its context   ${l.context ? `${l.context.messages} messages${l.context.compacted ? ", from its last summary on" : ""}` : "not in the file: it gets the end of the chat instead"}`,
    `  files         ${files || "none"}`,
    `  size          ${size(l.bytes)} unpacked`,
    ...m.left_out.map((s, i) => `  ${i ? "        " : "left out"}      ${s}`),
  ].map((s) => s.replace(/[\p{Cc}\p{Cf}]+/gu, " ")).join("\n");
}

export async function agentCli(argv: string[]): Promise<void> {
  if (argv[0] === "from-cocalc") { const { fromCocalcCli } = await import("./from-cocalc.ts"); return fromCocalcCli(argv.slice(1)); }
  if (argv[0] === "send") { const { fromProgramCli } = await import("../messages/from-program-cli.ts"); return fromProgramCli(argv); }
  if (argv[0] === "new" || argv[0] === "list") { const { makeAgentsCli } = await import("../agents/make-agents-cli.ts"); return makeAgentsCli(argv); }
  const { got, rest: [what, ...rest] } = takeOpts(argv, ["--dir", "--name"], ["--mine", "--theirs", "--copy", "--moved", "--as-mine", "--again", "--for-other", "--context"]);
  const dir = expand(String(got["--dir"] ?? defaultDir())), file = resolve(expand(what === "export" ? rest[1] ?? nameFor(rest[0] ?? "") : rest.at(-1) ?? ""));
  const ask = async (body: unknown) => {
    const r = await adminCall(dir, "agentfile", body, 1_800_000);
    if (!r) throw new Error(`Sagebrush isn't running on ${dir.replace(homedir(), "~")}, or it doesn't know this command yet: start it, or upgrade it, and try again`);
    if (!r.ok) throw new Error(r.error);
    return r;
  };
  if (what === "export" && (rest.length === 1 || rest.length === 2)) {
    const other = !!got["--for-other"], m = (await ask({ make: rest[0], out: file, other, context: !!got["--context"] })).made!;
    console.log(`${file}, ${size(m.size)}: ${m.messages} message${m.messages === 1 ? "" : "s"} to the agent, with its answers${m.files ? `, ${m.files} attached file${m.files === 1 ? "" : "s"}` : ""}${m.context === null ? "" : `, ${m.context} messages of its context`}.\nLeft out:\n${m.left_out.map((s) => `  - ${s}`).join("\n")}\nWhoever has the file can read all of it.`);
    return;
  }
  if (what !== "import" || rest.length !== 1) throw new Error("agent import FILE [--mine (--copy | --moved) | --theirs [--as-mine]] [--name NAME] [--again], or agent export CHAT [FILE] [--for-other [--context]]");
  const l = await look(await openFile(file));
  console.log(said(l));
  if (!!got["--mine"] === !!got["--theirs"] || (got["--mine"] && !got["--copy"] === !got["--moved"])) {
    const it = (...how: string[]) => command(dir, "agent", "import", file, ...how);
    console.log(`\nNothing was changed. If you made this file yourself, take it in with one of these:\n  ${it("--mine", "--copy")}\n      the old agent may go on: this one is a second one, with a name of its own\n  ${it("--mine", "--moved")}\n      you stopped the old agent: this one goes on in its place, under its name\nIt may then do on this computer what your other agents here may.\nIf someone else made it:\n  ${it("--theirs")}\n      a new agent that has read the end of that chat. It asks before it changes anything${l.context ? `\n  ${it("--theirs", "--as-mine")}\n      it goes on from all that agent knew: everything that person told it then counts as said by you` : ""}`);
    return;
  }
  const t = (await ask({ take: file, how: { mine: !!got["--mine"], moved: !!got["--moved"], asMine: !!got["--as-mine"], again: !!got["--again"], ...(got["--name"] ? { name: String(got["--name"]) } : {}) } })).taken!;
  console.log(`\nIt's in: "${t.title}"${t.handle ? `, @${t.handle}` : ""}, with ${t.messages} messages${t.files ? ` and ${t.files} files` : ""}. It does nothing until you write to it.${t.unnamed ? `\nIt couldn't have the name it was to have: ${t.unnamed}. You can give it another in the Agents page.` : ""}${t.dropped ? `\n${t.dropped} lines of its log were of kinds Sagebrush doesn't know: left out.` : ""}`);
}
