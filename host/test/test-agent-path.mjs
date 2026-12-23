// A path as an agent writes it (host/src/files/agent-path.ts), and what an agent is told as it starts
// (host/src/system-text.ts): one address form for every tool; a path outside the working folder refused, never read as
// another file.
//   bun host/test/test-agent-path.mjs
// ci: checks.1 order=66 runner=bun
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentPaths } from "../src/files/agent-path.ts";
import { systemText } from "../src/system-text.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("agent-path");
const top = realpathSync(tempHome()), home = join(top, "me"), work = join(home, "work");
mkdirSync(join(work, "logs"), { recursive: true });
writeFileSync(join(work, "logs/a.log"), "x\n");
writeFileSync(join(home, "outside.txt"), "x\n");
symlinkSync(home, join(top, "link"));
const same = (r, path, missing = false) => r.ok && r.path === path && r.missing === missing;
{
  const P = agentPaths({ work: home, home, place: () => "lite" });
  for (const p of ["lite:~/work/logs/a.log", "~/work/logs/a.log", `${home}/work/logs/a.log`, `lite:${home}/work/logs/a.log`, "work/logs/a.log", "/work/logs/a.log", "./work//logs/../logs/a.log"])
    ok(same(P.take(p), "/work/logs/a.log"), `${p.replace(home, "<home>")}: the one file`, P.take(p));
  ok(P.show("/work/logs/a.log") === "lite:~/work/logs/a.log" && P.take(P.show("/work/logs/a.log")).path === "/work/logs/a.log", "shown back as its address, which is taken again", P.show("/work/logs/a.log"));
  ok(same(P.take("~/none.log"), "/none.log", true) && same(P.take("/notes/new.md"), "/notes/new.md", true), "a file that isn't there: named, and said to be missing");
  ok(["/tmp/x.log", "/etc/passwd", "lite:/tmp/x.log", "../other", "~/../other", "lite:~/../other"].every((p) => !P.take(p).ok), "outside the folder: refused, not taken for a file inside it", ["/tmp/x.log", "/etc/passwd", "lite:/tmp/x.log", "../other", "~/../other", "lite:~/../other"].map((p) => P.take(p)));
  ok(/isn't this host \(this host is lite\)/.test(P.take("other:~/x").why) && /Cloud/.test(P.take("cloud:~/x").why) && !P.take("").ok && !P.take(3).ok, "another computer's file, the Cloud drive's, nothing: refused, saying why");
}
{
  const P = agentPaths({ work, home, place: () => "lite" });
  ok(same(P.take("~/work/logs/a.log"), "/logs/a.log") && same(P.take("logs/a.log"), "/logs/a.log") && P.show("/logs/a.log") === "lite:~/work/logs/a.log", "a working folder under the home folder: ~ is still the home folder");
  ok(!P.take("~/outside.txt").ok && !P.take(join(home, "outside.txt")).ok && !P.take("lite:~/outside.txt").ok, "…and a file beside it is refused");
}
{
  const via = join(top, "link"), P = agentPaths({ work: via, home: via, place: () => "lite" });
  ok(same(P.take(`${via}/outside.txt`), "/outside.txt") && same(P.take(`${home}/outside.txt`), "/outside.txt") && same(P.take("lite:~/outside.txt"), "/outside.txt"), "a home folder reached through a link: either name", [P.take(`${via}/outside.txt`), P.take("lite:~/outside.txt")]);
}
{
  // (the working folder by its real name, in a home folder reached through a link)
  const L = agentPaths({ work, home: join(top, "link"), place: () => "lite" });
  ok(same(L.take(join(top, "link/work/logs/a.log")), "/logs/a.log") && same(L.take("~/work/logs/a.log"), "/logs/a.log"), "a file named through the linked home folder: the same file", L.take(join(top, "link/work/logs/a.log")));
  // (a folder of the same name in both places: "/x" is still the absolute path)
  const other = realpathSync(tempHome()); // (under the system's temp folder)
  const topName = other.split("/")[1];
  mkdirSync(join(home, topName), { recursive: true });
  writeFileSync(join(other, "build.log"), "x\n");
  const P = agentPaths({ work: home, home, place: () => "lite" });
  const r = P.take(join(other, "build.log"));
  ok(home.startsWith(other) || (!r.ok && /is outside lite:~/.test(r.why)), "an absolute path outside, with a folder of its top name inside: refused, never taken for the one inside", r);
  ok(P.take(`~/${topName}/build.log`).path === `/${topName}/build.log` && P.take(`${topName}/build.log`).path === `/${topName}/build.log`, "…which its own names still reach");
}
{
  const o = systemText(null);
  ok(!/address|This computer is called|Found on the PATH|sensor_propose|chat_read/.test(o) && /ask_person/.test(o) && /memory_search/.test(o), "an open model is told nothing of this computer, nor of addresses its own file tools don't take", o);
  const t = systemText({ place: "lite", home: "/home/me", work: "/home/me", found: ["sage", "R"] });
  ok(/called lite\b/.test(t) && t.includes("lite:~/notes.txt") && t.includes("sage, R.") && !t.includes("You start in"), "told: the computer's name, how a file is named, the programs found");
  ok(["ask_person", "withdraw_question", "memory_search", "watch", "sensor_propose", "chat_read", "send_message"].every((n) => t.includes(n)), "…and each of the host's kinds of tools");
  const u = systemText({ place: "lite", home: "/home/me", work: "/data", found: [] });
  ok(u.includes("You start in /data.") && !/Found on the PATH/.test(u), "another working folder is said; no programs found, no line about them");
}
done();
