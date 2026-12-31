// `sagebrush-host pause` stops everything on this computer that Sagebrush runs, and `sagebrush-host resume` has it go on
// (link/stopping.ts): what the site's "Stop everything" does, typed at the computer. Asked of the running host over its
// admin endpoint (admin.ts), as `browsers` is: only its own user can. Resume lets no browser in that was there before a
// stop: each signs in again itself, or is let in with `browsers yes CODE`.
import { command, lines } from "./advice.ts";
import { adminCall, oldHost } from "./ask.ts";
import { expand, isOld, notRunning, takeOpts } from "./service.ts";
import { defaultDir } from "./upgrade.ts";

/** cutting the agents off, and asking the site, may both take a while */
const WAIT_MS = 90_000;

export async function stopCli(what: "pause" | "resume", argv: string[]) {
  const { got, rest } = takeOpts(argv, ["--dir"], []);
  if (rest.length) throw new Error(`${what} doesn't know ${rest.join(" ")}`);
  const dir = expand(String(got["--dir"] ?? defaultDir()));
  // (said first: it may stand still itself before it could say so)
  if (what === "pause") console.log(`If you typed this in a terminal opened in Sagebrush, that terminal stops too, and so does a web browser that was first opened from there. Type the command that has all go on in one of the computer's own:${lines(command(dir, "resume"))}`);
  const r = await adminCall(dir, what, {}, WAIT_MS);
  if (!r) {
    const s = await adminCall(dir, "status"), old = s ? null : oldHost(dir);
    throw new Error(old ? isOld(dir, old) : !s ? notRunning(dir) : s.waiting ? `the program on ${dir} isn't up yet: ${s.waiting.why}` : `the program running on ${dir} (${s.version}) gave no answer. If it's from before this command, restart it into a newer version:${lines(command(dir, "upgrade", "--now"))}`);
  }
  if ("error" in r) throw new Error(r.error);
  console.log(what === "pause" ? paused(dir, r) : resumed(dir, r));
}
type Said = Exclude<Awaited<ReturnType<typeof adminCall<"pause">>>, null | { ok: false }>;
const paused = (dir: string, r: Said) => `${r.already ? "Everything here was stopped already." : "Everything here is stopped: agents, their jobs, terminals, notebooks and sensors. Nothing is deleted. A program that another service of this computer runs (systemd, cron, a container), or that hides where it's from, isn't stopped by this."}${r.left ? `\n${r.left} program${r.left === 1 ? "" : "s"} couldn't be stopped, and may still run.` : ""}\nTo have it go on:${lines(command(dir, "resume"))}`;
const resumed = (dir: string, r: Said) => (r.newer ? `Everything here was stopped once more meanwhile, and stays stopped. If you mean that one too, type it again:${lines(command(dir, "resume"))}`
  : r.site ? "Nothing here is stopped now. The site couldn't be asked, so if everything was stopped there, this computer stops when it hears of it. Type this again then."
  : r.nothing ? "Nothing here is stopped."
  : `Everything here goes on. Now sign in again in each browser. One that this computer doesn't know, or that can't sign in, shows a code of twelve characters. If it's yours:${lines(command(dir, "browsers", "yes", "CODE"))}`);
