// `sagebrush-host agent send NAME[,NAME…] (--file F | --text T | -) [--from WORD] [--until-read SECONDS]`, for scripts
// (from-program.ts). It ends with
//   0  the host has written the message down for every agent named; with --until-read: each of them has read it
//   1  it isn't written down for every one: the lines say for whom it is; none, if there are no lines
//   3  (--until-read) written down for each, and not known to be read by every one in that time: it still goes, once
//   4  not known: no host answered. It may have been written down
// --wait is only how long it looks for a host that answers (scripts give it, and take any end but 0 for "send it again").
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { adminCall } from "../release/ask.ts";
import { expand, takeOpts } from "../release/service.ts";
import { defaultDir } from "../release/upgrade.ts";

export const USAGE = "agent send NAME[,NAME…] (--file F | --text T | -) [--from WORD] [--until-read SECONDS] [--wait SECONDS]";

export async function fromProgramCli(argv: string[]): Promise<void> {
  const { got, multi, rest: [, ...rest] } = takeOpts(argv, ["--dir", "--file", "--text", "--from", "--wait", "--until-read"], ["--now", "--queue"]);
  const dir = expand(String(got["--dir"] ?? defaultDir())), usage = (why: string): never => { throw new Error(`nothing was sent: ${why}: ${USAGE}`); };
  const stdin = rest.includes("-"), names = rest.filter((r) => r !== "-"), odd = names.find((r) => r.startsWith("-")), twice = Object.keys(multi).find((k) => multi[k].length > 1);
  if (odd) usage(`there's no option ${odd.split("=")[0]}`);
  if (twice) usage(`${twice} is there twice`);
  // (never taken for less than it says)
  if (got["--now"]) usage("--now isn't needed: an agent at work gets a program's message into its running turn");
  if (names.length !== 1) usage("one list of names, with commas");
  if (Number(stdin) + Number(got["--file"] !== undefined) + Number(got["--text"] !== undefined) !== 1) usage("the message: --file, --text or -, one of them");
  const waits = got["--until-read"] !== undefined, reads = Number(got["--until-read"] ?? 0), wait = Number(got["--wait"] ?? 20);
  if (!Number.isFinite(reads) || reads < 0 || reads > 3600) usage("--until-read: seconds, at most 3600");
  if (!Number.isFinite(wait) || wait < 0 || wait > 3600) usage("--wait: seconds, at most 3600");
  let text = String(got["--text"] ?? "");
  if (stdin || got["--file"] !== undefined) {
    const f = stdin ? 0 : expand(String(got["--file"]));
    try { text = readFileSync(f, "utf8"); } catch (e) { throw new Error(`nothing was sent: ${stdin ? "what was piped in" : f} couldn't be read (${(e as NodeJS.ErrnoException).code ?? "no code"})`); }
  }
  const body = { to: names[0].split(",").map((s) => s.trim()).filter(Boolean), text, from: String(got["--from"] ?? "a script"), key: randomBytes(12).toString("hex"), states: true };
  // (a host that restarts is away for some seconds: asked again with the same key, which sends it once)
  const until = Date.now() + wait * 1000;
  let r = await adminCall(dir, "send", body);
  while (!r && Date.now() < until) { await new Promise((ok) => setTimeout(ok, Math.min(1000, Math.max(50, until - Date.now())))); r = await adminCall(dir, "send", body); }
  if (!r) { console.error(`sagebrush-host: not known to be sent: no host answered on ${dir.replace(homedir(), "~")} for ${wait} seconds, or it doesn't know this command yet`); process.exitCode = 4; return; }
  if (!r.ok) throw new Error(r.error);
  let sent = r.sent;
  const end = Date.now() + reads * 1000;
  const failed = new Set(sent.filter((s) => s.is === "failed").map((s) => s.name)), over = () => sent.every((s) => s.is === "read" || failed.has(s.name));
  // (asked by its key and the chats it went to, whatever they're called by then, over a path that sends nothing. A host that
  //  restarts meanwhile still has it. One from before 0.1.35 names no chats: it can't say what became of it)
  const old = waits && !over() && sent.some((s) => !failed.has(s.name) && !s.chat), ask = sent.filter((s) => s.chat);
  while (waits && !old && !over() && Date.now() < end) {
    await new Promise((ok) => setTimeout(ok, Math.min(1000, Math.max(50, end - Date.now()))));
    const l = await adminCall(dir, "sent", { key: body.key, chats: ask.map((s) => s.chat) }), by = new Map((l?.ok ? l.sent : []).map((s) => [s.chat, s]));
    sent = sent.map((s) => { const x = s.chat ? by.get(s.chat) : undefined; return x && x.is !== "unknown" ? { ...x, name: s.name } : s; });
  }
  const SAYS: Record<(typeof sent)[number]["is"], string> = { read: "read", given: "given to it, and not known to be read yet", waiting: "written down, and waiting", held: "written down, and held for now", failed: "NOT sent", unknown: "not known here" };
  for (const s of sent) (s.is === "failed" ? console.error : console.log)(`@${s.name}  ${SAYS[s.is]}${s.why ? `: ${s.why}` : ""}`);
  if (old) console.error("sagebrush-host: this host is from before 0.1.35 and can't say whether an agent has read it");
  if (failed.size || !sent.length) process.exitCode = 1;
  else if (waits && !over()) process.exitCode = 3;
}
