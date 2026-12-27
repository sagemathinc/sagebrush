// A path as an agent writes it (host/src/files/agent-path.ts), and what an agent is told as it starts
// (host/src/system-text.ts): one address form for every tool; a path outside the working folder refused, never read as
// another file.
//   bun host/test/test-agent-path.mjs
// ci: checks.1 order=66 runner=bun
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentPaths } from "../src/files/agent-path.ts";
import { underWork } from "../src/main.ts";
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
  // (a colon in a name, a space at its end: the file itself, by its name and by the address it's shown as)
  const P = agentPaths({ work: home, home, place: () => "lite", reach: (p) => underWork(home, p) !== null });
  for (const n of ["build-12:30.log", "run:12", "run", "notes.txt ", "notes.txt", "a#b%20.txt"]) writeFileSync(join(home, n), n);
  ok(same(P.take("build-12:30.log"), "/build-12:30.log") && same(P.take("later-12:30.log"), "/later-12:30.log", true) && same(P.take("run:12"), "/run:12") && same(P.take("notes.txt "), "/notes.txt "), "a file's own name with a colon, or a space at its end: that file, not an address", [P.take("build-12:30.log"), P.take("notes.txt ")]);
  const wrong = ["/build-12:30.log", "/run:12", "/run", "/notes.txt ", "/notes.txt", "/a#b%20.txt"].filter((p) => P.take(P.show(p)).path !== p);
  ok(!wrong.length && P.show("/run:12") === "sb://lite/~/run%3A12" && P.show("/run") === "lite:~/run", "each shown as an address that reads back as itself", [wrong, P.show("/run:12")]);
  ok(same(P.take("~/notes.txt "), "/notes.txt ") && same(P.take(join(home, "notes.txt ")), "/notes.txt ") && same(P.take(" ~/notes.txt"), "/notes.txt"), "…by ~/ or the absolute path too; a space that's no part of a name is dropped");
  ok(!P.take("lite:run").ok && !P.take("cloud:x").ok, "a place with no path: still said to be wrong");
  // (a link out of the folder)
  mkdirSync(join(top, "elsewhere"), { recursive: true }); symlinkSync(join(top, "elsewhere"), join(home, "out"));
  ok(!P.take("out/x.txt").ok && !P.take("~/out/x.txt").ok && P.take("work/logs/a.log").ok, "through a link out of the folder: refused", P.take("out/x.txt"));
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
  const few = systemText(null, (t) => ["ask_person", "memory_write"].includes(t)), none = systemText(null, () => false);
  ok(!/memory_index|memory_search|memory_read|watch tool|index of them/.test(few) && /\(memory_write\)/.test(few) && !/ask_person|memory|watch/.test(none), "…nor of a tool it hasn't got", [few, none]);
  const t = systemText({ place: "lite", home: "/home/me", work: "/home/me", found: ["sage", "R"] });
  ok(/called lite\b/.test(t) && t.includes("lite:~/notes.txt") && t.includes("sage, R.") && !t.includes("You start in"), "told: the computer's name, how a file is named, the programs found");
  ok(["ask_person", "withdraw_question", "memory_search", "watch", "sensor_propose", "chat_read", "send_message"].every((n) => t.includes(n)), "…and each of the host's kinds of tools");
  { const OK = /The person has agreed to your writing/, only = (...l) => systemText(null, (n) => l.includes(n)), m = only("send_message"), b = only("board_read", "board_post"), both = only("send_message", "board_post");
    ok(t.includes("The person has agreed to your writing to their own other agents (send_message) and on the message board (board_post): that is what these tools are for, so don't ask first.") && both.split("\n").at(-1) === t.split("\n").at(-1), "…and that the person has agreed to its writing to their other agents and on the board, so it needn't ask", t);
    ok(OK.test(m) && !/board_post/.test(m) && OK.test(b) && !/other agents \(send_message\)/.test(b) && !OK.test(only("ask_person", "memory_write", "board_read")), "…of each only where it has that tool; nothing of it without either", [m, b]);
    ok(![t, both, m, b].some((x) => /mail|slack|github\.com/i.test(x.split("\n").at(-1))), "…and nothing about writing to anyone else"); }
  const u = systemText({ place: "lite", home: "/home/me", work: "/data", found: [] });
  ok(u.includes("You start in /data.") && !/Found on the PATH/.test(u), "another working folder is said; no programs found, no line about them");
}
done();
