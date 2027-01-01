// ci: checks.1 order=61 runner=bun
// "Stop everything", the host's part (host/src/link/stop.ts): what pauses it, which browsers it writes down then, and what lets
// one in again. On the rules alone, with a clock and a site of the suite's own. Until that file is there, each row runs
// against what a host does now (nothing pauses it, and it lets in whoever it let in before), and is red for its own reason.
//   bun host/test/test-stop.mjs
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, tempHome } from "./kit.mjs";

const SRC = new URL("../src/link/stop.ts", import.meta.url).pathname;
/** What a host does today. */
class Today { paused = false; list = []; n = 0; heard() { return { n: 0, paused: false }; } pressed() { return { paused: false }; } async resume() { return { in: true }; } startAgain() { return true; } command() { return true; } removed() {} mayCall() { return true; } }
const FROM = process.env.STOP_MODEL || SRC;
const { Stops } = existsSync(FROM) ? await import(FROM) : { Stops: Today };
const { ok, done } = check("stop"), home = tempHome();
const MIN = 60_000, HOUR = 60 * MIN;
let t = 1_800_000_000_000, made = 0, skew = 0;
/** A host with browsers it has answers for, and its site: `site.says` is the statement it gives when the host asks. */
function host(browsers = ["A", "B"]) {
  const known = new Map(browsers.map((b) => [`ch-${b}`, { key: `ch-${b}`, identity: `id-${b}`, answered: t - 24 * HOUR }]));
  const site = { once: false, line: 1, asked: [], fresh: new Set(), id: 0, says: null };
  const o = {
    path: join(home, `stop${++made}.json`), now: () => t, /** a clock nobody sets, for how long a question has been open */ steady: () => t - skew, /** which connection to the site there is now */ line: () => site.line,
    /** kept in another place than the record: this computer was stopped once */ once: { get: () => site.once, set: () => { site.once = true; } }, host: "H", account: () => site.account ?? "acct",
    /** the browsers there are now, that the person answered for */
    browsers: () => [...known.values()],
    /** asked on the host's own control line: did the browser with this identity sign in afresh after stop n? `after`: how long after
     *  the stop it did, both by the site's clock */
    ask: async (q) => { site.asked.push(q); return site.says ? site.says(q) : site.fresh.has(`${q.identity} ${q.n}`) ? { id: `s${++site.id}`, once: q.once, account: "acct", host: "H", n: q.n, identity: q.identity, after: MIN, left: 9 * MIN } : null; },
  };
  let s = new Stops(o);
  return { known, site, path: o.path, get s() { return s; }, again: () => (s = new Stops(o)), /** `ago`: how long ago the stop was, as the site says it; no time of the site's own is given */
    stop: (n, ago = 0) => s.heard({ n, state: "stopped", ago }), going: (n, ago = 0) => s.heard({ n, state: "going", ago }),
    fresh: (b, n) => site.fresh.add(`id-${b} ${n}`), resume: (b, n, more = {}) => s.resume({ key: `ch-${b}`, identity: `id-${b}`, ...more }, n) };
}
const stays = (r, h) => r?.in !== true && h.s.paused === true;
const row = async (name, what, f) => { let r; try { r = await f(); } catch (e) { r = [false, String(e?.message ?? e)]; } ok(r[0] === true, `${name}: ${what}`, r[1]); };

await row("ST-0", "a stop pauses the host, which says which one; a browser from before it, signed in afresh, is let in; agents go on only at Start again", async () => {
  const h = host(), said = h.stop(1); const was = h.s.paused; h.fresh("A", 1); const r = await h.resume("A", 1), still = h.s.paused, go = h.s.startAgain("ch-A");
  return [said.n === 1 && said.paused === true && was === true && r.in === true && still === true && go === true && h.s.paused === false, [said, was, r, still, go]]; });
