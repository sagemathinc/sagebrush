// The history of what the person opened, in the page's copy (web/agents/global/history.ts; design/bookmarks.md), without a
// browser window: a line for what was opened, once a day; one record a week, a second when it's full; from all their
// browsers, each line with its device; one removed or all of it cleared is gone in every browser, also from one that was
// away; what is on its way isn't lost.
//   bun web/agents/test-history.mjs
// ci: checks.1 order=98 runner=bun
import { check, tempHome } from "../../host/test/kit.mjs";
import { openHistory, weekOf } from "./global/history.ts";
import { browser, clock, host, pair, settle } from "./test-global-kit.mjs";

const { ok, done } = check("history"), HOUR = 3_600_000, DAY = 24 * HOUR;
// (from noon: an hour or three on is the same day)
{ const d = new Date(); clock.ahead = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12).getTime() - Date.now(); }
const now = () => Date.now() + clock.ahead, thing = (n, o = {}) => ({ kind: "file", to: `lite:~/${n}`, title: n, where: "lite:~", ...o });
const A = await browser(), X = openHistory(A.copy, { name: "Laptop", now }), recs = (P) => [...P.copy.all()].filter((k) => k.rec.kind === "seen"), names = (H) => H.all().map((x) => x.title).join();

ok(weekOf(Date.UTC(2026, 11, 28)) === "2026w53" && weekOf(Date.UTC(2027, 0, 3)) === "2026w53" && weekOf(Date.UTC(2027, 0, 4)) === "2027w01" && weekOf(Date.UTC(2024, 11, 30)) === "2025w01", "the week of a day, over the new year");
{
  X.saw(thing("a.md")); clock.ahead += HOUR; X.saw(thing("b.md")); clock.ahead += HOUR; X.saw(thing("a.md"));
  ok(names(X) === "a.md,b.md" && recs(A).length === 0, "in the list at once, before it's written; opened again that day, it moves up", names(X));
  await X.flush();
  ok(names(X) === "a.md,b.md" && recs(A).length === 1 && recs(A)[0].rec.data.items.length === 2 && X.all().every((x) => x.device.name === "Laptop" && x.here), "written, it's one record", [names(X), recs(A).length]);
  await X.flush(); clock.ahead += DAY; X.saw(thing("a.md")); await X.flush();
  ok(names(X) === "a.md,a.md,b.md", "another day has a line of its own", names(X));
  X.saw(thing("key.md", { title: `ghp_${"a1B2c3D4e5".repeat(4)}`, lines: "words of the file" })); await X.flush();
  ok(!JSON.stringify(recs(A).map((r) => r.rec.data)).match(/ghp_|words of the file/) && X.all()[0].title === "[key]", "no key, and none of its words", X.all()[0]);
}
{
  // (what is opened in the very millisecond of a clearing goes with it)
  await X.clear(); clock.ahead += 1000;
  for (let i = 0; i < 700; i++) X.saw(thing(`${"long".repeat(20)}-${i}.md`, { where: "big-server:~/a/folder/with/a/long/name" }));
  const r = await X.flush(), big = recs(A).map((k) => JSON.stringify(k.rec).length);
  ok(!r && X.all().length === 700 && recs(A).length >= 2 && big.every((n) => n < 48 * 1024), "more than a record holds goes in a second one", [r, X.all().length, big]);
  const again = recs(A).length; X.saw(thing("one more.md")); await X.flush();
  ok(X.all().length === 701 && recs(A).length <= again + 1, "…and what comes next after them");
  await X.clear();
  ok(X.all().length === 0 && !JSON.stringify(recs(A).map((k) => k.rec.data)).includes("long"), "cleared: none of it is left", recs(A).map((k) => k.rec.data.items.length));
}
{
  const H = host(tempHome(), "one"), L = await pair(H), B = await browser(), L2 = await pair(H), Y = openHistory(B.copy, { name: "Phone", now });
  A.carry.met(L); B.carry.met(L2); await settle(A, L); await settle(B, L2);
  await B.copy.vouch(A.copy.key, true); await A.copy.vouch(B.copy.key, true);
  clock.ahead += HOUR; X.saw(thing("laptop.md")); X.saw(thing("both.md")); await X.flush(); clock.ahead += HOUR; Y.saw(thing("phone.md")); Y.saw(thing("both.md")); await Y.flush();
  const both = async () => { for (let i = 0; i < 2; i++) { await settle(A, L); await settle(B, L2); } };
  await both();
  ok(X.all().length === 4 && X.all().filter((x) => !x.here).map((x) => `${x.title} ${x.device.name}`).sort().join() === "both.md Phone,phone.md Phone", "what was opened on another device is here, and says where", X.all().map((x) => [x.title, x.device.name]));
  await X.remove("lite:~/both.md"); await both();
  ok(!names(X).includes("both") && !names(Y).includes("both") && names(Y).includes("phone") && !JSON.stringify([...recs(A), ...recs(B)].map((k) => k.rec.data)).includes("both"), "one removed is gone on every device, its name too", [names(X), names(Y)]);
  // (B is away as A clears, and has written meanwhile)
  Y.saw(thing("away.md")); await Y.flush(); clock.ahead += HOUR; await X.clear(); clock.ahead += HOUR; Y.saw(thing("after.md")); await Y.flush(); await both(); await Y.flush(); await both();
  ok(names(X) === "after.md" && names(Y) === "after.md", "cleared while a browser was away: what it had from before is gone too, what came after stays", [names(X), names(Y)]);
  Y.saw(thing("both.md")); await Y.flush(); await both();
  ok(names(X) === "both.md,after.md", "what was removed and is opened again is there again", names(X));
  X.stop(); Y.stop(); A.copy.stop(); B.copy.stop(); await H.stop();
}
done();
