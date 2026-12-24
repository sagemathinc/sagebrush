// ci: web-runner order=606 runner=bun
// The machine ways in (csp-policy.mts MACHINE_WAYS, Dec 12 GPU path) are in the connect-src of exactly the pages that
// open a machine's channel: the notebook page (/) and the fleet pages (/agents/*). No other page's policy names any
// wss: source, and the site-wide pagePolicy itself never does. Checked on the _headers web/csp.ts writes for a site
// tree built here.
//   bun web/test-machine-csp.mjs
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentsPagePolicy, DEFAULT_RELAY_SELF_HOSTS, LINUX_FRAME_ORIGINS, MACHINE_WAYS, machinePagePolicy, pagePolicy, relayOriginsFrom, relaySelfHostsFrom } from "./csp-policy.mts";
import { headersFor } from "./csp.ts";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : "")); if (!c) failures++; };
const connect = (p) => /(?:^|; )connect-src ([^;]*)/.exec(p)?.[1] ?? "";

ok(JSON.stringify(MACHINE_WAYS) === JSON.stringify(["wss://*.proxy.runpod.net", "wss://*.trycloudflare.com"]), "MC-1: the machine ways in are exactly RunPod's proxy and Cloudflare quick tunnels", MACHINE_WAYS);
ok(!pagePolicy().includes("wss:") && !pagePolicy([], "'none'").includes("wss:"), "MC-1: the site-wide pagePolicy names no wss: source");
ok(connect(machinePagePolicy()) === `${connect(pagePolicy())} ${MACHINE_WAYS.join(" ")}` && machinePagePolicy().replace(/connect-src [^;]*/, "") === pagePolicy().replace(/connect-src [^;]*/, ""), "MC-1: machinePagePolicy is pagePolicy plus exactly those ways in, every other directive the same");

const dir = mkdtempSync(join(tmpdir(), "sb-machine-csp-"));
try {
  for (const [p, html] of [["index.html", "<!doctype html><p>notebook"], ["agents/fleet/index.html", "<!doctype html><p>fleet"], ["agents/index.html", "<!doctype html><p>agents"], ["board/index.html", "<!doctype html><p>board"], ["about.html", "<!doctype html><p>about"]]) {
    mkdirSync(join(dir, p.split("/").slice(0, -1).join("/")), { recursive: true });
    writeFileSync(join(dir, p), html);
  }
  const text = headersFor(dir);
  // (each rule: its path line, then its indented headers)
  const rules = new Map();
  let cur = null;
  for (const line of text.split("\n")) {
    if (line && !/^\s|^#/.test(line)) { cur = line; rules.set(cur, rules.get(cur) ?? ""); }
    else if (cur && /^\s/.test(line)) rules.set(cur, rules.get(cur) + line + "\n");
  }
  const csp = (path) => /Content-Security-Policy: ([^\n]*)/.exec(rules.get(path) ?? "")?.[1] ?? "";
  for (const path of ["/", "/index.html", "/agents/*"]) ok(MACHINE_WAYS.every((w) => connect(csp(path)).split(" ").includes(w)), `MC-2: ${path} (a page that opens a machine) may connect to the machine ways in`, connect(csp(path)));
  for (const path of ["/board/*", "/about", "/about.html"]) ok(csp(path) !== "" && !csp(path).includes("wss:"), `MC-2: ${path} names no wss: source`, csp(path));
} finally { rmSync(dir, { recursive: true, force: true }); }
// (P1: the relays the Agents page reaches hosts through, exact origins from the build, no wildcard)
{
  const c = (p) => /connect-src ([^;]*)/.exec(p)?.[1] ?? "";
  ok(JSON.stringify(relayOriginsFrom("wss://relay.example, wss://relay2.example:8443")) === '["wss://relay.example","wss://relay2.example:8443"]', "RL-1: the build's relay list: exact wss: origins");
  const bad = (v) => { try { relayOriginsFrom(v); return false; } catch { return true; } };
  ok(bad("wss://*.example") && bad("https://relay.example") && bad("ws://relay.example") && bad("wss://relay.example/path") && bad("relay.example"), "RL-2: a wildcard, a non-wss: scheme, a path or a bare name is refused");
  ok(["wss://relay.example?", "wss://relay.example#", "wss://relay.example/?", "wss://relay.example/%2e%2e", "wss://relay.example/.."].every(bad), "RL-2b: an empty query or fragment delimiter, or a dot segment, is refused too (the list is exact origins)");
  const a = agentsPagePolicy([], ["wss://relay.example"]), machine = machinePagePolicy([], "'none'"), base = machine.replace("frame-src 'self';", `frame-src 'self' ${LINUX_FRAME_ORIGINS.join(" ")};`);
  ok(c(a) === `${c(machine)} wss://relay.example` && a.replace(/connect-src [^;]*/, "") === base.replace(/connect-src [^;]*/, "") && base !== machine, "RL-3: /agents/*'s policy is the machine pages' plus exactly the relays' origins and the Linux frame's, everything else the same", a);
  ok(agentsPagePolicy([], []) === base, "RL-4: with no relay named, no way out is added");
  // (the hosts whose page may use its own origin's relay: DEV's by default, none when set empty, host names only)
  ok(JSON.stringify(relaySelfHostsFrom(undefined)) === '["dev.sagebrush.space"]' && DEFAULT_RELAY_SELF_HOSTS === "dev.sagebrush.space", "RL-5: by default, the page may use its own origin's relay on DEV's host alone (not production's)");
  ok(JSON.stringify(relaySelfHostsFrom("")) === "[]" && JSON.stringify(relaySelfHostsFrom(" a.example, b.example ,a.example")) === '["a.example","b.example"]', "RL-6: set empty, no host; a list, each once");
  const badHost = (v) => { try { relaySelfHostsFrom(v); return false; } catch { return true; } };
  ok(["*.example", "wss://a.example", "a.example:8443", "A.Example", "a.example/relay", "sagebrush.space."].every(badHost), "RL-7: a wildcard, a scheme, a port, upper case, a path or a trailing dot is refused");
  ok(!relaySelfHostsFrom(undefined).includes("sagebrush.space"), "RL-8: production's host isn't named (one artifact serves DEV, then production)");
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
