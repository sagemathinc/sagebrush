// ci: web-hosts.1 order=74 runner=bun
// "Was this you?" without a page: which browsers are asked about, by whom, in what words, and what a No may claim.
//   bun web/workspace/hostlink/test-new-browser.mjs
import { asksOf, awayWords, calledItself, forCommand, keeps, mayAskAgain, overHere, readAway, readOver, outWords, overWords, question, readCame, readDue, readSaid, withDue, withoutDue } from "./new-browser.ts";
let bad = 0, n = 0;
const ok = (c, what, got) => { n++; if (!c) bad++; console.log(`${c ? "ok  " : "FAIL"} ${what}${c ? "" : `  ${JSON.stringify(got)}`}`); };
const dev = (key, o = {}) => ({ key, fingerprint: `c-${key}`, name: key, added: 1000, lastUsed: 2000, answered: true, mayAnswer: true, ...o });
const me = dev("me", { current: true }), at = (host, ...l) => ({ host, name: host, on: true, devices: readCame({ devices: l }) });

let l = asksOf([at("hub", me, dev("a", { answered: false }), dev("b"))]);
ok(l.length === 1 && l[0].name === "a" && l[0].hosts[0].key === "a", "NB-one: the one nobody answered for, no other", l);
l = asksOf([at("hub", me, dev("a", { answered: false, identity: "I", added: 500 })), at("lab", me, dev("a2", { answered: false, identity: "I", added: 900, lastUsed: 5000, name: "later" }))], (i) => i === "I");
ok(l.length === 1 && l[0].hosts.length === 2 && l[0].at === 500 && l[0].last === 5000, "NB-same: one browser of the account at two hosts: one question", l);
l = asksOf([at("hub", me, dev("a", { answered: false, identity: "J" })), at("liar", me, dev("a2", { answered: false, identity: "J", name: "his own" }))], (i) => i === "I");
ok(l.length === 2, "NB-liar: an identity that isn't found in the account's keys joins nothing: a question for each host", l);
l = asksOf([at("hub", me, dev("a", { answered: false, name: "iPhone (Safari)" })), at("lab", me, dev("b", { answered: false, name: "iPhone (Safari)" }))]);
ok(l.length === 2, "NB-name: two of one name that proved nothing: two questions", l);
ok(!asksOf([at("hub", dev("me", { current: true, answered: false }), dev("a", { answered: false }))]).length, "NB-new: a browser that isn't answered for itself asks nothing");
ok(!asksOf([at("hub", me, dev("a", { answered: false, mayAnswer: false }))]).length, "NB-may: nor one the host doesn't let answer");
const old = at("old", { key: "me", fingerprint: "x", current: true }, { key: "a", fingerprint: "y", name: "a" });
ok(!keeps(old.devices) && !asksOf([old]).length && !keeps([]), "NB-older: a host that doesn't say: nothing is asked, and it isn't taken for one that keeps it");
ok(!asksOf([at("half", me, { ...dev("a", { answered: false }) }, { key: "z", fingerprint: "z" })]).length, "NB-half: one that says it of some only isn't gone by");

l = asksOf([at("hub", me, dev("a", { answered: false, over: "tries" }), dev("b", { answered: false, over: "soon" }))]);
ok(l.find((a) => a.name === "a").hosts[0].over === "tries" && !("over" in l.find((a) => a.name === "b").hosts[0]), "NB-over: a request that is over is still asked about, so it can be locked out; another word is none", l);
const said = [{ answered: true }, { answered: false, left: 4 }, { answered: false, over: "time" }, { answered: false }, { left: 0 }, { answered: "yes" }, null].map((x) => { const s = readSaid(x); return s.is + (s.left ?? s.why ?? ""); }).join(" ");
ok(said === "in wrong4 overtime no no no no", "NB-said: let in only by a plain true", said);
ok(/^Too many wrong codes/.test(overWords("tries")) && /10 minutes/.test(overWords("time")), "NB-over: in words");

ok(calledItself("a\nb\u202Ec\u0000d") === "a b c d" && calledItself("x".repeat(100)).length === 40 && calledItself({}) === "" && calledItself("  ") === "", "NB-called: a name on one line, short, nothing that turns the writing", calledItself("a\nb\u202Ec\u0000d"));
ok([...calledItself("\u{1F600}".repeat(60))].length === 40, "NB-called: cut between letters, not inside one");
const q = question(asksOf([at("hub", me, dev("a", { answered: false, name: "Chrome on Windows" }))])[0], () => "at 7:12 AM");
ok(q === "A new browser asks to come in on hub at 7:12 AM: Chrome on Windows. Was this you?", "NB-words: the question in one sentence", q);

const o = (is, x = {}) => outWords({ host: "h", name: "hub", is, code: "c", stay: 0, ...x }, "sagebrush-host browsers remove c");
ok(o("out").done && o("out").text === "Locked out of hub.", "NB-out: said where the host confirmed it");
ok(!o("out", { stay: 1 }).done && /still there/.test(o("out", { stay: 1 }).text), "NB-out-stay: not done while one it let in is there");
for (const is of ["away", "none", "refused", "in"]) { const w = o(is, { said: "of another account" }); ok(!w.done && w.bad && !/^Locked out/.test(w.text), `NB-out-${is}: never said to be locked out`, w); }
ok(/sagebrush-host browsers remove c/.test(o("refused").text), "NB-out-refused: with what to type on that computer");
ok(/let in there in the meantime.*sagebrush-host browsers remove c/.test(o("in").text), "NB-out-in: let in before the No got there: said, with what locks it out", o("in"));
ok(["AB-12", "ab:cd ef"].every((c) => forCommand(c) === c) && ["a; rm -rf ~", "$(x)", "a\nb", "-rf", " a", "", "é", "a`b`", "a|b", "a/b"].every((c) => forCommand(c) === ""), "NB-command: a host's text goes into a command only if it's nothing but a code");
ok(["tries", "time"].every((w) => mayAskAgain(readOver(w))) && readOver("asked") === "asked" && !mayAskAgain("asked") && readOver("else") === undefined && /too often today.*type this on that computer:$/.test(overHere("asked", "hub")) && !/again/.test(overWords("asked")), "NB-over: asked too often: nothing is said of asking again", [overHere("asked", "hub"), overWords("asked")]);
ok(readAway({ turnedAway: 3 }) === 3 && [null, {}, { turnedAway: -1 }, { turnedAway: 1.5 }, { turnedAway: "3" }].every((x) => readAway(x) === 0) && /^hub turned 3 more away today/.test(awayWords(3, "hub")), "NB-away: how many a host turned away");

const d = { host: "h", name: "hub", key: "k", code: "c", since: 5 };
let due = withDue(withDue([], d), { ...d, since: 9 });
ok(due.length === 1 && due[0].since === 9 && readDue(JSON.stringify(due)).length === 1 && !withoutDue(due, "h", "k").length && withoutDue(due, "h2", "k").length === 1, "NB-due: what isn't done is kept once per host and key, till it is", due);
ok(!readDue("{").length && !readDue('[{"host":1},null,{}]').length && !readDue(null).length, "NB-due: what can't be read is left out", readDue('[{"host":1},null,{}]'));
ok(!readCame(null).length && !readCame({ devices: [null, 1, {}, { key: "k" }] }).length, "NB-read: an answer that can't be read names nobody");
console.log(bad ? `${bad} of ${n} FAILED` : `${n}/${n} passed, all passed`);
process.exit(bad ? 1 : 0);
