// The person's agents outside in the page's copy (web/agents/global/outside.ts), without a browser: let in, changed, moved
// to another computer, ended, and what happens to them as a browser goes. Two assembled hosts hear it.
//   bun web/agents/test-agents-outside-data.mjs
// ci: checks.1 order=62 runner=bun
import { everTheirs } from "../../host/src/global/hostword.ts";
import { outsideAgents } from "../../host/src/global/outside.ts";
import { trustedKeys } from "../../host/src/global/records.ts";
import { check, tempHome } from "../../host/test/kit.mjs";
import { browser, clock, host, pair, settle } from "./test-global-kit.mjs";

const { ok, done } = check("agents-outside-data");
const home = tempHome(), DAY = 86_400_000, asks = (c, name = "sagebrush", computer = "work laptop") => ({ key: c.repeat(43), id: c.repeat(26), name, computer });
const P1 = `pj-${"a".repeat(16)}`, P2 = `pj-${"b".repeat(16)}`;
/** Those a host lets in */
const at = (H) => { const g = H.global, s = H.transport.sessions, keys = trustedKeys(s.signers(), g.all()); return [...outsideAgents(g.all(), { keys, left: trustedKeys([...s.signers(), ...s.signersLeft()], g.all()), ever: everTheirs(s.signersEver(), g.all()) }, Date.now()).values()].map((x) => `${x.name}:${x.key[0]}:${x.projects.map((p) => p[3]).join("")}`).sort().join(); };

const P = await browser(), O = P.outside;
{
  const no = [await O.allow(asks("a", "Sage Brush"), [P1]), await O.allow(asks("a"), []), await O.allow(asks("a"), [P1], { until: Date.now() - 1 })];
  ok(no.every((r) => r.why) && !O.all().length, "a name that can't be one, no project, a day that has passed: refused, and said why", no);
  const r = await O.allow(asks("a", "sagebrush", "work\nlap\u202etop"), [P1, P1]);
  ok(r.key && O.get("a".repeat(43)).computer === "work laptop" && O.get("a".repeat(43)).projects.join() === P1 && O.get("a".repeat(43)).until === undefined, "let in, with no end unless one is given; what it calls its computer is one plain line", [r, O.all()]);
  ok(/called sagebrush already/.test((await O.allow(asks("b"), [P1])).why) && O.before(asks("b")).key === "a".repeat(43), "another one of that name: refused, unless it takes its place");
}
const H1 = host(home, "one"), H2 = host(home, "two");
try {
  const a = await pair(H1), b = await pair(H2);
  for (const p of [a, b]) await P.carry.met(p);
  await settle(P, a, b);
  ok(at(H1) === "sagebrush:a:a" && at(H2) === "sagebrush:a:a", "every host hears it and lets it in", [at(H1), at(H2)]);
  await O.change("a".repeat(43), { projects: [P2, P1] }); await settle(P, a, b);
  ok(at(H1) === "sagebrush:a:ba", "other projects", at(H1));
  const until = Date.now() + 10 * DAY; await O.change("a".repeat(43), { until }); const with1 = O.get("a".repeat(43)).until; clock.ahead = 11 * DAY; const over = O.get("a".repeat(43)).ended; await O.change("a".repeat(43), { until: null }); const none = O.get("a".repeat(43)); clock.ahead = 0;
  ok(with1 === until && over === true && !none.ended && none.until === undefined && none.projects.length === 2, "a last day, passed, and taken away with one press: the same agent", [with1, over, none]);
  // (on another computer)
  const moved = await O.allow(asks("b", "sagebrush", "new laptop"), [P1], { instead: "a".repeat(43) }); await settle(P, a, b);
  ok(moved.key && at(H1) === "sagebrush:b:a" && at(H2) === "sagebrush:b:a" && O.get("b".repeat(43)).replaces === "a".repeat(43), "on another computer: the new key has its name and place, the old one is let in no more", [moved, at(H1), at(H2)]);
  await O.end("b".repeat(43)); await settle(P, a, b);
  ok(!at(H1) && !at(H2) && !O.all().length, "ended: on every host");
  await O.again("b".repeat(43)); await settle(P, a, b);
  ok(at(H1) === "sagebrush:b:a", "let in again: as it was", at(H1));
  // (another browser of theirs, that this one doesn't know yet)
  const Q = await browser(), c = await pair(H1); await Q.carry.met(c); await Q.outside.allow(asks("c", "docs", "a server"), [P2]); await settle(Q, c); await settle(P, a, b);
  const seen = O.get("c".repeat(43));
  ok(seen?.elsewhere && /docs:c:b/.test(at(H1)) && O.hangOn(Q.copy.key).map((x) => x.name).join() === "docs" && O.hangOn(P.copy.key).map((x) => x.name).join() === "sagebrush", "one let in by a browser this one doesn't know is shown too, and hangs on that one", [O.all(), at(H1)]);
  await O.again("c".repeat(43)); await settle(P, a, b);
  ok(!O.get("c".repeat(43)).elsewhere && !O.hangOn(Q.copy.key).length && /docs:c:b/.test(at(H2)), "let in again here: it hangs on that browser no more", at(H2));
  await Q.carry.met(c); await settle(Q, c); await Q.outside.end("b".repeat(43)); await settle(Q, c); await settle(P, a, b);
  ok(!/sagebrush/.test(at(H1)), "ended in either browser", at(H1));
} finally { P.carry.stop?.(); H1.stop(); H2.stop(); }
done();