await row("ST-1", "the site alone says going: the host stays paused", async () => { const h = host(); h.stop(1); h.going(1); return [h.s.paused === true, h.s.paused]; });
await row("ST-2", "a browser from before the stop without a fresh sign-in: not let in", async () => { const h = host(); h.stop(1); const r = await h.resume("A", 1); return [stays(r, h), r]; });
await row("ST-3", "a browser answered for after the stop, signed in afresh: not let in", async () => { const h = host(); h.stop(1); h.known.set("ch-X", { key: "ch-X", identity: "id-X", answered: t + 1 }); h.fresh("X", 1); const r = await h.resume("X", 1); return [stays(r, h), r]; });
await row("ST-4", "an old stop sent again after its resume does nothing; an old resume after a newer stop does nothing", async () => {
  const h = host(); h.stop(1); const was = h.s.paused; h.fresh("A", 1); await h.resume("A", 1); h.s.startAgain("ch-A"); h.stop(1); const after = h.s.paused; h.stop(2); const r = await h.resume("A", 1);
  return [was === true && after === false && stays(r, h), [was, after, r]]; });
await row("ST-6", "while paused a browser may call nothing but host.resume, whichever way it came", async () => { const h = host(); h.stop(1); const l = ["chat.list", "term.open", "device.list", "fs.read", "host.resume"].map((m) => h.s.mayCall("ch-A", m)); return [l.join() === "false,false,false,false,true", l]; });
await row("ST-7", "let in by its resume a browser may call the rest; another one still may not", async () => { const h = host(); h.stop(1); h.fresh("A", 1); await h.resume("A", 1); const l = [h.s.mayCall("ch-A", "chat.list"), h.s.mayCall("ch-B", "chat.list")]; return [l.join() === "true,false", l]; });
await row("ST-8", "started again while paused: still paused, and the browsers it wrote down are the same", async () => { const h = host(); h.stop(1); h.known.set("ch-X", { key: "ch-X", identity: "id-X", answered: t + 1 }); h.again(); h.fresh("X", 1); h.fresh("A", 1); const x = await h.resume("X", 1), p = h.s.paused, a = await h.resume("A", 1); return [x.in !== true && p === true && a.in === true, [x, p, a]]; });
for (const [what, wrong] of [["another browser", { identity: "id-B" }], ["another account", { account: "other" }], ["another number", { n: 7 }], ["another host", { host: "G" }], ["another question", { once: "x".repeat(32) }], ["no question", { once: undefined }], ["no time left", { left: 0 }], ["less than none left", { left: -MIN }], ["more than 10 minutes left", { left: 10 * MIN + 1 }], ["no word of how long it's good", { left: undefined }], ["a time left that is no number", { left: "9" }], ["a sign-in older than the stop", { after: -1 }], ["a sign-in whose time isn't said", { after: undefined }]])
  await row("ST-9", `a statement for ${what}: not let in`, async () => { const h = host(); h.stop(1); h.site.says = (q) => ({ id: "s", once: q.once, account: "acct", host: "H", n: q.n, identity: q.identity, after: MIN, left: MIN, ...wrong }); const r = await h.resume("A", 1); return [stays(r, h), r]; });
await row("ST-9b", "a browser says stop with a huge number: it pauses, and the site's next real stop still counts", async () => {
  const h = host(); h.s.pressed("ch-A", { n: 9e15 }); const was = h.s.paused, said = h.stop(1); h.fresh("A", 1); const r = await h.resume("A", 1); h.s.startAgain("ch-A"); const go = h.s.paused, two = h.stop(2);
  return [was === true && said.n === 1 && r.in === true && go === false && two.n === 2 && h.s.paused === true, [was, said, r, go, two]]; });
await row("ST-9c", "a browser nobody answered for can't pause it", async () => { const h = host(); h.s.pressed("ch-Z", {}); const no = h.s.paused; h.s.pressed("ch-A", {}); return [no === false && h.s.paused === true, [no, h.s.paused]]; });
await row("ST-13", "a statement used twice: not the second time", async () => {
  const h = host(); h.stop(1); h.site.says = (q) => ({ id: "one", once: q.once, account: "acct", host: "H", n: 1, identity: "id-A", after: MIN, left: 9 * MIN }); const a = await h.resume("A", 1); h.again(); const b = await h.resume("A", 1);
  return [a.in === true && stays(b, h), [a, b]]; });
