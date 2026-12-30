// The off switch from a person's own computer (switch.mjs):
//   node shut.mjs look | off ACCOUNT | on ACCOUNT | off everybody | on everybody | forget CONTAINER
// SWITCH_URL: its https address.  SWITCH_KEY_FILE: the key, base64.
// It ends with 0 when no relay goes on with an older list, else with 1: say the same again, or see README.md, "The off switch in containers".
import { readFileSync } from "node:fs";

const stop = (text) => { console.error(text); process.exit(1); };
const [what, who, ...more] = process.argv.slice(2), { SWITCH_URL, SWITCH_KEY_FILE } = process.env;
if (!["look", "off", "on", "forget"].includes(what) || (what === "look") !== (who === undefined) || more.length) stop("node shut.mjs look | off ACCOUNT | on ACCOUNT | off everybody | on everybody | forget CONTAINER");
let url, key;
try { url = new URL(SWITCH_URL); } catch { stop("set SWITCH_URL"); }
if (url.protocol !== "https:" && url.hostname !== "127.0.0.1") stop("SWITCH_URL must be https");
try { key = readFileSync(SWITCH_KEY_FILE, "utf8").trim(); } catch { stop("SWITCH_KEY_FILE can't be read"); }
let r, a;
try {
  r = await fetch(url, { method: "POST", redirect: "error", headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ do: what, who }), signal: AbortSignal.timeout(60_000) });
  a = await r.json();
} catch { stop(r ? `the switch answered ${r.status}: nothing is known to have changed` : "no answer from the switch: it isn't known whether anything changed"); }
if (!a.containers) stop(a.error ?? `the switch answered ${r.status}`);
const { list: l, containers, doubt } = a;
console.log(l ? `list ${l.n}: ${l.all ? "EVERYBODY is off" : "the relay is on"}; ${l.off.length ? "off by themselves: " + l.off.join(" ") : "no account is off by itself"}` : "no list yet: everybody is off");
for (const c of containers) console.log(`  ${c.name}: ${c.says}`);
if (doubt.length) console.log(`The switch had lost a list that a container still knew. Their lists differ in: ${doubt.join(" ")}\nAll of these are off, to be safe. Say off or on for each.`);
const fine = containers.every((c) => ["has it", "stopped", "not running"].includes(c.says));
if (l && !fine) console.log("Not every relay has this list yet.");
process.exit(fine ? 0 : 1);
