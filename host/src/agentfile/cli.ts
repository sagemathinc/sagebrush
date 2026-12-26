// `sagebrush-host agent import FILE`: an agent's file (format.ts) taken in by the host that runs here. With only the file it
// says what's in it and changes nothing. To take it in, the person says two things a file can't be believed on: that it's
// their own (what "the person" says in it will count as their words, and the agent may do here what their other agents may), and whether
// the old agent is stopped, so that two never go on as one.
import { homedir } from "node:os";
import { statfsSync } from "node:fs";
import { adminCall, plain } from "../release/ask.ts";
import { command } from "../release/advice.ts";
import { expand, takeOpts } from "../release/service.ts";
import { defaultDir } from "../release/upgrade.ts";
import { sourceOf } from "./take.ts";
import { look, type Look, openFile, unpack } from "./read.ts";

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
  const { got, rest: [what, ...rest] } = takeOpts(argv, ["--dir", "--name"], ["--mine", "--copy", "--moved", "--again"]);
  if (what !== "import" || rest.length !== 1) throw new Error("agent import FILE [--mine (--copy | --moved)] [--name NAME] [--again]");
  const dir = expand(String(got["--dir"] ?? defaultDir())), file = expand(rest[0]);
  const o = await openFile(file), l = await look(o), a = l.manifest.agent;
  console.log(said(l));
  if (!got["--mine"] && (got["--copy"] || got["--moved"])) throw new Error("only a file you made yourself, for yourself, can be taken in for now: say so with --mine. In another person's file their words would count as yours");
  if (!got["--mine"] || !got["--copy"] === !got["--moved"]) {
    const it = (how: string) => command(dir, "agent", "import", file, "--mine", how);
    console.log(`\nNothing was changed. If you made this file yourself, take it in with one of these:\n  ${it("--copy")}\n      the old agent may go on: this one is a second one, with a name of its own\n  ${it("--moved")}\n      you stopped the old agent: this one goes on in its place, under its name\nIt may then do on this computer what your other agents here may.`);
    return;
  }
  const s = statfsSync(dir), room = s.bavail * s.bsize;
  if (room < l.bytes * 2 + 200e6) throw new Error(`there's too little room on the disk: ${size(room)} free, and this needs ${size(l.bytes * 2 + 200e6)}`);
  const ask = async (body: unknown) => {
    const r = await adminCall(dir, "import", body, 600_000);
    if (!r) throw new Error(`no host runs on ${dir.replace(homedir(), "~")}, or it doesn't know this command yet: start it, or upgrade it, and try again`);
    if (!r.ok) throw new Error(r.error);
    return r;
  };
  const from = `${l.manifest.from.kind === "cocalc" ? "CoCalc" : l.manifest.from.kind === "sagebrush" ? "another Sagebrush host" : "another place"}${l.manifest.from.name ? ` (${l.manifest.from.name})` : ""}`;
  const place = (await ask({ begin: { program: a.program, title: a.title, name: a.name ?? "", ...(got["--name"] ? { handle: String(got["--name"]) } : {}), moved: !!got["--moved"], source: sourceOf(l.manifest), again: !!got["--again"], model: a.model, effort: a.effort, from, made: l.manifest.made, kind: l.manifest.from.kind } })).place!;
  try {
    const u = await unpack(o, place), t = (await ask({ finish: place.conversation, unpacked: u })).taken!;
    console.log(`\nIt's in: "${plain(t.title, 200)}"${t.handle ? `, @${t.handle}` : ""}, with ${u.messages} messages${u.files ? ` and ${u.files} files (${plain(place.files)})` : ""}. It does nothing until you write to it.${u.dropped ? `\n${u.dropped} lines of its log were of kinds this host doesn't know: left out.` : ""}`);
  } catch (e) { await ask({ cancel: place.conversation }).catch(() => {}); throw e; }
}