await row("ST-16", "off during the stop and the resume: it links, finds {1, going}, and pauses", async () => { const h = host(); h.going(1); const was = h.s.paused; h.fresh("A", 1); const r = await h.resume("A", 1); return [was === true && r.in === true, [was, r]]; });
await row("ST-16b", "…one that went on itself hears {1, going}, and goes on", async () => { const h = host(); h.stop(1); const was = h.s.paused; h.fresh("A", 1); await h.resume("A", 1); h.s.startAgain("ch-A"); h.going(1); return [was === true && h.s.paused === false, [was, h.s.paused]]; });
await row("ST-17", "it hears an hour late: one first answered for since the stop, or in the 10 minutes before, isn't on the list", async () => {
  const h = host(), at = t - HOUR; h.known.set("ch-X", { key: "ch-X", identity: "id-X", answered: at + 5 * MIN }); h.known.set("ch-Y", { key: "ch-Y", identity: "id-Y", answered: at - 5 * MIN }); h.known.set("ch-W", { key: "ch-W", identity: "id-W", answered: at - 15 * MIN });
  h.stop(1, HOUR); for (const b of ["X", "Y", "W"]) h.fresh(b, 1); const l = [(await h.resume("X", 1)).in, (await h.resume("Y", 1)).in, (await h.resume("W", 1)).in]; return [l[0] !== true && l[1] !== true && l[2] === true, l]; });
await row("ST-17b", "the site gives a time to come: it's now, and lets in nobody more", async () => { const h = host(); h.known.set("ch-X", { key: "ch-X", identity: "id-X", answered: t - MIN }); h.stop(1, -24 * HOUR); h.fresh("X", 1); const r = await h.resume("X", 1); return [stays(r, h), r]; });
await row("ST-19", "two stops in a row: a browser that hadn't come back in between can still come back", async () => { const h = host(); h.stop(1); h.fresh("A", 1); await h.resume("A", 1); h.s.startAgain("ch-A"); t += HOUR; const two = h.stop(2); h.fresh("B", 2); const r = await h.resume("B", 2); return [two.n === 2 && r.in === true, [two, r]]; });
await row("ST-19b", "…a removed one can't", async () => { const h = host(); h.stop(1); h.known.delete("ch-B"); h.s.removed("ch-B"); h.fresh("B", 1); const r = await h.resume("B", 1); return [stays(r, h), r]; });
await row("ST-21", "a browser says another identity than the host noted, with a statement for that one: not let in", async () => { const h = host(); h.stop(1); h.fresh("X", 1); const r = await h.resume("A", 1, { identity: "id-X" }); return [stays(r, h), r]; });
await row("ST-21b", "one whose identity the host never knew: not let in", async () => { const h = host(); h.known.get("ch-A").identity = undefined; h.stop(1); h.fresh("A", 1); const r = await h.resume("A", 1); return [stays(r, h), r]; });
await row("ST-22", "Start again only by a browser that is in", async () => { const h = host(); h.stop(1); h.fresh("A", 1); await h.resume("A", 1); const b = h.s.startAgain("ch-B"), p = h.s.paused, a = h.s.startAgain("ch-A"); return [b !== true && p === true && a === true, [b, p, a]]; });
await row("ST-23", "the computer's own command goes on alone, also with no site, and it's said when and how", async () => { const h = host(); h.stop(1); const was = h.s.paused; h.site.says = () => { throw new Error("no site"); }; const r = await h.resume("A", 1), p = h.s.paused; h.s.command("resume"); const w = h.s.last; return [was === true && r.in !== true && p === true && h.s.paused === false && w?.by === "command" && w.at === t, [was, r, p, w]]; });
await row("ST-25", "a new computer, with no number yet and nobody answered for, finds {1, going}: not paused; while the stop stands it pauses; one updated from before pauses, and says that it missed it", async () => {
  const a = host([]); a.going(1); const one = a.s.paused, b = host([]); b.stop(1); const two = b.s.paused, c = host(), said = c.going(1); return [one === false && two === true && c.s.paused === true && said.missed === true, [one, two, c.s.paused, said]]; });
