// `sagebrush-outside doctor`: what works between this agent outside and the person's hosts, what doesn't, and what to do.
import { accessSync, constants, lstatSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { AGAIN } from "./howto.ts";

type Check = { ok: boolean; what: string; do?: string };
export async function doctor(dir: string, json: boolean, ask: (q: { cmd: string; id?: string }) => Promise<any>): Promise<number> {
  const l: Check[] = [], add = (ok: boolean, what: string, help?: string) => l.push({ ok, what, ...(!ok && help ? { do: help } : {}) });
  try { const s = lstatSync(dir); add(s.isDirectory() && !(s.mode & 0o077), `its folder ${dir} is for this user only`, `chmod 700 ${dir}`); accessSync(dir, constants.W_OK); add(true, "its folder can be written"); } catch (e) { add(false, `its folder ${dir}: ${(e as Error).message}`); }
  try { add(!(statSync(join(dir, "host-keys.json")).mode & 0o077), "its key is for this user only", `chmod 600 ${join(dir, "host-keys.json")}`); } catch (e) { add(false, `its key can't be read: ${(e as Error).message}`, "connect again"); }
  let r: any;
  try { r = await ask({ cmd: "status" }); add(true, `its program runs (${r.version})`); if (r.update) add(!/^error/.test(r.update), `newer versions: ${r.update}`, "it's tried again every hour"); } catch (e) { add(false, `its program doesn't run: ${(e as Error).message}`, `look at ${join(dir, "program.log")}`); }
  if (r?.asking && !r.hosts) add(false, r.asking.allowed ? "let in at the relay, and the person's page hasn't told it yet who its person is" : "not let in yet", `${r.asking.allowed ? "they keep that page open a moment, or open the link again" : "the person opens this and presses Allow"}: ${r.asking.link}`);
  else if (r) {
    // (one just started has yet to connect)
    for (const t0 = Date.now(); Date.now() - t0 < 8000 && r.hosts.some((h: any) => h.why === "connecting"); ) { await new Promise((x) => setTimeout(x, 300)); r = await ask({ cmd: "status" }); }
    add(!r.ended, r.ended ? r.ended.replace(/\.$/, "") : `let in as ${r.called}@outside, in ${r.projects.join(", ")}`, AGAIN[0].toLowerCase() + AGAIN.slice(1, -1));
    if (r.trouble) add(false, `this computer's disk can't be written: ${r.trouble}`, "make room");
    if (!r.hosts.length) add(false, "none of the person's hosts is known", "they may all have been removed; what waits here is kept");
    for (const h of r.hosts) { add(h.connected, `${h.name}: ${h.connected ? "connected" : h.why}`, "it's tried again by itself; what's for it waits here"); if (h.clock) add(false, `${h.name}'s clock is ${Math.abs(h.clock)} s ${h.clock > 0 ? "ahead of" : "behind"} this one`, "set the one that's wrong: last days and times to be back by go by them"); }
    add(true, `${r.unread} not read, ${r.waiting} waiting here`);
  }
  try { const last = readFileSync(join(dir, "program.log"), "utf8").trim().split("\n").slice(-5); if (!json && l.some((c) => !c.ok)) console.log(`Its log's last lines:\n${last.map((x) => `  ${x}`).join("\n")}`); } catch {}
  if (json) console.log(JSON.stringify(l)); else for (const c of l) console.log(`${c.ok ? "ok  " : "NOT "} ${c.what}${c.do ? `\n       ${c.do}` : ""}`);
  return l.every((c) => c.ok) ? 0 : 1;
}
