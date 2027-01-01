// `sagebrush-host browsers`: the browsers and apps paired with the running host, `browsers yes CODE` to say that a new one is
// yours (it can do nothing until you do: sessions.ts), by the twelve characters it shows itself, which this never prints; and `browsers remove CODE` to end one's pairing, for somebody who has no other paired browser left to do it in (it says which one that is and asks first; --yes for a script). Asked of the host over its admin endpoint
// (admin.ts), as `pair` is: only its own user can. A browser's code is its key's fingerprint, which a browser's own list
// has too (web/agents/page/host-browsers.ts).
import { createInterface } from "node:readline";
import { command, inContainer, lines } from "./advice.ts";
import type { ChainState } from "../link/account-chain.ts";
import { adminCall, type LetIn, oldHost, type PairedBrowser } from "./ask.ts";
import { expand, isOld, notRunning, takeOpts } from "./service.ts";
import { defaultDir } from "./upgrade.ts";

const day = (t: number) => new Date(t).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
const minute = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const nameOf = (b: Pick<PairedBrowser, "name" | "kind">) => b.name || (b.kind === "browser" ? "a browser without a name" : `an app without a name (${b.kind || "unknown"})`);
/** The list, the one used last first, those with no way in any more at the end. */
const newest = (l: PairedBrowser[]) => { const [a, b] = [...l].sort((x, y) => y.added - x.added); return b && a.added > b.added ? a : null; };
const at = (t: number) => `${day(t)} at ${minute(t)}`;
/** Who let it in, as far as that's known: by name where that one is still in the list. */
const letInBy = (b: PairedBrowser, all: PairedBrowser[]) => { const by = b.by && all.find((x) => x.code === b.by); return b.link ? " by a link made here" : by ? ` by ${nameOf(by)} (${by.code})` : b.by ? ` by one that isn't here any more (${b.by})` : ""; };
/** Said under the list: whether this computer hears which browsers are removed from the account, and since when it doesn't; "": there's no site to ask. */
export const heardText = (c: ChainState | null, dir = defaultDir()): string => {
  if (!c || c.state === "off") return "";
  const last = c.heard ? `, the last time ${at(c.heard)}` : "", not = c.heard ? `The last it heard was ${at(c.heard)}.` : "It has never heard yet.", too = "Remove a browser here too, not only from your account";
  if (c.state === "ok") return `The site tells this computer which browsers you remove from your account${last}.`;
  if (c.state === "other") return `FAULT: the relay token here belongs to another account than these browsers, so this computer doesn't hear which ones you remove from your account. ${too}, or give this computer a token of your own account.`;
  if (c.state === "shut") return `FAULT: ${c.why === "anew" ? "your account's keys were begun anew, and this computer knows your browsers by the old ones" : "the site's list of your browsers isn't one this computer can rely on"}. No browser can connect from another computer until you make a new link here and open it in your browser.`;
  if (c.fault === "token") return `FAULT: the site refuses this computer's relay token, so it doesn't hear which browsers you remove from your account. ${not} ${too}:${lines(command(dir, "browsers", "remove", "CODE"))}\nOr give this computer a new token: ${inContainer() ? "run the container again, on the same volume, with it in SB_RELAY_TOKEN (-e SB_RELAY_TOKEN)." : `set SB_RELAY_TOKEN to it in this terminal (export SB_RELAY_TOKEN=...), and then run:${lines(command(dir, "install"))}`}`;
  if (c.fault === "answer") return `FAULT: this computer can't use the site's answer to which browsers you removed from your account (${c.why || "no reason given"}). ${not} ${too}.`;
  return `This computer can't ask the site now which browsers you removed from your account (${c.why || "no reason given"}). ${not} ${too}, if it can't wait.`;
};
export const listText = (l: PairedBrowser[], /** all there are, of which `l` are some */ all = l) => [...l].sort((a, b) => Number(!!(a.out || a.idle)) - Number(!!(b.out || b.idle)) || b.lastUsed - a.lastUsed).map((b) => `  ${b.code}  ${nameOf(b)}, paired ${at(b.added)}${letInBy(b, all)}${b === newest(all) ? " (the newest)" : ""}, ${b.out ? `signed out ${day(b.out)}: it can't connect` : `last used ${at(b.lastUsed)}${b.idle ? ", too long ago to connect" : ""}`}${b.unanswered && !b.out && !b.idle ? (b.asksNoMore ? ". WAITS FOR YOUR YES, and asks no more: press Ask again there" : ". WAITS FOR YOUR YES: is it yours?") : ""}`).join("\n");
/** The one meant by `said`: its whole code or how it begins (4 letters or more), in any case, with or without the dashes. */
export function meant(l: PairedBrowser[], said: string): PairedBrowser {
  const bare = (s: string) => s.toUpperCase().replace(/-/g, ""), t = bare(said), hits = /^[A-Z2-7]{4,16}$/.test(t) ? l.filter((b) => bare(b.code).startsWith(t)) : [];
  if (hits.length === 1) return hits[0];
  throw new Error(hits.length ? `${said} begins the code of ${hits.length} browsers: give more of it. Nothing was removed` : `no browser paired with this computer has a code that begins with ${said}: nothing was removed`);
}

/** The person's answer to a question here, or null where there's nobody to ask: no terminal. */
async function here(question: string): Promise<string | null> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return null;
  const r = createInterface({ input: process.stdin, output: process.stdout });
  // (closed without an answer: that's none)
  try { return await new Promise((ok) => { r.once("close", () => ok("")); r.question(question, ok); }); } finally { r.close(); }
}

export async function browsersCli(argv: string[], ask: (question: string) => Promise<string | null> = here) {
  const { got, rest } = takeOpts(argv, ["--dir"], ["--yes"]), [verb, ...codes] = rest;
  if (verb !== undefined && verb !== "remove" && verb !== "yes") throw new Error(`browsers doesn't know ${rest.join(" ")}`);
  const dir = expand(String(got["--dir"] ?? defaultDir())), l = await adminCall(dir, "browsers");
  if (!l) {
    const s = await adminCall(dir, "status"), old = s ? null : oldHost(dir);
    throw new Error(old ? isOld(dir, old) : !s ? notRunning(dir) : s.waiting ? `Sagebrush on ${dir} isn't up yet: ${s.waiting.why}` : `the sagebrush-host running on ${dir} is ${s.version}, from before this command. Restart it into a newer version:${lines(command(dir, "upgrade", "--now"))}`);
  }
  if (!verb) {
    const heard = heardText(await adminCall(dir, "chain"), dir);
    console.log(l.length ? `Paired with this computer:\n${listText(l)}${l.some((b) => b.unanswered && !b.out && !b.idle) ? `\nOne that waits can do nothing here yet. If it's yours, type the code that it shows (twelve characters, not the one in this list):${lines(command(dir, "browsers", "yes", "CODE"))}` : ""}\nTo end one's pairing, with what it runs here (agents' work goes on):${lines(command(dir, "browsers", "remove", "CODE"))}${heard && `\n${heard}`}` : `No browser is paired with this computer. To pair one:${lines(command(dir, "pair"))}`);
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
  if (!got["--yes"]) {
    const its = [...going], said = await ask(`${listText(its, l)}\nRemove ${its.length === 1 ? "this one" : `these ${its.length}`}? Type y for yes: `);
    if (said === null) throw new Error(`nothing was removed: this asks first, and here is no terminal to ask in. A script says yes beforehand:${lines(command(dir, "browsers", "remove", ...its.map((b) => b.code), "--yes"))}`);
    if (!/^\s*y(es)?\s*$/i.test(said)) { console.log("Nothing was removed."); return; }
  }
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