await row("ST-32", "removed from the account while paused, and added again: it finds {1, going} and stays paused; only its own command helps", async () => { const h = host(); h.stop(1); h.again(); h.going(1); const was = h.s.paused; h.s.command(); return [was === true && h.s.paused === false, [was, h.s.paused]]; });
await row("ST-35", "updated by hand while everything is stopped: it pauses and answers with the number; the command typed there lets it go on, with no browser and no statement", async () => { const h = host(), said = h.stop(1); const was = h.s.paused, go = h.s.command(); return [said.n === 1 && was === true && go === true && h.s.paused === false && h.site.asked.length === 0 && h.s.last?.by === "command", [said, was, go, h.s.last]]; });
// (typed({heard}): the command as somebody types it; `heard` waits for the site's record, and gives its number (0: the site has none), or
//  false: it didn't come in time)
await row("ST-36", "the command typed right after the host started: it waits for the site's record, and then goes on from the stop that it names", async () => { const h = host(); const r = await h.s.typed({ heard: async () => { h.stop(1); return 1; } }); return [r?.on === true && h.s.paused === false && h.s.last?.by === "command" && h.stop(1).paused === false, [r, h.s.last]]; });
await row("ST-36b", "…no record in time: it says that it couldn't hear from the site, and changes nothing: the stop still pauses it when it comes", async () => { const h = host(), r = await h.s.typed({ heard: async () => false }), last = h.s.last; h.stop(1); return [r?.no === "site" && !r.on && last === undefined && h.s.paused === true, [r, last, h.s.paused]]; });
await row("ST-36c", "…nothing is paused: said only once the record was heard", async () => { const h = host(), r = await h.s.typed({ heard: async () => 0 }); return [r?.nothing === true && h.s.last === undefined, r]; });
await row("ST-36d", "…a host that is paused already goes on at once, also with no site at all", async () => { const h = host(); h.stop(1); let asked = 0; const was = h.s.paused, r = await h.s.typed({ heard: async () => { asked++; return false; } }); return [was === true && r?.on === true && asked === 0 && h.s.paused === false, [was, r, asked]]; });
await row("ST-25c", "a computer that was off, and is linked anew with a new token: a stop it never answered is one it missed, though it's over there by now; also after others that it did answer", async () => {
  const l = []; for (const n of [0, 3]) { const h = host(); if (n) { h.stop(n); h.s.command("resume"); } h.site.line++; h.again(); const said = h.going(n + 1, HOUR); l.push([said.n, said.paused, said.missed, h.s.mayCall("ch-A", "chat.list")].join()); }
  return [l.join(" ") === "1,true,true,false 4,true,true,false", l]; });
await row("ST-25d", "a computer linked for another account now, whose stops have lower numbers: they count, also after a restart; and those answered there do nothing twice", async () => {
  const h = host(); h.stop(5); h.s.command("resume"); h.site.account = "other"; h.again(); const one = h.going(2, HOUR), was = h.s.paused; h.s.command("resume"); h.again(); const same = h.going(2, HOUR), three = h.stop(3);
  return [one.n === 2 && one.missed === true && was && same.n === 2 && !same.paused && three.n === 3 && h.s.paused, [one, same, three]]; });
await row("ST-25b", "…the new one knows that number then: the next stop counts, and the same one again doesn't", async () => { const h = host([]); h.going(1); h.stop(1); const same = h.s.paused, two = h.stop(2); return [same === false && two.n === 2 && h.s.paused === true, [same, two]]; });
await row("ST-28", "its clock is an hour slow; the stop was half an hour ago, one was answered for 15 minutes ago: not on the list", async () => {
  const true_ = t; t -= HOUR; try { const h = host(); h.known.set("ch-X", { key: "ch-X", identity: "id-X", answered: t - 15 * MIN }); h.s.heard({ n: 1, state: "stopped", ago: 30 * MIN, at: true_ - 30 * MIN }); h.fresh("X", 1); h.fresh("A", 1); const x = await h.resume("X", 1), a = await h.resume("A", 1); return [x.in !== true && a.in === true, [x, a]]; } finally { t = true_; } });
