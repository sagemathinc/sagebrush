// A stand-in agent for the kill test: takes messages (lines of JSON on stdin), notes each in its "session" file as a real
// agent does, and answers with numbered lines of all lengths. What it wrote is noted beside, so that the test can compare.
//   bun stand-in-agent.mjs <session file> <record folder>
// A message: {id, lines, ms, big}: so many lines, one each `ms`; one of them `big` bytes long.
import { appendFileSync, existsSync, readFileSync, writeFileSync, writeSync } from "node:fs";
const [session, record] = process.argv.slice(2), alive = (p) => { try { return !/^State:\s+Z/m.test(readFileSync(`/proc/${p}/status`, "utf8")) && readFileSync(`/proc/${p}/cmdline`, "utf8").includes("stand-in-agent"); } catch { return false; } };
// (two at once: the one thing that must never be)
const one = `${record}/agent.pid`; if (existsSync(one) && alive(Number(readFileSync(one, "utf8")))) appendFileSync(`${record}/TWO`, `${readFileSync(one, "utf8")} and ${process.pid}\n`);
writeFileSync(one, String(process.pid));
const mine = `${record}/wrote.${process.env.SB_KEEPER}`;
// (all of it, however long the other side takes)
function say(o) { const l = JSON.stringify(o) + "\n"; appendFileSync(mine, l); const b = Buffer.from(l); for (let n = 0; n < b.length; ) try { n += writeSync(1, b, n); } catch (e) { if (e.code === "EAGAIN") Bun.sleepSync(1); else process.exit(9); } }
let text = "", work = Promise.resolve();
process.stdin.on("data", (b) => {
  text += b.toString();
  const l = text.split("\n"); text = l.pop();
  for (const x of l) if (x) { const m = JSON.parse(x); work = work.then(async () => {
    appendFileSync(session, m.id + "\n");
    say({ a: m.id, got: x.length });
    for (let i = 1; i <= (m.lines ?? 3); i++) { if (m.ms) await Bun.sleep(m.ms); say({ m: m.id, i, ...(m.big && i === 2 ? { pad: "x".repeat(m.big) } : { t: "é".repeat((i * 37) % 90) }) }); }
    say({ z: m.id });
  }); }
});
process.stdin.on("end", () => work.then(() => process.exit(0)));
