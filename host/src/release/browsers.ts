// `sagebrush-host browsers`: the browsers and apps paired with the running host, `browsers yes CODE` to say that a new one is
// yours (it can do nothing until you do: sessions.ts), by the twelve characters it shows itself, which this never prints; and `browsers remove CODE` to end one's pairing, for somebody who has no other paired browser left to do it in. Asked of the host over its admin endpoint
// (admin.ts), as `pair` is: only its own user can. A browser's code is its key's fingerprint, which a browser's own list
// has too (web/agents/page/host-browsers.ts).
import { command, lines } from "./advice.ts";
import { adminCall, type LetIn, oldHost, type PairedBrowser } from "./ask.ts";
import { expand, isOld, notRunning, takeOpts } from "./service.ts";
import { defaultDir } from "./upgrade.ts";

const day = (t: number) => new Date(t).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
const minute = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const nameOf = (b: Pick<PairedBrowser, "name" | "kind">) => b.name || (b.kind === "browser" ? "a browser without a name" : `an app without a name (${b.kind || "unknown"})`);
/** The list, the one used last first, those with no way in any more at the end. */
export const listText = (l: PairedBrowser[]) => [...l].sort((a, b) => Number(!!(a.out || a.idle)) - Number(!!(b.out || b.idle)) || b.lastUsed - a.lastUsed).map((b) => `  ${b.code}  ${nameOf(b)}, paired ${day(b.added)}, ${b.out ? `signed out ${day(b.out)}: it can't connect` : `last used ${day(b.lastUsed)} at ${minute(b.lastUsed)}${b.idle ? ", too long ago to connect" : ""}`}${b.unanswered && !b.out && !b.idle ? (b.asksNoMore ? ". WAITS FOR YOUR YES, and asks no more: press Ask again there" : ". WAITS FOR YOUR YES: is it yours?") : ""}`).join("\n");
/** The one meant by `said`: its whole code or how it begins (4 letters or more), in any case, with or without the dashes. */
export function meant(l: PairedBrowser[], said: string): PairedBrowser {
  const bare = (s: string) => s.toUpperCase().replace(/-/g, ""), t = bare(said), hits = /^[A-Z2-7]{4,16}$/.test(t) ? l.filter((b) => bare(b.code).startsWith(t)) : [];
  if (hits.length === 1) return hits[0];
  throw new Error(hits.length ? `${said} begins the code of ${hits.length} browsers: give more of it. Nothing was removed` : `no browser paired with this computer has a code that begins with ${said}: nothing was removed`);
}

export async function browsersCli(argv: string[]) {
  const { got, rest } = takeOpts(argv, ["--dir"], []), [verb, ...codes] = rest;
  if (verb !== undefined && verb !== "remove" && verb !== "yes") throw new Error(`browsers doesn't know ${rest.join(" ")}`);
  const dir = expand(String(got["--dir"] ?? defaultDir())), l = await adminCall(dir, "browsers");
  if (!l) {
    const s = await adminCall(dir, "status"), old = s ? null : oldHost(dir);
    throw new Error(old ? isOld(dir, old) : !s ? notRunning(dir) : s.waiting ? `Sagebrush on ${dir} isn't up yet: ${s.waiting.why}` : `the sagebrush-host running on ${dir} is ${s.version}, from before this command. Restart it into a newer version:${lines(command(dir, "upgrade", "--now"))}`);
  }
  if (!verb) {
    console.log(l.length ? `Paired with this computer:\n${listText(l)}${l.some((b) => b.unanswered && !b.out && !b.idle) ? `\nOne that waits can do nothing here yet. If it's yours, type the code that it shows (twelve characters, not the one in this list):${lines(command(dir, "browsers", "yes", "CODE"))}` : ""}\nTo end one's pairing, with what it runs here (agents' work goes on):${lines(command(dir, "browsers", "remove", "CODE"))}` : `No browser is paired with this computer. To pair one:${lines(command(dir, "pair"))}`);
    return;
  }
  if (!codes.length) throw new Error(`which one? ${verb === "yes" ? "Type the code that the new browser shows, twelve characters" : `Give its code from the list:${lines(command(dir, "browsers"))}`}`);
  if (verb === "yes") {
    // (written with spaces, it's still one)
    const r = await adminCall(dir, "answer", { code: codes.join(" ") });
    if (!r) throw new Error("nothing was let in: Sagebrush gave no answer");
    if ("error" in r) throw new Error(`nothing was let in: ${r.error}`);
    console.log(`Let in ${nameOf(r)}${r.kind === "cli" ? ", a command-line device" : r.kind === "app" && r.name ? ", an app" : ""} (${r.code}): it can use this computer now, as you can.`);
    return;
  }
  // (all of them looked up first: one that isn't there, and none goes)
  const going = new Set(codes.map((c) => meant(l, c))), left = new Map<string, LetIn>(), gone = new Set([...going].map((b) => b.code));
  for (const b of going) {
    const r = await adminCall(dir, "remove", { code: b.code });
    if (!r?.ok) throw new Error(`${nameOf(b)} (${b.code}) wasn't removed: ${r ? r.error : "Sagebrush gave no answer"}`);
    console.log(`Removed ${nameOf(b)} (${b.code}): ${b.out || b.idle ? "what it said of your other computers no longer counts here" : "it's disconnected, and has to be paired again to come back"}.`);
    for (const x of ("letIn" in r && r.letIn) || []) if (!gone.has(x.code)) left.set(x.code, x);
  }
  const its = [...left.values()], paired = its.filter((x) => !x.out && !x.idle), out = its.filter((x) => x.out || x.idle), who = going.size === 1 ? "it" : "them";
  const said = [
    ...(paired.length ? [`Let in by ${who}, and still paired:`, ...paired.map((x) => `  ${x.code}  ${nameOf(x)}`)] : []),
    ...(out.length ? [`Let in by ${who}, and no longer able to connect:`, ...out.map((x) => `  ${x.code}  ${nameOf(x)}, ${x.out ? `signed out ${day(x.out)}` : `${x.lastUsed ? `last used ${day(x.lastUsed)}: ` : ""}it has to be paired again to come back`}`)] : []),
  ];
  if (left.size) console.log(`${said.join("\n")}\nTo remove ${left.size === 1 ? "that one" : "those"} too:${lines(command(dir, "browsers", "remove", ...left.keys()))}`);
}