await row("ST-28b", "its clock was set back since a browser was answered for: that one isn't on the list", async () => {
  const h = host(); h.known.set("ch-X", { key: "ch-X", identity: "id-X", answered: t }); const was = t; t -= 5 * HOUR; h.known.set("ch-B", { key: "ch-B", identity: "id-B", answered: t - HOUR });
  try { h.stop(1); h.fresh("X", 1); h.fresh("B", 1); const x = await h.resume("X", 1), b = await h.resume("B", 1); return [x.in !== true && b.in === true, [x, b]]; } finally { t = was; } });
// (gone on, by a browser or by the command: whoever else was here before owes the host a fresh sign-in of their own first)
const only = (h, b) => h.s.mayCall(`ch-${b}`, "host.resume") === true && ["chat.list", "term.open", "device.list", "fs.read"].every((m) => h.s.mayCall(`ch-${b}`, m) === false);
await row("ST-38", "one browser started it again: another from before may call nothing but its own resume, so too after a restart; signed in afresh it's in, though the site says going", async () => {
  const h = host(); h.stop(1); h.fresh("A", 1); await h.resume("A", 1); h.s.startAgain("ch-A"); const a = h.s.mayCall("ch-A", "chat.list"), one = only(h, "B"); h.again(); const two = only(h, "B"), still = h.s.mayCall("ch-A", "chat.list"); h.going(1);
  const no = await h.resume("B", 1); h.fresh("B", 1); const yes = await h.resume("B", 1), in_ = h.s.mayCall("ch-B", "chat.list"); h.again();
  return [h.s.paused === false && a === true && one && two && still === true && no.in !== true && yes.in === true && in_ === true && h.s.mayCall("ch-B", "chat.list") === true, [a, one, two, still, no, yes, in_]]; });
await row("ST-39", "the computer's command starts the agents and lets no browser in: each only by its own fresh sign-in", async () => {
  const h = host(); h.stop(1); h.s.command("resume"); const on = h.s.paused === false, a = only(h, "A"), b = only(h, "B"); h.fresh("A", 1); const r = await h.resume("A", 1);
  return [on && a && b && r.in === true && h.s.mayCall("ch-A", "chat.list") === true && only(h, "B"), [on, a, b, r]]; });
await row("ST-39b", "…one that isn't on the list, or never said its identity: not by a sign-in; let in there anew it owes nothing, also after a restart", async () => {
  const h = host(); h.known.get("ch-B").identity = undefined; h.known.set("ch-X", { key: "ch-X", identity: "id-X", answered: t - MIN }); h.stop(1, 5 * MIN); h.s.command("resume"); h.fresh("X", 1); h.fresh("B", 1);
  const x = await h.resume("X", 1), b = await h.resume("B", 1), shut = only(h, "X") && only(h, "B"); t += MIN;
  for (const k of ["X", "B"]) { h.known.set(`ch-${k}`, { key: `ch-${k}`, identity: `id-${k}`, answered: t }); h.s.answered?.(`ch-${k}`); }
  const in_ = ["X", "B"].map((k) => h.s.mayCall(`ch-${k}`, "chat.list")); h.again(); return [x.in !== true && b.in !== true && shut && in_.every((v) => v === true) && ["X", "B"].every((k) => h.s.mayCall(`ch-${k}`, "chat.list") === true), [x, b, shut, in_]]; });
await row("ST-39c", "a newer stop: everybody owes that one, also who had come in after the last", async () => {
  const h = host(); h.stop(1); h.fresh("A", 1); await h.resume("A", 1); h.s.startAgain("ch-A"); t += HOUR; h.stop(2); h.s.command("resume"); const a = only(h, "A"), old = await h.resume("A", 1); h.fresh("A", 2); const r = await h.resume("A", 2);
  return [a && old.in !== true && r.in === true, [a, old, r]]; });
await row("ST-40", "a host whose clock is an hour fast, or slow, takes a good statement", async () => {
  const l = []; for (const by of [HOUR, -HOUR]) { const was = t, h = host(); t += by; h.stop(1); h.fresh("A", 1); l.push((await h.resume("A", 1)).in); t = was; } return [l.every((x) => x === true), l]; });
