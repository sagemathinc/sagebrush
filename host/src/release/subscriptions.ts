// `sagebrush-host subscriptions`: what's chosen for the Claude and Codex subscriptions of the running host
// (agents/accounts.ts choice), and `subscriptions move on|off`, `subscriptions ask on|off` to change it. Asked of the host
// over its admin endpoint (admin.ts), as `browsers` is. A page has the same switches (verbs/accounts.ts accounts.choice).
import { command, lines } from "./advice.ts";
import { adminCall, oldHost } from "./ask.ts";
import { expand, isOld, notRunning, takeOpts } from "./service.ts";
import { defaultDir } from "./upgrade.ts";

export async function subscriptionsCli(argv: string[]) {
  const { got, rest } = takeOpts(argv, ["--dir"], []), [what, to] = rest;
  if (rest.length && (rest.length !== 2 || !["move", "ask"].includes(what) || !["on", "off"].includes(to))) throw new Error(`subscriptions doesn't know ${rest.join(" ")}: it's "move on", "move off", "ask on" or "ask off"`);
  const dir = expand(String(got["--dir"] ?? defaultDir())), r = await adminCall(dir, "subscriptions", what ? { [what]: to === "on" } : {});
  if (!r) {
    const s = await adminCall(dir, "status"), old = s ? null : oldHost(dir);
    throw new Error(old ? isOld(dir, old) : !s ? notRunning(dir) : s.waiting ? `Sagebrush on ${dir} isn't up yet: ${s.waiting.why}` : `the sagebrush-host running on ${dir} is ${s.version}, from before this command. Restart it into a newer version:${lines(command(dir, "upgrade"))}`);
  }
  if ("error" in r) throw new Error(r.error);
  console.log(`move ${r.move ? "on" : "off"}: ${r.move ? "a chat goes to the subscription with the most to lose, also while its own has room" : "a chat stays on its subscription while that has room"}.
      Anthropic's plan limits assume ordinary, individual usage.
ask ${r.ask ? "on" : "off"}: Claude Code and Codex are ${r.ask ? "" : "not "}asked how much of each subscription is used${r.ask ? "" : "; Sagebrush goes by what turns report"}.`);
}
