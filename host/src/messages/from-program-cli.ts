// `sagebrush-host agent send NAME[,NAME…] (--file F | --text T | -) [--from WORD] [--low]`, for scripts: it ends with 0 only once
// the host has written the message down for every agent named (from-program.ts).
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { adminCall } from "../release/ask.ts";
import { expand, takeOpts } from "../release/service.ts";
import { defaultDir } from "../release/upgrade.ts";

export const USAGE = "agent send NAME[,NAME…] (--file F | --text T | -) [--from WORD] [--low] [--wait SECONDS]";

export async function fromProgramCli(argv: string[]): Promise<void> {
  const { got, multi, rest: [, ...rest] } = takeOpts(argv, ["--dir", "--file", "--text", "--from", "--wait"], ["--now", "--queue", "--low"]);
  const dir = expand(String(got["--dir"] ?? defaultDir())), usage = (why: string): never => { throw new Error(`nothing was sent: ${why}: ${USAGE}`); };
  const stdin = rest.includes("-"), names = rest.filter((r) => r !== "-"), odd = names.find((r) => r.startsWith("-")), twice = Object.keys(multi).find((k) => multi[k].length > 1);
  if (odd) usage(`there's no option ${odd.split("=")[0]}`);
  if (twice) usage(`${twice} is there twice`);
  // (never taken for less than it says)
  if (got["--now"]) usage("there's no --now: an agent at work gets a program's message within its turn");
  if (names.length !== 1) usage("one list of names, with commas");
  if (Number(stdin) + Number(got["--file"] !== undefined) + Number(got["--text"] !== undefined) !== 1) usage("the message: --file, --text or -, one of them");
  const wait = Number(got["--wait"] ?? 20);
  if (!Number.isFinite(wait) || wait < 0 || wait > 3600) usage("--wait: seconds, at most 3600");
  let text = String(got["--text"] ?? "");
  if (stdin || got["--file"] !== undefined) {
    const f = stdin ? 0 : expand(String(got["--file"]));
    try { text = readFileSync(f, "utf8"); } catch (e) { throw new Error(`nothing was sent: ${stdin ? "what was piped in" : f} couldn't be read (${(e as NodeJS.ErrnoException).code ?? "no code"})`); }
  }
  const body = { to: names[0].split(",").map((s) => s.trim()).filter(Boolean), text, from: String(got["--from"] ?? "a script"), key: randomBytes(12).toString("hex"), ...(got["--low"] ? { low: true } : {}) };
  // (a host that restarts is away for some seconds: asked again with the same key, which sends it once)
  const until = Date.now() + wait * 1000;
  let r = await adminCall(dir, "send", body);
  while (!r && Date.now() < until) { await new Promise((ok) => setTimeout(ok, Math.min(1000, Math.max(50, until - Date.now())))); r = await adminCall(dir, "send", body); }
  if (!r) throw new Error(`not known to be sent: Sagebrush didn't answer on ${dir.replace(homedir(), "~")} for ${wait} seconds, or it doesn't know this command yet`);
  if (!r.ok) throw new Error(r.error);
  for (const s of r.sent) (s.is === "failed" ? console.error : console.log)(`@${s.name}  ${s.is === "sent" ? "sent" : s.is === "held" ? "written down, and held for now" : "NOT sent"}${s.why ? `: ${s.why}` : ""}`);
  if (body.low && !r.low) console.error("This Sagebrush is from before --low: the message begins a turn all the same");
  if (r.sent.some((s) => s.is === "failed") || !r.sent.length) process.exitCode = 1;
}