await row("ST-41", "a browser said stop and the site never wrote it down: no statement helps; the command does", async () => {
  const h = host(); h.s.pressed("ch-A", {}); const was = h.s.paused; h.site.says = (q) => ({ id: "s", once: q.once, account: "acct", host: "H", n: q.n, identity: q.identity, after: MIN, left: MIN }); const l = []; for (const n of [0, 1, undefined]) l.push((await h.resume("A", n)).in);
  const p = h.s.paused; h.s.command("resume"); return [was === true && l.every((x) => x !== true) && p === true && h.s.paused === false, [was, l, p]]; });
await row("ST-41b", "…so does a later stop that the site does write down, with its two proofs", async () => { const h = host(); h.s.pressed("ch-A", {}); const was = h.s.paused, said = h.stop(1); h.fresh("A", 1); const r = await h.resume("A", 1); return [was === true && said.n === 1 && r.in === true && h.s.startAgain("ch-A") === true && h.s.paused === false, [was, said, r]]; });
await row("ST-42", "it went on from 1 and links, and still finds {1, stopped}: it tells the site again, and isn't paused; at {1, going} it says nothing", async () => {
  const h = host(); h.stop(1); h.s.command("resume"); h.again(); const a = h.stop(1), p = h.s.paused, b = h.going(1); return [a.went === true && a.n === 1 && p === false && b.went !== true, [a, p, b]]; });
await row("ST-42b", "…a newer stop came since: it pauses, and says nothing of having gone on; so too a host that never went on", async () => {
  const h = host(); h.stop(1); h.s.command("resume"); const two = h.stop(2), g = host(); const one = g.stop(1), same = g.stop(1); return [two.went !== true && two.paused === true && one.went !== true && same.went !== true && g.s.paused === true, [two, one, same]]; });
await row("ST-43", "the command typed; while it waits stop 1 comes, and stop 2 as it goes on: it's paused by 2", async () => {
  const h = host(); const r = await h.s.typed({ heard: async () => { h.stop(1); queueMicrotask(() => h.stop(2)); return 1; } }); await new Promise((f) => setTimeout(f, 5)); return [h.s.paused === true && h.stop(2).n === 2 && h.stop(2).went !== true, [r, h.s.paused]]; });
await row("ST-44", "each question to the site has a new random number of the host's own, which only the answer to it repeats: one kept back from an earlier question is refused", async () => {
  const h = host(); h.stop(1); let kept; h.site.says = (q) => { kept ??= { id: "k", once: q.once, account: "acct", host: "H", n: 1, identity: "id-A", after: MIN, left: 9 * MIN }; return null; }; await h.resume("A", 1); h.site.says = () => kept; const r = await h.resume("A", 1);
  const l = h.site.asked.map((q) => q.once); return [stays(r, h) && l.length === 2 && l[0] !== l[1] && l.every((x) => typeof x === "string" && x.length >= 22), [r, l]]; });
await row("ST-44b", "…an answer that comes more than 30 seconds after its question is refused, whatever it says is left, and also if the computer's clock was set back meanwhile", async () => {
  const l = []; for (const back of [0, HOUR]) { const h = host(), was = t, s0 = skew; h.stop(1); h.site.says = (q) => { t += 31_000 - back; skew -= back; return { id: "l", once: q.once, account: "acct", host: "H", n: 1, identity: "id-A", after: MIN, left: 9 * MIN }; }; l.push((await h.resume("A", 1)).in !== true && h.s.paused); t = was; skew = s0; }
  const h = host(); h.stop(1); h.site.says = (q) => { t += 20_000; return { id: "l", once: q.once, account: "acct", host: "H", n: 1, identity: "id-A", after: MIN, left: 9 * MIN }; }; const good = await h.resume("A", 1); return [l.join() === "true,true" && good.in === true, [l, good]]; });
await row("ST-45", "a question ends with the connection it was asked on: the right answer on another one is refused", async () => {
  const h = host(); h.stop(1); h.site.says = (q) => { h.site.line++; return { id: "c", once: q.once, account: "acct", host: "H", n: 1, identity: "id-A", after: MIN, left: MIN }; }; const r = await h.resume("A", 1); return [stays(r, h) && h.site.asked.length === 1, r]; });
// (vouched(key, {by, at, identity}): a browser that's in vouches for another; {ok: true}, or {no}. The page does so by itself for the
//  account's browsers that the host doesn't know, and an older page goes on doing so)
const vouch = (h, b, by, at = t) => { const r = h.s.vouched(`ch-${b}`, { by: `ch-${by}`, at, identity: `id-${b}` }); if (r?.ok) h.known.set(`ch-${b}`, { key: `ch-${b}`, identity: `id-${b}`, answered: t }); return r; };
const back = async (h, b, n = 1) => { h.fresh(b, n); return h.resume(b, n); };
await row("ST-46", "a voucher doesn't lift what a browser owes: one answered for 5 minutes before the stop may call only its resume, also signed in afresh, and after a restart", async () => {
  const h = host(); h.known.set("ch-X", { key: "ch-X", identity: "id-X", answered: t - 5 * MIN }); h.stop(1); await back(h, "A"); h.s.startAgain("ch-A"); t += MIN; const v = vouch(h, "X", "A"), one = only(h, "X"), r = await back(h, "X"); h.again(); const b = vouch(h, "B", "A"), two = only(h, "B");
  return [v?.ok !== true && b?.ok !== true && one && r.in !== true && only(h, "X") && two && h.s.mayCall("ch-A", "chat.list") === true, [v, b, one, r, two]]; });
await row("ST-46b", "one never known here, by a voucher after the stop: only its resume, also after a restart, till it brings its own statement for the newest stop; then in", async () => {
  const h = host(); h.stop(1); await back(h, "A"); h.s.startAgain("ch-A"); t += MIN; const v = vouch(h, "Y", "A"), one = only(h, "Y"); h.again(); const two = only(h, "Y"), no = await h.resume("Y", 1), yes = await back(h, "Y"); const in_ = h.s.mayCall("ch-Y", "chat.list"); h.again();
  return [v?.ok === true && one && two && no.in !== true && yes.in === true && in_ === true && h.s.mayCall("ch-Y", "chat.list") === true, [v, one, two, no, yes, in_]]; });
await row("ST-46c", "a voucher from before the stop, brought after it went on: refused; so is one without a time, and one that says a time to come", async () => {
  const h = host(); h.stop(1, HOUR); await back(h, "A"); h.s.startAgain("ch-A"); t += MIN; const l = [t - 2 * HOUR, undefined, "x", NaN, t + HOUR].map((at) => vouch(h, "Y", "A", at === undefined ? null : at)?.ok), good = vouch(h, "Y", "A", t); return [l.every((x) => x !== true) && good?.ok === true, [l, good]]; });
await row("ST-46d", "no stop ever: a voucher lets a browser in as it does today", async () => { const h = host(), v = vouch(h, "Y", "A"); return [v?.ok === true && h.s.mayCall("ch-Y", "chat.list") === true, v]; });
await row("ST-47", "one that still owes lets nobody in: no code, no answer, no voucher of its own", async () => {
  const h = host(); h.stop(1); await back(h, "A"); h.s.startAgain("ch-A"); t += MIN; const calls = ["device.answer", "device.code", "device.pair", "device.remove"].map((m) => h.s.mayCall("ch-B", m)), v = vouch(h, "Y", "B"), z = vouch(h, "Z", "Q");
  return [calls.every((x) => x === false) && v?.ok !== true && z?.ok !== true, [calls, v, z]]; });
await row("ST-48", "codes, vouchers and open approvals from before the stop stay ended once it goes on: each has the mark (epoch) it was made under, which changes with every stop and is kept", async () => {
  const h = host(), one = h.s.epoch; h.stop(1); h.s.command("resume"); const two = h.s.epoch; h.again(); const same = h.s.epoch; h.s.pressed("ch-A", {}); h.s.command("resume"); const three = h.s.epoch; h.stop(2); const four = h.s.epoch;
  return [new Set([one, two, three, four]).size === 4 && same === two && one !== undefined, [one, two, same, three, four]]; });
await row("ST-49", "a command-line device that the person said yes to at this computer, as to one, may call nothing while it's paused and goes on with it; one without that note counts as a browser, whatever it says it is; nor does one with it whose yes came minutes before the stop", async () => {
  const h = host(["A"]), all = ["L", "K", "N"]; h.known.set("ch-L", { key: "ch-L", answered: t - HOUR, line: true }); h.known.set("ch-K", { key: "ch-K", answered: t - HOUR, kind: "cli" }); h.known.set("ch-N", { key: "ch-N", answered: t - 3 * MIN, line: true });
  h.stop(1); const shut = all.map((k) => h.s.mayCall(`ch-${k}`, "chat.list")), no = h.s.startAgain("ch-L"); await back(h, "A"); h.s.startAgain("ch-A"); const on = all.map((k) => h.s.mayCall(`ch-${k}`, "chat.list")); h.again();
  return [shut.join() === "false,false,false" && no !== true && on.join() === "true,false,false" && h.s.mayCall("ch-L", "chat.list") === true, [shut, no, on]]; });
await row("ST-47b", "whether the one who vouches owes is looked at as the voucher comes in, whatever date it bears: one made while A was in, brought after a newer stop that A owes", async () => {
  const h = host(); h.stop(1); await back(h, "A"); h.s.startAgain("ch-A"); t += MIN; const made = t; t += MIN; h.stop(2); h.s.command("resume"); t += MIN; const l = [made, t, t - 1, t + 30_000].map((at) => vouch(h, "Y", "A", at)?.ok); await back(h, "A", 2); const good = vouch(h, "Y", "A", t);
  return [l.every((x) => x !== true) && good?.ok === true, [l, good]]; });
await row("ST-48b", "the host's own mark is written down with the stop, and if it can't be read after a restart it's another one: all codes and approvals from before are over; it's paused till somebody goes on there", async () => {
  // (a mark made anew is the time in ms: no computer starts twice in one, but this test can)
  const h = host(); h.stop(1); h.s.command("resume"); const one = h.s.epoch; h.again(); const kept = h.s.epoch, l = [], shut = []; for (const text of ["", "{", "[]", "null", readFileSync(h.path, "utf8").slice(0, -9)]) { writeFileSync(h.path, text); for (const was = Date.now(); Date.now() === was;); h.again(); l.push(h.s.epoch); shut.push(h.s.paused === true && only(h, "A")); h.s.command("resume"); shut.push(h.s.paused === false); }
  return [shut.every((x) => x) && kept === one && one !== undefined && l.every((x) => x !== undefined && x !== one) && new Set(l).size === l.length, [one, kept, l, shut]]; });
await row("ST-48c", "no record on a computer that was never stopped, new or just updated: it starts as always, with its browsers", async () => {
  const h = host(), one = h.s.paused; if (existsSync(h.path)) rmSync(h.path); h.again(); return [one === false && h.s.paused === false && h.site.once === false && h.s.mayCall("ch-A", "chat.list") === true && h.s.me("ch-A") === "free" && h.s.typed !== undefined, [one, h.s.paused, h.site.once]]; });
await row("ST-48d", "…gone where there must be one, as the computer was stopped once: as one that can't be read, so paused, all codes over; also after it had gone on", async () => {
  const l = []; for (const on of [false, true]) { const h = host(); h.stop(1); if (on) h.s.command("resume"); const was = h.s.epoch; rmSync(h.path); h.again(); l.push(h.site.once === true && h.s.paused === true && h.s.epoch !== was && h.s.epoch !== undefined && only(h, "A")); h.s.command("resume"); l.push(h.s.paused === false); }
  return [l.every((x) => x), l]; });
await row("ST-49b", "a command-line device without a record owes as a browser does and can't sign in: the host says that it needs something typed there", async () => {
  const h = host(["A"]); h.known.set("ch-C", { key: "ch-C", answered: t - HOUR }); h.stop(1); await back(h, "A"); h.s.startAgain("ch-A"); const no = await h.resume("C", 1); return [no.in !== true && only(h, "C") && h.s.me("ch-C") === "never" && h.s.me("ch-A") === "free", [no, h.s.me("ch-C"), h.s.me("ch-A")]]; });
done();
